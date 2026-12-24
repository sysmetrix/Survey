// 파일 → Dataset {fileName, source, sheets:[{name, headers, rows}]}
// XLSX(SheetJS)·Papa(PapaParse)는 인자로 주입 (브라우저 전역 / Node require)
import { isBlank, toNum } from "../core/util.js";
import { foldOptionColumns } from "./fold-options.js";

/** 바이트 → 문자열 (BOM → UTF-8 → EUC-KR 순) */
export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return new TextDecoder("utf-8").decode(u8.subarray(3));
  if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder("utf-16le").decode(u8.subarray(2));
  try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); }
  catch { return new TextDecoder("euc-kr").decode(u8); }
}

// 칸 전체가 헤더 낱말일 때만 인정 — 주관식 응답 속 "학년별로…", "전화번호…" 때문에 응답 행을 헤더로 고르지 않도록
const HEADER_HINT = /^(타임스탬프|timestamp|응답\s*일시|제출\s*일시|((응답자|참여자|접수|고유|관리|식별)\s*)?번호|학번|순번|연번|성별|학년|no\.?|id)$/i;
const isHeaderHint = v => HEADER_HINT.test(String(v ?? "").trim().replace(/^(Q|문항|문)?\s*\d+\s*[.)]\s*/i, "").replace(/\s*(\*|[([][^)\]]*[)\]])\s*$/, ""));

