// 현장 파일에서 자주 나오는 흐트러진 모양: 집계 행·두 줄 머리글·거꾸로 매긴 번호·해당 없음·쉼표가 든 보기·번호 대신 적은 말
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { parseFile, matrixToSheet } from "../../js/io/parse.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { detectColumn } from "../../js/model/detect.js";
import { recodeMulti } from "../../js/model/recode.js";
import { matchPrePost, normId } from "../../js/model/prepost.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const run = aoa => { const ds = { fileName: "t.xlsx", source: "file", sheets: [matrixToSheet("응답", aoa)] }, cb = buildCodebook(ds); return { ds, cb, r: analyzeSurvey(buildSurvey(ds, cb)) }; };

test("맨 아래 합계·평균 행은 응답자로 세지 않는다", () => {
  const rows = rep(20, i => [i + 1, i % 2 ? "남" : "여", 3 + i % 3, 4 + i % 2]);
  const { ds, r } = run([["번호", "성별", "프로그램에 만족한다", "강사가 친절했다"], ...rows, ["합계", null, 79, 90], ["평균", null, 3.95, "4.5점"]]);
  assert.equal(r.meta.n, 20);
  assert.equal(ds.sheets[0].droppedTotals, 2);
  assert.equal(r.items[0].n, 20);
  // 글이 섞인 마지막 응답이나 가운데 행은 건드리지 않는다
  assert.equal(matrixToSheet("s", [["이름표", "의견", "점수"], ["가", "좋다", 3], ["평균", "보통이었어요", 3]]).rows.length, 2);
});

test("병합한 두 줄 머리글은 한 줄로 합치고, 첫 응답자를 머리글로 읽지 않는다", () => {
  const { cb, r } = run([["번호", "성별", "만족도", null, null], [null, null, "프로그램에 만족한다", "강사가 친절했다", "시설이 좋았다"], ...rep(12, i => [i + 1, "남", 3 + i % 3, 4 + i % 2, 2 + i % 4])]);
  assert.equal(r.meta.n, 12);
  assert.deepEqual(cb.columns.slice(2).map(c => c.label), ["프로그램에 만족한다", "강사가 친절했다", "시설이 좋았다"]);
  assert.deepEqual(cb.domains.map(d => d.name), ["만족도"]);
  assert.equal(matrixToSheet("s", [["번호", "의견", ""], [1, "좋아요", "또 올게요"], [2, "네", ""]]).rows.length, 2);
});

test("번호와 보기 뜻이 반대이면 뜻에 맞춰 점수화하고 확인을 받는다", () => {
  const v = rep(24, i => ["1. 매우 그렇다", "2. 그렇다", "3. 보통이다", "4. 그렇지 않다", "5. 전혀 그렇지 않다"][i % 5]);
  const d = detectColumn("상담이 도움이 되었다", v);
  assert.equal(d.labelMap["1. 매우 그렇다"], 5);
  assert.equal(d.labelMap["5. 전혀 그렇지 않다"], 1);
  assert.ok(d.confidence < 0.7);
  assert.equal(detectColumn("만족한다", rep(10, () => "1. 매우 그렇다")).labelMap?.["1. 매우 그렇다"], 5);
  assert.equal(detectColumn("만족한다", rep(10, i => ["5. 매우 그렇다", "4. 그렇다"][i % 2])).labelMap, undefined, "번호와 뜻이 맞으면 번호 그대로");
});

test("문장으로 물은 학년·거주지·횟수·나이와 번호 붙은 범주는 점수로 쓰지 않는다", () => {
  for (const h of ["몇 학년인가요?", "거주지를 선택해 주세요", "올해 참여 횟수(회)", "나이를 적어 주세요", "귀하의 학년은 무엇입니까?"]) assert.equal(detectColumn(h, rep(24, i => 1 + i % 3)).role, "demographic", h);
  assert.equal(detectColumn("다니는 곳", rep(24, i => ["1. 초등학교", "2. 중학교", "3. 고등학교"][i % 3])).role, "demographic");
  for (const h of ["학년 수준에 맞는 내용이었다", "우리 지역을 더 알게 되었다", "참여 횟수가 적절했다"]) assert.equal(detectColumn(h, rep(24, i => 3 + i % 3)).role, "likert", h);
});

test("해당 없음·줄표가 많아도 척도 문항으로 남고 결측 후보로 알린다", () => {
  for (const hole of ["해당없음", "-", "N/A"]) {
    const d = detectColumn("상담이 도움이 되었다", rep(20, i => (i % 5 === 0 ? hole : 3 + i % 3)));
    assert.equal(d.role, "likert", hole);
    assert.deepEqual(d.suggestMissing, [hole]);
  }
  assert.equal(detectColumn("도움이 되었다", rep(20, i => ["매우 그렇다(5점)", "그렇다(4점)", "보통이다(3점)"][i % 3])).role, "likert");
  assert.equal(detectColumn("도움이 되었다", rep(20, i => ["５", "４", "３"][i % 3])).role, "likert");
});

test("모두 같은 점수를 준 문항도 전체 만족도에 들어간다", () => {
  const { r } = run([["번호", "다시 참여하고 싶다", "프로그램에 만족한다", "강사가 친절했다"], ...rep(12, i => [i + 1, 5, 3 + i % 3, 4 + i % 2])]);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].score100, 100);
});

test("쉼표가 든 보기 하나를 고른 문항은 복수응답이 아니다", () => {
  const money = detectColumn("월 평균 용돈", rep(24, i => ["10,000원 미만", "10,000원 이상 30,000원 미만", "30,000원 이상"][i % 3]));
  assert.equal(money.role, "demographic");
  assert.equal(detectColumn("참여 계기", rep(24, i => ["친구, 지인 소개", "학교 안내", "누리집, SNS"][i % 3])).role, "demographic");
  assert.equal(detectColumn("참여 계기", rep(24, i => ["친구, 학교", "학교, 누리집", "친구"][i % 3])).role, "multi", "조각이 여러 답에 되풀이되면 복수응답");
  assert.deepEqual(recodeMulti({ options: null }, ["10,000원 미만, 기타", "1, 3"]).options, ["10,000원 미만", "기타", "1", "3"]);
});

test("번호 대신 적은 말로는 서로 다른 사람을 잇지 않는다", () => {
  for (const v of ["없음", "모름", "미기재", "x", "해당 없음"]) assert.equal(normId(v), "", v);
  const sheet = name => ({ name, headers: ["번호", "만족한다"], rows: [["A1", 3], ["없음", 4], ["A2", 5]] });
  const ds = { fileName: "t.xlsx", source: "file", sheets: [sheet("사전"), sheet("사후")] }, cb = buildCodebook(ds);
  assert.equal(matchPrePost(ds, cb).pairs.length, 2);
});

test("엑셀 날짜 칸은 하루 어긋나지 않는 글자로 읽는다", () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["번호", "참여일", "좋았다"], ...rep(6, i => [i + 1, new Date(2026, 6, 1 + i), 4])], { cellDates: true }), "응답");
  const ds = parseFile(new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })), "t.xlsx", { XLSX, Papa });
  assert.equal(ds.sheets[0].rows[0][1], "2026-07-01");
});
