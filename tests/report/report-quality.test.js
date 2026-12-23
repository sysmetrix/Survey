// 보고서·발표 문장이 결과와 어긋나거나 소수 집단 점수를 드러내지 않는지 확인
import test from "node:test";
import assert from "node:assert/strict";
import { matrixToSheet } from "../../js/io/parse.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { wilsonCi, npsInterval } from "../../js/analysis/items.js";
import { evaluateKpis, newKpi } from "../../js/evaluation/kpi.js";
import { buildReport, levelLabels } from "../../js/report/build-report.js";
import { buildDeck } from "../../js/present/deck.js";
import { emptyLogicModel } from "../../js/evaluation/logic-model.js";
import { finalizeBlocks, blocksToText } from "../../js/report/model.js";
import { displayParts, displayCross, displayLevels, MERGED_LABEL } from "../../js/narrative/small-groups.js";
import { josa } from "../../js/narrative/josa.js";
import { signed, statParen, effectNameOf } from "../../js/narrative/vocab.js";
import { LABEL_SETS, normLabel } from "../../js/model/label-sets.js";

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
function run(matrix, { kpis = [], mod } = {}) {
  const ds = { fileName: "t.xlsx", source: "file", sheets: [matrixToSheet("응답", matrix)] };
  const cb = buildCodebook(ds); mod?.(cb);
  const sv = buildSurvey(ds, cb), A = analyzeSurvey(sv);
  const E = kpis.length ? evaluateKpis(kpis.map((k, i) => ({ ...newKpi(i + 1), name: `지표${i + 1}`, ...k })), A, cb) : null;
  return render(A, E, cb, sv);
}
function render(A, E, cb, sv) {
  const blocks = finalizeBlocks(buildReport({ analysis: A, evaluation: E, logicModel: emptyLogicModel(), codebook: cb, settings: {}, survey: sv }));
  const deck = buildDeck({ analysis: A, evaluation: E, codebook: cb });
  return { A, E, cb, sv, blocks, deck, text: blocksToText(blocks), notes: blocks.flatMap(b => b.notes || []).join("\n"), deckText: JSON.stringify(deck) };
}
const table = (r, caption) => r.blocks.find(b => b.type === "table" && b.caption.startsWith(caption));
const cells = t => t.rows.map(row => row.map(c => (typeof c === "object" ? c.text : c)));
const role = (label, patch) => cb => Object.assign(cb.columns.find(c => c.header === label), patch);

test("NPS 요약은 사후 문항을 쓰고 시점을 밝힘, 지표도 두 시점을 평균하지 않음", () => {
  const r = run([["번호", "사전_추천의향", "사후_추천의향"], ...rep(20, i => [i + 1, i % 7, 9 + i % 2])], { kpis: [{ metric: "nps", target: 50 }] });
  assert.match(r.text, /순추천지수\(NPS, 사후\): \+100\.0점/);
  assert.match(r.deck.find(s => s.id === "nps").title, /사후.*\+100\.0점/);
  assert.equal(r.E.results[0].actualValue, 100);
});

test("전반 만족도가 낮으면 칭찬 대신 개선 문장을 냄", () => {
  const r = run([["전반적으로 만족한다", "의견"], [1, "a"], [2, "b"], [1, "c"], [5, "d"], [1, "e"]]);
  assert.match(r.text, /전반적 만족도가 25\.00점.*개선할 필요/);
  assert.doesNotMatch(r.text + r.deckText, /양호한 수준으로|확산/);
});

