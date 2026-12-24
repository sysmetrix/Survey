// 분산 0 검정, 매칭 인원, 이탈 점검, 효과크기 신뢰구간, 주관식 분류·개인정보 가림
import test from "node:test";
import assert from "node:assert/strict";
import { maskPII } from "../../js/core/util.js";
import { holm, benjaminiHochberg } from "../../js/stats/adjust.js";
import { pairedT, welchT, oneSampleT } from "../../js/stats/ttest.js";
import { pairedComparison } from "../../js/analysis/prepost.js";
import { crossAnalysis } from "../../js/analysis/cross.js";
import { classify, textAnalysis } from "../../js/analysis/text.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const analyze = sheets => {
  const ds = { fileName: "t.xlsx", source: "file", sheets: Object.entries(sheets).map(([name, [headers, ...rows]]) => ({ name, headers, rows })) };
  return analyzeSurvey(buildSurvey(ds, buildCodebook(ds)));
};
const NOTE = "검정 불가(분산 0)";

test("분산 0: 유의하다고 하지 않고 p=NaN 과 사유를 돌려줌", () => {
  for (const r of [pairedT([3, 3], [4, 4]), pairedT([3, 3], [3, 3]), welchT([5, 5], [4, 4]), oneSampleT([4, 4], 3)]) {
    assert.ok(Number.isNaN(r.p)); assert.equal(r.untestable, NOTE);
  }
  const c = pairedComparison([3, 3], [4, 4], { min: 1, max: 5 });
  assert.equal(c.diff, 1); assert.ok(Number.isNaN(c.primary.p)); assert.equal(c.primary.untestable, NOTE);
});

test("Holm·BH: 검정할 수 없는 NaN 은 비교 개수에서 빼고 NaN 유지", () => {
  assert.deepEqual(holm([0.02, NaN, 0.03]), [0.04, NaN, 0.04]);
  assert.deepEqual(benjaminiHochberg([NaN, 0.04]), [NaN, 0.04]);
  const vals = { sex: [..."남남남남남여여여여여"], a: [5, 5, 5, 5, 5, 4, 4, 4, 4, 4], b: [1, 2, 2, 2, 3, 3, 4, 4, 4, 5] };
  const survey = { demographics: [{ key: "sex", label: "성별" }], scales: [], values: k => vals[k] };
  const [a, b] = crossAnalysis(survey, [{ key: "a", label: "a", min: 1, max: 5 }, { key: "b", label: "b", min: 1, max: 5 }], null)[0].rows;
  assert.equal(a.test.untestable, NOTE); assert.ok(Number.isNaN(a.pHolm));
  assert.equal(b.pHolm, b.test.p);
});

test("한 시트 사전·사후: 매칭 인원은 양쪽 모두 응답한 사람만", () => {
  const P = analyze({ 응답: [["번호", "사전_가", "사후_가"], ...rep(40, i => [i + 1, 1 + i % 5, i < 8 ? 1 + (i * 3 + 2) % 5 : null])] }).prepost;
  assert.equal(P.matchedN, 8);
  assert.equal(P.attrition.nMatched, 8); assert.equal(P.attrition.nPreOnly, 32);
});

test("이탈 점검: 매칭 응답자와 사전만 응답한 사람의 사전 점수 비교", () => {
  const P = analyze({
    사전: [["번호", "가"], ...rep(20, i => ["A" + i, i < 10 ? 4 + i % 2 : 1 + i % 2])],
    사후: [["번호", "가"], ...rep(10, i => ["A" + i, 3 + i % 3])],
  }).prepost;
  assert.deepEqual([P.attrition.nMatched, P.attrition.nPreOnly, P.attrition.meanMatched, P.attrition.meanPreOnly], [10, 10, 4.5, 1.5]);
  assert.ok(P.attrition.p < 0.001);
  const full = analyze({ 응답: [["번호", "사전_가", "사후_가"], ...rep(10, i => [i + 1, 1 + i % 5, 5 - i % 3])] }).prepost;
  assert.equal(full.attrition, null);
});

