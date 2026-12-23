// 통계 재사용: 통계와 무관한 변경은 다시 계산하지 않고, 결과는 처음부터 계산한 것과 같아야 한다
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseFile } from "../../js/io/parse.js";
import { state, loadDataset, compute, invalidate } from "../../js/ui/store.js";
import { ols } from "../../js/stats/regression.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");
const open = async file => loadDataset(parseFile(new Uint8Array(await readFile(`samples/${file}`)), file, { XLSX, Papa }));

test("기관명·성과지표를 바꾸면 통계는 그대로 쓰고 보고서만 다시 만든다", async () => {
  await open("2026_진로탐색_사전사후.xlsx");
  const first = compute(), snapshot = JSON.stringify(first.analysis);
  state.settings.orgName = "바뀐 기관"; state.kpis = state.kpis.slice(0, 2); invalidate();
  const second = compute();
  assert.notEqual(second, first);
  assert.equal(second.analysis, first.analysis);
  assert.equal(second.evaluation.results.length, 2);
  assert.equal(JSON.stringify(second.analysis), snapshot, "보고서 생성이 통계 결과를 바꾸지 않음");
  const cold = await open("2026_진로탐색_사전사후.xlsx").then(() => compute());
  assert.notEqual(cold.analysis, first.analysis);
  assert.equal(JSON.stringify(cold.analysis), snapshot);
});

test("문항 설정을 제자리에서 고치거나 환산 기준·불성실 제외를 바꾸면 다시 계산한다", async () => {
  await open("2026_청소년센터_만족도_구글폼.csv");
  let last = compute().analysis;
  const changed = why => { invalidate(); const now = compute().analysis; assert.notEqual(now, last, why); last = now; };
  state.codebook.columns.find(c => c.role === "likert").reverse = true; changed("역채점");
  state.settings.scoreBasis = "rounded"; changed("환산 기준");
  state.excludeStraight = true; changed("불성실 제외");
  state.settings.scoreBasis = "exact"; state.excludeStraight = false;
});

test("VIF 는 보조 회귀(1 ÷ (1 - R²))로 구한 값과 같다", () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const base = Array.from({ length: 120 }, rnd);
  const xs = [0.2, 0.6, 0.95, 0].map((w, i) => ({ name: `x${i}`, values: base.map(b => w * b + (1 - w) * rnd()) }));
  const y = base.map(b => b + rnd());
  const full = ols(y, xs);
  xs.forEach((x, i) => {
    const aux = ols(x.values, xs.filter((_, j) => j !== i));
    assert.ok(Math.abs(full.coef[i + 1].vif - 1 / (1 - aux.r2)) < 1e-8);
  });
});
