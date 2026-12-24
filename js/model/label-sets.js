import { halfWidth } from "../core/util.js";
// 척도 응답 라벨 사전 — 구글폼·네이버폼·타입폼·탈리폼 등 문자 응답을 점수로 변환
// 각 세트: levels[i] = 점수 (min + i) 에 해당하는 동의어 목록 (normLabel 로 정규화된 형태)
// family: 같은 계열(예: 동의 4점/5점/7점)은 문항 간 척도 통일 대상

export const LABEL_SETS = [
  {
    id: "agree5", family: "agree", name: "동의(5점)", min: 1, max: 5, levels: [
      ["전혀그렇지않다", "전혀아니다", "전혀그렇지않음", "매우그렇지않다", "전혀동의하지않는다", "전혀동의하지않음", "전혀동의안함", "매우아니다", "매우반대", "전혀아님"],
      ["그렇지않다", "아니다", "그렇지않음", "그렇지않은편이다", "동의하지않는다", "동의하지않음", "동의안함", "별로그렇지않다", "반대", "아님", "그렇지않은편", "아닌편이다", "아닌편"],
      ["보통이다", "보통", "그저그렇다", "중간", "보통임", "중립", "중간이다"],
      ["그렇다", "그런편이다", "그렇음", "동의한다", "대체로그렇다", "동의함", "동의", "그런편"],
      ["매우그렇다", "매우그렇음", "아주그렇다", "매우동의한다", "정말그렇다", "매우동의함", "매우동의", "적극동의", "전적으로동의"],
    ],
  },
  {
    id: "agree4", family: "agree", name: "동의(4점)", min: 1, max: 4, levels: [
      ["전혀그렇지않다", "전혀아니다", "전혀그렇지않음", "전혀동의하지않음"],
      ["그렇지않은편이다", "그렇지않다", "별로그렇지않다", "아니다", "그렇지않음", "동의하지않음", "아닌편이다", "아닌편"],
      ["그런편이다", "그렇다", "대체로그렇다", "그렇음", "동의함"],
      ["매우그렇다", "아주그렇다", "매우그렇음", "매우동의함"],
    ],
  },
  {
    id: "agree7", family: "agree", name: "동의(7점)", min: 1, max: 7, levels: [
      ["전혀그렇지않다", "매우그렇지않다"], ["그렇지않다"], ["약간그렇지않다", "조금그렇지않다"], ["보통이다", "보통"],
      ["약간그렇다", "조금그렇다"], ["그렇다"], ["매우그렇다"],
    ],
  },
  {
    id: "satis5", family: "satis", name: "만족(5점)", min: 1, max: 5, levels: [
      ["매우불만족", "매우불만족한다", "매우불만", "전혀만족하지않는다", "전혀만족하지않음", "매우불만족함"],
      ["불만족", "불만족한다", "불만", "만족하지않는다", "불만족스럽다", "불만족함", "만족하지않음"],
      ["보통", "보통이다", "그저그렇다", "중립", "보통임"],
      ["만족", "만족한다", "만족스럽다", "대체로만족", "만족함"],
      ["매우만족", "매우만족한다", "아주만족", "매우만족스럽다", "매우만족함"],
    ],
  },
  {
    id: "satis4", family: "satis", name: "만족(4점)", min: 1, max: 4, levels: [
      ["매우불만족", "매우불만"], ["불만족", "불만"], ["만족"], ["매우만족"],
    ],
  },
  {
    id: "satis7", family: "satis", name: "만족(7점)", min: 1, max: 7, levels: [
      ["매우불만족", "매우불만"], ["불만족", "불만"], ["약간불만족", "조금불만족", "약간불만"], ["보통", "보통이다"], ["약간만족", "조금만족"], ["만족"], ["매우만족"],
    ],
  },
  { id: "star5", family: "star", name: "별점(5점)", min: 1, max: 5, levels: [["★☆☆☆☆", "★", "⭐"], ["★★☆☆☆", "★★", "⭐⭐"], ["★★★☆☆", "★★★", "⭐⭐⭐"], ["★★★★☆", "★★★★", "⭐⭐⭐⭐"], ["★★★★★", "⭐⭐⭐⭐⭐"]] },
  {
    id: "help5", family: "help", name: "도움(5점)", min: 1, max: 5, levels: [
      ["전혀도움이되지않았다", "전혀도움안됨", "전혀도움이안되었다"],
      ["도움이되지않았다", "도움안됨", "별로도움이되지않았다"],
      ["보통이다", "보통"],
      ["도움이되었다", "도움됨", "도움이되었음"],
      ["매우도움이되었다", "매우도움됨", "많은도움이되었다", "많이도움됨", "많이도움이되었다"],
    ],
  },
  {
    id: "quality5", family: "quality", name: "평가(5점: 매우 미흡~매우 우수)", min: 1, max: 5, levels: [
      ["매우나쁘다", "매우나쁨", "매우미흡", "많이아쉬움", "매우아쉬움"], ["나쁘다", "나쁨", "미흡", "아쉬움"], ["보통", "보통이다"], ["좋다", "좋음", "우수"], ["매우좋다", "매우좋음", "아주좋음", "아주좋다", "매우우수"],
    ],
  },
  {
    id: "need5", family: "need", name: "필요(5점)", min: 1, max: 5, levels: [
      ["전혀필요하지않다", "전혀필요없음", "전혀필요없다", "매우불필요", "전혀불필요", "전혀불필요하다"], ["필요하지않다", "필요없음", "필요없다", "불필요", "불필요하다"], ["보통", "보통이다"],
      ["필요", "필요함", "필요하다"], ["매우필요", "매우필요함", "매우필요하다"],
    ],
  },
  {
    id: "freq5", family: "freq", name: "빈도(5점)", min: 1, max: 5, levels: [
      ["전혀없다", "전혀없음", "전혀안한다", "한번도없다", "한번도없음"], ["거의없다", "거의없음", "거의안한다"], ["가끔", "가끔있다", "가끔있음", "가끔한다"],
      ["자주", "자주있다", "자주있음", "자주한다", "자주그렇다"], ["항상", "매우자주", "항상한다", "늘", "항상있다", "항상있음", "매우자주있다", "매우자주있음", "항상그렇다"],
    ],
  },
  // ── 3단계 ── needN: 5단계 보기의 가운데 셋과 문구가 같아, 응답이 이만큼 있어도 양 끝 답이 하나도 없을 때만 3단계로 본다
  { id: "agree_3", family: "agree", name: "동의(3점)", min: 1, max: 3, needN: 30, levels: [["그렇지않다", "아니다", "그렇지않음", "동의하지않음", "아님"], ["보통이다", "보통", "그저그렇다", "중간"], ["그렇다", "그렇음", "동의함", "동의"]] },
  { id: "satis_3", family: "satis", name: "만족(3점)", min: 1, max: 3, needN: 30, levels: [["불만족", "불만", "불만족한다", "불만족함"], ["보통", "보통이다", "그저그렇다"], ["만족", "만족한다", "만족함"]] },
  { id: "help_3", family: "help", name: "도움(3점)", min: 1, max: 3, needN: 30, levels: [["도움이되지않았다", "도움안됨", "도움이안됨"], ["보통이다", "보통"], ["도움이되었다", "도움됨", "도움이됨"]] },
  { id: "quality_3", family: "quality", name: "평가(3점)", min: 1, max: 3, needN: 30, levels: [["나쁘다", "나쁨", "미흡", "아쉬움"], ["보통", "보통이다"], ["좋다", "좋음", "우수"]] },
  { id: "need_3", family: "need", name: "필요(3점)", min: 1, max: 3, needN: 30, levels: [["필요하지않다", "필요없음", "필요없다", "불필요"], ["보통", "보통이다"], ["필요", "필요함", "필요하다"]] },
  { id: "mood5", family: "mood", name: "느낌(5점)", min: 1, max: 5, levels: [
    ["완전별로", "매우별로", "아주별로", "정말별로", "최악", "최악이다", "최악이었다"], ["별로", "별로다", "별로예요", "별로에요", "별로였다", "별로였어요"],
    ["그냥", "그냥그래", "그냥그래요", "그냥그렇다", "그냥그랬다", "그저그래", "그저그래요", "그저그렇다", "그저그랬다", "보통", "보통이다", "보통이에요", "보통이었다"],
    ["좋음", "좋아요", "좋았다", "좋았어요", "좋다"], ["완전좋음", "완전좋아요", "완전좋았다", "매우좋음", "매우좋아요", "아주좋음", "아주좋아요", "아주좋았다", "정말좋았다", "최고", "최고예요", "최고다"]] },
  { id: "mood_3", family: "mood", name: "느낌(3점)", min: 1, max: 3, levels: [
    ["별로", "별로다", "별로예요", "별로에요", "별로였다", "별로였어요", "안좋음", "안좋았다", "안좋았어요", "싫음", "싫어요", "싫었다", "나쁨", "나빴다", "나빴어요"],
    ["그냥", "그냥그래", "그냥그래요", "그냥그렇다", "그냥그랬다", "그저그래", "그저그래요", "그저그렇다", "그저그랬다", "그럭저럭", "보통", "보통이다", "보통이에요", "보통이었다"],
    ["좋음", "좋아요", "좋았다", "좋았어요", "좋다"]] },
  { id: "taste5", family: "taste", name: "맛(5점)", min: 1, max: 5, levels: [["매우맛없다", "매우맛없음", "아주맛없다"], ["맛없다", "맛없음", "맛없었다", "맛없어요"], ["보통", "보통이다", "보통이에요"], ["맛있다", "맛있음", "맛있었다", "맛있어요"], ["매우맛있다", "매우맛있음", "아주맛있다"]] },
  { id: "taste_3", family: "taste", name: "맛(3점)", min: 1, max: 3, needN: 10, levels: [["맛없다", "맛없음", "맛없었다", "맛없어요"], ["보통", "보통이다", "보통이에요", "그냥그렇다"], ["맛있다", "맛있음", "맛있었다", "맛있어요"]] },
  { id: "fun5", family: "fun", name: "재미(5점)", min: 1, max: 5, levels: [["매우재미없다", "매우재미없음", "매우재미없었다", "전혀재미없었다"], ["재미없다", "재미없음", "재미없었다", "재미없었어요"], ["보통", "보통이다", "보통이었다", "보통이에요"], ["재미있다", "재미있음", "재미있었다", "재미있었어요"], ["매우재미있다", "매우재미있음", "매우재미있었다", "아주재미있었다"]] },
  { id: "fun_3", family: "fun", name: "재미(3점)", min: 1, max: 3, needN: 10, levels: [["재미없다", "재미없음", "재미없었다", "재미없었어요"], ["보통", "보통이다", "보통이었다", "보통이에요", "그저그랬다"], ["재미있다", "재미있음", "재미있었다", "재미있었어요"]] },
  // ── 영문 (타입폼·탈리폼 등 영문 보기) ──
  {
    id: "agree5_en", family: "agree_en", name: "동의(5점, 영문)", min: 1, max: 5, levels: [
      ["stronglydisagree", "totallydisagree", "completelydisagree"],
      ["disagree", "somewhatdisagree", "tendtodisagree"],
      ["neitheragreenordisagree", "neitheragreeordisagree", "neutral", "undecided"],
      ["agree", "somewhatagree", "tendtoagree"],
      ["stronglyagree", "totallyagree", "completelyagree"],
    ],
  },
  { id: "agree4_en", family: "agree_en", name: "동의(4점, 영문)", min: 1, max: 4, levels: [["stronglydisagree"], ["disagree"], ["agree"], ["stronglyagree"]] },
  {
    id: "satis5_en", family: "satis_en", name: "만족(5점, 영문)", min: 1, max: 5, levels: [
      ["verydissatisfied", "extremelydissatisfied", "veryunsatisfied"], ["dissatisfied", "somewhatdissatisfied", "unsatisfied"],
      ["neutral", "neithersatisfiednordissatisfied", "neithersatisfiedordissatisfied"], ["satisfied", "somewhatsatisfied"], ["verysatisfied", "extremelysatisfied"],
    ],
  },
  {
    id: "likely5_en", family: "likely_en", name: "가능성(5점, 영문)", min: 1, max: 5, levels: [
      ["veryunlikely", "extremelyunlikely"], ["unlikely", "somewhatunlikely"], ["neutral", "neitherlikelynorunlikely"], ["likely", "somewhatlikely"], ["verylikely", "extremelylikely"],
    ],
  },
  {
    id: "quality5_en", family: "quality_en", name: "평가(5점, 영문)", min: 1, max: 5, levels: [
      ["verypoor", "terrible"], ["poor", "bad"], ["fair", "average", "ok", "okay"], ["good"], ["excellent", "verygood"],
    ],
  },
];