test("모든 문항이 유의하게 떨어지면 보고서·발표 모두 하락으로 적음", () => {
  const r = run([["번호", "사전_자신감이 있다", "사후_자신감이 있다", "사전_소통을 잘한다", "사후_소통을 잘한다"], ...rep(40, i => [i + 1, 4 + i % 2, 2 + i % 3 % 2, 4 + (i + 1) % 2, 2 + i % 2])],
    { mod: cb => { cb.domains = [{ id: "D1", name: "영1" }, { id: "D2", name: "영2" }]; cb.columns.slice(1).forEach((c, i) => { c.domain = i < 2 ? "D1" : "D2"; }); } });
  assert.match(r.text, /‘자신감이 있다’: 사전보다 유의하게 낮아져/);
  assert.doesNotMatch(r.text + r.deckText, /양호한 수준으로|확산|유의한 향상"/);
  assert.equal(r.deck.find(s => s.id === "prepost-items").subtitle, "모든 문항에서 유의한 하락");
  assert.match(r.deck.find(s => s.id === "prepost").title, /낮아졌습니다/);
});

test("모두 같은 폭으로 떨어져 검정할 수 없어도 '유의하지 않음'이나 '양호'로 적지 않음", () => {
  const r = run([["번호", "사전_자신감이 있다", "사후_자신감이 있다"], ...rep(12, i => [i + 1, 3 + i % 3, 2 + i % 3])]);
  assert.match(r.text, /검정할 수 없는 문항\(1개\)/);
  assert.match(r.text, /모두 같은 폭으로 낮아져/);
  assert.doesNotMatch(r.text, /=NaN|t=-|양호한 수준으로/);
});

test("표시 묶음: 5명 미만은 합치고, 합쳐도 5명 미만이면 다음으로 작은 집단까지 묶음", () => {
  assert.deepEqual(displayParts([20, 3, 4, 10]).parts, [{ idx: [0], merged: false }, { idx: [3], merged: false }, { idx: [1, 2], merged: true }]);
  assert.deepEqual(displayParts([20, 10, 1]).parts, [{ idx: [0], merged: false }, { idx: [1, 2], merged: true }]);
  assert.equal(displayParts([20, 3]).omitted, true);
  assert.equal(displayParts([5, 5]).merged, false);
  const many = displayLevels(rep(15, i => ({ value: `v${i}`, n: 10 + i, pct: 1 })));
  assert.equal(many.rows.length, 12); assert.match(many.rows.at(-1).value, /4개 항목 합산/); assert.equal(many.rows.reduce((s, l) => s + l.n, 0), 255);
});

test("합산 평균은 인원 가중이고, 유효 응답이 적은 칸은 다음으로 작은 칸과 함께 가림", () => {
  const c = { groups: [{ name: "가", n: 20 }, { name: "나", n: 3 }, { name: "다", n: 4 }, { name: "라", n: 8 }] };
  const v = displayCross(c);
  const full = { stats: [[20, 4], [3, 1], [4, 5], [8, 2]].map(([n, mean]) => ({ n, mean })) };
  assert.deepEqual(v.cells(full).map(x => x.value), [4, 2, (3 * 1 + 4 * 5) / 7]);
  const thin = { stats: [[20, 4], [3, 1], [4, 5], [2, 2]].map(([n, mean]) => ({ n, mean })) };
  assert.deepEqual(v.cells(thin).map(x => Number.isFinite(x.value)), [true, false, false]);
  assert.deepEqual(v.ranked(full).map(x => x.group), ["가", "라"]);
});

test("1명 집단이 '최고'로 나오지 않고 표·그림·발표 어디에도 점수가 실리지 않음", () => {
  const r = run([["학년", "가 문항", "나 문항"], ...rep(24, i => [i < 12 ? "중1" : "중2", i < 12 ? 4 + i % 2 : 2 + i % 2, 3 + i % 2]), ...rep(8, i => ["중4", 2 + i % 2, 3]), ["중3", 5, 5]], { mod: role("학년", { role: "demographic" }) });
  assert.ok(r.A.cross[0].rows[0].stats.some(s => s.n === 1), "분석 결과에는 원래 집단이 남아 있어야 함");
  assert.doesNotMatch(r.text + r.deckText + JSON.stringify(r.blocks), /중3/);
  const t = table(r, "학년에 따른 만족도");
  assert.equal(cells(t).find(x => x[0] === MERGED_LABEL)[1], "9");
  assert.ok(t.notes.some(n => /5명 미만/.test(n)));
  assert.match(r.text, /‘중1’이 \d+\.\d+점으로 가장 높고/);
  assert.doesNotMatch(r.text, /평균차 95% CI/, "평균차 구간으로 역산할 수 없어야 함");
  assert.equal(cells(table(r, "응답자 일반 특성")).filter(x => x.includes(MERGED_LABEL)).length, 1);
});

test("묶고 나면 비교할 집단이 없을 때는 점수 비교를 생략하고 이유를 적음", () => {
  const r = run([["성별", "가 문항", "나 문항"], ...rep(20, i => ["여", 2 + i % 2, 3 + i % 2]), ["남", 5, 5], ["남", 5, 4], ["남", 5, 5]]);
  assert.equal(table(r, "성별에 따른 만족도"), undefined);
  assert.match(r.text, /개인이 드러날 수 있으므로/);
  assert.ok(!r.deck.some(s => s.id === "cross-성별"));
});

test("무응답이 있어도 지표의 전체·영역 100점 환산이 만족도 장과 같음", () => {
  const r = run([["수업이 좋다", "강사가 좋다"], [5, 5], [5, 5], [5, 5], [1, 1], [1, null], [1, null], [1, null], [2, 3]],
    { kpis: [{ metric: "score100", target: 60 }, { metric: "score100", targetRef: "@domain:D1", target: 60 }], mod: cb => { cb.domains = [{ id: "D1", name: "수업" }]; cb.columns.forEach(c => { c.domain = "D1"; }); } });
  assert.equal(r.E.results[0].actualValue, r.A.total.score100);
  assert.equal(r.E.results[1].actualValue, r.A.domains[0].score100);
  assert.match(r.text, /목표 60\.00점 대비 실적 42\.19점/);
});

test("척도가 다른 문항의 원점수 평균은 내지 않음", () => {
  const r = run([["가", "나"], [4, 8], [5, 10], [3, 6], [4, 0]], { kpis: [{ metric: "mean", target: 4 }, { metric: "score100", target: 50 }] });
  assert.match(r.E.results[0].error, /척도 범위가 다른/);
  assert.ok(Number.isFinite(r.E.results[1].actualValue));
  assert.equal(cells(table(r, "문항별 만족도")).at(-1)[2], "-");
  assert.match(r.text, /척도: 1~5점, 0~10점/);
});

test("응답이 없던 수준은 같은 라벨 세트에서 채우고, 보기가 다른 문항은 표를 나눔", () => {
  const s = ["매우 불만족", "불만족", "보통", "만족", "매우 만족"], a = ["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"];
  const one = run([["시설 만족도", "강사 만족도"], ...rep(12, i => [s[1 + i % 4], s[1 + (i + 1) % 4]])]);
  assert.deepEqual(cells(table(one, "문항별 응답 분포"))[0].slice(2, 7), s);
  const mixed = run([["시설 만족도", "강사가 친절했다"], ...rep(10, i => [s[4 - i % 5], a[i % 4]])]);
  const ts = mixed.blocks.filter(b => b.type === "table" && b.caption.startsWith("문항별 응답 분포("));
  assert.equal(ts.length, 2);
  ts.forEach(t => { const m = cells(t); assert.equal(m.length, 2); assert.equal(m[0][2], m[1][0] === "시설 만족도" ? s[0] : a[0]); });
  assert.deepEqual(levelLabels({ labelMap: { 별로: 1, 최고: 3 } }, 1, 3), ["별로", "2점", "최고"], "사전에 없는 보기는 추측하지 않음");
});

test("표시용 라벨은 라벨 사전의 같은 수준과 일치함", () => {
  for (const set of LABEL_SETS) {
    const shown = levelLabels({ labelMap: { [set.levels[0][0]]: set.min }, labelSetId: set.id }, set.min, set.max);
    shown.forEach((l, i) => assert.ok(set.levels[i].includes(normLabel(l)), `${set.id} ${i}: ${l}`));
  }
});

test("역채점 문항은 실제 보기 순서로 머리글을 뒤집고 역채점임을 밝힘", () => {
  const a = ["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"];
  const r = run([["지루했다(역문항)", "좋다"], ...rep(10, i => [i < 8 ? a[0] : a[i - 7], a[i % 5]])]);
  const t = r.blocks.find(b => b.type === "table" && /역채점/.test(b.caption)), m = cells(t);
  assert.equal(m[1][m[0].indexOf("전혀 그렇지 않다")], "80.0", "실제로 80%가 고른 보기");
  assert.match(r.notes, /뒤집어 계산함/);
  assert.match(r.notes, /범례와 반대/);
});

test("지표: 0 목표·미설정·반올림 경계·측정 불가 문구", () => {
  const r = run([["가", "나"], [4, 4], [5, 3], [1, 5]], { kpis: [{ metric: "score100", target: 0 }, { metric: "score100", target: null }, { metric: "manual", target: 10, actual: null }, { metric: "manual", actual: 79.97, target: 80 }] });
  assert.doesNotMatch(r.text + r.deckText, /-%|목표 -|NaN|100\.0%/);
  assert.match(r.text, /‘지표1’: .*기준을 충족함/);
  assert.match(r.text, /‘지표2’: .*목표 미설정/);
  assert.match(r.text, /실적 79\.97.*99\.9%\(대체로 달성\)/);
  assert.equal(r.deck.find(s => s.id === "kpi").aside.title, "판정하지 못한 지표");
  assert.ok(r.blocks.find(b => b.chart?.kind === "kpiBullet").chart.data.every(d => d.rate < 99.95));
});

test("사전·사후 표: 100점 환산 차이는 점수로, 변화량 구간·응답자 수·효과크기 구간을 함께 실음", () => {
  const r = run([["번호", "사전_가", "사후_가"], ...rep(35, i => [i + 1, 1 + i % 5, Math.min(5, 2 + i % 5)])]);
  assert.match(r.text, /100점 환산 50\.00점 → 70\.00점\(\+20\.00점\)/);
  const it = r.A.prepost.items[0];
  it.primary.effectCi = [0.51, 1.32];
  const [head, , row] = [...cells(table(render(r.A, null, r.cb, r.sv), "사전·사후 점수 변화")), null].filter(Boolean).reduce((o, x, i) => { o[i ? 2 : 0] = x; return o; }, [null, null, null]);
  assert.match(row[head.indexOf("변화량\n95% CI")], /^\[0\.\d\d, \d\.\d\d\]$/);
  assert.equal(row[head.indexOf("향상/유지\n/하락")], `${it.improved}/${it.same}/${it.worse}`);
  assert.match(row[head.indexOf("효과크기")], /\[0\.51, 1\.32\]/);
  it.primary.effectCi = [NaN, NaN];
  assert.doesNotMatch(render(r.A, null, r.cb, r.sv).text, /효과크기 아래|NaN/);
});

test("통계 표기: 평균차 구간·순위이연 r·부호", () => {
  assert.equal(statParen({ stat: 4.12, statLabel: "t", p: 0.0001, effect: 0.71, effectName: "d", ci: [0.32, 1.1] }), "(t=4.12, p<.001, d=0.71, 평균차 95% CI[0.32, 1.10])");
  assert.equal(effectNameOf({ statLabel: "V", effectName: "r" }), "순위이연 r");
  assert.equal(effectNameOf({ statLabel: "t", effectName: "d" }), "d");
  assert.equal(signed(-0.003), "0.00"); assert.equal(signed(-0.006), "−0.01");
  const r = run([["번호", "사전_가", "사후_가"], ...rep(12, i => [i + 1, 2, i < 11 ? 3 : 5])]);
  assert.equal(r.A.prepost.items[0].primary.statLabel, "V");
  assert.match(r.text, /순위이연 r=1\.00/);
  assert.match(r.notes, /순위이연 r = /);
});

test("조사: 문장부호·따옴표로 끝나는 말도 앞 글자의 받침을 따름", () => {
  assert.equal(josa("‘수업이 좋았음.’", "은"), "‘수업이 좋았음.’은");
  assert.equal(josa("‘만족!’", "이"), "‘만족!’이");
  assert.equal(josa("‘좋았다…’", "이"), "‘좋았다…’가");
});

test("긍정응답률·NPS 신뢰구간과 목표가 구간 안일 때의 근거 문구", () => {
  const [lo, hi] = wilsonCi(8, 10); // 표준 예: 0.4902 ~ 0.9433
  assert.ok(Math.abs(lo - 49.02) < 0.01 && Math.abs(hi - 94.33) < 0.01);
  const [a, b] = npsInterval(40, 0, 40);
  assert.ok(a < 100 && a > 80 && b === 100);
  const m = [["가 문항", "나 문항"], ...rep(40, i => [i % 4 ? 5 : 3, 3 + i % 3])];
  const r = run(m, { kpis: [{ metric: "top2", targetRef: "가 문항", target: 80 }, { metric: "top2", targetRef: "가 문항", target: 99 }] });
  assert.match(r.E.results[0].facts, /목표가 표본 오차 범위 안/); assert.equal(r.E.results[0].judgment, "대체로 달성");
  assert.doesNotMatch(r.E.results[1].facts, /오차 범위/);
  assert.ok(table(r, "긍정응답률·NPS의 표본 오차 범위"));
});

test("회고식 설계: 장점과 한계를 함께 적음", () => {
  const r = run([["번호", "사전_가", "사후_가"], ...rep(35, i => [i + 1, 1 + i % 5, Math.min(5, 2 + i % 5)])]);
  r.A.prepost.retrospective = true;
  const x = render(r.A, null, r.cb, r.sv);
  for (const s of [x.text, x.deckText]) { assert.match(s, /반응 이동/); assert.match(s, /사회적 바람직성/); assert.match(s, /묵종/); }
});

test("끝까지 응답한 사람과 사전만 응답한 사람의 시작 점수가 다르면 변화 해석에 주의를 붙임", () => {
  const rows = (preOnly) => [["번호", "사전_자신감", "사후_자신감"], ...rep(20, i => [i + 1, 3 + i % 2, 4 + (i % 3 ? 1 : 0)]), ...rep(8, i => [21 + i, preOnly + i % 2, ""])];
  assert.match(run(rows(1)).text, /사전만 응답한 8명.*전체 참여자의 변화로 넓혀 해석/);
  assert.doesNotMatch(run(rows(3)).text, /사전만 응답한/);
});
