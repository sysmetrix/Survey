// 열 역할 자동 판별 — 직원이 "데이터 설정" 화면에서 검토·수정하는 초안을 만든다
import { toNum, isBlank, halfWidth } from "../core/util.js";
import { matchLabelSet, leadingNumber, normLabel, isMissingLabel, manualScaleName, LABEL_SETS } from "./label-sets.js";
import { isGraded } from "./label-words.js";
import { optionRanks } from "./ordinal.js";
import { splitMulti, delimRe, pickDelimiter, unitNumber, isNoAnswer } from "./recode.js";

export const ROLES = {
  id: "응답자 ID", demographic: "응답자 특성", likert: "척도 문항", nps: "추천의향(NPS)",
  single: "선택형(하나 선택)", multi: "복수응답", text: "주관식", numeric: "숫자(연속형)", timestamp: "응답일시", ignore: "분석 제외",
};

const TIMESTAMP_RE = /타임스탬프|timestamp|응답\s*일시|제출\s*일시|응답\s*시간|작성\s*일시|제출\s*시간|제출\s*시각|시작\s*시간|완료\s*시간|submitted\s*at|submit\s*date|date\s*submitted|start\s*date|end\s*date|completed\s*at|created\s*at/i;
const ID_RE = /^\s*(id|#|no\.?|번호|순번|연번|학번|참여자\s*(번호|코드|id)|응답자\s*(번호|id)|고유\s*번호|(설문지?|사례|접수|일련)\s*번호|응답자|(강사|학생|기관|참가자)\s*코드|식별\s*번호|관리\s*번호|submission\s*id|respondent\s*id|response\s*id|network\s*id|token|response\s*type)\s*$/i;
const WEAK_ID_RE = /^\s*응답자\s*$|network\s*id|token|response\s*type/i; // 이름만으로는 ID 라고 볼 수 없는 메타 열(고유값일 때만 ID)
const PII_RE = /이름|성명|성함|실명|닉네임|별명|(참여자|참가자|학생|응답자|신청자|청소년|아동|자녀|보호자|학부모)\s*명(?![가-힣])|^\s*보호자\s*$|연락처|전화|휴대|핸드폰|뒷\s*번호|이메일|전자\s*메일|^\s*반\s*[\/·,]\s*번호|e-?mail|메일\s*주소|주소|생년월일|카카오/i;
/**
 * 제목에 '휴대폰'·'전화'·'이름'이 있어도 연락처나 이름을 적는 칸이 아닌 문항("휴대폰을 내려놓고 잠들기까지 몇 분", "전화 상담이 친절했다").
 * 답이 작은 숫자뿐이거나, 제목이 물음·의견이면서 같은 답이 되풀이되고 연락처처럼 생긴 답이 없을 때만 그렇게 본다
 */
function notPersonal(h, values) {
  if (/번호|뒷\s*자리|생년월일|아이디/.test(h)) return false;
  const v = values.map(x => String(x).trim());
  if (v.every(x => /^\d{1,3}(\.\d+)?\s*(점|분|시간|회|번)?$/.test(x))) return true;
  if (v.some(x => x.replace(/\D/g, "").length >= 7 || x.includes("@"))) return false;
  return v.length >= 10 && new Set(v).size <= Math.min(12, v.length * 0.4) && !/이름|성명|성함|실명|닉네임|별명|주소/.test(h) && (OPINION_RE.test(h) || QUESTION_RE.test(h) || /시간|정도|이유|용도/.test(h));
}
/** '동아리 이름'·'학교명'은 사람 이름이 아니다 */
const ORG_NAME_RE = /(동아리|학교|학원|기관|센터|단체|프로그램|강좌|시설|활동)\s*(의\s*)?(이름|명)/;
/** 개인정보·촬영 동의 문항과 입력 담당자용 열 */
const CONSENT_RE = /(개인\s*정보|초상권|정보\s*(제공|활용)|사진|촬영|영상).*동의|^\s*동의\s*(여부|서)?\s*$/;
const CONSENT_VALUE_RE = /^(네|예|아니[오요]?|(미|비)?동의(함|합니다|하지\s*않(음|습니다)|안\s*함)?|[oxyn○×]|yes|no|(네|예)[,\s]*동의(함|합니다)?)[.\s]*$/i;
const ADMIN_RE = /^\s*(비고|검수|입력자|입력\s*일(자|시)?|조사자|조사원|(입력자|담당자|조사자)?\s*메모|확인\s*(란|자)?|소계|합계|총계|총점|소요\s*시간|조사\s*일(자)?)\s*$/;
/** 횟수·시간처럼 크기를 적는 문항 */
const COUNT_RE = /횟수|경력|시간\s*\(\s*(분|시간)\s*\)|시간은|몇\s*시간|출석|일수|월\s*평균|평균\s*(시간|모임|횟수)|(?<!점)\s수\s*$|(?:명|인원|참가자)\s*수\s*$/;
const NPS_RE = /추천|권하고|권할/;
const DEMOG_RE = /^\s*(\d+[.)]\s*)?(성별|학년|연령(대)?|나이|지역|거주\s*지역|학교(급|명)?|소속|신분|구분|참여자\s*유형|유형|참여\s*(횟수|경로|기간|회차)|직업|가구\s*형태|학급|반|기수|회차|프로그램(명)?|참여\s*프로그램)\s*$/;
/** "귀하의 학년은 무엇입니까?", "올해 참여 횟수(회)"처럼 문장으로 물은 응답자 특성 */
const DEMOG_ASK_RE = /(성별|학년|나이|연령대?|거주지역?|거주\s*지역|학교\s*급|(참여|방문|이용)\s*(횟수|회차))\s*(은|는|이|가|을|를)?\s*($|[(\[:?？]|무엇|어떻게|어디|몇|선택|골라|고르|체크|표시|입력|적어|써)|몇\s*(번|회|살|세|학년|명|시간|차례)/;
/** 가정 형편은 사업에 대한 평가가 아니라 응답자를 나누는 특성이다 */
const WEALTH_RE = /(경제|생활)\s*(적\s*)?(수준|형편|상태|사정)|가정\s*형편|가계\s*소득|가구\s*소득/;
/** 참여 기간·이용 빈도처럼 집단을 나누는 데 쓰는 이름 */
const SPAN_RE = /몇\s*(년|번|회|기)|기간|횟수|빈도|경력|회차|차수|연차|나이|연령|학년|소득|경험\s*$/;
/** 얼마나 자주 했는지를 고른 보기 — 용돈·기간의 구간은 집단을 나누는 특성으로 둔다 */
const OFTEN_RE = /없|않|매일|자주|가끔|[주월]\s*\d/;
const isDemogHeader = h => (WEALTH_RE.test(h) && !/만족|도움|변화|달라/.test(h)) || DEMOG_RE.test(h) || (DEMOG_ASK_RE.test(h) && !/만족|도움|유익|적절|충분|수준|정도/.test(h));
/** 칸을 비우는 대신 적은 줄표·점 */
const isDash = v => /^\s*[-–—.·]+\s*$/.test(String(v));
const wordsOf = v => halfWidth(v).replace(/^\s*[(\[]?\s*[-+]?\d+(\.\d+)?\s*[)\].:]?\s*(점|회|번|명|살|세|시간|분|일|년|개|학년|급|원|%)?/, "").replace(/[\s()[\]]/g, "");
/** 번호 뒤에 뜻이 적힌 보기인가 ("1. 초등학교") */
const isWorded = v => typeof v === "string" && toNum(v) !== null && Number.isFinite(toNum(v)) && /[가-힣A-Za-z]{2}/.test(wordsOf(v));
/** 번호 순서와 보기 뜻이 반대인가 — "1. 매우 그렇다 … 5. 전혀 그렇지 않다" */
function reversedNumbers(ls) {
  const pts = [...ls.map].map(([raw, score]) => [toNum(raw), score]).filter(p => Number.isFinite(p[0]) && p[0] !== null);
  if (new Set(pts.map(p => p[0])).size === 1) return pts.every(([no, score]) => no !== score && no === ls.set.min + ls.set.max - score);
  return pts.some(([n1, s1]) => pts.some(([n2, s2]) => n1 < n2 && s1 > s2));
}
const YEAR_WORD_RE = /연도|년도/;
const BIRTH_YEAR_RE = /출생|생년|태어난/;
const TENURE_YEAR_RE = /시작|가입|입사|등록|활동\s*시작/;
const TEXT_RE = /의견|건의|바라는|좋았던|아쉬운|개선|자유|하고\s*싶은|이유|소감|제안|느낀\s*점|기타/;
const OVERALL_RE = /전반적|전체적|종합\s*만족|총체적|전체\s*만족|전반\s*만족/;
const MULTI_RE = /복수\s*(응답|선택|체크)|중복\s*(응답|선택|체크)|(모두|전부)\s*(고르|고른|골라|선택|체크|표시)|(최대\s*)?\d\s*(개|가지)(까지|만|를|을|씩)?\s*(고르|골라|선택|체크)|select\s*all|check\s*all/i;
/** 보기가 아니라 글로 답하게 한 문항 — 응답이 되풀이돼도 주관식으로 둔다 */
const OPEN_RE = /자유|적어|써\s*주|작성(?!자)|의견|건의|소감|제안|느낀\s*점|(좋았던|바라는|바랐던|아쉬운|아쉬웠던|불편한|개선할|개선이\s*필요한)\s*(점|사항|것|부분)|개선\s*(점|사항)|하고\s*싶은\s*(말|이야기)/;
/** 고른 답으로 대상을 나누기보다 답의 비율을 보는 문항('가장 좋았던 활동', '재참여 의향', '어떻게 알게 되었나요') */
const CHOICE_ASK_RE = /가장|제일|순위|필요|고칠|바꿀|의향|이유|희망|원하|선호|싶|알게|재참여|다시\s*참여|또\s*참여/;
const TRAIT_WORD_RE = /어떤\s*분|성별|학년|나이|연령|지역|거주|사는|학교|학급|소속|신분|직업|직급|학력|전공|유형|횟수|몇|경험|적이|어디(에)?서\s*(오|왔)|여부|유무|참여한\s*프로그램/;
const QUESTION_RE = /어떤|무엇|어떻게|어디|왜|나요|까요|습니까|[?？]\s*$/;
const isChoiceHeader = h => !isDemogHeader(h) && (CHOICE_ASK_RE.test(h) || (QUESTION_RE.test(h) && !TRAIT_WORD_RE.test(h)));
/** 정해 둔 보기에서 고른 답인가 — 되풀이되는 몇 가지 답이 대부분을 차지한다(‘기타’에 직접 쓴 답이 조금 섞여도 됨) */
function looksFixed(answers, n, maxOptions = 12) {
  if (n < 20 || !answers.length) return false;
  const counts = new Map();
  answers.forEach(v => { const s = String(v).trim(); counts.set(s, (counts.get(s) || 0) + 1); });
  const common = [...counts].filter(([, k]) => k >= Math.max(3, n * 0.04));
  return common.length >= 2 && common.length <= maxOptions && common.reduce((s, [, k]) => s + k, 0) >= answers.length * 0.75 && common.reduce((s, [v]) => s + v.length, 0) / common.length <= 25;
}
/** 쉼표가 든 보기("봉사시간, 스펙 때문에")는 조각이 늘 붙어 다니므로 한 보기로 되돌린 복수응답 보기 목록 */
export function multiOptions(values, delimiter = pickDelimiter(values)) {
  values = values.filter(v => !isNoAnswer(v));
  if (delimiter !== ",") return [...new Set(values.filter(v => !isBlank(v)).flatMap(v => splitMulti(v, delimRe(delimiter))))];
  const rows = values.filter(v => !isBlank(v)).map(v => String(v)), lists = rows.map(v => splitMulti(v)), count = new Map(), next = new Map();
  lists.forEach(ts => ts.forEach((t, i) => { count.set(t, (count.get(t) || 0) + 1); if (i + 1 < ts.length) { const k = `${t}\u0001${ts[i + 1]}`; next.set(k, (next.get(k) || 0) + 1); } }));
  const after = new Map();
  if (rows.length >= 20) for (const [k, c] of next) { const [a, b] = k.split("\u0001"); if (a !== b && c >= 5 && count.get(a) === c && count.get(b) === c && rows.some(r => r.includes(`${a}, ${b}`))) after.set(a, b); }
  const tails = new Set(after.values());
  const out = [...count.keys()].filter(t => !tails.has(t)).map(t => { const parts = [t]; while (after.has(parts.at(-1)) && parts.length < 6) parts.push(after.get(parts.at(-1))); return parts.join(", "); });
  // 묶은 보기가 따로 하나뿐이면 복수응답이 아니라 쉼표가 든 답일 수 있어 그대로 둔다
  return out.length >= 2 ? out : [...count.keys()];
}
const YESNO_RE = /여부|유무|예\s*\/\s*아니|O\s*\/\s*X|(있|했|였|았|었)(나요|습니까|는지)/i;
const OPINION_RE = /만족|도움|유익|친절|적절|흥미|편리|추천|좋|느끼|느낀|생각|수준|정도|다\s*[.*]?\s*(\([^)]*\)|\[[^\]]*\])?\s*$/;
const DATE_VALUE_RE = /^(\d{4}[./-]\s?\d{1,2}[./-]\s?\d{1,2}|\d{2}[./]\s?(1[0-2]|0?[1-9])[./]\s?(3[01]|[12]\d|0?[1-9])\.?$)/;

