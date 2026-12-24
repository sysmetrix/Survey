// 주관식 분석: 키워드·연어·감성/건의 분류·주제 코딩·대표 인용문 (규칙 기반)
import { maskPII, findPersonNames } from "../core/util.js";
import { responseId, cleanReview } from "./text-review.js";

const STOP = new Set("것 수 등 및 또 그리고 하지만 그러나 따라서 또한 즉 그래서 이 그 저 좀 너무 정말 진짜 매우 아주 조금 많이 더 잘 안 못 없음 없다 없습니다 있음 있다 특별히 특히 모든 이런 그런 저런 어떤 무엇 이번 다음 우리 저희 제가 제 나 내 때 중 위 후 전 통해 위해 대해 대한 관련 경우 때문 같은 같아요 같습니다 생각 생각합니다 합니다 했습니다 하는 해서 하고 하면 되는 되었다 되어 있어서 있었습니다 좋겠습니다 좋겠다 해주세요 주세요 프로그램에서 내가 제가 나는 저는 것이 것을 무엇인지 생각해 좋아 너무 있어서 되어 해서 하면서 수있 있고 없고 좀더 조금더 이번에 다음에 주세 와주세 해주세 하세 재밌 재밌었 재미있 좋았 있으".split(" "));
const ENDINGS = /(었습니다|았습니다|였습니다|했습니다|습니다|입니다|이에요|예요|었어요|았어요|했어요|해요|어요|아요|네요|군요|는데|지만|어서|아서|해서|으면|에서|에게|께서|까지|부터|처럼|보다|이랑|하고|으로|이나|라서|이라|이다|였다|했다|한다|하는|하게|했던|적인|스러운|스럽다|은|는|이|가|을|를|에|의|와|과|도|로|만|요|고|며|게|음|함)$/;

// 용언 활용형(키워드로 부적합) — 어간만 남은 짧은 형태 포함
const VERBAL = /(어요|아요|여요|니다|습니|겠|었|았|였|했|됐|면서|는데|해서|하면|싶|같아|좋겠|있는|없는|하는|되는|주세요|주셨|줬)$|^(되었|생겼|좋았|있었|없었|했으|하고|해주|되어)/;

