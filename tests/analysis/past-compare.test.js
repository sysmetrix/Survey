// 지난 조사와 비교: 집계값만 저장하고, 제목·척도가 같은 문항만 견주며, 보고서·발표·되돌리기에 이어진다
import test from "node:test";
import assert from "node:assert/strict";
import { pastSummary, comparePast, cleanPast, pastList, fromPastList, pastTrendSeries, linkChoices, linkWithTwins, levelKey, sourceId, similarity } from "../../js/analysis/past-compare.js";
import { buildCodebook, lintCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { welchT } from "../../js/stats/ttest.js";
import { matchPrePost } from "../../js/model/prepost.js";
import { state, loadDataset, compute, reportBlocks, deckSlides, applyEditable } from "../../js/ui/store.js";
import { chartSvg } from "../../js/report/model.js";
import { captureEditable, diffEditable } from "../../js/history/snapshot.js";
import { projectToJson, parseProject, prepareCarryOver } from "../../js/io/project.js";

const H = ["성별", "1. 내용이 만족스러웠다", "2. 강사가 만족스러웠다", "3. 전반적으로 만족한다", "추천 의향(0~10)"];
const rowsOf = (n, base, seed) => Array.from({ length: n }, (_, i) => { const v = k => Math.max(1, Math.min(5, base + ((i * k + seed) % 3) - 1)); return [i % 2 ? "남" : "여", v(2), v(5), v(7), (i * 3 + seed) % 11]; });
const data = (rows, headers = H, name = "올해.xlsx") => ({ fileName: name, sheets: [{ name: "응답", headers, rows }] });
const run = ds => { const cb = buildCodebook(ds); return { cb, A: analyzeSurvey(buildSurvey(ds, cb)) }; };
const NOW = data(rowsOf(40, 4, 1)), LAST = data(rowsOf(36, 3, 2), ["성별", "1. 내용이 만족스러웠다", "Q2. 강사가  만족스러웠다", "3. 전반적으로 만족한다", "추천 의향(0~10)"], "작년.xlsx");

test("원자료로 낸 Welch 결과와 집계값으로 낸 결과가 같다", () => {
  const { cb, A } = run(NOW), past = pastSummary(LAST, cb, { name: "작년" }), r = comparePast(A, past, cb);
  assert.equal(r.rows.length, 3, "번호·띄어쓰기만 다른 문항도 잇는다");
  const row = r.rows.find(x => x.label.includes("내용")), w = welchT(NOW.sheets[0].rows.map(x => x[1]), LAST.sheets[0].rows.map(x => x[1]));
  assert.ok(Math.abs(row.p - w.p) < 1e-12);
  assert.ok(Math.abs(row.ci100[0] - w.ci[0] / 4 * 100) < 1e-9);
  assert.ok(Math.abs(row.diff100 - w.diff / 4 * 100) < 1e-9);
  assert.ok(row.pAdj >= row.p);
  assert.equal(r.rows.find(x => x.overall).pAdj, r.rows.find(x => x.overall).p);
  assert.equal(r.nps.length, 1);
});

test("저장하는 값에 응답 원자료가 없고 5명 미만 문항은 빠진다", () => {
  const past = pastSummary(LAST, run(NOW).cb, { name: "작년" });
  assert.deepEqual(Object.keys(past).sort(), ["excludeStraight", "fileName", "items", "kpi", "n", "name", "nps", "profiles", "sid", "v"]);
  assert.ok(past.items.every(i => !Object.values(i).some(v => typeof v === "object")));
  const few = data(rowsOf(36, 3, 2).map((r, i) => (i > 3 ? [r[0], null, ...r.slice(2)] : r)));
  assert.ok(!pastSummary(few, run(NOW).cb).items.some(i => i.label.includes("내용")));
});

test("척도가 다르거나 제목이 겹치는 문항은 비교하지 않는다", () => {
  const { cb, A } = run(NOW), past = pastSummary(LAST, run(NOW).cb);
  past.items[0].max = 7;
  assert.deepEqual(comparePast(A, past, cb).mismatch.length, 1);
  const seven = data(rowsOf(36, 3, 2).map(r => [r[0], 1 + (r[1] * 3) % 7, ...r.slice(2)]));   // 지금 설정(5점)으로 읽으면 6·7점이 벗어난다
  const p7 = pastSummary(seven, cb);
  assert.ok(comparePast(A, p7, cb).mismatch.some(x => x.includes("내용")));
  const twice = structuredClone(pastSummary(LAST, run(NOW).cb));
  twice.items.push({ ...twice.items[0] });
  assert.ok(!comparePast(A, twice, cb).rows.some(r => r.label.includes("내용")));
});

test("직접 이은 문항은 이번 제목으로 견준다", () => {
  const old = data(LAST.sheets[0].rows, ["성별", "프로그램 구성은 어땠나요", ...H.slice(2)]), { cb, A } = run(NOW), has = p => comparePast(A, p, cb).rows.some(r => r.label.includes("내용"));
  assert.ok(!has(pastSummary(old, cb)));
  assert.ok(has(pastSummary(old, cb, { links: [{ sheet: 0, index: 1, header: H[1] }] })));
  assert.equal(old.sheets[0].headers[1], "프로그램 구성은 어땠나요", "지난 자료 자체는 바꾸지 않음");
});

test("보고서·발표에 들어가고, 저장·되돌리기·이어받기를 거친다", () => {
  loadDataset(NOW);
  const text = () => JSON.stringify(reportBlocks());
  assert.doesNotMatch(text(), /지난 조사와 비교/);
  const before = captureEditable(state);
  assert.ok(!("past" in before));
  state.past = pastSummary(LAST, state.codebook, { name: "작년 조사" }); state.dirty = true;
  assert.match(text(), /지난 조사와 비교/);
  assert.match(text(), /사업의 효과로 단정할 수 없음/);
  assert.ok(deckSlides().some(s => s.id === "past"));
  assert.equal(compute().past.nPast, 36);
  const after = captureEditable(state), saved = parseProject(projectToJson(state));
  assert.deepEqual(cleanPast(saved.past), state.past);
  assert.match(JSON.stringify(diffEditable(before, after)), /지난 조사 비교: ‘작년 조사’/);
  assert.equal(prepareCarryOver(saved).past, undefined, "지난 작업의 비교 대상은 새 작업으로 넘기지 않음");
  applyEditable(before); assert.equal(state.past, null);
  applyEditable(after); assert.equal(state.past.name, "작년 조사");
  loadDataset(LAST); assert.equal(state.past, null, "다른 설문을 열면 비교를 비움");
});

test("형식이 이상한 저장값은 버린다", () => {
  assert.equal(cleanPast({ items: "x" }), null);
  assert.deepEqual(cleanPast({ items: [{ n: 2, mean: 3, min: 1, max: 5 }, null, { n: 9, mean: "3", min: 1, max: 5 }], nps: 3 }).items, []);
});

test("확인 안내: 숨긴 시트·역코딩 제목·앞자리 0", () => {
  const ds = data(rowsOf(30, 4, 1), ["성별", "1. 내용이 지루했다(역코딩)", ...H.slice(2)]);
  ds.sheets[0].hidden = true;
  const codes = lintCodebook(buildCodebook(ds)).map(w => w.code);
  assert.ok(codes.includes("hidden-sheet") && codes.includes("recoded-header"));
  const pp = { fileName: "p.xlsx", sheets: [{ name: "사전", headers: ["ID", "자신감"], rows: [["007", 3], ["012", 4], ["A1", 2]] }, { name: "사후", headers: ["ID", "자신감"], rows: [[7, 4], [12, 5], ["A1", 3]] }] };
  const cb = buildCodebook(pp); cb.design = "prepost-sheets"; cb.pairing.idKeys = [cb.columns.find(c => c.sheet === 0 && c.header === "ID").key, cb.columns.find(c => c.sheet === 1 && c.header === "ID").key];
  const m = matchPrePost(pp, cb);
  assert.equal(m.pairs.length, 1, "자동으로 잇지 않는다");
  assert.equal(m.candidates.filter(c => /앞자리 0/.test(c.reason)).length, 2);
});

const BEFORE = data(rowsOf(30, 2, 0).map(r => [r[0] === "남" ? "남" : "여", ...r.slice(1)]), H, "재작년.xlsx");
test("조사 3개 이상이면 오래된 순서로 추이를 내고, 모든 조사에 있는 문항만 평균한다", () => {
  const { cb, A } = run(NOW), one = pastSummary(LAST, cb, { name: "작년" }), two = pastSummary(BEFORE, cb, { name: "재작년" });
  assert.equal(comparePast(A, one, cb).trend, null);
  const past = fromPastList([one, two]), r = comparePast(A, past, cb);
  assert.deepEqual(r.trend.surveys.map(s => s.name), ["재작년", "작년", "이번 조사"]);
  const o = r.trend.rows.find(x => x.overall), row = r.rows.find(x => x.overall);
  assert.equal(o.values[1], row.past.score100); assert.equal(o.values[2], row.now.score100);
  assert.equal(r.trend.common.k, 2);
  const less = structuredClone(past); less.earlier[0].items = less.earlier[0].items.filter(i => !i.label.includes("강사"));
  const t = comparePast(A, less, cb).trend;
  assert.equal(t.common, null, "공통 문항이 하나뿐이면 평균을 내지 않음");
  assert.ok(Number.isNaN(t.rows.find(x => x.label.includes("강사")).values[0]));
  assert.deepEqual(pastList(past).map(x => x.name), ["작년", "재작년"]);
  assert.equal(fromPastList([one, two, two, two, two]).earlier.length, 3);
  assert.deepEqual(cleanPast(JSON.parse(JSON.stringify(past))), past);
  const svg = chartSvg({ kind: "surveyTrend", data: { labels: r.trend.surveys.map(s => s.name), series: pastTrendSeries(t).concat(pastTrendSeries(r.trend)) } }).svg;
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  assert.match(svg, /aria-label="조사별 점수 추이 그래프/);
});

test("응답자 구성: 어느 조사에서든 5명 미만인 항목은 두 조사 모두 묶고 적은 인원을 저장하지 않는다", () => {
  const grade = (rows, f) => rows.map((r, i) => [f(i), ...r.slice(1)]), G = ["학년", ...H.slice(1)];
  const now = data(grade(rowsOf(40, 4, 1), i => (i < 20 ? "중1" : i < 37 ? "중2" : "중3")), G), last = data(grade(rowsOf(36, 3, 2), i => (i < 10 ? "중1" : i < 20 ? "중2" : i < 34 ? "중3" : "고1")), G);
  const { cb, A } = run(now), past = pastSummary(last, cb);
  assert.doesNotMatch(JSON.stringify(past.profiles), /"n":[1-4][,}]/);
  const r = comparePast(A, past, cb).profiles.rows[0];
  for (const l of r.levels) for (const n of [l.past, l.now]) assert.ok(n === 0 || n >= 5, JSON.stringify(l));
  assert.equal(r.levels.reduce((s, l) => s + l.past, 0), 36);
  assert.equal(r.levels.reduce((s, l) => s + l.now, 0), 40);
  const renamed = data(rowsOf(36, 3, 2).map(x => [x[0] === "남" ? "A반" : "B반", ...x.slice(1)])), g = run(NOW);
  assert.deepEqual(comparePast(g.A, pastSummary(renamed, g.cb), g.cb).profiles.unlike, ["성별"]);
});

test("보고서·발표에 구성 비교와 추이가 들어간다", () => {
  loadDataset(NOW);
  const skew = data(LAST.sheets[0].rows.map((r, i) => [i < 30 ? "남" : "여", ...r.slice(1)]), LAST.sheets[0].headers);
  state.past = fromPastList([pastSummary(skew, state.codebook, { name: "작년" }), pastSummary(BEFORE, state.codebook, { name: "재작년" })]); state.dirty = true;
  const text = JSON.stringify(reportBlocks());
  for (const re of [/성별 구성이 지난 조사와 유의하게 다름/, /지난 조사와 응답자 구성 비교/, /문항별 점수 추이/, /재작년 .*→ 작년 .*→ 이번 조사/, /통계 검정을 하지 않았으며/]) assert.match(text, re);
  assert.ok(deckSlides().some(s => s.id === "past-trend"));
  state.past = { ...state.past, profiles: undefined, earlier: undefined }; state.dirty = true;   // v5.56.0에서 저장한 값
  assert.doesNotMatch(JSON.stringify(reportBlocks()), /응답자 구성 비교|점수 추이/);
});

const RENAMED = data(LAST.sheets[0].rows, ["성별", "1. 프로그램 내용에 만족했다", "2. 강사가 만족스러웠다", "3. 프로그램에 전반적으로 만족한다", "주변에 추천하겠습니까(0~10)"], "작년.xlsx");
test("제목이 바뀐 문항: 비슷한 제목부터 고르게 하고, 이으면 제목이 같을 때와 결과가 같다", () => {
  const { cb, A } = run(NOW), choices = linkChoices(RENAMED, cb);
  const c = choices.find(x => x.header === H[1]);
  assert.equal(c.options[0].header, "1. 프로그램 내용에 만족했다");
  assert.ok(!choices.some(x => x.header === H[2] || x.header === "성별"), "이미 이어진 문항은 고르게 하지 않음");
  assert.ok(!c.options.some(o => o.header === "성별"), "점수 문항에 응답자 특성을 잇지 않음");
  const links = [[1, H[1]], [3, H[3]], [4, H[4]]].map(([index, header]) => ({ sheet: 0, index, header }));
  assert.equal(linkChoices(RENAMED, cb, links).length, 0);
  const a = comparePast(A, pastSummary(RENAMED, cb, { name: "작년", links }), cb), b = comparePast(A, pastSummary(data(LAST.sheets[0].rows), cb, { name: "작년" }), cb);
  assert.deepEqual(a.rows, b.rows); assert.deepEqual(a.nps, b.nps); assert.deepEqual(a.profiles, b.profiles);
  assert.deepEqual(a.linked[0], { survey: "작년", from: "1. 프로그램 내용에 만족했다", to: H[1] });
  const saved = pastSummary(RENAMED, cb, { links });
  assert.deepEqual(saved.kpi, pastSummary(data(LAST.sheets[0].rows), cb).kpi, "성과지표의 지난 실적도 같다");
  assert.deepEqual(cleanPast(JSON.parse(JSON.stringify(saved))), saved);
  assert.equal(sourceId(RENAMED), saved.sid); assert.notEqual(sourceId(LAST), saved.sid);
  assert.ok(similarity("강사가 친절했다", "강사가 친절했나요") > similarity("강사가 친절했다", "시설이 쾌적했다"));
});

test("제목이 같은 열이 둘이면 직접 잇게 하지 않는다", () => {
  const { cb } = run(NOW), twice = data(LAST.sheets[0].rows, ["성별", H[1], H[1], H[3], H[4]]);
  assert.ok(!linkChoices(twice, cb).some(x => x.header === H[1]));
});

test("보기 이름이 달라도 뜻이 같으면 구성을 견주고, 애매하면 잇지 않는다", () => {
  for (const [a, b] of [["남학생", "남"], ["여성", "여자"], ["중학교 1학년", "중1"], ["고등학교 2학년", "고 2"], ["만 14세", "14살"], ["중학생", "중학교"]]) assert.equal(levelKey(a), levelKey(b), `${a} ${b}`);
  assert.notEqual(levelKey("중1"), levelKey("고1")); assert.notEqual(levelKey("1학년"), levelKey("중1")); assert.notEqual(levelKey("중학생"), levelKey("고등학생"));
  const { cb, A } = run(NOW), rows = f => data(rowsOf(36, 3, 2).map((x, i) => [f(x[0], i), ...x.slice(1)]));
  const p = comparePast(A, pastSummary(rows(v => (v === "남" ? "남학생" : "여학생")), cb), cb).profiles;
  assert.deepEqual([p.unlike, p.rows[0].levels.map(l => l.value).sort()], [[], ["남", "여"]]);
  assert.equal(p.rows[0].levels.reduce((s, l) => s + l.past, 0), 36);
  // 지난 자료에 '남자'와 '남성'이 함께 있어도 같은 답으로 합쳐 견준다
  assert.deepEqual(comparePast(A, pastSummary(rows((v, i) => (v === "여" ? "여학생" : i % 3 ? "남자" : "남성")), cb), cb).profiles.rows.flatMap(r => r.levels.filter(l => l.value === "남").map(l => l.past)), [18]);
});

test("직접 이은 문항은 보고서에 밝힌다", () => {
  loadDataset(NOW);
  state.past = pastSummary(RENAMED, state.codebook, { name: "작년", links: [{ sheet: 0, index: 1, header: H[1] }] }); state.dirty = true;
  assert.match(JSON.stringify(reportBlocks()), /담당자가 같은 문항으로 이은 문항: ‘내용이 만족스러웠다’\(작년에서는 ‘프로그램 내용에 만족했다’\)/);
});

test("사전·사후 시트에서 제목이 똑같이 바뀐 문항은 한 번에 잇는다", () => {
  const two = (h, name) => ({ fileName: name, sheets: ["사전", "사후"].map((s, k) => ({ name: s, headers: ["ID", h, "진로를 스스로 찾는다"], rows: Array.from({ length: 20 }, (_, i) => [`A${i}`, 1 + (i + k) % 5, 1 + (i * 2 + k) % 5]) })) });
  const cb = buildCodebook(two("하고 싶은 일이 있다", "올해.xlsx")), old = two("하고 싶은 일을 정했다", "작년.xlsx"), choices = linkChoices(old, cb);
  assert.equal(choices.length, 2); assert.deepEqual(choices.map(c => c.sheetName), ["사전", "사후"]);
  const links = linkWithTwins(choices, "하고 싶은 일이 있다", { sheet: 0, index: 1 });
  assert.deepEqual(links.map(l => l.sheet), [0, 1]);
  assert.equal(linkChoices(old, cb, links).length, 0);
  assert.deepEqual(linkWithTwins(choices, "없는 문항", { sheet: 0, index: 1 }), []);
});

test("이어받은 문항 가운데 제목이 그대로이거나 번호만 다른 것은 ‘직접 이은 문항’으로 적지 않는다", () => {
  const { cb, A } = run(NOW), links = RENAMED.sheets[0].headers.map((_, index) => ({ sheet: 0, index, header: H[index] }));
  assert.deepEqual(pastSummary(RENAMED, cb, { links }).linked.map(l => l.index), [1, 3, 4]);
  assert.equal(pastSummary(data(LAST.sheets[0].rows), cb, { links }).linked, undefined);
  const numbered = data(LAST.sheets[0].rows, ["성별", "문5. 내용이 만족스러웠다", ...H.slice(2)]);
  assert.deepEqual(comparePast(A, pastSummary(numbered, cb, { links }), cb).linked, []);
});
