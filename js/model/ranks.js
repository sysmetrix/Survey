// 순위로 답한 문항: "강화할 부분 (1순위)", "[2순위] 중요한 요인"처럼 순위마다 열이 나뉜 것을 한 문항으로 본다.
// 따로 읽으면 1순위와 2순위가 서로 다른 문항이 되고, 보기 번호로 적힌 답은 점수로 잘못 읽힌다.
import { isBlank } from "../core/util.js";
import { normKey, shortLabel, tidyLabel } from "./detect.js";

const TAG_RE = /(?<![\d·,~+/∼–-]\s*|우선\s*)([1-9]|10)\s*순위/g;
const COPY_RE = /^\s*(\(\d+\))?\s*$/;   // 제목이 "2순위"뿐이거나 겹쳐서 번호가 붙은 "2순위 (2)"
const SCORE_RE = /(만족도|점수|평가|정도)\s*[?？]?\s*$/;

/** 제목의 'N순위'와 그것을 뺀 나머지. 순위가 없거나 둘 이상이면 null */
export function rankTag(header) {
  const h = String(header ?? ""), all = [...h.matchAll(TAG_RE)];
  if (all.length !== 1) return null;
  const at = all[0].index, end = at + all[0][0].length;
  let a = h.slice(0, at), b = h.slice(end);
  if (/[([]\s*$/.test(a) && /^\s*[)\]]/.test(b)) { a = a.replace(/[([]\s*$/, ""); b = b.replace(/^\s*[)\]]/, ""); }
  a = a.replace(/[\s_:|–—-]+$/, ""); b = b.replace(/^(은|는|로|으로)(?=\s|$)/, "").replace(/^[\s_:|.)–—-]+/, "");
  return { no: +all[0][1], stem: `${a} ${b}`.trim() };
}

const same = v => String(v).replace(/\s/g, "");
/** 한 사람이 1순위와 2순위에 같은 보기를 고르는 일은 드물다. 자주 겹치면 순위가 아니라 따로 물은 문항이다 */
function picksDiffer(lists) {
  let both = 0, clash = 0;
  for (let i = 0; i < lists[0].length; i++) {
    const v = lists.map(l => l[i]).filter(x => !isBlank(x)).map(same);
    if (v.length < 2) continue;
    both++; if (new Set(v).size < v.length) clash++;
  }
  return both > 0 && clash <= both * 0.1;
}

/**
 * 순위마다 나뉜 열 묶음
 * @param {object[]} columns 코드북 열(제목 순서)
 * @param {(c:object)=>any[]} valuesOf 열의 응답
 * @returns {{label:string, columns:object[]}[]} columns: 1순위부터 차례로
 */
export function findRanks(columns, valuesOf) {
  const list = columns.map(c => ({ c, tag: rankTag(c.header) })).filter(x => x.tag), used = new Set(), out = [];
  for (const first of list) {
    if (first.tag.no !== 1 || used.has(first.c)) continue;
    const key = normKey(first.tag.stem), group = [first.c];
    for (let no = 2; ; no++) {
      const prev = group.at(-1);
      const next = list.find(x => x.tag.no === no && !used.has(x.c) && x.c.sheet === prev.sheet && x.c.index === prev.index + 1 && COPY_RE.test(x.tag.stem))
        || (key ? list.find(x => x.tag.no === no && !used.has(x.c) && x.c.sheet === prev.sheet && x.c.index > prev.index && normKey(x.tag.stem) === key) : null);
      if (!next) break;
      group.push(next.c);
    }
    if (group.length < 2 || !picksDiffer(group.map(valuesOf))) continue;
    group.forEach(c => used.add(c));
    out.push({ label: COPY_RE.test(first.tag.stem) ? "순위 문항" : tidyLabel(shortLabel(first.tag.stem), "single"), columns: group });
  }
  return out;
}

/** 자동 판별에서 순위 문항으로 볼 묶음만: 글로 적은 답, 개인정보, 말로 된 척도, 점수를 매긴 문항은 뺀다 */
export function rankColumns(columns, valuesOf, pooledRole) {
  const open = columns.filter(c => !c.pii && !c.labelSetId && ["single", "demographic", "likert", "numeric", "text", "multi", "ignore"].includes(c.role));
  return findRanks(open, valuesOf).filter(g => {
    if (SCORE_RE.test(rankTag(g.columns[0].header).stem)) return false;
    return ["single", "demographic", "likert", "numeric"].includes(pooledRole(g));
  });
}
