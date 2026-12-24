// 공통 유틸리티 (DOM 비의존 — Node 테스트 가능)

/** 전각 숫자·기호(５．（ ）)를 반각으로 — 한글 입력기로 친 숫자가 글자로 읽히지 않게 */
export const halfWidth = s => String(s ?? "").replace(/[\uFF01-\uFF5E]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));

/** 결측 판정: null/undefined/빈 문자열/공백 */
export const isBlank = v => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/**
 * 셀 값을 숫자로 변환. 결측은 null, 숫자가 아니면 NaN.
 * "4", 4, "4점", "5 (매우 그렇다)", "  3 " → 숫자
 * 쉼표는 천 단위 구분("1,234")일 때만 뗀다 — 복수응답 코드 "1,3"·"1, 3" 은 숫자가 아님(NaN)
 */
export function toNum(v) {
  if (isBlank(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return NaN;
  let s = halfWidth(v).trim();
  if (/^[-+]?\d{1,3}(,\d{3})+(?!\d|\s*,)/.test(s)) s = s.replace(/,/g, "");
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = s.match(/^([-+]?\d+(?:\.\d+)?)\s*(?:점|\(|\.|\)|$|\s(?!\s*\d))/);
  return m ? Number(m[1]) : NaN;
}

/** 유효 숫자만 추출 */
export const nums = arr => arr.map(toNum).filter(v => v !== null && !Number.isNaN(v));

/** HTML 텍스트/속성 이스케이프 */
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** 반올림 (부동소수 보정) */
export function round(x, d = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return x;
  const f = 10 ** d;
  // 51.25 가 부동소수로 51.24999… 가 되어 한 단계 낮게 적히지 않도록 유효숫자 13자리에서 정리한 뒤, 음수도 같은 크기로(0에서 멀어지게) 반올림
  const v = Math.abs(x * f), r = v < 1e12 ? Math.round(Number(v.toPrecision(13))) : Math.round(v);
  return Math.sign(x) * r / f || 0;
}

/** 고정 소수 문자열 (결측은 "-") */
export const fmt = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(x)) ? "-" : round(x, d).toFixed(d);

/** 백분율 문자열 */
export const pct = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x)) ? "-" : round(x, d).toFixed(d) + "%";

/** p값 표기 (p<.001 형식) */
export function fmtP(p) {
  if (p === null || p === undefined || !Number.isFinite(p)) return "-";
  if (p < 0.001) return "<.001";
  return p.toFixed(3).replace(/^0/, "");
}

/** 유의성 별표 */
export const stars = p => p === null || !Number.isFinite(p) ? "" : p < 0.001 ? "***" : p < 0.01 ? "**" : p < 0.05 ? "*" : "";

