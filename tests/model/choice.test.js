// 보기에서 고르는 문항(선택형·복수응답)의 판별과 집계
import test from "node:test";
import assert from "node:assert/strict";
import { detectColumn, multiOptions, shortLabel } from "../../js/model/detect.js";
import { buildCodebook, choiceSuggestions } from "../../js/model/codebook.js";
import { tidyOptions } from "../../js/analysis/items.js";
import { state, loadDataset, compute, reportBlocks, deckSlides } from "../../js/ui/store.js";
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const role = (h, f, n = 60) => detectColumn(h, rep(n, f)).role;
const of = xs => i => xs[(i * 7 + (i >> 3)) % xs.length];

test("하나만 고른 의견 문항은 선택형, 대상을 나누는 문항은 응답자 특성", () => {
  const act = of(["직업 체험", "멘토링", "캠프"]);
  for (const h of ["가장 좋았던 활동은 무엇인가요?", "이 프로그램을 어떻게 알게 되었나요?", "다음에 하고 싶은 활동", "참여한 이유는 무엇인가요?", "재참여 의향", "어떤 활동이 기억에 남나요?"]) assert.equal(role(h, act), "single", h);
  for (const h of ["성별", "학년", "어떤 학교에 다니나요?", "참여한 경험이 있나요?", "참여 경로", "참여 프로그램", "거주 지역은 어디인가요?", "참여 유형"]) assert.equal(role(h, act), "demographic", h);
  // 직접 쓴 답이 섞여도 보기 문항으로 본다
  assert.equal(role("가장 좋았던 활동은 무엇인가요?", i => (i % 10 === 0 ? `직접 쓴 답 ${i}` : act(i))), "single");
});

test("글로 답한 문항은 답이 되풀이돼도 주관식", () => {
  const same = of(["친구를 사귀어서 좋았어요", "선생님이 친절해요", "재밌었어요"]);
  for (const h of ["좋았던 점", "바라는 점을 적어 주세요", "기타 의견", "참여 소감", "개선할 점은 무엇인가요?", "하고 싶은 말"]) assert.equal(role(h, same), "text", h);
  assert.equal(role("참여한 이유는 무엇인가요?", i => `저는 ${i}번째로 신청했고 이런 이유로 참여했습니다`), "text");
  assert.equal(role("가장 좋았던 활동은 무엇인가요?", i => ["캠프", "멘토링"][i % 2], 10), "text", "응답이 적으면 판단하지 않고 그대로 둠");
});

test("쉼표가 든 보기가 있는 복수응답", () => {
  const opts = ["진로에 도움이 될 것 같아서", "봉사시간, 스펙 때문에", "친구와 함께하려고"], v = rep(60, i => opts.filter((_, k) => (i + 1) >> k & 1).join(", ") || opts[1]);
  const d = detectColumn("참여한 이유는 무엇인가요? (모두 선택)", v);
  assert.equal(d.role, "multi"); assert.deepEqual([...d.options].sort(), [...opts].sort());
  assert.deepEqual(multiOptions(rep(30, i => ["가, 나", "가", "나"][i % 3])).sort(), ["가", "나"], "따로 고른 적이 있으면 묶지 않음");
  assert.deepEqual(multiOptions(rep(30, () => "가, 나")).sort(), ["가", "나"]);
  for (const h of ["희망 활동(2개 선택)", "필요한 지원을 최대 3가지까지 골라 주세요"]) assert.equal(detectColumn(h, rep(40, i => ["가나, 다라", "다라, 마바", "가나"][i % 3])).role, "multi", h);
});

test("문항 이름 다듬기", () => {
  assert.equal(shortLabel("귀하의 성별을 선택해 주세요."), "성별"); assert.equal(shortLabel("학년은 무엇입니까?"), "학년"); assert.equal(shortLabel("참여한 이유는 무엇인가요? (모두 선택)"), "참여한 이유는 무엇인가요");
  assert.equal(shortLabel("나이에 맞는 내용이었다"), "나이에 맞는 내용이었다"); assert.equal(shortLabel("소속감을 느꼈다"), "소속감을 느꼈다"); assert.equal(shortLabel("지역(시·군)"), "지역(시·군)");
});

test("한두 명만 쓴 답은 기타로 묶고, 하나뿐인 적은 보기는 그대로 둔다", () => {
  const w = (option, n, from = 0) => ({ option, who: rep(n, i => i + from) });
  const r = tidyOptions([w("가", 20), w("나", 8, 20), w("언니가 알려줌", 1, 28), w("블로그", 1, 29), w("기타: 학원", 1, 30)], 31);
  assert.deepEqual(r.options.map(o => [o.option, o.n]), [["가", 20], ["나", 8], ["기타", 3]]); assert.equal(r.merged, 3);
  assert.deepEqual(tidyOptions([w("있다", 28), w("없다", 2, 28)], 30).options.map(o => o.option), ["있다", "없다"]);
  assert.deepEqual(tidyOptions([w("가", 1), w("나", 1, 1)], 2).options.length, 2);
});

test("보고서·발표에 실리고, 이전 버전에서 주관식으로 읽은 문항은 바꾸도록 안내한다", () => {
  const act = of(["직업 체험", "직업 체험", "멘토링", "캠프"]);
  loadDataset({ fileName: "선택.xlsx", source: "file", sheets: [{ name: "응답", headers: ["성별", "가장 좋았던 활동은 무엇인가요?", "만족한다", "만족스럽다"], rows: rep(60, i => [i % 2 ? "남" : "여", act(i), 3 + i % 3, 2 + i % 4]) }] });
  assert.equal(compute().choiceHints.length, 0);
  const t = reportBlocks().find(b => b.type === "table" && b.caption === "가장 좋았던 활동은 무엇인가요");
  assert.equal(t.rows[1][0].text, "직업 체험"); assert.ok(reportBlocks().some(b => b.text === "선택 문항 분석"));
  assert.ok(deckSlides().some(s => s.id === "choice-s0c1")); assert.equal(compute().analysis.cross.length, 1, "선택형은 집단 비교에 쓰지 않음");
  const cb = buildCodebook(state.dataset), c = cb.columns[1]; c.role = c.auto.role = "text";
  assert.deepEqual(choiceSuggestions(state.dataset, cb).map(x => [x.key, x.from, x.role]), [["s0c1", "text", "single"]]);
  c.auto.role = "single"; assert.equal(choiceSuggestions(state.dataset, cb).length, 0, "직접 정한 역할은 건드리지 않음");
});