/** 제목·안내 행을 건너뛰고 헤더 행 찾기 (앞 10행 중 비어있지 않은 문자열이 가장 많은 행) */
export function findHeaderRow(matrix) {
  let best = 0, bestScore = -1;
  const limit = Math.min(10, matrix.length);
  for (let i = 0; i < limit; i++) {
    const row = matrix[i] || [];
    const filled = row.filter(v => !isBlank(v));
    const strings = filled.filter(v => typeof v === "string" && !/^\d+(\.\d+)?$/.test(v.trim())).length;
    let score = strings * 2 + filled.length;
    if (row.some(isHeaderHint)) score += 5;
    // 다음 행이 채워져 있어야 헤더
    const next = matrix[i + 1] || [];
    if (next.filter(v => !isBlank(v)).length < Math.max(1, filled.length * 0.3)) score -= 10;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}

const headText = v => (isBlank(v) ? "" : String(v).replace(/\s+/g, " ").trim());
/**
 * 두 줄 머리글(윗줄 '만족도'를 병합하고 아랫줄에 문항) → "만족도 [문항]" 한 줄. 두 줄 머리글이 아니면 null.
 * 아랫줄 글자가 모두 병합된 묶음 아래에만 있고 나머지 칸은 비어 있을 때만 인정한다(첫 응답자를 머리글로 읽지 않게)
 */
function mergeSubHeader(top, sub) {
  if (!Array.isArray(sub) || !sub.some(v => !isBlank(v))) return null;
  const width = Math.max(top.length, sub.length), out = [];
  let parent = "", under = 0, alone = 0;
  for (let i = 0; i < width; i++) {
    const t = top[i] || "", s = sub[i], inGroup = t ? !top[i + 1] && !isBlank(sub[i + 1]) : !!parent;
    if (t) parent = inGroup ? t : "";
    if (isBlank(s)) { if (t && !inGroup) alone++; out.push(t); continue; }
    if (!inGroup || typeof s !== "string" || Number.isFinite(toNum(s))) return null;
    out.push(`${parent} [${headText(s)}]`); under++;
  }
  return under >= 2 && alone >= 1 ? out : null;
}
/** 표 아래에 덧붙인 집계 행(합계·평균 …)의 이름표 */
const TOTAL_ROW = /^(총?\s*합\s*계|총\s*계|소\s*계|계|(전체\s*)?평\s*균|총\s*점|표준\s*편차|응답(자)?\s*수|sum|total|average|mean)$/i;
/** 이름표 말고는 숫자뿐인 집계 행인가 */
const isTotalRow = r => {
  const filled = r.filter(v => !isBlank(v));
  return filled.length >= 2 && TOTAL_ROW.test(String(filled[0]).trim()) && filled.slice(1).every(v => typeof v === "number" || /^[-+]?[\d,]+(\.\d+)?\s*[%점명건]?$/.test(String(v).trim()));
};
const two = n => String(n).padStart(2, "0");
/** 엑셀 날짜 칸 → 글자. 저장·복원과 시간대에 따라 하루가 어긋나지 않도록 읽을 때 한 번만 바꾼다 */
function dateText(d) {
  if (Number.isNaN(d.getTime())) return null;
  const x = new Date(Math.round(d.getTime() / 1000) * 1000), day = `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())}`;
  return x.getHours() || x.getMinutes() || x.getSeconds() ? `${day} ${two(x.getHours())}:${two(x.getMinutes())}:${two(x.getSeconds())}` : day;
}

/** 2차원 배열 → 시트 (헤더 정리, 빈 행 제거, 중복 헤더 번호 부여) */
export function matrixToSheet(name, matrix) {
  const m = matrix.filter(r => Array.isArray(r));
  if (!m.length) return { name, headers: [], rows: [] };
  const h = findHeaderRow(m);
  const top = m[h].map(headText), merged = mergeSubHeader(top, m[h + 1]);
  const rawHeaders = merged || top;
  // 뒤쪽 완전 빈 열 제거
  const body = m.slice(h + (merged ? 2 : 1)).filter(r => r.some(v => !isBlank(v)));
  // 맨 아래 합계·평균 행은 응답자가 아니다
  let droppedTotals = 0;
  while (body.length > 1 && isTotalRow(body.at(-1))) { body.pop(); droppedTotals++; }
  let width = rawHeaders.length;
  while (width > 0 && !rawHeaders[width - 1] && body.every(r => isBlank(r[width - 1]))) width--;
  const seen = new Map();
  const headers = rawHeaders.slice(0, width).map((hd, i) => {
    const base = hd || `열${i + 1}`;
    const k = (seen.get(base) || 0) + 1;
    seen.set(base, k);
    return k > 1 ? `${base} (${k})` : base;
  });
  const rows = body.map(r => headers.map((_, i) => {
    const v = r[i];
    if (isBlank(v)) return null;
    return typeof v === "string" ? v.trim() : v instanceof Date ? dateText(v) : v;
  }));
  return foldOptionColumns({ name, headers, rows, ...(droppedTotals ? { droppedTotals } : {}) });
}

export function detectSource(sheets) {
  const hs = sheets.flatMap(s => s.headers.slice(0, 3)).join(" ");
  if (/타임스탬프|Timestamp/.test(hs)) return "google";
  if (/응답\s*일시|제출\s*일시|응답\s*시작/.test(hs)) return "naver";
  return "file";
}

/** CSV/TSV 바이트 파싱 */
export function parseCsv(bytes, fileName, Papa) {
  const text = decodeText(bytes);
  const res = Papa.parse(text, { header: false, skipEmptyLines: "greedy", dynamicTyping: false });
  const sheet = matrixToSheet(fileName.replace(/\.[^.]+$/, ""), res.data);
  return { fileName, source: detectSource([sheet]), sheets: [sheet] };
}

/** XLSX/XLS 바이트 파싱 (모든 시트) */
export function parseWorkbook(bytes, fileName, XLSX) {
  const wb = XLSX.read(bytes, { type: "array", cellDates: true, dense: false });
  const sheets = wb.SheetNames.map((name, i) => {
    const ws = wb.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true, blankrows: false });
    return { ...matrixToSheet(name, matrix), ...(wb.Workbook?.Sheets?.[i]?.Hidden ? { hidden: true } : {}) };
  }).filter(s => s.headers.length);
  return { fileName, source: detectSource(sheets), sheets };
}

/** 확장자만으로 SheetJS(XLSX)가 필요한 파일인지 (미리 받아올지 결정하는 쪽에서 씀) */
export const isWorkbookExt = fileName => ["xlsx", "xls", "xlsm"].includes(fileName.split(".").pop().toLowerCase());

/** 확장자에 따라 파싱 */
export function parseFile(bytes, fileName, { XLSX, Papa }) {
  const ext = fileName.split(".").pop().toLowerCase();
  if (ext === "csv" || ext === "tsv" || ext === "txt") return parseCsv(bytes, fileName, Papa);
  if (ext === "xlsx" || ext === "xls" || ext === "xlsm") return parseWorkbook(bytes, fileName, XLSX);
  throw new Error("지원하지 않는 파일 형식입니다. 엑셀에서 .xlsx 또는 .csv로 저장한 뒤 다시 올려 주세요.");
}