/** 문자열 해시 (FNV-1a 32bit, 16진) */
export function hash(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** 시드 고정 난수 (mulberry32) — 데모·샘플 재현용 */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 배열 그룹핑 */
export function groupBy(arr, keyFn) {
  const m = new Map();
  arr.forEach((x, i) => { const k = keyFn(x, i); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
  return m;
}

/** 중복 제거 (등장 순서 유지) */
export const uniq = arr => [...new Set(arr)];

/** 편집거리 (Levenshtein) */
export function editDistance(a, b) {
  a = String(a); b = String(b);
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/** 날짜 → "2026. 9. 13.(금)" 형식 (공문서 표기) */
export function koDate(d = new Date()) {
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${WEEKDAY[d.getDay()]})`;
}

/** 직접 입력한 작성일에 "(요일)" 붙이기 (이미 있거나 날짜로 읽히지 않으면 그대로) */
export function withWeekday(text) {
  const s = String(text ?? "").trim();
  if (!s || /\([일월화수목금토]\)/.test(s)) return s;
  const m = s.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return s;
  const [y, mo, day] = [+m[1], +m[2], +m[3]];
  const d = new Date(y, mo - 1, day);
  if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== day) return s;
  return `${s}(${WEEKDAY[d.getDay()]})`;
}

// ── 이름 추정(보수적): 흔한 성 + 이름에 흔한 두 글자이면서 직함·호칭이 바로 붙어 있을 때만 이름으로 본다 ──
const SURNAME = "[김이박최정강조윤장임한오서신권황안송류유홍전고문손양배백허남심노곽성차주우구민진엄채원방]";
const GIVEN1 = "[가강건경관광규근기나남다대도동두라래려리명무문미민범병보봉빈상서선설성세소수숙순슬승시신아안애연영예옥온용우욱운원유윤율은의이인일재정제종주준중지진찬창채철초춘충치태하한해향현형혜호홍화환효훈휘희]";
const GIVEN2 = "[강건경겸관광규근기나남담라람랑린명문미민별범봉비빈빛상서석선섭성세솔솜수숙순슬승식신아안애연열영예옥온용우욱웅원윤율은인일재전정제종주준중지진찬채천철태택하헌혁현형혜호홍화환훈휘희]";
const NAME = `${SURNAME}${GIVEN1}${GIVEN2}`;
const NOT_NAME = new Set("전문성 진정성 안정성 공정성 주도성 유동성 유용성 연계성 유연성 정해진 유치원 임원진 유명인 주인공 문화재 안정화 이상형 이주민 전시기 조기에 고정하 이용수 신기하 유용하 이해하 정리하 안전하".split(" "));
const TITLE_BEFORE = "(?:담임(?:\\s*선생님)?|담당(?:자|\\s*선생님)?|선생님|쌤|강사님?|멘토님?|팀장님?|반장|이름은|이름\\s*:|성명\\s*:?)";
const TITLE_AFTER = "(?:선생님|선생|쌤|샘|강사|멘토|팀장|담당자|주임|학생|님|씨|누나|언니|오빠|형(?=$|[^가-힣]|이|은|한|님|과|도|하|께)|군(?![가-힣])|양(?![가-힣]))";
const NAME_END = "(?=$|[^가-힣]|은|는|이|가|을|를|께|에게|한테|와|과|랑|이랑|하고|의|도|님|쌤|샘|선생|씨|로|으로|입니다|이에요|예요)";
const NAME_RES = [
  new RegExp(`(?<![가-힣])${TITLE_BEFORE}\\s*(${NAME})${NAME_END}`, "g"),
  new RegExp(`(?<![가-힣])(${NAME})\\s*${TITLE_AFTER}`, "g"),
];

/** 글 속에서 직함·호칭과 함께 적힌 사람 이름(추정) 목록 — 예: "담임 김민수", "김민수 선생님" */
export function findPersonNames(text) {
  const s = String(text ?? ""), found = new Set();
  for (const re of NAME_RES) for (const m of s.matchAll(re)) if (!NOT_NAME.has(m[1])) found.add(m[1]);
  return [...found];
}

const SEP = "[-.\\s\\u2010-\\u2015\\u2212]{0,3}";
const MOBILE_RE = new RegExp(`(?<!\\d)(?:\\+?82${SEP}(?:\\(0\\)|0)?${SEP}|\\(?0)1[016789]\\)?${SEP}\\d{3,4}${SEP}\\d{4}(?!\\d)`, "g");
const LANDLINE_RE = new RegExp(`(?<!\\d)(?:\\+?82${SEP}(?:\\(0\\)|0)?${SEP}|\\(?0)(?:2|[3-6][1-5]|70|50\\d?)\\)?${SEP}\\d{3,4}${SEP}\\d{4}(?!\\d)`, "g");
const RRN_RE = /(?<!\d)\d{6}\s*[-\u2010-\u2015\u2212]?\s*[0-9]\d{6}(?!\d)/g; // 주민등록번호·외국인등록번호

/**
 * 개인정보 마스킹 (전화·이메일·주민/외국인등록번호 형태, 직함·호칭과 함께 적힌 이름)
 * @param {string[]} [names] 다른 응답에서 이미 이름으로 확인된 문자열 — 직함 없이 나와도 함께 가림
 */
export function maskPII(text, names = []) {
  // 전각 숫자·영문·기호(０-９, ＠ 등)는 NFKC 로 반각 통일한 뒤 검사
  let s = String(text ?? "").replace(/[０-９Ａ-Ｚａ-ｚ＠．－＋（）]+/g, x => x.normalize("NFKC"))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "***@***")
    .replace(RRN_RE, "******-*******")
    .replace(MOBILE_RE, "010-****-****")
    .replace(LANDLINE_RE, "0**-****-****");
  for (const nm of new Set([...findPersonNames(s), ...names])) s = s.replace(new RegExp(`(?<![가-힣])${nm}`, "g"), `${nm[0]}○○`);
  return s;
}
