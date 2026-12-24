// 말끝과 정도를 나타내는 말이 달라도 같은 보기로 읽는지, 점수로 바꾸면 안 되는 보기를 그대로 두는지
import test from "node:test";
import assert from "node:assert/strict";
import { LABEL_SETS, matchLabelSet, mapWithSet } from "../../js/model/label-sets.js";
import { detectColumn } from "../../js/model/detect.js";
import { applySavedCodebook, applyScaleSuggestion, buildCodebook, scaleSuggestions } from "../../js/model/codebook.js";
import { levelLabels } from "../../js/report/build-report.js";

const fill = (list, n = 60) => Array.from({ length: n }, (_, i) => list[(i * 7 + (i >> 2)) % list.length]);
const scores = text => { const list = text.split("/"), r = matchLabelSet(fill(list)); return r && list.map(x => r.map.get(x)).join(""); };

test("말끝·정도 말이 달라도 같은 점수가 된다", () => {
  for (const s of ["매우 불만족해요/불만족해요/보통이에요/만족해요/매우 만족해요", "매우 불만족합니다/불만족합니다/보통입니다/만족합니다/아주 만족합니다", "전혀 그렇지 않아요/그렇지 않아요/그저 그래요/그래요/정말 그래요",
    "전혀 도움이 안 됐어요/도움이 안 됐어요/보통이에요/도움이 됐어요/많이 도움이 됐어요", "매우 불친절/불친절/보통/친절/매우 친절", "매우 위험했다/위험했다/보통이었다/안전했다/매우 안전했다", "매우 부족/부족/보통/충분/매우 충분",
    "전혀 이해하지 못했다/이해하지 못했다/보통이다/이해했다/잘 이해했다", "전혀 이해하지 못했다/이해하지 못했다/보통이다/이해했다/매우 잘 이해했다", "전혀 참여하고 싶지 않다/참여하고 싶지 않다/보통이다/참여하고 싶다/꼭 참여하고 싶다",
    "절대 추천하지 않는다/추천하지 않는다/보통이다/추천한다/적극 추천한다", "많이 나빠졌다/조금 나빠졌다/변화 없다/조금 좋아졌다/많이 좋아졌다", "매우 불편해요/불편해요/보통이에요/편해요/매우 편해요", "매우 불만족한다/불만족하는 편이다/보통이다/만족하는 편이다/매우 만족한다",
    "전혀 하지 않는다/거의 하지 않는다/가끔 한다/자주 한다/매우 자주 한다"]) assert.equal(scores(s), "12345", s);
});

test("5점 설문의 ‘약간 만족’·‘대체로 그렇지 않다’는 점수에서 빠지거나 7점 척도가 되지 않는다", () => {
  assert.equal(scores("매우 불만족/약간 불만족/보통/약간 만족/매우 만족"), "12345");
  assert.equal(scores("전혀 그렇지 않다/대체로 그렇지 않다/보통이다/대체로 그렇다/매우 그렇다"), "12345");
  assert.equal(scores("매우 불만족/불만족/약간 불만족/보통/약간 만족/만족/매우 만족"), "1234567");
  assert.equal(scores("전혀 그렇지 않다/그렇지 않다/약간 그렇지 않다/약간 그렇다/그렇다/매우 그렇다"), "123456");
  assert.equal(scores("전혀 없음/가끔/자주/항상"), "1234"); assert.equal(scores("전혀 도움이 되지 않았다/별로 도움이 되지 않았다/조금 도움이 되었다/매우 도움이 되었다"), "1234");
});

test("모르는 보기가 섞이면 4점 척도로 줄여 읽지 않는다", () => {
  const r = matchLabelSet(fill(["매우 불친절", "불친절", "이도 저도 아님", "친절", "매우 친절"]));
  assert.equal(r.set.max, 5); assert.equal(r.map.get("매우 친절"), 5);
});

test("예·아니오, 이름 보기, 한쪽으로 치우친 보기는 점수로 바꾸지 않는다", () => {
  for (const s of ["예/아니요", "아니요", "있다/없다", "관심 있다/관심 없다", "참여하고 싶다/참여하고 싶지 않다", "도움이 됨/도움이 안 됨", "안전교육/진로교육/보통교육", "이용함/이용하지 않음", "편안한 분위기/좋은 시설/친절한 선생님", "전혀 그렇지 않다/조금 그렇다/그렇다/매우 그렇다"]) assert.equal(scores(s), null, s);
});