export function tokenize(text) {
  return String(text ?? "")
    .replace(/[^가-힣a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .map(w => { let t = w.trim().toLowerCase(); for (let k = 0; k < 2 && t.length > 2; k++) { const s = t.replace(ENDINGS, ""); if (s === t || s.length < 2) break; t = s; } return t; })
    .filter(w => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w) && !VERBAL.test(w));
}

// 낱말 뒤 활용형까지 넓게 보되, 다른 뜻으로 자주 쓰이는 말은 조건을 붙인다
const POS = /좋(?!지|을)|만족|도움|유익|최고|친절|재미|재밌|잼있|꿀잼|즐거|즐겁|감사|고맙|고마[웠워]|편리|편하|편했|편해|유용|알차|보람|뿌듯|행복|기쁘|기뻤|흥미|신기|훌륭|멋지|멋졌|멋있|배울|배웠|배운|배우고|배워|알게|성장|자신감|소중|추천|유쾌|편안|따뜻|맛있|맛나|완벽|대박|짱|굿|뜻깊|뜻 깊|의미\s*있|인상\s*깊|풀렸|풀어\s*주|친해|잘\s*(가르|알려|챙겨|배우|설명|이해|지냈|쉬)|쉬웠|쉽게|이해(하기|가)?\s*(쉽|잘|돼|됐|되)|시간\s*가는\s*줄|최상|감동|다정|화기애애|기대\s*이상|집중이?\s*잘|사귀|사귈|(꿈|용기|목표|관심)[이가]?\s*(더\s*)?생[겼기]|할\s*수\s*있(었|어서)|설렜|설레|신났|신나|얻었|얻어|얻을\s*수\s*있|(또|다시|다음에도?|내년에도?|계속)\s*(꼭\s*|또\s*)?[가-힣]{0,6}\s*(참여할|참여하고\s*싶|참가하고\s*싶|올게|올래|오고\s*싶|갈래|가고\s*싶|할래|하고\s*싶|신청할)/g;
const NEG = /불편|어렵|어려[웠운움워]|부족|아쉽|아쉬[웠운움워]|힘들|힘든|힘듦|불만|실망|복잡|지루|심심했|심심해|미흡|짧았|짧아|짧은|짧고|짧음|길었|너무\s*(길|많|빨|빠|늦|멀|작|크|적|높|낮|비싸|오래)|빨랐|덥|더웠|더워|춥|추웠|추워|시끄|비좁|좁|약해|약했|늦게\s*(시작|끝|왔|도착|안내|알려)|늦었|별로|싫|귀찮|피곤|산만|적었(?!던)|더러|더럽|냄새|노잼|멀어|멀었|멀고|비싸|비쌌|무서웠|무서워|안\s*(들|보)[이렸려여]|혼란|헷갈|불친절|최악|답답|졸[렸려]|잠이\s*왔/g;
// 좋은 말을 뒤집는 표현 — 여기에 걸린 부분은 긍정으로 세지 않고 부정으로 센다
const NEGATED_POS = /안\s*(좋|친절|재미|재밌|편하|맛있)[가-힣]*|(좋|만족(스럽|하)?|유익하|재미있|재밌|즐겁|친절하|편하|편리하|유용하|흥미롭|알차|맛있|쉽|추천하고\s*싶)지(는|도|가)?\s*(않|못)[가-힣]*|(좋은|좋았던|유익한|재미있는|만족스러운|배운|배울|얻은|남는)\s*(점|것|거|게|부분)[이은도]?\s*(전혀|하나도|별로)?\s*없[가-힣]*|도움이?\s*(전혀\s*|별로\s*)?(안|되지\s*(는\s*)?않)\s*[가-힣]*|재미(가|는|도)?\s*(전혀\s*|하나도\s*|별로\s*)?없[가-힣]*|유익하지\s*않[가-힣]*|맛(이|은|도)?\s*없[가-힣]*|이해(가|를|도|하기)?\s*(잘\s*|전혀\s*)?(안|못)\s*[가-힣]*|(다시는|두\s*번\s*다시)\s*[가-힣\s]*(안|않|싫)[가-힣]*|[하오가]고\s*싶지\s*않[가-힣]*/g;
// 나쁜 말을 뒤집는 표현 — 부정으로 세지 않는다('하나도 안 지루했다', '덥지 않아서')
const NEGATED_NEG = /안\s*(지루|심심|어려|힘들|불편|덥|더[웠워]|춥|추[웠워]|피곤|무서)[가-힣]*|(덥|춥|지루하|심심하|불편하|어렵|힘들|피곤하|시끄럽|무섭|좁|길|짧|복잡하|부족하)지(는|도)?\s*않(?!았으면|으면)[가-힣]*|(불편함|어려움|부족함|지루함|아쉬움)\s*없이|(지루|심심)할\s*(틈|새)[이도]?\s*없[가-힣]*/g;
const SUGGEST = /(했으면|하면\s*좋겠|주셨으면|줬으면|(?<!추천해\s?)주세요|주시길|주십시오|바랍니다|바래요|바라요|바람(?![가-힣])|필요합니다|필요해요|필요하다|필요(함)?[.!\s]*$|필요했|필요할\s*것|필요해\s*보|늘려|늘었으면|늘렸으면|개선|추가(해|되|했)|더\s*많(?!은\s*(것|걸|도움)|이\s*(배|알|얻|친))|더\s*길|확대|다양했으면|있었으면|생겼으면|(으면|면)\s*(더\s*)?(좋겠|좋을|좋았을|합니다|해요|하는\s*바람|한다)|좋겠습니다|좋겠어요|좋겠다|(해야|있어야|되어야|돼야)\s*(할|될|합|해|한|돼)|건의(합|드)|(?<!하)도록\s*해\s*(주|줘)|해\s*줘(요|$))/;
// '다음에는 ○○도 해 보고 싶다'는 새 활동을 바라는 말이고, '다음에도 또 하고 싶다'는 만족의 말이다
const WISH_NEW = /다음(에는|엔|번에는|번엔)[^.!?]*(고\s*싶|보고\s*싶)/;
const CONTRAST = /(지만|는데도?|으나|긴\s*하나|그래도|하지만|그러나|그런데|근데|다만|빼고는|빼면)[\s,]+/g;

// '불편한 점이 없었다'·'어렵지 않았다' — 불만의 부정(불만이 아님). '없었으면 좋겠다'(바람)와 '개선된 점이 없다'(불만)는 제외
const NO_COMPLAINT = /(별로|전혀|그다지|크게|딱히)?\s*(개선(?!된|되)|불편|부족|아쉬[운웠움]|어려[운웠움]|힘[든들]|미흡|불만|단점|문제|안\s*(되|좋|맞))[가-힣]{0,4}(\s*할)?(\s*(점|사항|것|부분|거|게|건))?(은|는|이|가|도|을)?\s*(전혀|딱히|특별히|별로|하나도|거의|따로)?\s*(없(?!었으면|으면|도록|게\s*해)|못\s*느|느끼지\s*(못|않))[가-힣]*|(별로|전혀|그다지|크게|딱히)?\s*(불편하|어렵|힘들|부족하|지루하|아쉽|복잡하)지(는|도)?\s*않(?!았으면|으면|도록|게\s*해)[가-힣]*/g;
const NONE_WHOLE = /^(추가|건의|기타|특이|바라는|바랄|하고\s*싶은)[가-힣]{0,3}\s*(점|사항|것|말|의견|내용)?[은는이도]?\s*(전혀|딱히|특별히|별로|따로)?\s*(없음|없습니다|없어요|없었습니다|없었어요|없다)[.!~\s]*$/;

const NONE_SHORT = /^((해당|할\s*말|의견|생각나는\s*것)\s*(사항\s*)?)?(없음|없습니다|없어요|없다|없었어요|없었습니다|(딱히|특별히|별로|전혀|아직|별)[가-힣]{0,2}\s*(없음|없습니다|없어요|없었어요|없었습니다|없다)?|x|X|-|\.|무)[.!~\s]*$/;
/** 긍정·부정 표현을 세고, 수가 같으면 '~지만' 뒤나 나중에 나온 말로 판단한다 */
function tone(text) {
  let s = text, neg = 0, last = null, fine = 0;
  const count = (re, sign) => { let n = 0; s = s.replace(re, (m, ...a) => { const at = a.find(x => typeof x === "number"); n++; if (!last || at > last.at) last = { at, sign }; return "□".repeat(m.length); }); return n; };
  neg += count(NEGATED_POS, -1);
  s = s.replace(NEGATED_NEG, m => { fine++; return "□".repeat(m.length); });
  neg += count(NEG, -1);
  const pos = count(POS, 1) || (fine && !neg ? 1 : 0);   // 나쁘지 않았다는 말뿐이면 긍정
  return { pos, neg, last: last?.sign || 0 };
}

/** 감성/유형 분류: positive | negative | suggestion | neutral | none */
export function classify(text) {
  let s = String(text ?? "").replace(/불만족|불친절/g, "불만"); // '만족'·'친절'로 잘못 세지 않도록
  if (NONE_WHOLE.test(s.trim()) || NONE_SHORT.test(s.trim())) return "none";
  const rest = s.replace(NO_COMPLAINT, " ");
  if (rest !== s) {
    // 불만이 없다는 말만 있으면 '없음'과 같고, 뒤에 다른 말이 있으면 그 말로 판단(부정적인 말이 없으면 긍정)
    if (rest.replace(/[^가-힣a-zA-Z0-9]/g, "").length < 2) return "none";
    s = rest;
    if (!SUGGEST.test(s) && !tone(s).neg) return "positive";
  }
  if (SUGGEST.test(s) || WISH_NEW.test(s)) return "suggestion";
  const t = tone(s);
  if (t.pos && t.neg) {
    const cut = [...s.matchAll(CONTRAST)].at(-1), after = cut ? tone(s.slice(cut.index + cut[0].length)) : null;
    if (after && !!after.pos !== !!after.neg) return after.pos ? "positive" : "negative";
    if (t.pos === t.neg) return t.last > 0 ? "positive" : "negative";
  }
  return t.pos > t.neg ? "positive" : t.neg > t.pos ? "negative" : "neutral";
}

export const DEFAULT_THEMES = [
  { id: "content", name: "프로그램 내용", keys: ["내용", "체험", "주제", "수업", "교육", "실습", "만들기", "게임", "탐색", "직업", "종류", "다양", "강의", "커리큘럼"] },
  { id: "staff", name: "강사·운영진", keys: ["강사", "선생님", "쌤", "멘토", "진행", "설명", "친절", "운영진", "담당자", "선생"] },
  { id: "facility", name: "시설·환경", keys: ["시설", "장소", "공간", "환경", "교실", "냉방", "난방", "에어컨", "화장실", "주차", "의자", "책상", "넓", "좁"] },
  { id: "time", name: "운영시간·일정", keys: ["시간", "일정", "기간", "회차", "시간이 짧", "기간이 짧", "짧았", "짧아", "짧은", "길었", "길어", "너무 길", "요일", "방학", "주말", "평일", "늦게", "일찍"] },
  { id: "access", name: "홍보·신청·접근성", keys: ["홍보", "안내", "신청", "접수", "교통", "거리", "위치", "공지", "알림", "문자", "연락"] },
  { id: "peer", name: "참여자·관계", keys: ["친구", "또래", "팀", "모둠", "협력", "소통", "관계", "사람들", "형", "언니", "동생"] },
  { id: "growth", name: "성장·효과", keys: ["도움", "배움", "배웠", "알게", "자신감", "진로", "꿈", "성장", "변화", "경험", "깨달", "생각하게"] },
  { id: "supply", name: "간식·재료·비용", keys: ["간식", "식사", "음식", "재료", "준비물", "비용", "상품", "기념품", "선물", "물품"] },
];

// 짧은 주제 낱말이 다른 낱말 속에서 잡히지 않게 지우고 찾는다(유형·형태 → 형, 스팀 → 팀, 길잡이 → 길, 시야를 넓히다 → 넓)
const NOT_THEME = /유형|형태|형식|모형|대형|소형|인형|균형|스팀|길잡이|길라잡이|갈\s*길|진로의\s*길|넓[히혔힐혀]|시간\s*가는\s*줄|연락처|현장감|재료비/g;
export function themesOf(text, themes = DEFAULT_THEMES) {
  const s = String(text ?? "").replace(NOT_THEME, " ");
  return themes.filter(t => t.keys.some(k => s.includes(k))).map(t => t.id);
}

/** 좋았던 점을 물은 문항에서는 '어려웠지만 재밌었다' 같은 답을 개선 요구로 세지 않는다 */
export const isPraiseQuestion = h => /좋았던|기억에\s*남|인상\s*깊|달라진|변화된|배운\s*점|도움이?\s*(된|되었던)/.test(h) && !/아쉬|불편|개선|바라|나빴|힘들|어려웠|부족/.test(h);
const typeIn = (type, text, praise) => (praise && type === "negative" && !/없|별로|안\s|않|실망|최악|불친절/.test(text) ? "neutral" : type);

/** 담당자가 고른 대표 의견은 자동으로 고르는 수(3건)를 넘어도 이만큼까지 싣는다 */
export const MAX_PICKED = 5;

/**
 * @param {(string|null)[]} values
 * @param {{groups?: (string|null)[], themes?: any[], maxQuotes?: number, review?: object}} opts  review: 담당자가 고친 유형·주제·대표 의견(text-review.js)
 */
export function textAnalysis(values, { themes = DEFAULT_THEMES, maxQuotes = 3, groups = null, review = null, praise = false } = {}) {
  const edits = cleanReview(review), themeIds = new Set(themes.map(t => t.id));
  const items = values.map((v, i) => ({ i, text: v === null ? null : String(v).trim() })).filter(x => x.text && (x.text.length >= 2 || /^(?![무네예음])[가-힣]$/.test(x.text)));
  // 어느 응답에서든 직함과 함께 나온 이름은 다른 응답에서 직함 없이 나와도 가린다
  const names = [...new Set(items.flatMap(x => findPersonNames(x.text)))];
  const mask = t => maskPII(t, names);
  const responses = items.map(x => {
    const id = responseId(x.text), e = edits[id] || {}, autoType = typeIn(classify(x.text), x.text, praise), autoThemes = themesOf(x.text, themes);
    return { ...x, id, autoType, autoThemes, type: e.type || autoType, themes: e.themes ? e.themes.filter(t => themeIds.has(t)) : autoThemes, quote: e.quote || 0, reviewed: !!(e.type || e.themes) };
  }).map(x => ({ ...x, tokens: tokenize(mask(x.text).replace(/[가-힣]○○|[\d*]+-\*+(-\*+)?|\*{3}@\*{3}/g, " ")) })); // 가린 이름·연락처는 키워드에서도 제외
  const substantive = responses.filter(r => r.type !== "none");
  const freq = new Map(), bigram = new Map();
  substantive.forEach(r => {
    new Set(r.tokens).forEach(t => freq.set(t, (freq.get(t) || 0) + 1)); // 문서 빈도
    for (let k = 0; k + 1 < r.tokens.length; k++) { const b = `${r.tokens[k]} ${r.tokens[k + 1]}`; bigram.set(b, (bigram.get(b) || 0) + 1); }
  });
  const keywords = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([word, n]) => ({ word, n, pct: n / Math.max(1, substantive.length) * 100 }));
  const bigrams = [...bigram.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([pair, n]) => ({ pair, n }));
  const types = { positive: 0, negative: 0, suggestion: 0, neutral: 0, none: 0 };
  responses.forEach(r => { types[r.type]++; });
  const themeStats = themes.map(t => {
    const rs = substantive.filter(r => r.themes.includes(t.id));
    return { id: t.id, name: t.name, n: rs.length, pct: rs.length / Math.max(1, substantive.length) * 100, positive: rs.filter(r => r.type === "positive").length, negative: rs.filter(r => r.type === "negative" || r.type === "suggestion").length };
  }).filter(t => t.n > 0).sort((a, b) => b.n - a.n);
  // 미리 정한 8개 주제 키워드에 하나도 걸리지 않은 응답 — 얼마나 놓치고 있는지 그대로 보여줌(분류 신뢰도 투명성)
  const unclassified = substantive.filter(r => r.themes.length === 0).length;

  // 대표 인용문: 15~150자, 키워드 점수 높은 순, 개인정보 마스킹
  const kwScore = new Map(keywords.map((k, idx) => [k.word, 30 - idx]));
  const isImprove = r => r.type === "negative" || r.type === "suggestion";
  const rank = (list, n, byTheme = false) => {
    const seen = new Set();
    return list.filter(r => r.quote > 0 || (!r.quote && r.text.length >= 10 && r.text.length <= 150))
      .map(r => ({ r, s: (r.quote > 0 ? 1e6 : 0) + r.tokens.reduce((s, t) => s + (kwScore.get(t) || 0), 0) / Math.sqrt(r.tokens.length || 1) / (byTheme ? Math.max(1, r.themes.length) : 1) }))
      .sort((a, b) => b.s - a.s)
      .filter(x => { const k = x.r.text.replace(/\s+/g, ""); if (seen.has(k)) return false; seen.add(k); return true; })
      .filter((x, i) => i < n || (x.r.quote > 0 && i < MAX_PICKED)).map(x => mask(x.r.text));
  };
  const pick = type => rank(substantive.filter(r => (type === "improve" ? isImprove(r) : r.type === type)), maxQuotes);
  const themeQuotes = Object.fromEntries(themes.map(t => [t.id, rank(substantive.filter(r => isImprove(r) && r.themes.includes(t.id)), 2, true)]));

  let byGroup = null;
  if (groups) {
    const names = [...new Set(items.map(x => groups[x.i]).filter(g => g !== null))];
    byGroup = names.map(g => {
      const rs = substantive.filter(r => groups[r.i] === g);
      const f = new Map();
      rs.forEach(r => new Set(r.tokens).forEach(t => f.set(t, (f.get(t) || 0) + 1)));
      return { group: g, n: rs.length, keywords: [...f.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([word, n]) => ({ word, n })) };
    });
  }

  return {
    nTotal: values.length, nAnswered: items.length, nSubstantive: substantive.length,
    avgLength: items.length ? items.reduce((s, x) => s + x.text.length, 0) / items.length : 0,
    types, keywords, bigrams, themes: themeStats, unclassified,
    quotes: { positive: pick("positive"), improve: pick("improve") }, themeQuotes,
    nReviewed: responses.filter(r => r.reviewed && r.type + r.themes !== r.autoType + r.autoThemes).length, themeList: themes.map(t => ({ id: t.id, name: t.name })),
    responses: responses.map(({ id, text, type, themes: th, autoType, autoThemes, quote, reviewed }) => ({ id, text: mask(text), type, themes: th, autoType, autoThemes, quote, reviewed })),
    byGroup,
  };
}