const ACT = "(?:교육|체험|상담|프로그램|수업|활동|캠프|참여|이용)(?:에)?\\s*(?:참여\\s*|받기\\s*)?";
const BEFORE = `${ACT}전(?:에는|에|의)?|(?:${ACT}(?:을|를)?\\s*)?(?:처음\\s*)?시작할\\s*때(?:의|에는)?|처음(?:의|에는)`, AFTER = `${ACT}후(?:에는|에|의)?`, NOW = "지금(?:의|은)?|현재(?:의|는)?";
const TIME_WORDS = [
  [new RegExp(`^(사전|${BEFORE}|pre)$`, "i"), "pre", false],
  [new RegExp(`^(사후|${AFTER}|post)$`, "i"), "post", false],
  [/^(이전|과거|참여\s*이전)$/i, "pre", true],
  [new RegExp(`^(${NOW}|참여\\s*이후)$`), "post", true],
];
const TIME_ANY = `사전|사후|이전|${BEFORE}|${AFTER}|${NOW}|pre|post`;
const PREFIX_RE = new RegExp(`^\\s*[\\[(<【]?\\s*(${TIME_ANY})\\s*[\\])>】]?\\s*[_\\-.:·,)\\s]+(.+)$`, "i");
const SUFFIX_RE = new RegExp(`^(.+?)\\s*(?:[_\\-]\\s*|\\s*[\\[(<【]\\s*)(${TIME_ANY})\\s*[\\])>】]?\\s*$`, "i");
/** 짝을 찾을 때는 '몇 점이었나요'와 '몇 점인가요'를 같게 본다 */
const sameTense = s => s.replace(/이었(나요|습니까)|였(나요|습니까)/g, "인가요").replace(/입니까/g, "인가요");

