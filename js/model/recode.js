// 원자료 → 분석값 변환 (결측 null 통일, 라벨→숫자, 범위 밖 값 제거, 역문항, 복수응답 분해)
import { toNum, isBlank } from "../core/util.js";
import { leadingNumber, normLabel } from "./label-sets.js";
import { yearToBucket } from "./year-bucket.js";

/** 칸을 비우는 대신 적은 말 — '모름'·'해당 없음'은 보기일 수 있어 넣지 않는다 */
export const isNoAnswer = v => /^\s*[-–—.·]+\s*$/.test(String(v)) || /^(무응답|미응답|응답없음|응답안함|응답하지않음|미기재|미기입|결측)$/.test(normLabel(v));

/** "4회"·"0.5시간"·"1시간 30분" → 숫자. 시간을 묻는 문항의 '30분'은 0.5로 맞춘다 */
export function unitNumber(v, header = "") {
  const s = String(v ?? "").trim().replace(/(\d),(?=\d{3}(?!\d))/g, "$1"), hm = s.match(/^(\d+)\s*시간\s*(\d+)\s*분$/), inMinutes = /분/.test(header.replace(/부분|분야|분류/g, ""));
  if (hm) return inMinutes ? +hm[1] * 60 + +hm[2] : +hm[1] + +hm[2] / 60;
  const m = s.match(/^약?\s*(\d+(?:\.\d+)?)\s*(회|번|시간|일|개월|년|명|개|분|세|살|점|원)\s*(정도|쯤)?$/);
  if (!m) return null;
  if (m[2] === "개월" && /경력|근속/.test(header)) return +m[1] / 12;
  if (m[2] === "분" && !inMinutes && /시간/.test(header)) return +m[1] / 60;
  return m[2] === "시간" && inMinutes ? +m[1] * 60 : +m[1];
}
/** 응답 한 칸 → 점수(보기 점수 → 숫자 → 단위가 붙은 숫자 → 번호 붙은 보기) */
function scoreOf(col, map, v, s) {
  let x = Object.prototype.hasOwnProperty.call(map, s) ? map[s] : toNum(v);
  if ((col.role === "numeric" || col.scale?.max > 10) && typeof v !== "number" && !Object.prototype.hasOwnProperty.call(map, s)) { const u = unitNumber(s, col.header); if (u !== null) x = u; }
  return x === null || Number.isNaN(x) ? leadingNumber(s) : x;
}

/**
 * 척도/NPS/숫자 열 재코딩
 * @returns {{values:(number|null)[], raw:(number|null)[], invalid:number, missing:number}}
 *   values: 역코딩 반영, raw: 역코딩 전
 */
export function recodeNumeric(col, rawValues) {
  const miss = new Set((col.missingCodes || []).map(s => String(s).trim()));
  const map = col.labelMap || {};
  const min = col.scale?.min, max = col.scale?.max;
  let invalid = 0, missing = 0;
  const raw = rawValues.map(v => {
    if (isBlank(v)) { missing++; return null; }
    const s = String(v).trim();
    if (miss.has(s)) { missing++; return null; }
    const x = scoreOf(col, map, v, s);
    if (x === null || !Number.isFinite(x)) { invalid++; return null; }
    if (col.role !== "numeric" && min !== undefined && (x < min || x > max)) { invalid++; return null; }
    return x;
  });
  const values = col.reverse && min !== undefined ? raw.map(x => (x === null ? null : min + max - x)) : raw;
  return { values, raw, invalid, missing };
}

/**
 * 점수로 변환되지 않는 응답(보기 문구 미지정·범위 밖 숫자) 목록
 * @returns {{value:string, n:number, reason:'label'|'range'}[]}
 */