test("중요도·늘고 줄어듦처럼 평가가 아닌 보기는 비율로 두고, 고르면 점수가 된다", () => {
  for (const [h, s, id] of [["안전 관리가 얼마나 중요한가요?", "전혀 중요하지 않다/중요하지 않다/보통이다/중요하다/매우 중요하다", "important5"], ["가족 대화가 어떻게 달라졌나요?", "많이 줄었다/조금 줄었다/그대로다/조금 늘었다/많이 늘었다", "amount5"], ["난이도는 어땠나요?", "매우 어려움/어려움/적당함/쉬움/매우 쉬움", "ease5"], ["상담 전화를 알고 있나요?", "전혀 모른다/잘 모른다/보통이다/알고 있다/매우 잘 알고 있다", "know5"]]) {
    const list = s.split("/"), d = detectColumn(h, fill(list));
    assert.equal(d.role, "single", h); assert.match(d.reason, /역할을 척도로/);
    const r = matchLabelSet(fill(list), 0.5, LABEL_SETS); assert.equal(r.set.id, id); assert.deepEqual(list.map(x => r.map.get(x)), [1, 2, 3, 4, 5]);
  }
  assert.equal(detectColumn("활동 시간", fill(["너무 짧다", "짧다", "적당하다", "길다", "너무 길다"])).role, "single");
});

test("묶음의 표시 문구는 자기 점수로 읽히고, 빠진 단계는 그 문구로 적는다", () => {
  assert.equal(new Set(LABEL_SETS.map(s => s.id)).size, LABEL_SETS.length);
  for (const s of LABEL_SETS.filter(x => x.shown)) { const m = mapWithSet(s.shown, s); assert.deepEqual(s.shown.map(x => m.get(x)), s.shown.map((_, i) => i + 1), s.id); }
  assert.deepEqual(levelLabels({ labelSetId: "kind5", labelMap: { "친절": 4, "매우 친절": 5 } }, 1, 5), ["매우 불친절", "불친절", "보통", "친절", "매우 친절"]);
});

test("문항마다 ‘조금 그렇다’와 ‘그렇다’를 달리 써도 모두 5점 척도로 둔다", () => {
  const a = fill(["전혀 그렇지 않다", "별로 그렇지 않다", "보통이다", "조금 그렇다", "매우 그렇다"]), b = fill(["전혀 그렇지 않다", "그렇지 않다", "보통이다", "그렇다", "매우 그렇다"]), c = fill(["전혀 그렇지 않다", "그렇지 않다", "그렇다", "매우 그렇다"]);
  const cb = buildCodebook({ fileName: "가상.xlsx", sheets: [{ name: "응답", headers: ["강의가 좋았다", "자료가 좋았다", "장소가 좋았다"], rows: a.map((_, i) => [a[i], b[i], c[i]]) }] });
  assert.deepEqual(cb.columns.map(x => x.scale.max), [5, 5, 5]);
});

test("이전 버전에서 저장한 설정은 그대로 두고, 점수로 읽을 수 있다고 알려 준다", () => {
  const kind = fill(["매우 불친절", "불친절", "보통", "친절", "매우 친절"]), sat = fill(["매우 불만족", "약간 불만족", "보통", "약간 만족", "매우 만족"]), agr = fill(["전혀 그렇지 않다", "대체로 그렇지 않다", "보통이다", "대체로 그렇다", "매우 그렇다"]);
  const data = { fileName: "가상.xlsx", sheets: [{ name: "응답", headers: ["강사님은 어땠나요?", "숙소에 만족한다", "일정이 알맞았다"], rows: kind.map((_, i) => [kind[i], sat[i], agr[i]]) }] };
  const old = structuredClone(buildCodebook(data)), [a, b, c] = old.columns;
  a.role = a.auto.role = "single"; a.scale = a.labelMap = null;
  b.scale = { min: 1, max: 7 }; b.auto.scale = { min: 1, max: 7 }; b.labelSetId = "satis7"; b.labelMap = { "매우 불만족": 1, "약간 불만족": 3, "보통": 4, "약간 만족": 5, "매우 만족": 7 };
  delete c.labelMap["대체로 그렇지 않다"];
  const cb = applySavedCodebook(old, data).codebook, hints = scaleSuggestions(cb);
  assert.deepEqual(hints.map(x => x.what), ["role", "scale", "labels"]); assert.equal(cb.columns[0].role, "single"); assert.equal(cb.columns[1].scale.max, 7);
  assert.equal(scaleSuggestions(applySavedCodebook(structuredClone(cb), data).codebook).length, 3, "다시 저장했다 열어도 안내가 남음");
  for (const x of hints) applyScaleSuggestion(cb.columns.find(y => y.key === x.key), x.what);
  assert.deepEqual(cb.columns.map(x => [x.role, x.scale.max, Object.keys(x.labelMap).length]), [["likert", 5, 5], ["likert", 5, 5], ["likert", 5, 5]]); assert.equal(scaleSuggestions(cb).length, 0);
  // 직접 고친 역할과 범위에는 안내하지 않는다
  const own = structuredClone(buildCodebook(data)); own.columns[0].role = "single"; own.columns[1].scale = { min: 1, max: 7 };
  assert.equal(scaleSuggestions(applySavedCodebook(own, data).codebook).length, 0);
});
