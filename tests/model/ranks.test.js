import test from "node:test";
import assert from "node:assert/strict";
import { rankTag } from "../../js/model/ranks.js";
import { foldOptionColumns } from "../../js/io/fold-options.js";
import { matrixToSheet } from "../../js/io/parse.js";
import { buildCodebook, choiceSuggestions } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { choiceItems } from "../../js/analysis/items.js";
import { rankText } from "../../js/narrative/ranks.js";
import { loadDataset, compute, reportBlocks, deckSlides } from "../../js/ui/store.js";

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)), OPT = ["진로 체험", "또래 교류", "상담 지원", "창작 활동"];
const data = (headers, rows) => ({ fileName: "순위.xlsx", source: "file", sheets: [matrixToSheet("응답", [headers, ...rows])] });
const run = d => { const cb = buildCodebook(d); return { cb, A: analyzeSurvey(buildSurvey(d, cb)) }; };
/** i번째 응답자의 순위(1순위부터) */
const order = i => { const a = [...OPT], s = [0, 0, 1, 0, 2, 1, 3][i % 7]; const [x] = a.splice(s, 1); if (i % 3 === 0) a.reverse(); return [x, ...a]; };

test("제목에서 몇 순위인지와 질문을 나눠 읽는다", () => {
  for (const [h, no, stem] of [["강화할 부분은? (1순위)", 1, "강화할 부분은?"], ["[2순위] 중요한 요인", 2, "중요한 요인"], ["문3. 강화할 부분 1순위", 1, "문3. 강화할 부분"], ["강화할 부분_3순위", 3, "강화할 부분"], ["1순위", 1, ""], ["2순위 (2)", 2, "(2)"], ["1순위로 원하는 활동", 1, "원하는 활동"]]) assert.deepEqual(rankTag(h), { no, stem }, h);
  for (const h of ["우선순위", "1~3순위를 고르세요", "1순위와 2순위", "만족도", "1, 2순위"]) assert.equal(rankTag(h), null, h);
});

test("순위마다 나뉜 열은 이름 형식이 달라도 한 문항으로 모은다", () => {
  const forms = [["강화할 부분 (1순위)", "강화할 부분 (2순위)"], ["[1순위] 강화할 부분", "[2순위] 강화할 부분"], ["강화할 부분 [1순위]", "강화할 부분 [2순위]"], ["문3-1. 강화할 부분 1순위", "문3-2. 강화할 부분 2순위"], ["강화할 부분 1순위", "2순위"]];
  for (const hs of forms) {
    const { cb, A } = run(data(["만족한다", ...hs], rep(40, i => [3 + i % 3, ...order(i).slice(0, 2)])));
    assert.deepEqual(cb.columns.map(c => c.role), ["likert", "single", "single"], hs[0]);
    assert.equal(A.ranks.length, 1, hs[0]); assert.equal(A.ranks[0].label, "강화할 부분", hs[0]);
    assert.equal(cb.columns[2].label, "강화할 부분 (2순위)"); assert.equal(choiceItems(A, cb).length, 1);
  }
  const two = run(data(["만족한다", "가 1순위", "2순위", "나 1순위", "2순위"], rep(40, i => [3 + i % 3, ...order(i).slice(0, 2), ...order(i + 1).slice(0, 2)]))).A.ranks;
  assert.deepEqual(two.map(m => m.keys), [["s0c1", "s0c2"], ["s0c3", "s0c4"]]);
});

test("보기 번호로 적힌 순위는 점수로 읽지 않는다", () => {
  const { cb, A } = run(data(["만족도", "강화할 부분 1순위", "강화할 부분 2순위"], rep(60, i => [3 + i % 3, ...order(i).slice(0, 2).map(x => OPT.indexOf(x) + 1)])));
  assert.deepEqual(cb.columns.map(c => c.role), ["likert", "single", "single"]); assert.equal(A.items.length, 1); assert.ok(cb.columns[1].detected.codesOnly);
  // 두 프로그램의 점수처럼 같은 값이 자주 겹치거나 점수를 물은 문항은 그대로 척도다
  assert.deepEqual(run(data(["1순위 프로그램이 유익했다", "2순위 프로그램이 유익했다"], rep(60, i => [3 + i % 3, 3 + (i >> 1) % 3]))).cb.columns.map(c => c.role), ["likert", "likert"]);
  assert.deepEqual(run(data(["1순위 프로그램 만족도", "2순위 프로그램 만족도"], rep(60, i => [5 - i % 2, 2 + i % 2]))).cb.columns.map(c => c.role), ["likert", "likert"]);
});

test("글로 자유롭게 적은 순위와 개인정보는 묶지 않는다", () => {
  const { cb } = run(data(["만족한다", "바라는 점 1순위", "바라는 점 2순위"], rep(40, i => [3 + i % 3, `${i}번째로 드리는 저의 첫 의견입니다`, `${i}번째로 드리는 저의 다른 의견입니다`])));
  assert.deepEqual(cb.columns.slice(1).map(c => c.role), ["text", "text"]);
});