/** 사전/사후 표기 파싱 */
export function parseTime(header) {
  const h = String(header);
  let m = h.match(PREFIX_RE), word, rest;
  if (m) { word = m[1]; rest = m[2]; }
  else if ((m = h.match(SUFFIX_RE))) { word = m[2]; rest = m[1]; }
  if (!word) return null;
  const w = word.replace(/\s+/g, " ").trim();
  for (const [re, time, retro] of TIME_WORDS) {
    if (re.test(w)) return { time, retrospective: retro, pairKey: normKey(sameTense(rest)) };
  }
  return null;
}

/** '사전 안내가 충분했다'처럼 구분 기호 없이 띄어쓰기만 있어 시점 표시인지 확실하지 않은 헤더 */
const LOOSE_TIME_RE = new RegExp(`^\\s*(${TIME_ANY})[,\\s]\\s*[^\\s_\\-.:·)\\]>】]`, "i");
export const isLooseTime = header => LOOSE_TIME_RE.test(String(header)) && !!parseTime(header);

/** 문항 짝 비교용 키 */
export const normKey = s => String(s ?? "").replace(/^\s*(Q|문항|문)?\s*\d+(-\d+)?\s*[.)\]:]\s*/i, "").replace(/[\s?？.,·*]/g, "").toLowerCase();

/** "귀하의 성별을 선택해 주세요" → "성별" (표와 문장에 그대로 쓰면 '성별을 선택해 주세요에 따른 비교'가 되므로) */
const TRAIT_ASK_LABEL_RE = /^(?:(?:귀하|본인|당신|자신|참여자|응답자)(?:의|은|는)?\s*)?(성별|학년|연령대?|나이|거주\s*지역|학교급|소속|직업)\s*(?:은|는|이|가|을|를)?\s*(?:(?<=[은는])|무엇(?:입니까|인가요|이에요|인지)?|어떻게\s*되(?:나요|십니까|세요|시나요)|어디(?:입니까|인가요)|(?:선택|표시|체크|입력)\s*해?\s*(?:주세요|주십시오)|(?:골라|적어|써)\s*(?:주세요|주십시오))\s*[.?？]?$/;

/** 표시용 문항명 — 번호·필수 표시·물음표만 정리하고 내용은 자르지 않음(보고서에서 문항이 잘리지 않도록) */
export function shortLabel(header, { keepTime = false } = {}) {
  let h = String(header ?? "").trim();
  const grid = h.match(/^(.*?)\s*\[([^\]]+)\]\s*$/); // 구글폼 그리드 "질문 [행]"
  if (grid && grid[2].trim()) h = grid[2];
  const t = !keepTime && parseTime(h);
  if (t) h = h.match(PREFIX_RE)?.[2] ?? h.match(SUFFIX_RE)?.[1] ?? h;
  h = h.replace(/^\s*(\[필수\]|\(필수\)|\*|※)\s*/, "")
    .replace(/\s*(\(필수\)|\[필수\]|\(required\)|\*필수)\s*/gi, " ")
    .replace(/^\s*(Q|문항|문)?\s*\d+(-\d+)?\s*[.)\]:]\s*/i, "")
    .replace(/\s*[(\[][^()[\]]*(모두|복수|중복|최대|전부|\d\s*(개|가지))[^()[\]]*(선택|응답|체크|고르|골라|가능)[^()[\]]*[)\]]\s*$/, "")
    .replace(/\s*[?？]\s*$/, "")
    .replace(/\s*\*\s*$/, "")
    .trim();
  h = h.match(TRAIT_ASK_LABEL_RE)?.[1] ?? h;
  return h.length > 300 ? h.slice(0, 299) + "…" : h;
}

const PICK_RE = /^(.{2,}?)\s*(?:(?:최대\s*)?(?:\d+|한|두|세)\s*(?:개|가지)\s*(?:까지|만|씩)?)?\s*(?:을|를)?\s*(?:(?:모두|전부|하나만|(?:최대\s*)?\d+\s*(?:개|가지)\s*(?:까지|만|씩)?)\s*)?(?:선택|체크|표시|골라|고르|눌러)\s*(?:하여|해)?\s*(?:주\s*(?:세요|십시오)|주시기\s*바랍니다|하세요|하십시오|세요|십시오)\s*[.!]?$/;
const NOTE_RE = /\s*[(\[]\s*(?:보기\s*(?:는\s*)?\d+\s*번과\s*(?:같음|동일)|\d{1,3}\s*점(?:\s*(?:만점|척도))?|(?:최대\s*)?\d+\s*(?:개|가지)\s*(?:이내|까지)?(?:\s*선택)?)\s*[)\]]\s*$/;
/**
 * 표와 그래프에 쓸 이름에서 응답 방법 안내를 뺀다: 척도 설명 "(1점: 전혀 아니다 ~ 5점: 매우 그렇다)", "(100점 만점)", "…을 모두 골라 주세요"
 * 원래 제목은 header 에 그대로 남는다
 */
export function tidyLabel(label, role) {
  let s = String(label);
  if (["likert", "nps"].includes(role)) {
    s = s.replace(/\s*[(\[]([^()[\]]*)[)\]]\s*$/, (m, inner) => (headerScale(inner)?.text || SCALE_NOTE_RE.test(` ${m.trim()}`) ? "" : m)).replace(NOTE_RE, "");
    // 괄호 없이 뒤에 붙은 척도: "답답했던 정도 1(전혀)~10(아주 많이)", "잡무만 시켰다 1~5 (5 매우 그렇다)"
    s = s.replace(/\s+\d{1,2}\s*(?:\([^()]*\))?\s*[~∼–-]\s*\d{1,3}\s*점?\s*(?:\([^()]*\))?\s*$/, "");
  } else if (["single", "multi", "demographic"].includes(role)) {
    const t = s.replace(NOTE_RE, "").match(PICK_RE)?.[1]?.trim().replace(/(?:을|를)?\s*(?:순서|차례)대로$/, "").trim();
    // "해당되는 것을 모두 선택하세요"만 남거나 앞 문장이 따로 있으면 그대로 둔다
    if (t && t.length >= 3 && !/[.?？]\s|것$|항목$|보기$/.test(t)) s = t;
  }
  // "숙소은(는) 어땠나요" — 받침에 맞는 조사 하나만 남긴다
  s = s.replace(/([가-힣])(은\(는\)|이\(가\)|을\(를\))/g, (_, c, p) => c + ((c.charCodeAt(0) - 0xac00) % 28 ? p[0] : p[2]));
  s = s.replace(/\s*[?？]\s*$/, "").trim();
  return s.length >= 2 ? s : String(label);
}

