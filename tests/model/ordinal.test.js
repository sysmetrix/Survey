// 순서가 있는 보기를 설문지 순서로 싣는지, 실제 조사표에서 본 보기 모양을 바르게 읽는지
import test from "node:test";
import assert from "node:assert/strict";
import { inOrder } from "../../js/model/ordinal.js";
import { matchLabelSet } from "../../js/model/label-sets.js";
import { detectColumn } from "../../js/model/detect.js";
import { buildCodebook } from "../../js/model/codebook.js";
import { inScaleOrder, singleStats, sortValues } from "../../js/analysis/items.js";

const fill = (list, n = 100) => Array.from({ length: n }, (_, i) => list[i % list.length]);

test("횟수·기간·금액·정도 보기를 적은 쪽부터 늘어놓는다", () => {
  for (const s of ["없음/1회/2회/3회 이상", "처음/2~3회/4회 이상", "전혀 없다/1번/2~3번/월 1~2회/주 1회 이상", "전혀 경험하지 않음/1년에 1~2번/월 1회 이상 주 2회 미만/주 2회 이상 주 5회 미만/거의 매일(주 5회 이상)", "거의 하지 않았다/월 1~3회/주 1~3회/주 4~6회/매일한다",
    "최근 7일 동안 먹지 않았다/주 1~2번/주 3~4번/매일 1번/매일 3번 이상", "6개월 미만/6개월~1년/1년~2년/2년 이상", "1년 미만/1년 이상 ~ 3년 미만/3년 이상", "30분 미만/1시간 미만/1시간 30분/2시간 이상", "100만원 미만/100~200만원 미만/200~300만원 미만/300만원 이상", "1,000원 미만/1,000원~5,000원/1만원 이상",
    "너무 짧다/짧다/적당하다/길다/너무 길다", "매우 느림/느림/적당함/빠름/매우 빠름", "매우 어려운 편이다/어려운 편이다/보통이다/잘 사는 편이다/매우 잘사는 편이다", "전혀 필요하지 않다/조금 필요하다/매우 필요하다", "기대 이하/기대한 만큼/기대 이상", "그런 적이 없다/한두 번/가끔/자주", "없다/1번/2번 이상/모르겠다/기타"]) {
    const list = s.split("/"); assert.deepEqual(inOrder([...list].reverse().sort((a, b) => /기타|모르/.test(a) - /기타|모르/.test(b) || 0)).filter(x => !/기타|모르/.test(x)), list.filter(x => !/기타|모르/.test(x)), s);
  }
});

test("순서가 없는 보기는 건드리지 않는다", () => {
  for (const s of ["친구/부모님/선생님", "안전교육/진로교육/체험활동", "1층/2층/3층", "오전/오후/저녁", "예/아니오", "관심이 없어서/시간이 없어서/몰라서", "프로그램 1/프로그램 2/프로그램 3", "대체로 가족과 함께/대체로 혼자/대체로 친구와"]) assert.equal(inOrder(s.split("/")), null, s);
  assert.deepEqual(sortValues(["고등학생", "초등학생", "중학생"]), ["초등학생", "중학생", "고등학생"]);
});

test("선택형 표는 순서대로, 가장 많은 답은 많은 순으로 고른다", () => {
  const v = [...Array(5).fill("3번 이상"), ...Array(30).fill("1~2번"), ...Array(20).fill("없다")], s = singleStats({ values: () => v }, { key: "a", label: "a" });
  assert.equal(s.options[0].option, "1~2번"); assert.deepEqual(inScaleOrder({ ...s, one: true }).map(o => o.option), ["없다", "1~2번", "3번 이상"]);
  assert.deepEqual(inScaleOrder({ one: true, options: [{ option: "친구" }, { option: "부모님" }, { option: "선생님" }] }).map(o => o.option), ["친구", "부모님", "선생님"]);
});

test("‘경험해 본 적 없다’는 도움 척도에서 무응답 후보, 횟수 문항에서는 가장 낮은 답이다", () => {
  const help = ["경험해 본 적 없다", "전혀 도움이 되지 않았다", "별로 도움이 되지 않았다", "약간 도움이 되었다", "매우 도움이 되었다"], r = matchLabelSet(fill(help));
  assert.equal(r.set.id, "help4"); assert.deepEqual(help.map(x => r.map.get(x)), [undefined, 1, 2, 3, 4]); assert.deepEqual(r.missing, ["경험해 본 적 없다"]);
  assert.deepEqual(detectColumn("진로 교육", fill(help)).suggestMissing, ["경험해 본 적 없다"]);
  const often = ["그런 적이 없다", "한두 번 있다", "가끔 있다", "자주 있다"], f = matchLabelSet(fill(often)); assert.deepEqual(often.map(x => f.map.get(x)), [1, 2, 3, 4]);
});

test("불안·힘듦 보기는 점수로 읽어 뒤집고, 가정 형편은 응답자 특성으로 둔다", () => {
  const worry = fill(["전혀 불안하지 않다", "별로 불안하지 않다", "약간 불안하다", "매우 불안하다"]), rich = fill(["매우 어려운 편이다", "어려운 편이다", "보통이다", "잘 사는 편이다", "매우 잘사는 편이다"]), term = fill(["1년차", "2년차", "3년차 이상"]), talk = fill(["거의 하지 않는다", "월 1~3회", "주 1~3회", "매일 한다"]);
  const cb = buildCodebook({ fileName: "가상.xlsx", sheets: [{ name: "응답", headers: ["혼자 있을 때 어떤가요?", "가정의 경제수준은 어느 수준이라고 생각합니까?", "활동 몇년차인가요?", "나의 고민에 대한 대화"], rows: worry.map((_, i) => [worry[i], rich[i], term[i], talk[i]]) }] });
  assert.deepEqual(cb.columns.map(c => c.role), ["likert", "demographic", "demographic", "single"]); assert.equal(cb.columns[0].reverse, true); assert.equal(cb.columns[0].scale.max, 4);
});

test("‘매우 불안하다’는 다른 문항과 점수가 같이 올라도 뒤집는다", () => {
  const w = ["전혀 불안하지 않다", "별로 불안하지 않다", "약간 불안하다", "매우 불안하다"], g = ["전혀 그렇지 않다", "그렇지 않다", "그렇다", "매우 그렇다"], at = i => (i * 7) % 4;
  const cb = buildCodebook({ fileName: "가상.xlsx", sheets: [{ name: "응답", headers: ["혼자 있을 때 어떤가요?", "강의가 좋았다", "장소가 좋았다"], rows: Array.from({ length: 60 }, (_, i) => [w[at(i)], g[at(i)], g[at(i)]]) }] });
  assert.equal(cb.columns[0].reverse, true);
});
