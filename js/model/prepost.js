// 사전·사후 시트 응답자 매칭 (ID 정확 매칭 + 퍼지 후보 제시 — 자동 확정하지 않음)
import { isBlank, editDistance } from "../core/util.js";
import { isMissingLabel } from "./label-sets.js";

/** 번호 대신 적은 말(없음·미기재·모름·x …) — 서로 다른 사람을 같은 번호로 잇지 않도록 빈 칸으로 본다 */
const NO_ID = new Set(["없음", "미기재", "미입력", "미상", "없다", "비공개", "x", "xx", "xxx", "null", "none"]);
/** 매칭 키 정규화: 전각→반각, 소문자, 구분 기호(-_.()와 숫자 사이 공백)는 '-' 하나로 통일 — '1-11'과 '11-1'은 서로 다른 ID */
export function normId(v) {
  if (isBlank(v) || isMissingLabel(v) || NO_ID.has(String(v).trim().toLowerCase())) return "";
  return String(v).normalize("NFKC").toLowerCase().trim()
    .replace(/(\d)\s+(?=\d)/g, "$1-").replace(/\s+/g, "").replace(/[-_.()\u2010-\u2015\u2212]+/g, "-").replace(/^-+|-+$/g, "");
}
/** 구분 기호까지 뺀 키: '010-1234-5678' ↔ '01012345678', 'A-01' ↔ 'A01' */
const looseId = k => k.replace(/-/g, "");
/** 엑셀이 숫자로 바꾸며 앞자리 0을 지운 번호인가('007' ↔ '7') — 서로 다른 번호일 수도 있어 후보로만 보인다 */
const zeroLost = (a, b) => a !== b && /^\d+$/.test(a) && /^\d+$/.test(b) && a.replace(/^0+/, "") === b.replace(/^0+/, "");
/** 구분 기호를 빼면 다른 번호와 헷갈릴 수 있는 짧은 번호('1-11' ↔ '111') */
const ambiguousLoose = k => /\d-\d/.test(k) && looseId(k).length < 8;
export const phoneLast4 = v => { const d = String(v ?? "").replace(/\D/g, ""); return d.length >= 4 ? d.slice(-4) : ""; };

/**
 * @param {object} dataset
 * @param {object} codebook  design === "prepost-sheets"
 * @returns {{pairs:{pre:number, post:number, how:string}[], preOnly:number[], postOnly:number[], dupPre:number, dupPost:number, candidates:{pre:number, post:number, reason:string}[], keyDesc:string}}
 */