/** 구글폼 그리드 헤더의 상위 질문 (영역 후보) */
export function gridParent(header) {
  const g = String(header ?? "").match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  return g && g[1].trim() ? g[1].trim().replace(/^\s*(Q|문항|문)?\s*\d+(-\d+)*\s*[.)]\s*/i, "") : null;
}

/** 헤더 텍스트로 연도 열의 의미(출생/활동시작) 추정. 매칭 안 되면 null */
export function detectYearKind(header) {
  const h = String(header ?? "");
  if (!YEAR_WORD_RE.test(h)) return null;
  if (BIRTH_YEAR_RE.test(h)) return "birth";
  if (TENURE_YEAR_RE.test(h)) return "tenure";
  return null;
}
export const YEAR_PLAUSIBLE_MIN = 1940;
export const yearPlausibleMax = () => new Date().getFullYear() + 1;

/**
 * 숫자 척도 열에 섞인 결측 코드 후보 — 9(나머지가 5 이하일 때), 99, 999, -1, -9 가
 * 응답의 10% 이하로만 나타나고, 그 값을 빼면 나머지가 0~10 정수 척도로 일관될 때만 후보로 본다.
 * @returns {{codes:string[], rest:number[]} | null}
 */
const MISSING_CODES = [9, 99, 999, -1, -9];
function missingCodeCandidates(finite, nNonBlank) {
  const isCode = (v, rest) => MISSING_CODES.includes(v) && (v !== 9 || Math.max(...rest) <= 5);
  let rest = finite.filter(v => !MISSING_CODES.includes(v));
  if (!rest.length) return null;
  const codes = [...new Set(finite.filter(v => isCode(v, rest)))];
  if (!codes.length) return null;
  rest = finite.filter(v => !codes.includes(v));
  if (!rest.length || !rest.every(Number.isInteger) || Math.min(...rest) < 0 || Math.max(...rest) > 10 || new Set(rest).size > 11) return null;
  if (finite.length - rest.length > nNonBlank * 0.1) return null;
  return { codes: codes.sort((a, b) => a - b).map(String), rest };
}

const SCALE_CANDIDATES = [[1, 4], [1, 5], [1, 7], [1, 10], [0, 4], [0, 5], [0, 10]];
/** 관측값 → 척도 범위 추정. values 를 주면 6점이 최고점으로 몰린 경우를 6점 척도로 본다(7점 척도라면 7이 하나도 없기 어려움) */
function inferScale(min, max, values = []) {
  const top = values.filter(v => v === 6).length;
  if (min >= 1 && max === 6 && top >= 3 && top / values.length >= 0.25) return { min: 1, max: 6 };
  for (const [a, b] of SCALE_CANDIDATES) if (min >= a && max <= b) return { min: a, max: b };
  return { min, max };
}

/**
 * 단일 열 판별
 * @returns {{role, scale?, labelMap?, options?, pii?, confidence:number, reason:string}}
 */
export function detectColumn(header, values) {
  const h = String(header ?? "");
  const nonBlank = values.filter(v => !isBlank(v));
  const n = nonBlank.length;
  if (!n) return { role: "ignore", confidence: 1, reason: "응답 없음" };
  const distinct = new Set(nonBlank.map(v => String(v).trim()));

  if (ADMIN_RE.test(h)) return { role: "ignore", confidence: 0.8, reason: "입력 담당자용 열" };
  if (CONSENT_RE.test(h) && nonBlank.every(v => CONSENT_VALUE_RE.test(String(v).trim()))) return { role: "ignore", confidence: 0.9, reason: "동의 확인 문항" };
  // '수업 시작 시간을 잘 지켰다'처럼 시간을 묻는 의견 문항은 응답일시가 아니다
  if ((TIMESTAMP_RE.test(h) && !(OPINION_RE.test(h) && matchLabelSet(nonBlank))) || nonBlank.filter(v => v instanceof Date || DATE_VALUE_RE.test(String(v))).length / n >= 0.9) {
    return { role: "timestamp", confidence: 0.95, reason: "응답일시 형식" };
  }
  // 중복이 섞여 있어도 이름이 ID 열이면 문항으로 분석하지 않는다(중복은 매칭 단계에서 알림)
  if (ID_RE.test(h) && (distinct.size >= n * 0.9 || !WEAK_ID_RE.test(h))) return distinct.size >= n * 0.9
    ? { role: "id", confidence: 0.95, reason: "ID 열 이름·고유값" }
    : { role: "id", confidence: 0.75, reason: `ID 열 이름 · 중복값 ${n - distinct.size}건 확인 필요` };
  if (PII_RE.test(h) && !ORG_NAME_RE.test(h) && !matchLabelSet(nonBlank) && !notPersonal(h, nonBlank)) return { role: "ignore", pii: true, confidence: 0.9, reason: "개인정보 추정 열 (매칭키로 사용 가능)" };

  // '복수응답·모두 선택' 문항은 "1, 3" 같은 숫자 코드라도 척도로 읽지 않는다
  const delimiter = pickDelimiter(nonBlank), tokens = nonBlank.flatMap(v => splitMulti(v, delimRe(delimiter)));
  const tset = new Set(tokens);
  if (MULTI_RE.test(h) && (tset.size <= 30 || looksFixed(tokens, n, 30)) && (tset.size <= tokens.length * 0.5 || nonBlank.some(v => /,|;|\n/.test(String(v)))) && !matchLabelSet(nonBlank)) {
    return { role: "multi", options: multiOptions(nonBlank, delimiter), delimiter, confidence: 0.85, reason: "복수응답 문항 이름" };
  }
  const circled = nonBlank.filter(v => /^[①-⑳][①-⑳\s,·]*[①-⑳]$/.test(String(v).trim())).length;
  if (circled >= Math.max(2, n * 0.1)) return { role: "multi", options: [...tset].sort(), delimiter, confidence: 0.75, reason: `번호 여러 개를 이어 쓴 응답 ${circled}건` };
  // "4회"와 4가 섞인 횟수·시간 칸
  const units = COUNT_RE.test(h) || /시간|수\s*$|몇\s*(분|번|회|일|명)|얼마|금액|비용/.test(h) ? [...distinct].filter(v => unitNumber(v, h) !== null && !Number.isFinite(Number(v))) : [], empty = [...distinct].filter(v => isMissingLabel(v) || isDash(v));
  if (units.length && nonBlank.some(v => Number.isFinite(Number(v))) && nonBlank.filter(v => units.includes(String(v).trim()) || Number.isFinite(Number(v)) || empty.includes(String(v).trim())).length >= n * 0.9) {
    return { role: "numeric", ...(empty.length ? { suggestMissing: empty } : {}), labelMap: Object.fromEntries(units.map(v => [v, unitNumber(v, h)])), confidence: 0.75, reason: "횟수·시간(단위가 섞인 숫자)" };
  }

  // '해당 없음'·'-' 같은 칸은 척도인지 가르는 비율에서 빼고, 결측 후보로 알려 준다(많이 섞여도 문항이 분석에서 사라지지 않게)
  const holes = [...new Set(nonBlank.filter(v => isMissingLabel(v) || isDash(v)).map(v => String(v).trim()))];
  const body = holes.length ? nonBlank.filter(v => !holes.includes(String(v).trim())) : nonBlank;
  if (holes.length && body.length >= 3 && body.length >= n * 0.3) {
    const det = withHeaderScale(h, detectScale(h, body), body);
    if (det && ["likert", "nps", "numeric"].includes(det.role)) {
      const codes = [...new Set([...(det.suggestMissing || []), ...holes])];
      return { ...det, suggestMissing: codes, reason: `${det.reason.replace(/ · 결측 (코드 )?후보.*$/, "")} · 결측 후보 ${codes.join(", ")}` };
    }
  }
  return withHeaderScale(h, detectScale(h, nonBlank), nonBlank) || detectWords(h, nonBlank, { tokens, tset, distinct, delimiter });
}

