// 보고서·발표 문장: 동점·검정 불가·판정 불가를 사실대로 적고, 고친 문구가 엉뚱한 자리에 붙지 않는다
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseFile } from "../../js/io/parse.js";
import { topNames, f1 } from "../../js/narrative/vocab.js";
import { quoteTwins } from "../../js/report/model.js";
import { fieldText, statField, staleFields } from "../../js/present/edit/keys.js";
import { state, loadDataset, deckSlides, effectiveDeckOrder } from "../../js/ui/store.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { buildReport } from "../../js/report/build-report.js";
import { emptyLogicModel } from "../../js/evaluation/logic-model.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");

function make(headers, rows) {
  const ds = { fileName: "t.xlsx", sheets: [{ name: "응답", headers, rows }] };
  const codebook = buildCodebook(ds), survey = buildSurvey(ds, codebook), analysis = analyzeSurvey(survey, {});
  const blocks = buildReport({ analysis, evaluation: null, lint: [], logicModel: emptyLogicModel(), codebook, settings: {}, survey });
  const item = key => blocks.flatMap(b => b.items || []).find(i => i.key === key)?.text;
  return { analysis, item };
}

test("같은 값이 여럿이면 하나만 골라 적지 않는다", () => {
  const x = [{ n: "가", v: 3 }, { n: "나", v: 3 }, { n: "다", v: 1 }];
  assert.equal(topNames(x, i => f1(i.v), i => i.n), "가 등 2개 문항");
  assert.equal(topNames([x[2], x[0]], i => f1(i.v), i => i.n), "다");
});

test("모든 문항 점수가 같으면 최고·최저를 나누지 않는다", () => {
  const rows = Array.from({ length: 30 }, (_, i) => { const v = 2 + i % 4; return [v, v, v]; });
  const { item } = make(["내용이 좋았다", "강사가 친절했다", "시설이 편리했다"], rows);
  assert.match(item("sat.hilo"), /모두 .*점으로 같음/);
  assert.doesNotMatch(item("sat.hilo"), /가장/);
});

test("응답이 모두 같아 검정하지 못한 집단 비교를 '차이 없음'이라고 쓰지 않는다", () => {
  const rows = Array.from({ length: 40 }, (_, i) => [i % 2 ? "남" : "여", 4, 1 + (i >> 1) % 5]);
  const { item, analysis } = make(["성별", "만족도_내용", "만족도_강사"], rows);
  assert.match(item(`cross.${analysis.cross[0].key}.nosig`), /검정할 수 있는 문항 1개에서 .*검정 불가 1개/);
  const flat = make(["성별", "내용", "강사"], rows.map(r => [r[0], 4, 4]));
  assert.match(flat.item("numeric.cross.s0c0"), /검정할 수 없음/);
});

test("같은 응답 원문은 다른 자리에서도 찾는다", () => {
  const blocks = [{ type: "bullets", items: [
    { key: "text.a.qi0", text: "“홍길동 선생님”" }, { key: "imp.text.a.time.q", text: "“홍길동 선생님”" },
    { key: "text.a.qi1", text: "“시간”" }, { key: "sum.items", text: "“홍길동 선생님”" }] }];
  assert.deepEqual(quoteTwins(blocks, "text.a.qi0"), ["imp.text.a.time.q"]);
  assert.deepEqual(quoteTwins(blocks, "text.a.qi1"), []);
  assert.deepEqual(quoteTwins(blocks, "sum.items"), []);
});

test("예전에 순번으로 저장한 카드 문구는 같은 카드일 때만 쓴다", () => {
  const [field, legacy] = statField({ id: "nps" }, 1, "label");
  assert.equal(field, "stats.nps.label");
  const entry = { text: { [legacy]: "추천 의향" }, textBase: { [legacy]: "순추천지수" } };
  assert.equal(fieldText(entry, field, "순추천지수", legacy), "추천 의향");
  assert.equal(fieldText(entry, field, "전반 만족도", legacy), "전반 만족도");
  assert.equal(fieldText({ text: { [field]: "" } }, field, "자동", legacy), "", "지운 문구는 지운 대로");
});

test("근거가 바뀐 슬라이드 문구만 알린다", () => {
  const s = { type: "stats", title: "만족도 80점", stats: [] };
  const e = base => ({ text: { title: "만족도가 높음" }, textBase: { title: base } });
  assert.deepEqual(staleFields(s, e("만족도 80점")), []);
  assert.deepEqual(staleFields(s, e("만족도 70점")), [{ field: "title", text: "만족도가 높음", auto: "만족도 80점" }]);
});

test("순서를 정한 뒤 새로 생긴 자동 슬라이드는 원래 앞 슬라이드 뒤에 들어간다", async () => {
  const f = "2026_진로탐색_사전사후.xlsx";
  loadDataset(parseFile(new Uint8Array(await readFile(`samples/${f}`)), f, { XLSX, Papa }));
  const auto = deckSlides().map(s => s.id);
  const [prev, fresh] = [auto[2], auto[3]];
  state.deckOrder = [...auto.filter(id => id !== fresh)].reverse();
  const order = effectiveDeckOrder();
  assert.equal(order.indexOf(fresh), order.indexOf(prev) + 1);
  assert.equal(order.length, auto.length);
  state.deckOrder = [];
});

test("관련이 통계적으로 확인되지 않은 문항은 집중 개선으로 단정하지 않는다", async () => {
  // 전반 만족도와 무관하게 만든 응답
  const rows = Array.from({ length: 40 }, (_, i) => [1 + (i * 7) % 5, 1 + (i * 3) % 4, 2 + (i * 11) % 3, 1 + (i * 13) % 5, 1 + Math.floor(i / 8)]);
  const { analysis } = make(["내용이 만족스러웠다", "강사가 만족스러웠다", "시설이 만족스러웠다", "시간이 만족스러웠다", "전반적으로 만족한다"], rows);
  assert.ok(analysis.ipa?.points.length, "중요도-만족도 분석이 있음");
  for (const p of analysis.ipa.points) if (["집중 개선", "유지·강화"].includes(p.quadrant)) assert.ok(p.importance > 0 && p.p < 0.05, p.label);
  assert.ok(analysis.ipa.points.some(p => p.quadrant === "판단 보류"));
});
