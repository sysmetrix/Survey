// 자동 슬라이드 → 자유배치 요소 변환 — css/present.css 의 그리드 비율을 손으로 옮겨 적은 값이라,
// 대표 슬라이드 하나는 좌표를 못박아 두어 CSS 쪽이 바뀌면 이 테스트가 먼저 깨지게 함(계획 문서 참고)
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { parseFile } from "../../js/io/parse.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { readBusinessFromDataset } from "../../js/evaluation/business-sheet.js";
import { evaluateKpis } from "../../js/evaluation/kpi.js";
import { buildDeck } from "../../js/present/deck.js";
import { elementsFromAutoSlide } from "../../js/present/edit/detach.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");

async function deckFor(file) {
  const ds = parseFile(new Uint8Array(await readFile(`samples/${file}`)), file, { XLSX, Papa });
  const codebook = buildCodebook(ds);
  const analysis = analyzeSurvey(buildSurvey(ds, codebook));
  const { logicModel, kpis } = readBusinessFromDataset(ds, codebook);
  const evaluation = kpis?.length ? evaluateKpis(kpis, analysis, codebook) : null;
  return buildDeck({ analysis, evaluation, logicModel, codebook, settings: { orgName: "소속 기관", date: "2026. 9. 14." } });
}

test("elementsFromAutoSlide: 모든 슬라이드 타입이 화면 안 요소로 변환됨", async () => {
  const deck = await deckFor("2026_진로탐색_사전사후.xlsx");
  const types = new Set();
  for (const s of deck) {
    types.add(s.type);
    const els = elementsFromAutoSlide(s);
    assert.ok(els.length > 0, `${s.id}(${s.type}): 요소 없음`);
    assert.equal(new Set(els.map(e => e.id)).size, els.length, `${s.id}: 요소 id 중복`);
    for (const el of els) {
      assert.ok(el.x >= 0 && el.x <= 100, `${s.id} ${el.id} x=${el.x}`);
      assert.ok(el.y >= 0 && el.y <= 100, `${s.id} ${el.id} y=${el.y}`);
      assert.ok(el.w > 0 && el.x + el.w <= 100.01, `${s.id} ${el.id} x+w=${el.x + el.w}`);
      assert.ok(el.h > 0 && el.y + el.h <= 100.01, `${s.id} ${el.id} y+h=${el.y + el.h}`);
      assert.ok(["text", "richtext", "chart", "image", "shape"].includes(el.kind));
      if (el.kind === "text") assert.equal(typeof el.markup, "string");
      if (el.kind === "chart") assert.ok(el.chart && el.chart.kind);
    }
  }
  // 사전·사후 데이터라 hero·stats·voice·columns 등 여러 타입이 실제로 나와야 이 테스트가 의미 있음
  assert.ok(types.has("hero"), "hero 타입 슬라이드 있어야 함");
  assert.ok(types.has("stats"), "stats 타입 슬라이드 있어야 함");
});

test("elementsFromAutoSlide: hero 타입의 33/67 분할 좌표 고정값(css/present.css .s-hero-body 와 짝)", async () => {
  const deck = await deckFor("2026_진로탐색_사전사후.xlsx");
  const hero = deck.find(s => s.type === "hero");
  assert.ok(hero, "hero 슬라이드가 있어야 함");
  const els = elementsFromAutoSlide(hero);
  const PAD_X = 5.2, FULL_W = 100 - PAD_X * 2;
  const rightX = PAD_X + FULL_W * 0.33 + 2.6; // .s-body gap 2.6cqw
  const chartEl = els.find(e => e.kind === "chart");
  assert.ok(chartEl, "hero 에 차트 요소가 있어야 함");
  assert.equal(Math.round(chartEl.x * 100) / 100, Math.round(rightX * 100) / 100, "차트는 33% 지점 오른쪽에서 시작");
  const valueEl = els.find(e => e.kind === "text" && String(e.markup).includes(String(hero.hero.value)));
  assert.ok(valueEl, "핵심 수치 텍스트 요소가 있어야 함");
  assert.equal(valueEl.x, PAD_X, "핵심 수치는 왼쪽 여백에서 시작");
});

const long = "아주 긴 제목이 들어와도 아래 부제와 겹치지 않아야 하고 단어 중간에서 끊기지 않아야 합니다 ".repeat(3).trim();
const overlap = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const texts = els => els.filter(e => e.kind === "text" || e.kind === "richtext" || e.kind === "chart");

test("elementsFromAutoSlide: 글·차트 상자끼리 겹치지 않음(샘플 전체와 긴 제목)", async () => {
  const deck = [...await deckFor("2026_진로탐색_사전사후.xlsx"), ...await deckFor("2026_청소년센터_만족도_구글폼.csv")];
  for (const s of deck) for (const text of [{}, { title: long }]) {
    const els = texts(elementsFromAutoSlide(s, { text, org: "소속 기관", index: 1, total: 12 }));
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) assert.ok(!overlap(els[i], els[j]), `${s.id}: '${els[i].markup ?? els[i].kind}' 와 '${els[j].markup ?? els[j].kind}' 겹침`);
    for (const el of els) assert.ok(el.y >= 0 && el.y + el.h <= 100.01, `${s.id}: 화면 밖`);
  }
});

test("elementsFromAutoSlide: 직접 고친 문구와 출처·쪽 번호가 들어가고, 인용문 연락처는 가려짐", () => {
  const s = { id: "v", type: "voice", section: "참여자 목소리", title: "자동 제목", source: "출처 문구", quotes: { positive: ["010-1234-5678 로 연락 주세요"], improve: [] } };
  const all = els => els.map(e => e.markup || "").join("\n");
  const out = all(elementsFromAutoSlide(s, { text: { title: "고친 제목" }, org: "소속 기관", index: 2, total: 9 }));
  assert.ok(out.includes("고친 제목") && !out.includes("자동 제목"));
  assert.ok(out.includes("출처 문구") && out.includes("소속 기관 · 3 / 9"));
  assert.ok(!out.includes("1234-5678"));
  assert.ok(!all(elementsFromAutoSlide(s)).includes(" / "), "편집용으로 바꿀 때는 쪽 번호를 굳히지 않음");
});