const GOOD_WORD = /만족|그렇|좋|우수|도움|충분|필요|높|동의|자주|항상|쉬|쉽|친절|편|최고|훌륭/, BAD_WORD = /불만|불편|않|아니|아님|없|나쁨|나쁘|나쁜|미흡|부족|못|반대|어렵|어려|전혀|힘듦|힘들|낮|싫|불필요|불친절/;
const good = s => GOOD_WORD.test(s) && !BAD_WORD.test(s), bad = s => BAD_WORD.test(s);
const SCALE_TEXT_RE = /(\d{1,2})\s*(점)?\s*[(=:.]?\s*([가-힣][가-힣\s]{0,14})?\s*[),\s]*(?:~|∼|-|–|—|→|⇒|…|\.{2,}|부터|에서)\s*(\d{1,2})\s*(점)?\s*[(=:.]?\s*([가-힣][가-힣\s]{0,14})?/;
/**
 * 제목에 적힌 척도 — "1점 매우 힘듦 ~ 10점 매우 편안함", "(1~10점)", "5점 만점", "1매우만족~5매우불만", 별점
 * @returns {{min:number|null, max:number, low:string, high:string, bestFirst:boolean, text:string}|null} min null: 적혀 있지 않음
 */
export function headerScale(header) {
  const h = halfWidth(header).replace(/[①-⑩]/g, c => ` ${"①②③④⑤⑥⑦⑧⑨⑩".indexOf(c) + 1}.`), make = (a, b, low, high, text) => {
    if (a > b) [a, b, low, high] = [b, a, high, low];
    return a <= 1 && b >= 3 && b <= 10 ? { min: a, max: b, low, high, bestFirst: good(low) && bad(high), text } : null;
  };
  const m = h.match(SCALE_TEXT_RE), low = (m?.[3] || "").trim(), high = (m?.[6] || "").trim();
  if (m && (m[2] || m[5] || ((good(low) || bad(low)) && (good(high) || bad(high))))) { const r = make(+m[1], +m[4], low, high, m[0]); if (r) return r; }
  // "1~5 (5 매우 그렇다)" — 범위 뒤에 한쪽 끝의 뜻만 적은 문항
  if (m && !low && !high) {
    const end = h.slice(m.index + m[0].length).match(/^[\s(\[,:]*(\d{1,2})\s*점?\s*[=:.]?\s*((?:매우|전혀|아주|가장)\s*[가-힣\s]+)/), word = end?.[2].trim();
    if (end && (+end[1] === +m[1] || +end[1] === +m[4])) { const first = +end[1] === +m[1], r = make(+m[1], +m[4], first ? word : "", first ? "" : word, m[0] + end[0]); if (r) return { ...r, bestFirst: first ? good(word) : bad(word) }; }
  }
  // "1.매우만족 2.만족 3.보통 4.불만 5.매우불만"
  const list = [...h.matchAll(/(\d{1,2})\s*[.)=:점]?\s*([가-힣][가-힣\s]*)/g)], at = list.findIndex((x, i) => +x[1] === 1 && list[i + 2] && +list[i + 1][1] === 2);
  if (at >= 0) {
    let end = at;
    while (list[end + 1] && +list[end + 1][1] === +list[end][1] + 1) end++;
    const a = list[at][2].trim(), b = list[end][2].trim();
    if ((good(a) && bad(b)) || (bad(a) && good(b))) { const r = make(1, +list[end][1], a, b, h.slice(list[at].index, list[end].index + list[end][0].length)); if (r) return r; }
  }
  const full = h.match(/(\d{1,2})\s*점\s*만점/);
  if (full && +full[1] >= 4 && +full[1] <= 10) return { min: null, max: +full[1], low: "", high: "", bestFirst: false, text: full[0] };
  return /별점/.test(h) ? { min: 1, max: 5, low: "", high: "", bestFirst: false, text: "" } : null;
}
/** 제목에 척도가 적혀 있고 응답이 그 안에 들면 응답에서 어림한 범위 대신 쓴다 */
function withHeaderScale(h, det, values) {
  if (!det || det.labelSetId || det.scaleFixed || !(det.role === "likert" || det.constant !== undefined || det.binary)) return det;
  const hs = headerScale(h);
  if (!hs) return det;
  const codes = (det.suggestMissing || []).filter(v => !(Number(v) >= (hs.min ?? 1) && Number(v) <= hs.max));
  const nums = values.filter(v => !codes.includes(String(v))).map(v => det.labelMap?.[String(v).trim()] ?? toNum(v)).filter(v => v !== null && Number.isFinite(v));
  const min = hs.min ?? (nums.includes(0) ? 0 : 1);
  if (!nums.length || nums.some(v => v < min || v > hs.max || !Number.isInteger(v))) return det;
  const { constant, binary, suggestMissing, ...rest } = det;
  return { ...rest, role: "likert", scale: { min, max: hs.max }, scaleFixed: true, confidence: Math.max(det.confidence, 0.8), ...(codes.length ? { suggestMissing: codes } : {}), reason: `제목에 적힌 척도 ${min}~${hs.max}점${codes.length ? ` · 결측 후보 ${codes.join(", ")}` : ""}` };
}

/** '지루했다'·'쉽게 포기한다'처럼 그렇다고 답할수록 좋지 않은 뜻인 문항 */
const NEG_STATE = /미룬다|미루(는\s*편|게\s*된|었다)|미뤘|실패(한다|했다|하는\s*편)|(다툰|싸운)\s*적|다퉜|자주\s*(다툰|싸운)다|지루(?!할\s*틈)|따분|힘들|힘듦|힘든\s*(편|정도)|벅찼|벅차|빡빡|무리(였|이)|번거[롭로]|(서류|업무)[가는이]\s*많|잡무|혼자라고|(길|오래)\s*기다|기다[리린][가-힣\s]*(길|오래)|(문제|불만)[이가]\s*(잦|많았)|일이\s*잦|쉴\s*틈이?\s*없|어려웠|어렵(다|게\s*느|나요|습니까|고)|어려움을\s*(느|겪)|불편|부담|외롭|외로[운웠움]|불안|우울|스트레스|짜증|피곤|지[치쳤쳐](다|는|었|고|$)|포기(하|한|해)|그만\s*(두고|하고|둘)|걱정|무섭|무서[웠운워]|두렵|답답|불쾌|소외|무시(당|하|한|받)|후회|실망|불공평|불친절|복잡(했|하|한)|헷갈|산만|싫|귀찮|시끄러|부족(했|하|함)|(재미|흥미|관심)(가|는|도)?\s*없|도움이\s*(안|되지\s*않)|잠들기\s*어려|잠을\s*(잘\s*)?못|못\s*(했|한)다|너무\s*(길|짧|많|적|빨|빠|느|어려|어렵|더|춥|추|시끄|좁|비싸|멀)/;
const NOT_NEG = /줄[어었]|줄이(?!\s)|줄(고|게)|덜\s|감소|해소|극복|이겨|견[디뎌]|참(고|을|아)|참았|사라|벗어|이해(할|한|해|하[게고려])|대처|해결|관리[할하]|조절|도와|돕|나아|예방|풀(렸|리|어|었|수)|수\s*있|(어도|더라도|해도|지만)|걱정해\s*(주|준)|(불편|부족|어려운|힘든)\s*(사항|점|친구|이웃|사람|부분)|없[었다이어애음는]|않/;
export function isNegativeItem(text) {
  let s = halfWidth(text);
  if (/(재미|흥미|관심)(가|는|도)?\s*없|쉴\s*(틈|시간)이?\s*없었?다|도움이\s*(안|되지\s*않)/.test(s) && !/않(지|은\s*것은)|없지\s*않/.test(s)) return true;
  s = s.replace(/(이유|까닭)\s*없이|할\s*일이\s*없[어고]/g, "")
    // "말이 통하지 않아 답답했다": 앞의 '않아·없어'는 까닭이고 뒤의 말이 문항의 뜻이다
    .replace(/[가-힣]+지\s*(않|못해)아?서?\s+(?=(답답|힘들|불편|불안|외로|외롭|어려웠|지쳤|지루|속상|걱정))|없어서?\s+(?=(답답|힘들|불편|불안|외로|외롭|어려웠|지쳤|지루|속상|걱정))/g, "");
  return NEG_STATE.test(s) && !NOT_NEG.test(s);
}
/** 제목 끝의 척도 설명 "(1=전혀 동의하지 않음, 7=전적으로 동의함)", "1(전혀)~10(아주 많이)" — 그 안의 '않음'·'없음'은 문항의 뜻이 아니다 */
const SCALE_NOTE_RE = /\s*[(\[]\s*\d{1,2}\s*점?\s*[=:.]?\s*([가-힣][가-힣\s]*?)\s*[,~∼–/-]+\s*\d{1,2}\s*점?\s*[=:.]?\s*([가-힣][가-힣\s]*?)\s*[)\]]\s*$|\s+\d{1,2}\s*\(([^()]*)\)\s*[~∼–-]\s*\d{1,2}\s*\(([^()]*)\)\s*$/;

/** 점수를 뒤집어야 높은 점수가 좋은 뜻이 되는가: "best-first"(제목에 1점이 가장 좋다고 적힘) | "negative"(부정적으로 묻는 문항) | null */
export function directionOf(col) {
  const h = String(col.header ?? ""), family = LABEL_SETS.find(s => s.id === col.labelSetId)?.family, hs = headerScale(h), rest = hs?.text ? halfWidth(h).replace(hs.text, " ") : h;
  if (/역\s*코딩|reverse[\s_-]*coded|recoded/i.test(h)) return null;
  const note = rest.match(SCALE_NOTE_RE), from = note?.[1] ?? note?.[3] ?? "", to = note?.[2] ?? note?.[4] ?? "";
  // 낮은 쪽이 '전혀·없음·아니다'이고 높은 쪽이 '매우·많이·동의'일 때만 설명을 떼고 문항의 뜻을 본다
  const text = note && /전혀|없|않|아니/.test(from) && /매우|아주|많이|전적|정말|동의함|그렇|항상/.test(to) && !/전혀|않|아니/.test(to) ? rest.replace(SCALE_NOTE_RE, "") : rest;
  const best = !col.labelSetId && !!hs?.bestFirst;
  // 만족도·도움·우수로 답한 문항은 문항 이름이 부정적이어도 답 자체가 좋고 나쁨을 나타낸다
  const agree = family === "bad" || (family ? /^(agree|freq)/.test(family) : !hs?.low || /그렇|아니|아님|않|동의|자주|없|항상|낮|높|전혀|많이|심함|심하/.test(hs.low + hs.high));
  // '전혀 불안하지 않다~매우 불안하다'는 보기 자체가 부정적이라 제목과 상관없이 뒤집는다
  const negative = family === "bad" || agree && (isNegativeItem(shortLabel(text)) || isNegativeItem(gridParent(text) || ""));
  return best === negative ? null : best ? "best-first" : "negative";
}

/** "(100점 만점)"이라고 적힌 평가 문항. 시험 점수는 만족도와 섞지 않도록 숫자로 둔다 */
const HUNDRED_RE = /(100|백)\s*점\s*(만점|척도|기준)|(?<!\d)0\s*점?\s*[~∼–-]\s*100\s*점/, EXAM_RE = /시험|성적|퀴즈|테스트|필기|실기|지식|정답|검사/;

/** 숫자·라벨 척도 판별 (아니면 null) */
function detectScale(h, nonBlank) {
  const n = nonBlank.length, distinct = new Set(nonBlank.map(v => String(v).trim()));
  if (HUNDRED_RE.test(h) && !EXAM_RE.test(h) && !COUNT_RE.test(h)) {
    const v = nonBlank.map(x => unitNumber(x) ?? toNum(x));
    // 10점 이하뿐이면 다른 척도로 답했을 수 있어 숫자로 둔다
    if (v.every(x => x !== null && x >= 0 && x <= 100) && Math.max(...v) > 10) return { role: "likert", scale: { min: 0, max: 100 }, scaleFixed: true, confidence: 0.85, reason: "제목에 적힌 척도 0~100점" };
  }
  if (WEALTH_RE.test(h) && isDemogHeader(h) && distinct.size <= 10 && nonBlank.some(v => toNum(v) === null)) return null;
  const ls = matchLabelSet(nonBlank);
  // 숫자형
  const numsAll = nonBlank.map(toNum);
  const finite = numsAll.filter(v => v !== null && Number.isFinite(v));
  const flipped = !!ls && nonBlank.some(isWorded) && reversedNumbers(ls);
  if (!flipped && finite.length / n >= 0.9) {
    const ints = finite.every(Number.isInteger);
    const min = Math.min(...finite), max = Math.max(...finite);
    const d = new Set(finite).size;
    const yearKind = detectYearKind(h);
    if (yearKind && ints) {
      const plausible = finite.filter(v => v >= YEAR_PLAUSIBLE_MIN && v <= yearPlausibleMax()).length;
      if (plausible / finite.length >= 0.9) {
        return { role: "demographic", yearKind, confidence: 0.85,
          reason: `${yearKind === "birth" ? "출생연도" : "활동 시작연도"} 열 이름 · 연도값(${min}~${max})` };
      }
    }
    // 출석·하루 평균 시간처럼 크기를 적은 문항은 집단이 아니라 평균을 본다
    if (COUNT_RE.test(h) && !OPINION_RE.test(h) && !/충분|적당|부족|길|짧/.test(h) && (!ints || (/출석|평균|시간은|몇\s*시간|수\s*$/.test(h) && d >= 3 && max > 5)) && !nonBlank.some(isWorded)) return { role: "numeric", confidence: 0.7, reason: "횟수·시간을 적은 숫자" };
    if (isDemogHeader(h) && d <= 20) return { role: "demographic", confidence: 0.7, reason: "응답자 특성 열 이름(숫자 코드)" };
    // 보기 뜻이 사전에 없고 의견을 묻는 문항도 아니면 번호를 점수로 쓰지 않는다("1. 초등학교, 2. 중학교")
    const worded = !ls && nonBlank.filter(isWorded).length / n >= 0.5;
    if (worded && !NPS_RE.test(h) && !OPINION_RE.test(h) && distinct.size <= 20) return { role: "demographic", confidence: 0.65, reason: `번호가 붙은 범주 ${distinct.size}개 — 점수로 볼 수 있으면 척도 문항으로 바꾸세요` };
    // 결측 코드(99·-1 등)가 소수 섞인 척도 문항: 코드를 빼고 척도 범위를 추정하고 결측 코드 후보로 알려 준다
    const mc = missingCodeCandidates(finite, n);
    if (mc && ints) {
      const rmin = Math.min(...mc.rest), rmax = Math.max(...mc.rest), rd = new Set(mc.rest).size;
      const tag = ` · 결측 코드 후보 ${mc.codes.join(", ")}`;
      if (NPS_RE.test(h) && (rmax >= 7 || rmin === 0)) return { role: "nps", scale: { min: 0, max: 10 }, suggestMissing: mc.codes, confidence: 0.8, reason: `추천의향 0~10점${tag}` };
      if (rd >= 2 || n < 5) return { role: "likert", scale: inferScale(rmin, rmax, mc.rest), suggestMissing: mc.codes, confidence: 0.75, reason: `정수 ${rmin}~${rmax}${tag}` };
    }
    if (ints && d <= 11 && min >= 0 && max <= 10) {
      if (NPS_RE.test(h) && (max >= 7 || min === 0)) return { role: "nps", scale: { min: 0, max: 10 }, confidence: 0.85, reason: "추천의향 0~10점" };
      // 1/2·0/1 두 값뿐인 '여부'형 문항(예=1, 아니오=2)은 만족도 점수로 환산하지 않는다
      if (d === 2 && max - min === 1 && (max === 1 || max === 2) && (YESNO_RE.test(h) || (n >= 20 && !OPINION_RE.test(h)))) {
        return { role: "demographic", binary: true, confidence: 0.55, reason: `두 값(${min}·${max})만 있는 문항 — 척도가 아닌 예/아니오형으로 추정` };
      }
      if (d >= 2 || n < 5) return { role: "likert", scale: inferScale(min, max, finite), confidence: worded ? 0.65 : 0.8, reason: worded ? `번호가 붙은 보기 ${min}~${max} — 번호가 클수록 좋은 뜻인지 확인하세요` : `정수 ${min}~${max}` };
    }
    if (ID_RE.test(h) || (ints && distinct.size === n && n > 10 && max - min + 1 === n)) return { role: "id", confidence: 0.6, reason: "연속 고유 번호" };
    // 모두 같은 점수를 준 의견 문항 — 척도 범위는 다른 문항을 보고 정함(adoptConstantItems)
    return { role: "numeric", confidence: 0.6, reason: "연속형 숫자", ...(ints && d === 1 && min >= 0 && max <= 10 && OPINION_RE.test(h) && !isDemogHeader(h) ? { constant: min } : {}) };
  }

  // 텍스트 라벨 척도
  if (ls) {
    const labelMap = Object.fromEntries(ls.map);
    // '잘 모르겠다'·'해당 없음' 등은 점수로 매기지 않고 결측 코드 후보로 알려 줌(지정 전에는 미변환 응답 → 무응답 처리)
    return { role: "likert", scale: { min: ls.set.min, max: ls.set.max }, labelSetId: ls.set.id, labelMap, labelAmbiguous: ls.ambiguous, ...(ls.missing.length ? { suggestMissing: ls.missing } : {}), confidence: flipped ? 0.65 : ls.ambiguous ? 0.7 : 0.85, reason: `라벨(${ls.set.name}) ${Math.round(ls.coverage * 100)}% 일치${flipped ? " · 번호와 보기 뜻이 반대라 뜻에 맞춰 점수화함" : ""}${ls.three ? " · 양 끝 답이 없음(3점/5점 확인 필요)" : ls.ambiguous ? " · '보통' 응답 없음(4점/5점 확인 필요)" : ""}${ls.missing.length ? ` · 결측 후보 ${ls.missing.join(", ")}` : ""}` };
  }
  const lead = nonBlank.map(leadingNumber);
  if (lead.filter(v => v !== null).length / n >= 0.9 && new Set(lead).size <= 11 && !TEXT_RE.test(h)) {
    const ln = lead.filter(v => v !== null);
    const labelMap = {};
    nonBlank.forEach((v, i) => { if (lead[i] !== null) labelMap[String(v).trim()] = lead[i]; });
    if (NPS_RE.test(h) && Math.max(...ln) >= 7) return { role: "nps", scale: { min: 0, max: 10 }, labelMap, confidence: 0.75, reason: "번호 붙은 추천의향" };
    if (!OPINION_RE.test(h) && distinct.size <= 20 && nonBlank.some(v => /[가-힣A-Za-z]{2}/.test(String(v)))) return { role: "demographic", confidence: 0.65, reason: `번호가 붙은 범주 ${distinct.size}개 — 점수로 볼 수 있으면 척도 문항으로 바꾸세요` };
    return { role: "likert", scale: inferScale(Math.min(...ln), Math.max(...ln), ln), labelMap, confidence: 0.75, reason: "번호가 붙은 보기" };
  }
  return null;
}

/** 쉼표가 든 답이 통째로 되풀이되고 그 조각이 다른 답에 나타나지 않으면, 쉼표가 들어간 보기 하나를 고른 것("친구, 지인 소개") */
function isSingleChoice(nonBlank, distinct) {
  const withComma = [...distinct].filter(v => splitMulti(v).length > 1);
  if (!withComma.length || nonBlank.filter(v => withComma.includes(String(v).trim())).length < withComma.length * 2) return false;
  const owner = new Map();
  for (const v of distinct) for (const t of new Set(splitMulti(v))) { if (owner.has(t)) return false; owner.set(t, v); }
  return true;
}

/** 복수응답·범주·주관식 판별 */
function detectWords(h, nonBlank, { tokens, tset, distinct, delimiter }) {
  const n = nonBlank.length;
  const catLimit = n < 20 ? Math.max(2, Math.ceil(n * 0.6)) : Math.min(20, n * 0.5);
  const fixed = looksFixed(nonBlank, n), fixedTokens = looksFixed(tokens, n, 30);
  // '이유'·'좋았던 활동'처럼 주관식에 흔한 말이 있어도 보기에서 고른 답이면 주관식으로 보지 않는다
  const open = (OPEN_RE.test(h) && !isDemogHeader(h) && !(/가장|제일/.test(h) && fixed)) || (TEXT_RE.test(h) && !(fixed || fixedTokens)), choice = isChoiceHeader(h) || (!isDemogHeader(h) && (isGraded([...distinct].filter(v => !isMissingLabel(v)).map(normLabel)) || (!SPAN_RE.test(h) && OFTEN_RE.test([...distinct].join("\n")) && !!optionRanks([...distinct])))) ? "single" : "demographic";
  if (!open && distinct.size >= 2 && (distinct.size <= catLimit || fixed) && isSingleChoice(nonBlank, distinct)) return { role: choice, confidence: 0.65, reason: `범주 ${distinct.size}개(쉼표가 들어간 보기)` };

  // 복수응답
  const withDelim = nonBlank.filter(v => splitMulti(v, delimRe(delimiter)).length > 1).length;
  if (withDelim / n >= 0.15 && !open) {
    if ((tset.size <= 30 && tset.size <= tokens.length * 0.5) || fixedTokens) {
      return { role: "multi", options: multiOptions(nonBlank, delimiter), delimiter, confidence: 0.7, reason: `구분자 포함 응답 ${Math.round(withDelim / n * 100)}%` };
    }
  }

  const avgLen = nonBlank.reduce((s, v) => s + String(v).length, 0) / n;
  if (!open && distinct.size >= 1 && ((distinct.size <= catLimit && avgLen <= 20) || (fixed && choice === "single"))) {
    const manual = choice === "single" && distinct.size <= 7 ? manualScaleName(nonBlank) : null;
    if (manual) return { role: "single", confidence: 0.7, reason: `‘${manual}’의 정도를 고른 답 — 좋고 나쁨의 평가가 아니어서 비율로 싣습니다. 점수로 보려면 역할을 척도로 바꾸세요` };
    return { role: distinct.size > 1 ? choice : "demographic", confidence: DEMOG_RE.test(h) ? 0.9 : 0.7, reason: choice === "single" ? `보기에서 하나를 고른 답 ${distinct.size}가지` : `범주 ${distinct.size}개` };
  }
  if (avgLen > 5 || open) return { role: "text", confidence: 0.8, reason: `평균 ${Math.round(avgLen)}자` };
  // 짧은 글자값이 대부분 서로 다르면 이름·별칭 등 개인을 가리키는 값일 수 있어 집단 구분에 쓰지 않는다
  if (n >= 3 && distinct.size > n * 0.6 && !DEMOG_RE.test(h) && QUESTION_RE.test(h) && !/누구|누가/.test(h)) return { role: "text", confidence: 0.6, reason: "짧게 쓴 답" };
  if (n >= 3 && distinct.size > n * 0.6 && !DEMOG_RE.test(h)) return { role: "ignore", confidence: 0.5, reason: "값이 대부분 서로 달라 개인 식별 정보일 수 있음" };
  return { role: distinct.size <= 20 ? "demographic" : "ignore", confidence: 0.4, reason: "판별 불확실" };
}

/** 응답자 모두가 같은 점수를 준 의견 문항을, 같은 자료의 다른 척도 문항에서 가장 흔한 범위로 되돌린다(전체 만족도 계산에서 빠지지 않게) */
export function adoptConstantItems(columns) {
  const counts = new Map();
  columns.filter(c => c.role === "likert" && c.scale).forEach(c => { const k = `${c.scale.min}-${c.scale.max}`; counts.set(k, (counts.get(k) || 0) + 1); });
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!common) return;
  const [min, max] = common[0].split("-").map(Number);
  columns.filter(c => c.constant !== undefined && c.constant >= min && c.constant <= max).forEach(c => {
    c.role = "likert"; c.scale = { min, max }; c.isOverall = isOverallHeader(c.header);
    c.reverse = REVERSE_RE.test(c.header);
    c.detected = { ...c.detected, role: "likert", confidence: 0.65, reason: `모두 ${c.constant}점 · 다른 문항과 같은 ${min}~${max}점 척도로 봄` };
  });
}
export const REVERSE_RE = /역\s*문항|역\s*채점|\(R\)|\[R\]/i;

/** 척도 범위 조화: 같은 시트 척도 문항 중 가장 흔한 범위로 맞춤 (예: 1~4만 관측된 5점 문항) */
export function harmonizeScales(columns) {
  const likert = columns.filter(c => c.role === "likert" && c.scale && !c.labelSetId && !c.scaleFixed);
  // 같은 자료의 10점 척도 문항에 0점이 있으면 1~10으로 추정한 문항도 0~10 척도로 본다
  if (likert.some(c => c.scale.min === 0 && c.scale.max === 10 && c.observedMax > 7)) likert.forEach(c => { if (c.scale.min === 1 && c.scale.max === 10) c.scale = { min: 0, max: 10 }; });
  const counts = new Map();
  likert.forEach(c => { const k = `${c.scale.min}-${c.scale.max}`; counts.set(k, (counts.get(k) || 0) + 1); });
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!common) return;
  const [cmin, cmax] = common[0].split("-").map(Number);
  likert.forEach(c => {
    // 5점이 넉넉히 나오고 6·7점이 없으면 5점 척도일 수 있어 7점으로 늘리지 않고 확인을 받는다
    if (c.scale.max === 5 && cmax > 5 && c.observedMax === 5 && c.observedTop >= 0.25) { c.scaleDoubt = true; return; }
    if (c.scale.min === cmin && c.scale.max < cmax && c.observedMax !== undefined && c.observedMax <= cmax) c.scale = { min: cmin, max: cmax };
  });
}

