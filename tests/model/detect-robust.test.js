// 자료 읽기·문항 판별·응답자 매칭의 견고성 (척도 추정, 짝 척도, 복수응답 코드, ID, 헤더 행, 개인정보 열)
import test from "node:test";
import assert from "node:assert/strict";
import { toNum } from "../../js/core/util.js";
import { detectColumn } from "../../js/model/detect.js";
import { buildCodebook, lintCodebook, applySavedCodebook, scaleColumns } from "../../js/model/codebook.js";
import { matchPrePost } from "../../js/model/prepost.js";
import { buildSurvey } from "../../js/model/survey.js";
import { matrixToSheet } from "../../js/io/parse.js";

const ds = sheets => ({ fileName: "t.xlsx", source: "file", sheets: Object.entries(sheets).map(([name, [headers, ...rows]]) => ({ name, headers, rows })) });
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const col = (cb, header, sheet) => cb.columns.find(c => c.header === header && (sheet === undefined || c.sheet === sheet));
const guessed = cb => lintCodebook(cb).filter(w => w.code === "scale-guessed");

test("척도 추정: 1~10·0~4·6점 척도를 0~10이나 7점으로 바꾸지 않음", () => {
  assert.deepEqual(detectColumn("만족한다", [1, 5, 10, 8, 10, 3]).scale, { min: 1, max: 10 });
  assert.deepEqual(detectColumn("만족한다", [0, 4, 4, 3, 2, 4]).scale, { min: 0, max: 4 });
  assert.deepEqual(detectColumn("만족한다", [1, 6, 6, 5, 4, 6]).scale, { min: 1, max: 6 });
  assert.deepEqual(detectColumn("만족한다", [0, 5, 10, 8]).scale, { min: 0, max: 10 });
  assert.deepEqual(detectColumn("만족한다", [2, 5, 4, 5, 3, 3, 4, 6, 5, 4]).scale, { min: 1, max: 7 }, "6점이 드물면 7점 척도로 둠");
});

test("척도 추정: 다른 문항에 0점이 있으면 1~10 추정 문항도 0~10으로 맞춤", () => {
  const cb = buildCodebook(ds({ 응답: [["가 좋다", "나 좋다"], ...rep(10, i => [i + 1, i === 0 ? 0 : i + 1])] }));
  assert.deepEqual(cb.columns.map(c => c.scale), [{ min: 0, max: 10 }, { min: 0, max: 10 }]);
});

test("척도 추정 경고: 추측한 범위만 알리고, 직원이 고치면 사라지며, 확실한 5점 척도에는 없음", () => {
  const cb = buildCodebook(ds({ 응답: [["가 좋다"], ...rep(8, i => [1 + i % 4])] }));
  assert.equal(guessed(cb).length, 1);
  assert.match(guessed(cb)[0].msg, /가 좋다 1~4점/);
  cb.columns[0].scale = { min: 1, max: 5 };
  assert.equal(guessed(cb).length, 0);
  assert.equal(guessed(buildCodebook(ds({ 응답: [["가 좋다"], ...rep(10, i => [1 + i % 5])] }))).length, 0);
});

test("1/2 '여부' 문항은 만족도 척도로 읽지 않음(1·2점만 나온 의견 문항은 척도 유지)", () => {
  assert.equal(detectColumn("재참여 여부", [1, 2, 1, 1, 2, 1]).role, "demographic");
  assert.equal(detectColumn("프로그램이 도움이 되었다", rep(30, i => 1 + i % 2)).role, "likert");
});

test("사전·사후 짝: 사전에 5점 응답이 없어도 같은 척도로 맞춤", () => {
  const cb = buildCodebook(ds({
    사전: [["번호", "가", "나"], ...rep(12, i => ["A" + i, 2 + i % 3, 1 + i % 4])],
    사후: [["번호", "가", "나"], ...rep(12, i => ["A" + i, 3 + i % 3, 2 + i % 4])],
  }));
  for (const h of ["가", "나"]) assert.deepEqual([col(cb, h, 0).scale, col(cb, h, 1).scale], [{ min: 1, max: 5 }, { min: 1, max: 5 }]);
});

