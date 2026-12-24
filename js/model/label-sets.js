import { halfWidth } from "../core/util.js";
import { EVEN_SETS, FAMILY_WORDS, WORD_SETS, levelOf, readLabel, signOf } from "./label-words.js";
// 척도 응답 라벨 사전 — 구글폼·네이버폼·타입폼·탈리폼 등 문자 응답을 점수로 변환
// 각 세트: levels[i] = 점수 (min + i) 에 해당하는 동의어 목록 (normLabel 로 정규화된 형태)
// family: 같은 계열(예: 동의 4점/5점/7점)은 문항 간 척도 통일 대상

const BASE_SETS = [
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
      ["전혀없다", "전혀없음", "전혀안한다", "전혀하지않는다", "전혀하지않음", "전혀그렇지않다", "한번도없다", "한번도없음"], ["거의없다", "거의없음", "거의안한다", "거의하지않는다", "거의하지않음", "거의그렇지않다", "별로없다", "별로없음", "드물게", "드물게있다"], ["가끔", "가끔있다", "가끔있음", "가끔한다", "가끔그렇다", "때때로"],
      ["자주", "자주있다", "자주있음", "자주한다", "자주그렇다"], ["항상", "매우자주", "항상한다", "늘", "항상있다", "항상있음", "매우자주있다", "매우자주있음", "매우자주한다", "항상그렇다", "거의항상"],
    ],
  },
  { id: "freq4", family: "freq", name: "빈도(4점)", min: 1, max: 4, levels: [["전혀없다", "전혀없음", "전혀안한다", "전혀하지않는다", "전혀하지않음", "한번도없다", "한번도없음"], ["가끔", "가끔있다", "가끔있음", "가끔한다", "가끔그렇다"], ["자주", "자주있다", "자주있음", "자주한다", "자주그렇다"], ["항상", "매우자주", "항상한다", "늘", "항상있다", "항상있음", "매우자주있다", "매우자주있음", "매우자주한다", "항상그렇다", "거의항상"]] },
  { id: "freq4n", family: "freq", name: "경험 횟수(4점)", min: 1, max: 4, levels: [["그런적이없다", "그런적없다", "그런적없음", "전혀없다", "전혀없음", "한번도없다", "한번도없음", "없다", "없음"], ["한두번있다", "한두번", "한두번정도", "한두번있음"], ["가끔", "가끔있다", "가끔있음", "가끔그렇다"], ["자주", "자주있다", "자주있음", "자주그렇다"]] },
  { id: "agree6", family: "agree", name: "동의(6점)", min: 1, max: 6, levels: [["전혀그렇지않다", "매우그렇지않다"], ["그렇지않다"], ["약간그렇지않다", "조금그렇지않다"], ["약간그렇다", "조금그렇다"], ["그렇다"], ["매우그렇다"]] },
  { id: "satis6", family: "satis", name: "만족(6점)", min: 1, max: 6, levels: [["매우불만족", "매우불만"], ["불만족", "불만"], ["약간불만족", "조금불만족", "약간불만"], ["약간만족", "조금만족"], ["만족"], ["매우만족"]] },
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
export const LABEL_SETS = [...[...BASE_SETS, ...EVEN_SETS].map(s => (FAMILY_WORDS[s.family] ? { ...s, words: FAMILY_WORDS[s.family] } : s)), ...WORD_SETS];
/** 자동 판별에 쓰는 묶음 — 중요도·아는 정도처럼 평가가 아닌 보기는 사용자가 고를 때만 쓴다 */
export const AUTO_SETS = LABEL_SETS.filter(s => !s.manual);
const MANUAL_SETS = LABEL_SETS.filter(s => s.manual);
/** 정도를 나눈 보기지만 자동으로 점수화하지 않는 묶음의 이름("중요"). 없으면 null */
export const manualScaleName = values => matchLabelSet(values, 0.9, MANUAL_SETS)?.set.name.replace(/\(.*$/, "") ?? null;

/**
 * 점수가 아닌 응답(모름·해당 없음) — '보통'(중간 점수)으로 채점하지 않고 결측으로 다룰 후보 (normLabel 형태)
 * 라벨 세트 일치율 계산에서 빼고, 자동 판별 결과의 결측 코드 후보(suggestMissing)로 돌려준다.
 */
export const MISSING_LABELS = new Set([
  "잘모르겠다", "잘모르겠음", "모르겠다", "모르겠음", "잘모름", "모름", "해당없음", "해당없다", "해당사항없음", "무응답", "응답안함", "응답하지않음",
  "notsure", "dontknow", "idontknow", "na", "notapplicable",
]);
/** 겪어 보지 않아 답할 수 없다는 보기 — 도움·만족 척도에서는 점수가 아니라 무응답이고, 횟수를 물은 문항에서는 가장 낮은 답이다 */
const NO_EXPERIENCE = /^(?!전혀|한번도|별로|거의)[가-힣]{0,12}(본|한|은|간|던)적(이|은)?없(다|음|어요|습니다|었다)$|^[가-힣]{0,8}경험(이|은)?없(다|음|어요|습니다|었다)$/;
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

const lookups = new WeakMap();
const lookupOf = set => {
  if (lookups.has(set)) return lookups.get(set);
  const lookup = new Map();
  lookups.set(set, lookup);
  set.levels.forEach((syns, i) => syns.forEach(s => { if (!lookup.has(s)) lookup.set(s, set.min + i); }));
  return lookup;
};

const readings = new Map(), NONE = new Map();
/** 보기 한 칸을 정도와 뜻으로 나눈 결과(같은 문구를 여러 묶음에서 되풀이해 읽지 않게 기억해 둔다) */
function reading(norm) {
  if (!readings.has(norm)) { if (readings.size > 20000) readings.clear(); readings.set(norm, readLabel(norm)); }
  return readings.get(norm);
}
/** 사전에 없는 문구의 점수: "아주 만족했어요" → 매우 만족 */
function wordLevel(norm, set) {
  if (!set.words) return undefined;
  const r = reading(norm), mid = !r.degree && set.words.mid.includes(r.stem);
  return levelOf(mid ? { ...r, neutral: true } : r, signOf(r.stem, set.words), set.max - set.min + 1) ?? undefined;
}
const levelled = (norm, set) => wordLevel(norm, set) !== undefined;
/**
 * '약간 그렇다'와 '그렇다'처럼 세기가 다른 보기가 한 점수로 겹치는가.
 * '잘 이해했다'는 '이해했다'가 함께 있으면 더 센 보기로 본다(strong 이 따로 있으면 겹침).
 */
function crowded(norms, set) {
  if (!set.words || set.max - set.min + 1 > 5) return false;
  const seen = new Set(norms.map(s => { const r = reading(s), sign = signOf(r.stem, set.words); return sign && `${sign}${r.degree || "plain"}`; }));
  return ["1", "-1"].some(s => seen.has(`${s}plain`) && seen.has(`${s}weak`)) || (seen.has("1well") && seen.has("1plain") && seen.has("1strong"));
}
/** 좋은 쪽만 '약간·보통 정도·매우'로 나눈 보기는 간격이 고르지 않아 점수로 바꾸지 않는다: 전혀 / 조금 / 그렇다 / 매우 */
function lopsided(norms, set) {
  if (!set.words || set.max - set.min + 1 < 6) return false;
  const all = norms.map(s => ({ ...reading(s), sign: signOf(reading(s).stem, set.words) })), has = (sign, degree) => all.some(r => r.sign === sign && (degree === undefined || r.degree === degree));
  return has(1, "weak") && has(1, "") && has(-1) && !has(-1, "weak") && !all.some(r => r.neutral);
}

/** 정리한 문구 → 점수(없으면 undefined). '잘 이해했다'는 '이해했다'가 함께 있으면 가장 센 보기로 본다 */
function scorer(norms, set) {
  const dict = lookupOf(set);
  if (!set.words) return s => dict.get(s);
  const good = s => signOf(reading(s).stem, set.words) === 1;
  let plain;
  return s => dict.get(s) ?? (reading(s).degree === "well" && good(s) && (plain ??= norms.some(x => !reading(x).degree && good(x))) ? set.max : wordLevel(s, set));
}
/** 서로 다른 원문 → { norm, n } */
function tally(values) {
  const m = new Map();
  for (const x of values) {
    if (x === null || x === undefined) continue;
    const v = String(x).trim(), e = v && m.get(v);
    if (e) e.n++; else if (v) m.set(v, { norm: normLabel(v), n: 1 });
  }
  return m;
}

/** 특정 세트로 값 매핑 (일치하는 문구만) → Map(원문 → 점수) */
export function mapWithSet(values, set) {
  const texts = [...tally(values)], score = scorer(texts.map(([, e]) => e.norm), set);
  return new Map(texts.map(([v, e]) => [v, score(e.norm)]).filter(([, n]) => n !== undefined));
}

/**
 * 값 목록에 가장 잘 맞는 라벨 세트
 *  1) 일치율 높은 순 2) 관측 보기 수가 세트 단계 수와 딱 맞는 세트(예: '보통' 없는 4단계 → 4점) 3) 사전 순서(5점 우선)
 * @returns {{set, map: Map<string, number>, coverage: number, distinct: number, ambiguous: boolean, missing: string[]} | null}
 *   mixed: 여러 문항의 응답을 합친 값이라 '조금 그렇다'와 '그렇다'가 함께 있어도 5점 척도로 볼 수 있다
 *   ambiguous: 5점으로 판정했으나 중간(보통) 응답이 없어 4점일 가능성도 있음
 *   three: 5점 척도의 가운데 세 보기일 가능성도 있는 3점 척도
 *   missing: 모름·해당 없음 등 결측 후보 원문(일치율 계산에서 제외)
 */
export function matchLabelSet(values, minCoverage = 0.8, sets = AUTO_SETS, { mixed = false } = {}) {
  {
    const lived = values.filter(v => v === null || v === undefined || !NO_EXPERIENCE.test(normLabel(v)));
    if (lived.length < values.length) {
      const r = matchLabelSet(lived, minCoverage, sets);
      if (r && !["freq", "have", "know"].includes(r.set.family)) return { ...r, missing: [...r.missing, ...new Set(values.filter(v => !lived.includes(v)).map(v => String(v).trim()))] };
    }
  }
  const all = [...tally(values)], missing = all.filter(([, e]) => MISSING_LABELS.has(e.norm)).map(([v]) => v);
  // 많이 나온 답부터 본다: 맞지 않는 묶음을 일찍 건너뛰려는 것으로 결과는 순서와 상관없다
  const texts = all.filter(([, e]) => !MISSING_LABELS.has(e.norm)), byCount = [...texts].sort((a, b) => b[1].n - a[1].n);
  if (!texts.length) return null;
  const total = texts.reduce((s, [, e]) => s + e.n, 0), cands = [], norms = [...new Set(texts.map(([, e]) => e.norm))];
  sets.forEach((set, order) => {
    const score = scorer(norms, set), scores = new Map();
    let miss = 0;
    for (const [v, e] of byCount) { const s = score(e.norm); if (s !== undefined) scores.set(v, s); else if ((miss += e.n) / total > 1 - minCoverage + 1e-9) return; }
    if ((!mixed && crowded(norms, set)) || (total >= 20 && lopsided(norms, set))) return;
    const map = new Map(texts.filter(([v]) => scores.has(v)).map(([v]) => [v, scores.get(v)]));
    // '관심 있다/없다'처럼 정도를 나타내는 보기가 없는 두 가지 답은 예·아니오로 본다
    if (set.words && !norms.every(s => (set.made ? NONE : lookupOf(set)).has(s) || !levelled(s, set)) && new Set(map.values()).size < 3 && !norms.some(s => reading(s).degree === "strong" && levelled(s, set))) return;
    const coverage = (total - miss) / total;
    // 3단계 세트는 '아주 좋음'처럼 다른 보기가 섞이면 5단계 보기의 일부일 수 있어 거의 다 맞을 때만 쓴다
    if (coverage >= (set.levels.length === 3 ? Math.max(minCoverage, 0.97) : minCoverage) && map.size && !(set.needN && (total < set.needN || new Set(map.values()).size < set.levels.length))) cands.push({ set, map, coverage, distinct: new Set(map.values()).size, order });
  });
  if (!cands.length) return null;
  // 모르는 보기가 남았으면 가운데 보기일 수 있어 4·6점으로 단정하지 않는다
  const full = c => (c.distinct === c.set.levels.length && (c.coverage === 1 || c.set.levels.length % 2) ? 1 : 0);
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