test("보기마다 순위를 적은 열을 순위별로 바꾼다", () => {
  const hs = OPT.map(o => `필요한 순서 [${o}]`), row = (i, f) => OPT.map(o => f(order(i).indexOf(o) + 1));
  for (const f of [n => n, n => `${n}순위`, n => (n > 2 ? null : n), n => (n > 2 ? 0 : `${n}위`)]) {
    const s = foldOptionColumns({ name: "응답", headers: hs, rows: rep(30, i => row(i, f)) });
    assert.equal(s.headers[0], "필요한 순서 (1순위)"); assert.equal(s.folded[0].rank, s.headers.length);
    s.rows.forEach((r, i) => assert.deepEqual(r, order(i).slice(0, r.length)));
  }
  // 같은 순위를 두 번 적은 사람은 겹친 순위만 비운다
  const rows = rep(30, i => row(i, n => n)); rows[4] = [1, 1, 2, 3];
  const d = foldOptionColumns({ name: "응답", headers: hs, rows });
  assert.equal(d.folded[0].doubled, 1); assert.deepEqual(d.rows[4], [null, "상담 지원", "창작 활동", null]);
  // 고른 표시와 다른 글이 섞인 열은 읽다가 멈추지 않고 그대로 둔다
  const mixed = { name: "응답", headers: hs, rows: rep(20, i => (i % 5 ? ["O", null, "O", null] : ["O", "조금", null, null])) };
  assert.equal(foldOptionColumns(mixed), mixed);
  // 만족도 표는 그대로
  const grid = { name: "응답", headers: OPT.map(o => `순위와 만족도 [${o}]`), rows: rep(30, i => OPT.map((_, k) => 1 + (i + k * k) % 5)) };
  assert.equal(foldOptionColumns(grid), grid);
});

test("순위별 수와 합계는 원자료를 직접 센 값과 같다", () => {
  const picks = rep(50, i => order(i).slice(0, 3).map((x, k) => (k === 2 && i % 5 === 0 ? null : x))); picks[7] = [null, null, null]; picks[8] = ["상담 지원", "상담 지원", null];
  const { A } = run(data(["만족한다", "요인 (1순위)", "요인 (2순위)", "요인 (3순위)"], picks.map((p, i) => [3 + i % 3, ...p]))), m = A.ranks[0];
  assert.equal(m.answered, 49); assert.equal(m.all, false);
  for (const o of m.options) {
    assert.equal(o.n, picks.filter(p => p.includes(o.option)).length, o.option);
    assert.equal(o.at[0], picks.filter(p => p[0] === o.option).length); assert.equal(o.at[2], picks.filter(p => p[2] === o.option).length);
    assert.equal(o.at.reduce((a, b) => a + b, 0), o.n, "한 사람이 같은 보기를 두 번 골라도 한 번만 센다");
  }
});

test("모든 보기에 순위를 매기면 합계 대신 평균 순위로 견준다", () => {
  const { A } = run(data(["만족한다", ...OPT.map(o => `중요한 순위 [${o}]`)], rep(40, i => [3 + i % 3, ...OPT.map(o => order(i).indexOf(o) + 1)]))), m = A.ranks[0];
  assert.ok(m.all); assert.equal(m.depth, 4);
  const avg = o => rep(40, i => order(i).indexOf(o) + 1).reduce((a, b) => a + b, 0) / 40;
  m.options.forEach(o => assert.ok(Math.abs(o.avg - avg(o.option)) < 1e-9)); assert.deepEqual(m.options.map(o => o.avg), m.options.map(o => o.avg).sort((a, b) => a - b));
  assert.match(rankText(m).sum, /^평균 순위는 ‘진로 체험’이 \d\.\d\d위로 가장 앞섬$/);
});

test("한두 명만 고른 보기는 기타로 묶는다", () => {
  const { A } = run(data(["만족한다", "요인 1순위", "요인 2순위"], rep(40, i => [3 + i % 3, i === 3 ? "기타(삼촌 가게)" : order(i)[0], i === 5 ? "와이파이" : order(i)[1]])));
  const m = A.ranks[0], etc = m.options.at(-1);
  assert.deepEqual([etc.option, etc.n, etc.at], ["기타", 2, [1, 1]]); assert.ok(!JSON.stringify(m).includes("삼촌"));
});

test("보고서·발표에 한 표로 실리고, 점수로 읽어 저장한 문항은 바꾸도록 안내한다", () => {
  loadDataset(data(["만족도", "강화할 부분 1순위", "강화할 부분 2순위"], rep(60, i => [3 + i % 3, ...order(i).slice(0, 2)])));
  const r = compute(), tables = reportBlocks().filter(b => b.type === "table" && /강화할 부분/.test(b.caption));
  assert.equal(r.analysis.ranks.length, 1); assert.equal(tables.length, 1); assert.equal(tables[0].rows[0].length, 4);
  assert.ok(reportBlocks().some(b => b.type === "bullets" && b.items.some(x => /선택|순위형 1개/.test(x.text) && !/선택형/.test(x.text))));
  assert.equal(deckSlides().filter(s => s.id.startsWith("choice-")).length, 1);
  const d = data(["만족도", "강화할 부분 1순위", "강화할 부분 2순위"], rep(60, i => [3 + i % 3, ...order(i).slice(0, 2).map(x => OPT.indexOf(x) + 1)])), cb = buildCodebook(d);
  assert.equal(choiceSuggestions(d, cb).length, 0);
  cb.columns.slice(1).forEach(c => { c.role = c.auto.role = "likert"; c.scale = { min: 1, max: 5 }; });
  assert.deepEqual(choiceSuggestions(d, cb).map(x => [x.key, x.from, x.role]), [["s0c1", "likert", "single"], ["s0c2", "likert", "single"]]);
  cb.columns[1].auto.role = cb.columns[2].auto.role = "single"; assert.equal(choiceSuggestions(d, cb).length, 0, "직접 점수로 정한 문항은 건드리지 않음");
});