export function unmappedValues(col, rawValues) {
  const miss = new Set((col.missingCodes || []).map(s => String(s).trim()));
  const map = col.labelMap || {};
  const { min, max } = col.scale || {};
  const counts = new Map();
  rawValues.forEach(v => {
    if (isBlank(v)) return;
    const s = String(v).trim();
    if (miss.has(s)) return;
    const x = scoreOf(col, map, v, s);
    let reason = null;
    if (x === null || !Number.isFinite(x)) reason = "label";
    else if (col.role !== "numeric" && min !== undefined && (x < min || x > max)) reason = "range";
    if (!reason) return;
    const k = `${reason}${s}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  });
  return [...counts.entries()].map(([k, n]) => { const [reason, value] = k.split(""); return { value, n, reason }; }).sort((a, b) => b.n - a.n);
}

/** 범주 열: 문자열 또는 null (valueLabels 로 코드→라벨 치환) */
export function recodeCategory(col, rawValues) {
  const miss = new Set((col.missingCodes || []).map(s => String(s).trim()));
  const labels = col.valueLabels || {};
  const yk = col.detected?.yearKind;
  let missing = 0;
  const choice = ["demographic", "single"].includes(col.role);
  const values = rawValues.map(v => {
    if (isBlank(v) || (choice && isNoAnswer(v))) { missing++; return null; }
    if (yk && col.yearScheme !== "raw") {
      const b = yearToBucket(v, yk, col.yearScheme, col.yearRefYear || undefined);
      if (b === null) { missing++; return null; }
      return b;
    }
    let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
    if (miss.has(s)) { missing++; return null; }
    if (Object.prototype.hasOwnProperty.call(labels, s)) s = labels[s];
    return s;
  });
  return { values, missing, invalid: 0 };
}

/** 복수응답 나누기 — "10,000원 미만"처럼 천 단위 쉼표는 구분 기호로 보지 않는다 */
export function splitMulti(s, re = /,\s*|;\s*|\n/) {
  // 원문자로 이어 쓴 답("①③⑤")은 하나씩, 괄호 안의 쉼표("검정고시(초, 중, 고졸)")는 나누지 않는다
  if (/^[①-⑳][①-⑳\s,·]*$/.test(String(s).trim())) return [...String(s)].filter(c => /[①-⑳]/.test(c));
  return String(s).replace(/\([^()]*\)/g, m => m.replace(/,/g, "\u0001")).replace(/(\d),(?=\d{3}(?!\d))/g, "$1\u0001").split(re).map(t => t.replace(/\u0001/g, ",").trim()).filter(Boolean);
}

const DELIMS = { ";": /;\s*/, "|": /\|\s*/, "\n": /\n/, "/": /,\s*|\s*\/\s*/, "·": /,\s*|\s*·\s*/, ".": /,\s*|\./ };
export const delimRe = d => DELIMS[d] || /,\s*|;\s*|\n/;
/** 보기를 나누는 기호 — 줄바꿈·세미콜론·세로줄로 나눈 자료의 쉼표는 보기 문구의 일부다 */
export function pickDelimiter(values) {
  const cells = values.filter(v => !isBlank(v)).map(String), has = d => cells.filter(c => c.includes(d)).length, commas = has(",");
  const main = ["\n", ";", "|"].find(d => has(d) >= Math.max(1, cells.length * 0.1) && has(d) >= commas);
  if (main) return main;
  // '학교/SNS'·'학교·SNS'·'1.3'은 나눈 조각이 따로 고른 답으로도 나올 때만 여러 개를 고른 것으로 본다('게임/e스포츠'는 보기 하나)
  const alone = new Map();
  cells.forEach(c => alone.set(c.trim(), (alone.get(c.trim()) || 0) + 1));
  return ["/", "·", "."].find(d => {
    const joined = cells.filter(c => c.includes(d)), known = t => (d === "." ? /^\d$/.test(t) : true) && alone.has(t);
    return joined.length >= Math.max(2, cells.length * 0.05) && joined.filter(c => splitMulti(c, DELIMS[d]).every(known)).length >= joined.length * 0.8;
  }) || ",";
}

/** 복수응답: 선택지별 0/1 (무응답 행은 null) */
export function recodeMulti(col, rawValues) {
  const re = delimRe(col.delimiter);
  const options = col.options?.length ? col.options : [];
  const known = new Set(options);
  const found = new Set();
  const split = rawValues.map(v => {
    if (isBlank(v) || isNoAnswer(v)) return null;
    let s = String(v);
    // 쉼표가 들어간 선택지를 먼저 통째로 인식
    const hits = [];
    ([";", "|", "\n"].includes(col.delimiter) ? [] : [...known].filter(o => /,/.test(o)).sort((a, b) => b.length - a.length)).forEach(o => { if (s.includes(o)) { hits.push(o); s = s.split(o).join(""); } });
    splitMulti(s, re).forEach(t => hits.push(t));
    hits.forEach(t => found.add(t));
    return hits;
  });
  for (const o of options) if (isNoAnswer(o)) known.delete(o);
  const opts = options.length ? [...known, ...[...found].filter(t => !known.has(t)).sort()] : [...found];
  const matrix = opts.map(o => split.map(h => (h === null ? null : h.includes(o) ? 1 : 0)));
  return { options: opts, matrix, answered: split.filter(h => h !== null).length, missing: split.filter(h => h === null).length };
}

/** 열 역할에 따라 재코딩 */
export function recodeColumn(col, rawValues) {
  if (["likert", "nps", "numeric"].includes(col.role)) return { kind: "number", ...recodeNumeric(col, rawValues) };
  if (col.role === "multi") return { kind: "multi", ...recodeMulti(col, rawValues) };
  if (["demographic", "single", "text", "id", "timestamp"].includes(col.role)) return { kind: "string", ...recodeCategory(col, rawValues) };
  return { kind: "none", values: rawValues.map(() => null), missing: rawValues.length, invalid: 0 };
}
