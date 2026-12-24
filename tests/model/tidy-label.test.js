// 표와 그래프에 쓰는 문항 이름, 연락처로 오해하던 문항
import test from "node:test";
import assert from "node:assert/strict";
import { detectColumn, tidyLabel } from "../../js/model/detect.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { resolveTarget } from "../../js/evaluation/kpi.js";

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const book = (headers, rows) => buildCodebook({ fileName: "가상.xlsx", sheets: [{ name: "응답", headers, rows }] });

test("척도 설명과 고르는 방법 안내를 이름에서 뺀다", () => {
  const t = (s, role = "likert") => tidyLabel(s, role);
  assert.equal(t("체험 시간은 충분했나요?\n(1점: 전혀 아니다 ~ 5점: 매우 그렇다)"), "체험 시간은 충분했나요");
  assert.equal(t("안전 관리 (100점 만점)"), "안전 관리"); assert.equal(t("답답했던 정도 1(전혀)~10(아주 많이)"), "답답했던 정도");
  assert.equal(t("식사은(는) 어땠나요"), "식사는 어땠나요"); assert.equal(t("차량은(는) 어땠나요"), "차량은 어땠나요");
  assert.equal(t("체험한 부스를 모두 눌러 주세요", "multi"), "체험한 부스"); assert.equal(t("가장 재미있었던 프로그램 2가지를 골라주세요!", "multi"), "가장 재미있었던 프로그램");
  assert.equal(t("귀하의 연령을 선택하여 주십시오.", "demographic"), "귀하의 연령");
  for (const [s, r] of [["강의 시간(3시간)은 적절했다"], ["생활규칙(귀가시간, 휴대폰 사용 등)"], ["만족도(숙소)"], ["거주지역(동)", "demographic"], ["정보는 어디서 얻나요? 해당되는 것을 모두 선택하세요", "multi"], ["하고 싶은 말을 적어 주세요", "text"]]) assert.equal(t(s, r), s);
});

test("줄인 이름이 겹치면 원래 이름을 쓰고, 원래 제목으로 적은 지표도 찾는다", () => {
  const cb = book(["안전 (100점 만점)", "안전 (1~5점)", "숙소 (100점 만점)"], rep(12, i => [50 + i * 4, 1 + i % 5, 60 + i * 3]));
  assert.deepEqual(cb.columns.map(c => c.label), ["안전 (100점 만점)", "안전 (1~5점)", "숙소"]);
  assert.deepEqual(resolveTarget("숙소 (100점 만점)", cb).ids, ["s0c2"]); assert.deepEqual(resolveTarget("숙소 (100점", cb).ids, ["s0c2"]);
});

test("문항마다 되풀이되는 안내문은 이름에서 뺀다", () => {
  const h = ["밥 먹을 때는 화면을 보지 않는다", "정해 놓은 시간만큼 쓴다", "숙제를 먼저 한다"], cb = book(h.map((x, i) => `${i + 4}. 최근 한 달 동안의 나를 떠올려 보세요. ${x}`), rep(12, i => [1 + i % 5, 1 + (i + 1) % 5, 1 + (i + 2) % 5]));
  assert.deepEqual(cb.columns.map(c => c.label), h); assert.equal(cb.domains.length, 0);
});

test("제목에 휴대폰·전화가 있어도 연락처가 아니면 분석에 넣고, 연락처와 이름은 계속 가린다", () => {
  const role = (h, f) => detectColumn(h, rep(30, f));
  assert.equal(role("휴대폰을 내려놓고 잠들기까지 몇 분 정도 걸렸나요?", i => [0, 5, 10, 15, 20, 30][i % 6]).role, "numeric");
  assert.equal(role("전화 상담이 친절했다", i => 1 + i % 5).role, "likert");
  assert.ok(!role("휴대폰을 주로 쓰는 이유는 무엇인가요?", i => ["친구와 연락", "게임", "영상"][i % 3]).pii);
  for (const [h, f] of [["휴대폰", i => `010-1234-${1000 + i}`], ["연락처", i => 1012340000 + i], ["보호자 전화번호", i => i % 3], ["휴대폰 뒷자리", i => 100 + i], ["이름", i => `가상${i}`], ["주소", i => ["가동", "나동"][i % 2]], ["이메일", i => `a${i}@example.com`], ["카카오톡 아이디", i => `id${i}`], ["보호자 연락처를 적어 주시겠어요?", i => `010 0000 ${1000 + i}`]]) assert.equal(role(h, f).pii, true, h);
});
