// 성과지표의 지난 실적: 지난 응답을 같은 계산식으로 다시 계산한 값과 같고, 조건이 다르면 쓰지 않는다
import test from "node:test";
import assert from "node:assert/strict";
import { pastSummary, fromPastList, cleanPast } from "../../js/analysis/past-compare.js";
import { kpiActual, evaluateKpis } from "../../js/evaluation/kpi.js";
import { withPastActuals, pastChange, kpiValuesStale } from "../../js/evaluation/past-kpi.js";
import { applySavedCodebook, buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { state, loadDataset, compute, reportBlocks, deckSlides } from "../../js/ui/store.js";

const H = ["성별", "1. 내용이 만족스러웠다", "2. 강사가 만족스러웠다", "3. 전반적으로 만족한다", "추천 의향(0~10)", "참여 횟수"];
const rowsOf = (n, base, seed) => Array.from({ length: n }, (_, i) => { const v = k => Math.max(1, Math.min(5, base + ((i * k + seed) % 3) - 1)); return [i % 2 ? "남" : "여", i % 9 ? v(2) : null, v(5), v(7), (i * 3 + seed) % 11, 12 + (i * 7 + seed) % 15]; });
const data = (rows, headers = H, name = "올해.xlsx") => ({ fileName: name, sheets: [{ name: "응답", headers, rows }] });
const NOW = data(rowsOf(40, 4, 1)), LAST = data(rowsOf(36, 3, 2), H, "작년.xlsx"), BEFORE = data(rowsOf(30, 2, 0), H, "재작년.xlsx");
const run = (ds, cb = buildCodebook(ds)) => ({ cb, A: analyzeSurvey(buildSurvey(ds, cb)) });
const kpi = (id, metric, targetRef = "", more = {}) => ({ id, name: `지표 ${id}`, stage: "단기성과", metric, targetRef, target: 70, direction: "up", prevActual: null, ...more });

test("지난 응답에 직접 계산한 값과 같다(전체·문항·묶음·추천·수치)", () => {
  const { cb } = run(NOW), col = t => cb.columns.find(c => c.header.includes(t));
  col("참여 횟수").role = "numeric"; const { A } = run(NOW, cb);
  const kpis = [kpi("a", "score100", "전체"), kpi("b", "top2", `@item:${col("내용").key}`), kpi("c", "mean", `${col("내용").label}, ${col("강사").label}`), kpi("d", "nps"), kpi("e", "responseCount"),
    kpi("f", "numericAboveRate", `@item:${col("참여 횟수").key}`, { sourceThreshold: 20 }), kpi("g", "numericMedian", `@item:${col("참여 횟수").key}`)];
  const past = pastSummary(LAST, cb, { name: "작년", kpis }), old = run(LAST, applySavedCodebook(cb, LAST, { carry: true }).codebook);
  withPastActuals(kpis, [past], A, cb).forEach(k => {
    const direct = kpiActual(k, old.A, old.cb);
    assert.ok(Math.abs(k.pastActuals[0] - direct.value) < 1e-9, `${k.id}: ${k.pastActuals[0]} ${direct.value} ${direct.error}`);
  });
  // 지난 조사를 고른 뒤 새로 만든 지표도 지난 실적이 나온다
  assert.ok(Number.isFinite(withPastActuals([kpi("z", "top2", "전체")], [past], A, cb)[0].pastActuals[0]));
});

test("문항 구성·척도·환산 방식이 다르면 지난 실적을 쓰지 않는다", () => {
  const { cb, A } = run(NOW), value = (past, k = kpi("a", "score100", "전체")) => withPastActuals([k], [past], A, cb)[0].pastActuals[0];
  const fewer = data(LAST.sheets[0].rows.map(r => r.filter((_, i) => i !== 2)), H.filter((_, i) => i !== 2));
  assert.ok(Number.isNaN(value(pastSummary(fewer, cb))), "문항이 하나 빠진 전체 평균");
  assert.ok(Number.isFinite(value(pastSummary(fewer, cb), kpi("b", "score100", `@item:${cb.columns[1].key}`))));
  const seven = data(rowsOf(36, 3, 2).map(r => [r[0], 1 + ((r[2] || 1) * 3) % 7, ...r.slice(2)]));
  assert.ok(Number.isNaN(value(pastSummary(seven, cb), kpi("b", "score100", `@item:${cb.columns[1].key}`))), "5점이 7점으로 바뀐 문항");
  assert.ok(Number.isNaN(value(pastSummary(LAST, cb, { scoreBasis: "rounded" }))));
  assert.ok(kpiValuesStale({ items: [] }, "exact"));
  assert.ok(Number.isNaN(value(pastSummary(LAST, cb), kpi("m", "manual"))));
});

test("담당자가 적은 전년 실적이 먼저이고, 낮을수록 좋은 지표는 방향을 뒤집는다", () => {
  const { cb, A } = run(NOW), past = pastSummary(LAST, cb), ks = withPastActuals([kpi("a", "score100", "전체", { prevActual: 10 }), kpi("b", "score100", "전체", { direction: "down" }), kpi("c", "manual", "", { actual: 30, prevActual: "30" })], [past], A, cb);
  const [a, b, c] = evaluateKpis(ks, A, cb).results.map(pastChange);
  assert.equal(a.prev, 10); assert.equal(a.better, 1);
  assert.ok(b.diff > 0); assert.equal(b.better, -1);
  assert.equal(c.better, 0);
  assert.equal(pastChange({ pastActuals: [NaN], actualValue: 3 }), null);
});

test("저장값에 5명 미만 자료가 없고, 저장했다 읽어도 같다", () => {
  const { cb } = run(NOW), past = fromPastList([pastSummary(LAST, cb), pastSummary(BEFORE, cb)]);
  assert.ok(past.kpi.list.length > 5 && past.kpi.list.every(x => x.n >= 5 && Object.keys(x).length === 3));
  assert.deepEqual(cleanPast(JSON.parse(JSON.stringify(past))), past);
  assert.equal(pastSummary(data(rowsOf(4, 3, 2)), cb).kpi.list.length, 0);
});

test("보고서·발표에 지난 실적이 들어가고, 지난 조사가 없으면 달라지지 않는다", () => {
  loadDataset(NOW);
  state.kpis = [kpi("K1", "score100", "전체"), kpi("K2", "manual", "", { name: "운영 횟수", actual: 12 })]; state.dirty = true;
  const text = () => reportBlocks().map(b => JSON.stringify(b)).join("\n");
  assert.doesNotMatch(text(), /지난 조사/);
  state.past = fromPastList([pastSummary(LAST, state.codebook, { name: "작년", kpis: state.kpis }), pastSummary(BEFORE, state.codebook, { name: "재작년", kpis: state.kpis })]); state.dirty = true;
  const t = text(), table = reportBlocks().find(b => b.caption === "지난 조사 대비 성과지표 실적");
  assert.deepEqual(table.rows[0].map(c => c.text ?? c), ["성과지표", "재작년", "작년", "이번 조사", "차이", "이번 목표"]);
  assert.equal(table.rows.length, 2, "지난 값이 없는 직접 입력 지표는 표에서 뺀다");
  for (const re of [/나아진 지표\(1개\): ‘지표 K1’\(\+/, /□ 지난 조사 대비: /, /\(지난 조사 대비\) 검정한 문항/, /같은 조건으로 계산할 수 없는 지표/]) assert.match(t, re);
  assert.doesNotMatch(t, /NaN|undefined/);
  assert.match(deckSlides().find(s => s.id === "kpi").notes.join(), /지난 조사 .*점\(\+/);
  assert.equal(state.kpis[0].prevActual, null, "입력한 지표는 바꾸지 않는다");
  // 올해가 더 나쁜 경우: 개선 방안과 발표의 '개선할 점'에 나온다
  state.past = pastSummary(data(rowsOf(60, 5, 1), H), state.codebook, { name: "작년" }); state.dirty = true;
  assert.match(text(), /지난 조사보다 유의하게 낮아\(−/);
  assert.ok(compute().evaluation.results[0].pastActuals[0] > compute().evaluation.results[0].actualValue);
  assert.match(JSON.stringify(deckSlides().find(s => s.id === "wrap").columns[1]), /지난 조사보다 −/);
  state.kpis = [];
});