/**
 * 점수가 아닌 응답(모름·해당 없음) — '보통'(중간 점수)으로 채점하지 않고 결측으로 다룰 후보 (normLabel 형태)
 * 라벨 세트 일치율 계산에서 빼고, 자동 판별 결과의 결측 코드 후보(suggestMissing)로 돌려준다.
 */
export const MISSING_LABELS = new Set([
  "잘모르겠다", "잘모르겠음", "모르겠다", "모르겠음", "잘모름", "모름", "해당없음", "해당없다", "해당사항없음", "무응답", "응답안함", "응답하지않음",
  "notsure", "dontknow", "idontknow", "na", "notapplicable",
]);
export const isMissingLabel = v => MISSING_LABELS.has(normLabel(v));

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";

/** 라벨 정규화: 앞 번호·원문자·뒤에 붙은 점수("(5점)")·공백·구두점 제거, 소문자 */
export function normLabel(v) {
  return halfWidth(v)
    .replace(/^[\s\p{Extended_Pictographic}\uFE0F\u200D]+(?=[^\s\p{Extended_Pictographic}\uFE0F\u200D])|(?<=[가-힣A-Za-z)])[\s\p{Extended_Pictographic}\uFE0F\u200D]+$/gu, "")   // "😊 좋음"
    .replace(/^\s*\d{1,2}\s*점?\s*\((?!\s*\d+\s*점?\s*\))(.+)\)\s*$/, "$1")   // "5 (매우 그렇다)"
    .replace(/(\D)\s*[(\[]\s*\d{1,2}\s*점?\s*[)\]]\s*$/, "$1")   // "매우 그렇다(5점)"
    .replace(/^\s*[(\[]?\s*\d{1,2}\s*[)\].:점]\s*/, "")
    .replace(/^[①-⑩]\s*/, "")
    .replace(/[\s.,·~!?"'()（）\[\]\-_/]/g, "")
    .toLowerCase();
}

/** 문자열 앞 번호/원문자에서 숫자 추출 ("5. 매우 그렇다", "(4) 그렇다", "③") */
export function leadingNumber(v) {
  const s = halfWidth(v).trim();
  const c = CIRCLED.indexOf(s[0]);
  if (c >= 0) return c + 1;
  const m = s.match(/^[(\[]?\s*(\d{1,2})\s*(?:[)\]점]|[.:](?!\d)|$|\s)/);
  return m ? Number(m[1]) : null;
}

const lookupOf = set => {
  const lookup = new Map();
  set.levels.forEach((syns, i) => syns.forEach(s => { if (!lookup.has(s)) lookup.set(s, set.min + i); }));
  return lookup;
};

/** 특정 세트로 값 매핑 (일치하는 문구만) → Map(원문 → 점수) */
export function mapWithSet(values, set) {
  const lookup = lookupOf(set);
  const map = new Map();
  for (const v of new Set(values.filter(x => x !== null && x !== undefined && String(x).trim() !== "").map(x => String(x).trim()))) {
    const n = lookup.get(normLabel(v));
    if (n !== undefined) map.set(v, n);
  }
  return map;
}

/**
 * 값 목록에 가장 잘 맞는 라벨 세트
 *  1) 일치율 높은 순 2) 관측 보기 수가 세트 단계 수와 딱 맞는 세트(예: '보통' 없는 4단계 → 4점) 3) 사전 순서(5점 우선)
 * @returns {{set, map: Map<string, number>, coverage: number, distinct: number, ambiguous: boolean, missing: string[]} | null}
 *   ambiguous: 5점으로 판정했으나 중간(보통) 응답이 없어 4점일 가능성도 있음
 *   three: 5점 척도의 가운데 세 보기일 가능성도 있는 3점 척도
 *   missing: 모름·해당 없음 등 결측 후보 원문(일치율 계산에서 제외)
 */
export function matchLabelSet(values, minCoverage = 0.8, sets = LABEL_SETS) {
  const all = values.filter(v => v !== null && v !== undefined && String(v).trim() !== "").map(v => String(v).trim());
  const missing = [...new Set(all.filter(isMissingLabel))];
  const vals = all.filter(v => !isMissingLabel(v));
  if (!vals.length) return null;
  const cands = [];
  sets.forEach((set, order) => {
    const map = mapWithSet(vals, set);
    const hit = vals.filter(v => map.has(v)).length;
    const coverage = hit / vals.length;
    // 3단계 세트는 '아주 좋음'처럼 다른 보기가 섞이면 5단계 보기의 일부일 수 있어 거의 다 맞을 때만 쓴다
    if (coverage >= (set.levels.length === 3 ? Math.max(minCoverage, 0.97) : minCoverage) && map.size && !(set.needN && (vals.length < set.needN || new Set(map.values()).size < set.levels.length))) cands.push({ set, map, coverage, distinct: new Set(map.values()).size, order });
  });
  if (!cands.length) return null;
  const full = c => (c.distinct === c.set.levels.length ? 1 : 0);
  cands.sort((a, b) => b.coverage - a.coverage || full(b) - full(a) || a.order - b.order);
  const best = cands[0];
  const k = best.set.levels.length;
  const mid = Number.isInteger((k - 1) / 2) ? best.set.min + (k - 1) / 2 : null;
  const midSeen = mid !== null && [...best.map.values()].includes(mid);
  best.ambiguous = mid !== null && !midSeen && cands.some(c => c !== best && c.set.family === best.set.family && c.set.levels.length !== k && c.coverage === best.coverage);
  best.three = best.set.needN >= 30;
  if (best.three) best.ambiguous = true;
  best.missing = missing;
  return best;
}