export function matchPrePost(dataset, codebook) {
  const [preSi, postSi] = codebook.responseSheets;
  const preRows = dataset.sheets[preSi]?.rows, postRows = dataset.sheets[postSi]?.rows;
  // 잘못 저장된 이전 코드북이나 화면 조작이 있어도 'undefined.rows' 예외로 화면 전체가 멈추지 않게 한다.
  if (!Array.isArray(preRows) || !Array.isArray(postRows)) {
    return { pairs: [], preOnly: [], postOnly: [], dupPre: 0, dupPost: 0, candidates: [], keyDesc: "사전·사후 응답 시트 2개 필요" };
  }
  const colOf = key => codebook.columns.find(c => c.key === key);
  const { idKeys = [], compositeKeys = [], confirmed = {} } = codebook.pairing || {};

  let keyFns, keyDesc;
  if (idKeys[0] && idKeys[1]) {
    const a = colOf(idKeys[0]), b = colOf(idKeys[1]);
    keyFns = [r => normId(r[a.index]), r => normId(r[b.index])];
    keyDesc = `'${a.label}' 열 일치`;
  } else if (compositeKeys.length) {
    const parts = compositeKeys.map(k => ({ a: colOf(k.pre), b: colOf(k.post), kind: k.kind }));
    const f = (row, side) => parts.map(p => { const v = row[(side === 0 ? p.a : p.b).index]; return p.kind === "phone4" ? phoneLast4(v) : normId(v); }).join("|");
    keyFns = [r => f(r, 0), r => f(r, 1)];
    keyDesc = parts.map(p => (p.kind === "phone4" ? `${p.a.label}(뒤4자리)` : p.a.label)).join("+");
  } else {
    return { pairs: [], preOnly: preRows.map((_, i) => i), postOnly: postRows.map((_, i) => i), dupPre: 0, dupPost: 0, candidates: [], keyDesc: "매칭 키 없음" };
  }

  // 중복 키는 마지막 응답 유지
  const index = (rows, fn) => {
    const m = new Map(); let dup = 0;
    rows.forEach((r, i) => { const k = fn(r); if (!k || /^\|*$/.test(k)) return; if (m.has(k)) dup++; m.set(k, i); });
    return { m, dup };
  };
  const P = index(preRows, keyFns[0]), Q = index(postRows, keyFns[1]);
  const pairs = [];
  const usedPre = new Set(), usedPost = new Set();
  for (const [k, qi] of Q.m) {
    if (P.m.has(k)) { pairs.push({ pre: P.m.get(k), post: qi, how: "exact" }); usedPre.add(P.m.get(k)); usedPost.add(qi); }
  }
  // 구분 기호만 다른 ID: 양쪽에서 유일하고, 한쪽에만 기호가 있고, 짧은 번호가 아닐 때만 자동 연결. 그 밖에는 후보로만 제시
  const candidates = [];
  const looseMap = m => { const g = new Map(); for (const k of m.keys()) { const l = looseId(k); g.set(l, [...(g.get(l) || []), k]); } return g; };
  const LP = looseMap(P.m), LQ = looseMap(Q.m);
  for (const [l, qs] of LQ) for (const kq of qs) for (const kp of LP.get(l) || []) {
    const pi = P.m.get(kp), qi = Q.m.get(kq);
    if (kp === kq || usedPre.has(pi) || usedPost.has(qi)) continue;
    const bothMarked = kp.includes("-") && kq.includes("-");
    if (!bothMarked && qs.length === 1 && LP.get(l).length === 1 && !ambiguousLoose(kp) && !ambiguousLoose(kq)) {
      pairs.push({ pre: pi, post: qi, how: "exact" }); usedPre.add(pi); usedPost.add(qi);
    } else candidates.push({ pre: pi, post: qi, reason: `구분 기호를 빼면 같은 ID (${kp} ↔ ${kq}) — 같은 사람인지 확인` });
  }
  // 직원이 확정한 퍼지 매칭
  Object.entries(confirmed).forEach(([pi, qi]) => {
    pi = +pi; qi = +qi;
    if (!usedPre.has(pi) && !usedPost.has(qi) && preRows[pi] && postRows[qi]) { pairs.push({ pre: pi, post: qi, how: "confirmed" }); usedPre.add(pi); usedPost.add(qi); }
  });

  // 퍼지 후보: 키 편집거리 1 (길이 3 이상)
  const preLeft = [...P.m.entries()].filter(([, i]) => !usedPre.has(i));
  const postLeft = [...Q.m.entries()].filter(([, i]) => !usedPost.has(i));
  if (preLeft.length * postLeft.length <= 250000) {
    for (const [kq, qi] of postLeft) {
      for (const [kp, pi] of preLeft) {
        if (zeroLost(kq, kp)) { candidates.push({ pre: pi, post: qi, reason: `앞자리 0만 다른 번호 (${kp} ↔ ${kq}) — 엑셀에서 0이 지워졌는지 확인` }); continue; }
        if (looseId(kq) !== looseId(kp) && kq.length >= 3 && Math.abs(kq.length - kp.length) <= 1 && editDistance(kq, kp) === 1) {
          candidates.push({ pre: pi, post: qi, reason: `키 한 글자 차이 (${kp} ↔ ${kq})` });
        }
      }
    }
  }
  const openCandidates = candidates.filter(c => !usedPre.has(c.pre) && !usedPost.has(c.post));
  const preOnly = preRows.map((_, i) => i).filter(i => !usedPre.has(i));
  const postOnly = postRows.map((_, i) => i).filter(i => !usedPost.has(i));
  pairs.sort((a, b) => a.post - b.post);
  return { pairs, preOnly, postOnly, dupPre: P.dup, dupPost: Q.dup, candidates: openCandidates, keyDesc };
}
