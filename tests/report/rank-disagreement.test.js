// 평균 검정(t)과 순위 검정의 결론이 다를 때만 알려 준다
import test from "node:test";
import assert from "node:assert/strict";
import { testsDisagree, meanOnlySig } from "../../js/narrative/vocab.js";
import { pairedComparison } from "../../js/analysis/prepost.js";
import { compareGroups } from "../../js/analysis/cross.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { buildReport } from "../../js/report/build-report.js";
import { emptyLogicModel } from "../../js/evaluation/logic-model.js";

test("두 방법의 보정 p 가 0.05 를 사이에 두고 갈릴 때만 참", () => {
  const x = (a, b) => ({ primary: { p: a, pAdj: a }, alt: { p: b, pAdj: b } });
  assert.equal(testsDisagree(x(0.03, 0.07)), true);
  assert.equal(testsDisagree(x(0.07, 0.03)), true);
  assert.equal(testsDisagree(x(0.03, 0.04)), false);
  assert.equal(testsDisagree(x(NaN, 0.04)), false, "검정 불가는 비교하지 않음");
  assert.equal(testsDisagree({ primary: { p: 0.03 } }), false);
  const g = (p, r) => ({ test: { p }, pHolm: p, nonparam: { p: r, pHolm: r } });
  assert.equal(meanOnlySig(g(0.03, 0.2)), true);
  assert.equal(meanOnlySig(g(0.2, 0.03)), false, "본문이 차이 없음이라고 쓴 경우는 알리지 않음");
});

test("사전·사후와 집단 비교 결과에 쓰지 않은 쪽 검정이 함께 실린다", () => {
  const r = pairedComparison([1, 2, 3, 2, 3, 2, 1, 3], [2, 3, 3, 4, 4, 3, 1, 5], { min: 1, max: 5 });
  assert.notEqual(r.alt.name, r.primary.name);
  assert.ok(Number.isFinite(r.alt.p));
  assert.ok(Number.isFinite(compareGroups([[1, 2, 3, 4], [3, 4, 5, 5]], ["가", "나"]).nonparam.p));
});

/** 한 시트 사전·사후: 대부분 조금 오르고 한두 명이 크게 떨어져 t 와 순위 검정이 갈리는 자료 */
function report(diffs) {
  const rows = diffs.map((d, i) => { const pre = d < 0 ? 5 : 3; return [`A${i + 1}`, pre, pre + d]; });
  const ds = { fileName: "t.xlsx", sheets: [{ name: "응답", headers: ["번호", "사전_자신감", "사후_자신감"], rows }] };
  const cb = buildCodebook(ds), survey = buildSurvey(ds, cb), analysis = analyzeSurvey(survey, {});
  const blocks = buildReport({ analysis, evaluation: null, lint: [], logicModel: emptyLogicModel(), codebook: cb, settings: {}, survey });
  return { analysis, text: JSON.stringify(blocks) };
}

test("보고서: 갈릴 때 두 p 를 함께 적고, 같으면 아무 말도 하지 않는다", () => {
  const split = report([...Array(12).fill(1), ...Array(20).fill(0), ...Array(3).fill(-3)]);
  const it = split.analysis.prepost.items[0];
  assert.ok(testsDisagree(it), `t ${it.primary.p} · 순위 ${it.alt.p}`);
  assert.match(split.text, /검정 방법에 따라 유의성 판단이 달라지는 문항\(1개/);
  assert.doesNotMatch(report([...Array(25).fill(1), ...Array(10).fill(0)]).text, /검정 방법에 따라 유의성/);
});
