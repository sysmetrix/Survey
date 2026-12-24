// 3단계 보기·100점 문항, 점수가 반대로 움직이는 문항
import test from "node:test";
import assert from "node:assert/strict";
import { detectColumn, headerScale } from "../../js/model/detect.js";
import { matchLabelSet, normLabel } from "../../js/model/label-sets.js";
import { buildCodebook, lintCodebook } from "../../js/model/codebook.js";
import { buildSurvey } from "../../js/model/survey.js";
import { analyzeSurvey } from "../../js/analysis/run.js";
import { positiveBand, bandNote } from "../../js/analysis/items.js";
import { buildReport } from "../../js/report/build-report.js";

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const make = (headers, rows) => { const d = { fileName: "가상.xlsx", sheets: [{ name: "응답", headers, rows }] }, cb = buildCodebook(d); return { cb, A: analyzeSurvey(buildSurvey(d, cb)) }; };
const codes = cb => lintCodebook(cb).map(w => w.code);

test("좋음·그냥·별로를 3점 척도로 읽고 '보통'은 긍정에도 부정에도 세지 않는다", () => {
  const v = ["😊 좋음", "😐 그냥", "😞 별로"], { cb, A } = make(["부스 설명", "쉴 공간"], rep(20, i => [v[i % 4 % 3], v[i % 3]]));
  assert.deepEqual(cb.columns.map(c => [c.role, c.scale.max]), [["likert", 3], ["likert", 3]]);
  const it = A.items[0];   // 좋음 10 · 그냥 5 · 별로 5
  assert.deepEqual([it.score100, it.top2, it.bottom2, it.neutral], [62.5, 50, 25, 25]);
  assert.match(JSON.stringify(buildReport({ analysis: A, codebook: cb })), /3점 척도는 맨 위·맨 아래 보기만/);
  assert.equal(normLabel("⭐⭐⭐"), "⭐⭐⭐"); assert.equal(normLabel("좋음 👍"), "좋음");
});

test("5점 보기의 가운데 셋은 답이 넉넉하고 양 끝이 하나도 없을 때만 3점으로 보고 확인을 받는다", () => {
  const v = ["불만족", "보통", "만족"], few = make(["강사", "시설"], rep(12, i => [v[i % 3], v[(i + 1) % 3]])), many = make(["강사", "시설"], rep(40, i => [v[i % 3], v[(i + 1) % 3]]));
  assert.equal(few.cb.columns[0].scale.max, 5);
  assert.deepEqual([many.cb.columns[0].scale.max, many.cb.columns[0].labelAmbiguous], [3, true]); assert.ok(codes(many.cb).includes("three-point"));
  const mixed = make(["강사", "시설"], rep(40, i => [v[i % 3], i % 8 ? v[(i + 1) % 3] : "매우 만족"]));
  assert.deepEqual(mixed.cb.columns.map(c => c.scale.max), [5, 5], "다른 문항에 '매우 만족'이 있으면 모두 5점");
  assert.equal(matchLabelSet(rep(40, i => ["별로", "그냥", "좋음", "아주 좋음"][i % 4])).set.id, "mood5");
  assert.equal(matchLabelSet(rep(40, i => ["별로", "그냥", "좋음", "짱"][i % 4]), 0.5)?.set.levels.length, 5, "모르는 보기가 섞이면 3단계로 줄이지 않음");
});

test("100점 만점 문항은 점수로, 시험 점수는 숫자로 읽는다", () => {
  const v = rep(20, i => 50 + i % 6 * 10), d = h => detectColumn(h, v);
  assert.deepEqual([d("안전 관리 (100점 만점)").role, d("안전 관리 (100점 만점)").scale], ["likert", { min: 0, max: 100 }]);
  for (const h of ["사후 퀴즈 점수(100점 만점)", "국어 성적 (100점 만점)", "하루 걸음 수"]) assert.equal(d(h).role, "numeric", h);
  assert.equal(detectColumn("안전 관리 (100점 만점)", rep(20, i => 1 + i % 5)).scale?.max, 5, "5점까지만 있으면 100점으로 보지 않음");
  const { A, cb } = make(["안전 관리 (100점 만점)", "내용에 만족한다"], ["100점", "80점", 75, 50, 20, 87.5, 90, 60].map((x, i) => [x, 1 + i % 5]));
  const it = A.items[0];
  assert.deepEqual([it.n, it.invalid, it.mean, it.score100, it.top2, it.bottom2], [8, 0, 70.3125, 70.3125, 62.5, 12.5]);
  assert.match(JSON.stringify(buildReport({ analysis: A, codebook: cb })), /100점 문항은 75점 이상·25점 이하/);
});

test("긍정·부정으로 세는 단계", () => {
  const b = (min, max) => { const { top, bottom } = positiveBand({ min, max }); return [bottom, top]; };
  assert.deepEqual([b(1, 5), b(1, 4), b(0, 10), b(1, 3), b(0, 100)], [[2, 4], [2, 3], [1, 9], [1, 3], [25, 75]]);
  assert.equal(bandNote([{ min: 1, max: 5 }, { min: 0, max: 10 }]), "");
});

test("부정적인 말이 사전에 없어도 다른 문항과 반대로 움직이면 뒤집지 않고 확인을 받는다", () => {
  const H = ["내용이 알찼다", "강사가 친절했다", "시설이 깨끗했다", "또 오고 싶다", "시간이 아까웠다"], base = i => i % 4;
  const { cb } = make(H, rep(60, i => [2 + base(i), 2 + (base(i) + (i % 5 === 0)) % 4, 2 + (base(i) + (i % 7 === 0)) % 4, 2 + base(i), 5 - base(i) - (i % 6 === 0 ? 1 : 0)]));
  assert.deepEqual(cb.columns.map(c => c.detected.direction || null), [null, null, null, null, "opposite"]);
  assert.equal(cb.columns[4].reverse, false); assert.ok(codes(cb).includes("direction-opposite"));
  cb.columns[4].checked = true; assert.ok(!codes(cb).includes("direction-opposite"), "확인을 마치면 알리지 않음");
  // 서로 관련 없는 문항에는 붙이지 않는다
  let s = 7; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  const noise = make(H, rep(60, () => H.map(() => 1 + Math.floor(r() * 5))));
  assert.ok(!codes(noise.cb).includes("direction-opposite"));
});

test("한쪽 끝의 뜻만 적힌 척도와 앞 질문이 붙은 문항 이름", () => {
  const s = h => { const r = headerScale(h); return r && [r.min, r.max, r.bestFirst]; };
  assert.deepEqual(s("단순 잡무만 시켰다 1~5 (5 매우 그렇다)"), [1, 5, false]);
  assert.deepEqual(s("안내가 친절했다 1~5 (1 매우 그렇다)"), [1, 5, true]);
  assert.deepEqual(s("안내가 친절했다 1~5 (5: 전혀 그렇지 않다)"), [1, 5, true]);
  for (const h of ["3~4차시 (4 매우 짧다)", "1~5학년 대상 안내", "1~2회 (1 매우 적다)"]) assert.equal(s(h), null, h);
  const { cb } = make(["오늘 어땠나요?.설명", "오늘 어땠나요?.표지판", "오늘 어땠나요?.쉴 공간"], rep(12, i => [1 + i % 5, 1 + (i + 1) % 5, 1 + (i + 2) % 5]));
  assert.deepEqual(cb.columns.map(c => c.label), ["설명", "표지판", "쉴 공간"]); assert.equal(cb.domains[0].name, "오늘 어땠나요");
});
