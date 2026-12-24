// 보기 선택 비율 지표: 선택형·복수응답에서 정한 보기를 고른 사람의 비율
import test from "node:test";
import assert from "node:assert/strict";
import { kpiActual, evaluateKpis, metricFromText, cleanOptions, pickOptions, targetText } from "../../js/evaluation/kpi.js";
import { lintEvaluation } from "../../js/evaluation/linkage.js";
import { parseKpiSheet } from "../../js/evaluation/business-sheet.js";
import { withPastActuals, kpiValuesStale } from "../../js/evaluation/past-kpi.js";
import { pastSummary, fromPastList, cleanPast } from "../../js/analysis/past-compare.js";
import { parseProject } from "../../js/io/project.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { state, loadDataset, compute, reportBlocks } from "../../js/ui/store.js";
import * as business from "../../js/ui/views/business.js";

const H = ["성별", "재참여 의향", "참여한 이유(모두 선택)", "만족한다"];
const WHY = ["진로, 진학", "친구 권유", "봉사시간"];
// 매우 있다 20 · 있다 25 · 없다 13 · 매우 없다 2 · 무응답 4
const again = i => (i < 20 ? "매우 있다" : i < 45 ? "있다" : i < 58 ? "없다" : i < 60 ? "매우 없다" : null);
const rows = (f = again) => Array.from({ length: 64 }, (_, i) => [i % 2 ? "남" : "여", f(i), i < 60 ? WHY.filter((_, k) => (i % 7 + 1) >> k & 1).join(", ") : null, 3 + i % 3]);
const data = (r = rows(), h = H) => ({ fileName: "a.xlsx", source: "file", sheets: [{ name: "응답", headers: h, rows: r }] });
const run = ds => { const cb = buildCodebook(ds); cb.columns[1].role = "single"; cb.columns[2].role = "multi"; return { cb, A: analyzeSurvey(buildSurvey(ds, cb)) }; };
const kpi = (options, targetRef = "@item:s0c1", more = {}) => ({ id: "K1", name: "재참여", stage: "단기성과", metric: "optionRate", targetRef, options, target: 80, direction: "up", ...more });

test("고른 보기에 답한 사람을 문항 응답자로 나눈다", () => {
  const { cb, A } = run(data()), v = (o, ref) => kpiActual(kpi(o, ref), A, cb);
  assert.equal(v(["매우 있다", "있다"]).value, 75); assert.equal(v(["매우 있다", "있다"]).n, 60);
  assert.ok(Math.abs(v(["매우 없다"]).value - 2 / 60 * 100) < 1e-9, "보고서에서 ‘기타’로 묶이는 적은 보기도 그대로 셈");
  assert.equal(v(["매우있다,있다"], "재참여 의향").value, 75, "문항 이름과 쉼표로 적은 보기");
  // 복수응답: 두 보기를 함께 고른 사람은 한 번만
  const both = rows().filter(r => r[2] && /진로|친구/.test(r[2])).length;
  assert.equal(v(["진로, 진학", "친구 권유"], "@item:s0c2").value, both / 60 * 100);
  assert.match(v(["있다", "잘 모름"]).facts, /‘잘 모름’ 응답 없음/);
});

test("정하지 않았거나 맞지 않으면 계산하지 않고 이유를 알린다", () => {
  const { cb, A } = run(data()), err = (o, ref) => kpiActual(kpi(o, ref), A, cb).error;
  assert.match(err([]), /보기를 선택/); assert.match(err(["있다"], ""), /하나를 선택/); assert.match(err(["있다"], "전체"), /하나를 선택/);
  assert.match(err(["있다"], "@item:s0c3"), /보기에서 고르는 문항/); assert.match(err(["그렇다"]), /‘그렇다’/); assert.match(err(["있다"], "없는 문항"), /찾을 수 없음/);
  assert.ok(lintEvaluation({}, [kpi([])], cb).some(x => x.level === "error" && /보기를 선택/.test(x.msg)));
  assert.ok(!lintEvaluation({}, [kpi(["있다"])], cb).some(x => x.level === "error"));
  assert.match(evaluateKpis([kpi(["매우 있다", "있다"], undefined, { target: 78 })], A, cb).results[0].facts, /표본 오차 범위 안/);
});

test("보기 문구 정리", () => {
  assert.deepEqual(cleanOptions(" 있다; 매우 있다\n있다 "), ["있다", "매우 있다"]); assert.deepEqual(cleanOptions({ a: 1 }), []); assert.deepEqual(cleanOptions([{}, null, "가", 3]), ["가", "3"]);
  const raw = [{ option: "진로, 진학", who: [] }, { option: "친구", who: [] }];
  assert.deepEqual(pickOptions(["진로, 진학"], raw).found.map(o => o.option), ["진로, 진학"]); assert.deepEqual(pickOptions(["친구, 없음"], raw).absent, ["친구, 없음"]);
  for (const s of ["보기 선택 비율", "보기비율", "선택 비율"]) assert.equal(metricFromText(s), "optionRate", s);
  assert.equal(metricFromText("긍정응답률"), "top2"); assert.equal(metricFromText("기준값 이상 비율"), "numericAboveRate"); assert.equal(metricFromText("향상자 비율"), "improvedRate");
});