test("사전·사후 짝: 5점까지 쓴 문항과 10점 문항은 실제로 다른 척도일 수 있어 합치지 않음", () => {
  const cb = buildCodebook(ds({ 응답: [["번호", "사전_가", "사후_가"], ...rep(20, i => [i + 1, 1 + i % 5, 1 + i % 10])] }));
  assert.equal(col(cb, "사전_가").scale.max, 5);
  assert.equal(col(cb, "사후_가").scale.max, 10);
});

test("사전·사후 짝: 사후 전원이 5점이어도 척도 문항으로 유지", () => {
  const cb = buildCodebook(ds({ 응답: [["번호", "사전_가", "사후_가"], ...rep(10, i => [i + 1, 1 + i % 5, 5])] }));
  assert.equal(col(cb, "사후_가").role, "likert");
  assert.equal(cb.design, "prepost-wide");
});

test("저장된 코드북의 척도 범위는 다시 추정하지 않음", () => {
  const data = ds({ 응답: [["가 좋다"], ...rep(10, i => [i + 1])] });
  const saved = structuredClone(buildCodebook(data));
  saved.columns[0].scale = { min: 0, max: 10 };
  const { codebook } = applySavedCodebook(saved, data);
  assert.deepEqual(codebook.columns[0].scale, { min: 0, max: 10 });
  assert.equal(guessed(codebook).length, 0);
});

test("복수응답 숫자 코드: '1, 3'·'1,3' 을 1점·13으로 읽지 않음", () => {
  assert.ok(Number.isNaN(toNum("1,3"))); assert.ok(Number.isNaN(toNum("1, 3")));
  assert.equal(toNum("1,234"), 1234); assert.equal(toNum("-12,345.5"), -12345.5);
  for (const d of [", ", ","]) {
    const v = [["1", "3"], ["2"], ["1", "2", "3"], ["2", "4"], ["3"], ["1", "4"], ["4"], ["1", "2"], ["2", "3"], ["1"]].map(x => x.join(d));
    const c = detectColumn("참여 이유(복수 선택)", v);
    assert.equal(c.role, "multi"); assert.deepEqual([...c.options].sort(), ["1", "2", "3", "4"]);
  }
});

test("시각(10:30)은 번호 붙은 보기로 읽지 않음", () => {
  assert.notEqual(detectColumn("희망 시간대", ["10:30", "14:00", "10:30", "15:00", "14:00"]).role, "likert");
});

test("ID 열: 중복이 섞여도 문항으로 분석하지 않고 매칭에 사용", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 7];
  const data = ds({ 사전: [["번호", "가"], ...ids.map((x, i) => [x, 1 + i % 5])], 사후: [["번호", "가"], ...ids.map((x, i) => [x, 1 + (i + 1) % 5])] });
  const cb = buildCodebook(data);
  assert.deepEqual(cb.columns.filter(c => c.header === "번호").map(c => c.role), ["id", "id"]);
  const m = matchPrePost(data, cb);
  assert.equal(m.pairs.length, 7); assert.equal(m.dupPre, 1);
});

const match = (pre, post) => {
  const data = ds({ 사전: [["학번", "가"], ...pre.map((x, i) => [x, 1 + i % 5])], 사후: [["학번", "가"], ...post.map((x, i) => [x, 1 + i % 5])] });
  return matchPrePost(data, buildCodebook(data));
};
test("ID 매칭: 1-11과 11-1은 다른 사람", () => {
  const m = match(["1-11", "2-1", "2-2"], ["11-1", "2-1", "2-2"]);
  assert.deepEqual(m.pairs.map(p => [p.pre, p.post]), [[1, 1], [2, 2]]);
  assert.equal(match(["1-11", "11-1"], ["1-11", "11-1"]).dupPre, 0);
});
test("ID 매칭: 대소문자·공백·전각·기호 표기 차이는 유일할 때 연결", () => {
  const m = match(["010-1234-5678", "A-01", "b 02", "Ｃ０３", "3_4"], ["01012345678", "a01", "B02", "c03", "3-4"]);
  assert.equal(m.pairs.length, 5);
});
test("ID 매칭: 기호를 빼서 겹치거나 짧은 번호가 모호하면 연결하지 않고 후보로만 제시", () => {
  const a = match(["1-11", "11-1"], ["111", "x9"]);
  assert.equal(a.pairs.length, 0); assert.equal(a.candidates.filter(c => c.post === 0).length, 2);
  const b = match(["1-11", "z8"], ["111", "x9"]);
  assert.equal(b.pairs.length, 0); assert.equal(b.candidates.length, 1);
});

