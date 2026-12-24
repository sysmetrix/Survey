// 주관식 분류를 담당자가 고친 내용의 저장·반영, 자동 분류 규칙
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { classify, textAnalysis, themesOf, DEFAULT_THEMES } from "../../js/analysis/text.js";
import { responseId, cleanReview, cleanThemes, splitKeys, editReview, followQuotes } from "../../js/analysis/text-review.js";
import { parseFile } from "../../js/io/parse.js";
import { projectToJson, parseProject, prepareCarryOver } from "../../js/io/project.js";
import { captureEditable, diffEditable } from "../../js/history/snapshot.js";
import { state, compute, loadDataset, applyProject, reportBlocks, deckSlides, updateTextReview, invalidate } from "../../js/ui/store.js";
const require = createRequire(import.meta.url);
const XLSX = require("../../vendor/xlsx-0.20.3.full.min.js"), Papa = require("../../vendor/papaparse-5.4.1.min.js");

test("자동 분류: 만족·불만·바람과 뒤집는 표현", () => {
  const cases = {
    positive: ["간식이 맛있었어요", "진로 고민이 많이 풀렸어요", "다음에도 꼭 참여할게요!", "또 오고 싶어요", "어려웠지만 재미있었어요", "늦게까지 열어 줘서 좋았어요", "하나도 안 지루했어요", "덥지 않아서 좋았어요"],
    negative: ["설명이 너무 빨라요", "맛없었어요", "이해가 안 됐어요", "배운 게 없어요", "참여하고 싶지 않아요", "좋았지만 시간이 부족했어요", "소리가 잘 안 들렸어요"],
    suggestion: ["와이파이가 되면 좋을 것 같아요", "다음에는 요리도 해 보고 싶어요", "횟수를 늘렸으면 합니다", "휴식 시간 필요"],
    none: ["딱히 없어요", "해당 없음", "불편한 점이 없었어요"], neutral: ["잘 모르겠어요", "토요일에 참여했습니다"],
  };
  for (const [want, list] of Object.entries(cases)) for (const t of list) assert.equal(classify(t), want, t);
  assert.deepEqual(themesOf("다양한 유형"), ["content"]); assert.deepEqual(themesOf("시야를 넓혔어요"), []); assert.deepEqual(themesOf("형이 챙겨 줬어요"), ["peer"]);
});

test("고친 유형·주제·대표 의견은 같은 글 모두에 적용되고, 이상한 값은 버린다", () => {
  const vals = ["버스가 자주 오면 편할 듯해요", "버스가 자주 오면 편할 듯해요", "정말 재미있고 유익했어요", "선생님이 친절하게 알려 주셨어요"];
  const id = responseId(vals[0]), review = { [id]: { type: "suggestion", themes: ["u1", "zz9"], quote: 1 }, [responseId(vals[2])]: { quote: -1 } };
  const r = textAnalysis(vals, { review, themes: [...DEFAULT_THEMES, { id: "u1", name: "셔틀", keys: ["버스"] }] });
  assert.equal(r.types.suggestion, 2); assert.equal(r.nReviewed, 2);
  assert.deepEqual(r.themes.find(t => t.id === "u1"), { id: "u1", name: "셔틀", n: 2, pct: 50, positive: 0, negative: 2 });
  assert.deepEqual(r.quotes.improve, [vals[0]]); assert.deepEqual(r.quotes.positive, [vals[3]]);
  assert.deepEqual(r.themeQuotes.u1, [vals[0]]);
  assert.deepEqual(cleanReview({ [id]: { type: "x", themes: "a", quote: 5 }, bad: { type: "none" } }), {});
  assert.deepEqual(cleanThemes([{ id: "u1", name: " 셔틀 ", keys: ["버스", "차"] }, { id: "content", name: "가", keys: ["나다"] }, { id: "u2", name: "", keys: ["나다"] }]), [{ id: "u1", name: "셔틀", keys: ["버스"] }]);
  assert.deepEqual(splitKeys("버스, 셔틀,차 , 버스"), ["버스", "셔틀"]);
  assert.deepEqual(editReview({ a: { [id]: { type: "none" } } }, "a", id, { type: null }), {});
});

test("인용문 순서가 바뀌면 숨김·고친 문장이 같은 글을 따라가고, 새 글이 저절로 들어오지 않는다", () => {
  const blocks = (...texts) => [{ type: "bullets", items: texts.map((text, i) => ({ key: `text.s0c1.qp${i}`, text })) }];
  const m = followQuotes(blocks("가", "나", "다"), blocks("나", "다", "라"), { hidden: ["text.s0c1.qp1", "x"], overrides: { "text.s0c1.qp2": "다고침" }, overrideBase: { "text.s0c1.qp2": "다" } });
  assert.deepEqual(m.hidden, ["x", "text.s0c1.qp0", "text.s0c1.qp2"]); assert.deepEqual(m.overrides, { "text.s0c1.qp1": "다고침" }); assert.deepEqual(m.dropped, []);
  assert.deepEqual(followQuotes(blocks("가", "나"), blocks("가"), { hidden: ["text.s0c1.qp1"] }).dropped, ["나"]);
  assert.deepEqual(followQuotes(blocks("가"), blocks("라", "가"), {}).hidden, []);
  assert.deepEqual(followQuotes(blocks("가", "나"), blocks("라", "가"), { hidden: ["text.s0c1.qp1"] }, new Set(["라"])).hidden, []);
});