test("엑셀 시트와 프로젝트 파일에서 읽는다", () => {
  const [a, b] = parseKpiSheet({ headers: ["지표명", "측정방법", "대상문항", "목표값", "보기"], rows: [["재참여", "보기 선택 비율", "재참여 의향", 70, "매우 있다; 있다"], ["만족", "100점 환산", "전체", 80, null]] }, null);
  assert.equal(a.metric, "optionRate"); assert.deepEqual(a.options, ["매우 있다", "있다"]); assert.equal("options" in b, false);
  const { cb, A } = run(data()); assert.equal(kpiActual(a, A, cb).value, 75);
  const p = parseProject(JSON.stringify({ app: "survey-v5", schema: 2, kpis: [{ ...a, options: ["있다", { x: 1 }, "  "] }] }));
  assert.deepEqual(p.kpis[0].options, ["있다"]);
});

test("지난 조사와는 고른 보기가 모두 있을 때만 견준다", () => {
  const { cb, A } = run(data()), past = pastSummary(data(rows(i => again((i * 3) % 64))), cb), val = (k, p = past) => withPastActuals([k], [p], A, cb)[0].pastActuals[0];
  const old = rows(i => again((i * 3) % 64)).map(r => r[1]).filter(Boolean);
  assert.ok(Math.abs(val(kpi(["있다", "매우 있다"])) - old.filter(x => /있다/.test(x)).length / old.length * 100) < 1e-9);
  assert.ok(Number.isFinite(val(kpi(["친구 권유"], "@item:s0c2"))));
  const reworded = pastSummary(data(rows(i => again(i)?.replace(/^있다/, "그렇다") ?? null)), cb, { kpis: [kpi(["있다", "매우 있다"])] });
  assert.ok(Number.isNaN(val(kpi(["있다", "매우 있다"]), reworded)), "보기 문구가 바뀐 조사");
  const saved = cleanPast(JSON.parse(JSON.stringify(fromPastList([past])))); assert.deepEqual(saved.kpi, past.kpi);
  const before = { kpi: { basis: past.kpi.basis, list: [] } };
  assert.equal(kpiValuesStale(before, past.kpi.basis, [kpi(["있다"])]), true); assert.equal(kpiValuesStale(before, past.kpi.basis, []), false);
});

test("화면에서 추천 지표를 더하고 보기를 바꾸면 보고서에 문항과 보기가 적힌다", () => {
  loadDataset(data()); state.codebook.columns[1].role = "single"; state.dirty = true; state.logicModel.goals = [];
  state.kpis = []; business.actions["kpi-quick"]({ dataset: { id: "option" } });
  assert.deepEqual([...state.kpis[0].options].sort(), ["매우 있다", "있다"]); assert.equal(compute().evaluation.results[0].actualValue, 75);
  assert.match(business.render(), /data-change="kpi-option"/);
  const table = () => reportBlocks().find(b => b.caption === "성과지표 달성 현황").rows[1][2].text;
  assert.match(table(), /재참여 의향: .*있다/); assert.ok(!table().includes("@item"));
  business.actions["kpi-option"]({ dataset: { i: "0" }, value: "있다", checked: false }); assert.deepEqual(state.kpis[0].options, ["매우 있다"]);
  business.actions.kpi({ dataset: { i: "0", field: "metric" }, value: "top2" }); assert.equal(state.kpis[0].options, undefined); assert.equal(state.kpis[0].targetRef, "");
  assert.equal(targetText({ metric: "top2", targetRef: "전체" }, state.codebook), "전체");
});

test("보기가 여덟 가지가 넘어도 묶은 지표의 지난 실적이 나온다", () => {
  const O = "가나다라마바사아자차".split("").map(x => `${x} 활동`), many = k => Array.from({ length: 120 }, (_, i) => [i % 2 ? "남" : "여", O[(i * k) % 10], [O[i % 10], O[(i + k) % 10]].join(", "), 3 + i % 3]);
  const h = ["성별", "가장 좋았던 활동", "참여한 활동(모두 선택)", "만족한다"], { cb, A } = run(data(many(3), h)), old = many(7).map(r => r), past = pastSummary(data(old, h), cb);
  const val = k => withPastActuals([k], [past], A, cb)[0].pastActuals[0], rate = f => old.filter(f).length / old.length * 100;
  const three = O.slice(0, 3); assert.ok(Math.abs(val(kpi(three)) - rate(r => three.includes(r[1]))) < 1e-9, "하나만 고르는 문항은 보기별 비율의 합");
  const two = O.slice(0, 2); assert.ok(Math.abs(val(kpi(two, "@item:s0c2")) - rate(r => two.some(o => r[2].split(", ").includes(o)))) < 1e-9, "복수응답은 두 개를 함께 고른 사람을 한 번만");
  assert.ok(Number.isNaN(val(kpi(three, "@item:s0c2"))), "복수응답 세 개 묶음은 더해서 구할 수 없어 비워 둠");
});