test("헤더 행: 주관식 응답 속 '학년'·'번호' 때문에 응답 행을 헤더로 고르지 않음", () => {
  const s = matrixToSheet("응답", [["만족도1", "만족도2", "의견"], [4, 5, "좋아요"], [4, 4, "학년별로 나눠 주세요"], [3, 5, "전화번호 안내가 필요해요"], [5, 4, "감사"]]);
  assert.deepEqual(s.headers, ["만족도1", "만족도2", "의견"]); assert.equal(s.rows.length, 4);
});

test("불성실 응답: 역채점 전 실제 응답값으로 판단", () => {
  const data = ds({ 응답: [["수업이 유익했다", "강사가 친절했다", "지루했다(역문항)"], [5, 5, 5], [5, 5, 1], [4, 3, 2], [1, 2, 4]] });
  assert.deepEqual(buildSurvey(data, buildCodebook(data)).straightLiners, [0]);
});

test("'사전 안내가 충분했다'는 사전검사 문항이 아니라 만족도 문항", () => {
  const cb = buildCodebook(ds({ 응답: [["번호", "사전_자신감", "사후_자신감", "사전 안내가 충분했다", "사전_협동심"], ...rep(12, i => [i + 1, 1 + i % 5, 1 + (i + 1) % 5, 1 + i % 5, 1 + i % 5])] }));
  const c = col(cb, "사전 안내가 충분했다");
  assert.equal(c.time, null); assert.equal(c.label, "사전 안내가 충분했다");
  assert.ok(scaleColumns(cb).includes(c));
  assert.equal(col(cb, "사전_협동심").time, "pre", "표시가 분명한 문항은 짝이 없어도 그대로 두어 누락을 알림");
});

test("이름 열과 값이 대부분 다른 열은 응답자 특성으로 쓰지 않음", () => {
  const names = ["김가온", "이나래", "박다솜", "최라온", "정마루", "한바다"];
  for (const h of ["참여자명", "학생명", "닉네임", "보호자 성함"]) { const d = detectColumn(h, names); assert.equal(d.role, "ignore", h); assert.equal(d.pii, true, h); }
  assert.equal(detectColumn("누구", names).role, "ignore");
  assert.equal(detectColumn("성별", ["남", "여"]).role, "demographic");
  assert.equal(detectColumn("보호자 동반", ["예", "아니오", "예", "예"]).pii, undefined);
});

test("저장된 매칭 설정(ID 열·확정한 짝)을 다시 열 때 유지", () => {
  const data = ds({
    사전: [["학번", "접수코드", "가"], ["S001", "K1", 1], ["S002", "K2", 3], ["S003", "K3", 5]],
    사후: [["학번", "접수코드", "가"], ["S001", "K1", 2], ["S002", "K2", 4], ["S0O3", "K3", 5]],
  });
  const saved = structuredClone(buildCodebook(data));
  saved.pairing.confirmed = { 2: 2 };
  assert.equal(buildSurvey(data, applySavedCodebook(saved, data).codebook).matching.pairs.length, 3);
  assert.deepEqual(applySavedCodebook(saved, { ...data, fileName: "다른파일.xlsx" }).codebook.pairing.confirmed, {}, "다른 파일에는 행 번호 짝을 옮기지 않음");
  saved.pairing = { ...saved.pairing, confirmed: {}, idKeys: ["s0c1", "s1c1"] };
  assert.deepEqual(applySavedCodebook(saved, data).codebook.pairing.idKeys, ["s0c1", "s1c1"]);
});