const load = async () => { const f = "2026_진로탐색_사전사후.xlsx"; loadDataset(parseFile(new Uint8Array(await readFile(`samples/${f}`)), f, { XLSX, Papa })); return compute(); };
const quoteKeys = () => reportBlocks().filter(b => b.type === "bullets").flatMap(b => b.items).filter(i => /\.q[pi]?\d*$/.test(i.key || ""));

test("앱: 고친 분류가 보고서·발표에 반영되고 점수 통계는 다시 계산하지 않는다", async () => {
  const before = await load(), tx = before.analysis.text[0], x = tx.responses.find(r => r.type === "positive");
  const n = tx.responses.filter(r => r.id === x.id).length, pos = tx.types.positive;
  updateTextReview(cb => { cb.textReview = editReview(cb.textReview, tx.key, x.id, { type: "negative" }); });
  const after = compute(), t2 = after.analysis.text[0];
  assert.equal(t2.types.positive, pos - n); assert.equal(t2.nReviewed, n);
  assert.equal(after.analysis.items, before.analysis.items); assert.equal(after.survey, before.survey);
  assert.ok(JSON.stringify(reportBlocks()).includes(`담당자가 원문을 보고 ${n}건의 분류를 고쳤음`));
  assert.match(deckSlides().find(s => s.id === "voice").subtitle, /담당자 수정/);
  assert.ok(diffEditable({ codebook: { ...state.codebook, textReview: undefined } }, captureEditable(state)).some(g => g.items.some(i => i.includes("주관식 분류"))));
});

test("앱: 뺀 인용문은 분류를 고쳐도 되살아나지 않는다", async () => {
  const r = await load(), all = quoteKeys(), first = all.find(i => /\.qp0$/.test(i.key));
  state.hidden = [first.key]; invalidate();
  const tx = r.analysis.text[0], other = tx.responses.find(x => x.type === "positive" && `“${x.text}”` !== first.text && all.some(i => i.text === `“${x.text}”`));
  const shown = quoteKeys().map(i => i.text);
  updateTextReview(cb => { cb.textReview = editReview(cb.textReview, tx.key, other.id, { type: "none" }); });
  const now = quoteKeys().map(i => i.text);
  assert.ok(!now.includes(first.text)); assert.ok(now.every(t => shown.includes(t)), "확인하지 않은 새 인용문이 들어오지 않음");
  const hid = tx.responses.find(x => `“${x.text}”` === first.text);
  updateTextReview(cb => { cb.textReview = editReview(cb.textReview, tx.key, hid.id, { type: "neutral" }); });
  updateTextReview(cb => { cb.textReview = editReview(cb.textReview, tx.key, hid.id, { type: null }); });
  assert.ok(!quoteKeys().some(i => i.text === first.text), "유형을 바꿨다 되돌려도 뺀 글은 나오지 않음");
  state.hidden = [...state.hidden, ...quoteKeys().map(i => i.key)]; invalidate();
  assert.ok(!JSON.stringify(reportBlocks()).includes("대표 의견(긍정)"), "인용문을 모두 빼면 제목도 남기지 않음");
});

test("앱: 프로젝트 파일로 다시 열면 남고, 새 자료로 이어받으면 추가한 주제만 남는다", async () => {
  await load();
  const tx = compute().analysis.text[0];
  updateTextReview(cb => { cb.textThemes = [{ id: "u1", name: "친구 사귀기", keys: ["친구들과"] }]; cb.textReview = editReview(cb.textReview, tx.key, tx.responses[0].id, { type: "neutral" }); });
  const json = projectToJson(state, { includeData: true });
  assert.ok(!JSON.stringify(JSON.parse(json).codebook).includes(tx.responses[0].text), "설정에는 응답 원문을 담지 않음");
  const want = compute().analysis.text[0].types;
  applyProject(parseProject(json));
  assert.deepEqual(compute().analysis.text[0].types, want); assert.ok(compute().analysis.text[0].themes.some(t => t.name === "친구 사귀기"));
  const carried = prepareCarryOver(JSON.parse(json));
  assert.equal(carried.codebook.textReview, undefined); assert.equal(carried.codebook.textThemes.length, 1);
});