test("대응표본 효과크기 신뢰구간(effectCi)은 문항·영역에 실리고 Wilcoxon 에는 없음", () => {
  const P = analyze({ 응답: [["번호", "사전_가", "사후_가", "사전_나", "사후_나"], ...rep(40, i => [i + 1, 1 + i % 5, 1 + (i * 2) % 5, 1 + i % 5, 1 + (i * 3 + 1) % 5])] }).prepost;
  for (const x of [...P.items, ...P.domains]) {
    const [lo, hi] = x.primary.effectCi;
    assert.ok(lo < x.primary.effect && x.primary.effect < hi);
  }
  const w = pairedComparison(rep(12, () => 3), [4, 4, 4, 3, 3, 3, 3, 3, 3, 3, 3, 2], { min: 1, max: 5 });
  assert.equal(w.primary.statLabel, "V"); assert.equal(w.primary.effectCi, undefined);
  assert.equal(P.items[0].primary.name, "대응표본 t");
});

test("주관식 분류: 불만이 없다는 말은 개선 요구가 아님", () => {
  const cases = {
    "개선할 점이 없습니다": "none", "개선사항 없음": "none", "불편한 점이 없었습니다": "none", "추가 의견 없습니다": "none",
    "부족한 점 없이 완벽했어요": "positive", "어렵지 않고 재미있었어요": "positive",
    "만족스럽지 않았어요": "negative", "재미있지 않았다": "negative", "좋은 점이 없었다": "negative", "불만족스러웠어요": "negative", "강사가 불친절했어요": "negative",
    "개선할 점은 없지만 시간을 늘려 주세요": "suggestion", "불편한 점이 없었으면 좋겠습니다": "suggestion",
    "작년보다 개선된 점이 없어 아쉬웠다": "suggestion", "필요한 내용이 없어서 별로였어요": "negative", "시간이 짧아서 아쉬웠어요": "negative", "선생님이 친절했어요": "positive",
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(classify(t), want, t);
  const r = textAnalysis(["개선할 점이 없습니다", "불편한 점이 없는 수업이었습니다"]);
  assert.equal(r.types.negative + r.types.suggestion, 0); assert.deepEqual(r.quotes.improve, []);
});

test("개인정보 가림: 유선·국제·띄어쓴·전각 번호와 외국인등록번호", () => {
  for (const s of ["010-1234-5678", "010 - 1234 - 5678", "+82 10-1234-5678", "０１０-１２３４-５６７８", "01012345678로"]) assert.match(maskPII(s), /^010-\*{4}-\*{4}/, s);
  for (const s of ["02-123-4567", "(031) 123-4567", "+82-2-123-4567", "0311234567"]) assert.equal(maskPII(s), "0**-****-****", s);
  assert.equal(maskPII("080101-5123456"), "******-*******");
  for (const s of ["2026-01-02 10:30", "점수 1234567", "1,234,567원", "3학년 2반 15번"]) assert.equal(maskPII(s), s);
});

test("이름 가림: 직함과 함께 적힌 이름만, 보통 낱말은 그대로", () => {
  assert.equal(maskPII("담임 김민수 연락"), "담임 김○○ 연락");
  assert.equal(maskPII("김민수 선생님 최고"), "김○○ 선생님 최고");
  for (const s of ["강사 전문성이 높다", "최고의 선생님", "조용한 선생님", "유치원 선생님", "선생님 정성이 느껴져요", "유쾌한 강사님", "이번에 학생들이", "우리 선생님 설명이 좋아요", "신나는 강사님", "선생님 이해도가 높아요"]) assert.equal(maskPII(s), s);
});

test("주관식 키워드·인용문: 가린 이름·연락처는 빠지고, 같은 이름은 직함 없이 나와도 가림", () => {
  const r = textAnalysis(["담임 김민수 02-123-4567로 연락 바랍니다", "김민수 정말 최고였어요 감사합니다", "수업 시간이 너무 짧아서 아쉬웠습니다"]);
  const all = JSON.stringify(r);
  assert.ok(!all.includes("민수")); assert.ok(!all.includes("123-4567"));
  assert.ok(!r.keywords.some(k => /○|\d/.test(k.word)));
});