/** 관측 최고점이 척도 최고점과 같은 흔한 척도(5·7점, 0~10점)만 '확인된' 범위로 본다 */
const isFullScale = (scale, observedMax) => observedMax === scale.max && (scale.max === 5 || scale.max === 7 || scale.max === 10) && !(scale.min === 1 && scale.max === 10) && !(scale.min === 0 && scale.max === 5);

/**
 * 자동 판별한 사전·사후 짝의 척도 범위 통일 — 사전에 5점 응답이 없어 1~4로 추정된 경우 등.
 * 두 쪽 모두 최고점까지 관측된 서로 다른 척도(5점과 7점 등)는 실제로 다른 척도일 수 있어 그대로 두고 확인을 받는다.
 */
export function harmonizePairScales(columns) {
  const auto = columns.filter(c => c.role === "likert" && c.scale && !c.labelSetId && c.pairKey);
  for (const a of auto.filter(c => c.time === "pre")) {
    const b = auto.find(c => c.time === "post" && c.pairKey === a.pairKey);
    if (!b || (a.scale.min === b.scale.min && a.scale.max === b.scale.max)) continue;
    if (!!a.scaleFixed !== !!b.scaleFixed) { const [from, to] = a.scaleFixed ? [a, b] : [b, a]; if (!(to.observedMax > from.scale.max)) { to.scale = { ...from.scale }; to.scaleFixed = true; } continue; }
    if (a.scaleFixed) continue;
    const min = Math.min(a.scale.min, b.scale.min), max = Math.max(a.scale.max, b.scale.max);
    if ([a, b].some(c => c.scale.max < max && isFullScale(c.scale, c.observedMax))) continue;
    a.scale = { min, max }; b.scale = { min, max };
  }
}

/** 숫자 응답만으로 추정해 확인이 필요한 척도 범위 표시(scaleGuessed) — 같은 범위를 끝까지 쓴 문항이 하나라도 있으면 확인된 것으로 봄 */
export function markGuessedScales(columns) {
  const likert = columns.filter(c => c.role === "likert" && c.scale && !c.labelSetId);
  const same = (a, b) => a.scale.min === b.scale.min && a.scale.max === b.scale.max;
  likert.forEach(c => { if (!c.scaleFixed && (c.scaleDoubt || !likert.some(o => same(o, c) && (o.scaleFixed || isFullScale(o.scale, o.observedMax))))) c.scaleGuessed = true; });
}

export const isOverallHeader = h => OVERALL_RE.test(String(h ?? ""));
