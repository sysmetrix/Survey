// 보고서 화면: 응답자 원문(인용)을 내보내기 전에 한곳에서 확인하고 한 번에 뺄 수 있다
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseFile } from "../../js/io/parse.js";
import { state, loadDataset, reportBlocks } from "../../js/ui/store.js";
import * as report from "../../js/ui/views/report.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");

test("인용문 확인 목록과 모두 빼기", async () => {
  const file = "2026_진로탐색_사전사후.xlsx";
  loadDataset(parseFile(new Uint8Array(await readFile(`samples/${file}`)), file, { XLSX, Papa }));
  const before = report.quoteItems(reportBlocks());
  assert.ok(before.length > 0, "샘플에는 인용문이 있음");
  const html = report.render();
  assert.match(html, /내보내기 전 확인/);
  for (const q of before) assert.ok(html.includes(`data-act="jump-edit" data-key="${q.key}"`), q.key);
  report.actions["hide-quotes"]();
  assert.equal(report.quoteItems(reportBlocks()).length, 0);
  assert.ok(before.every(q => state.hidden.includes(q.key)));
  assert.doesNotMatch(report.render(), /내보내기 전 확인/);
});

test("이탈 점검 문구: 시작 점수가 다르면 주의, 비슷하면 안내, 비교 불가면 표시 안 함", async () => {
  const { attritionHtml } = await import("../../js/ui/views/setup.js");
  const base = { nMatched: 30, nPreOnly: 10, meanMatched: 3.5, meanPreOnly: 3.4, diff: 0.1, p: 0.7, effect: 0.1 };
  assert.equal(attritionHtml(null), "");
  assert.match(attritionHtml(base), /차이가 크지 않습니다/);
  assert.match(attritionHtml({ ...base, meanPreOnly: 2.5, diff: 1, p: 0.001, effect: 1.2 }), /주의하세요/);
});
