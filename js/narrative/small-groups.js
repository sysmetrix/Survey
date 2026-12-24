// 소수 집단 표시 규칙 (보고서·발표 공용, 순수 모듈): 5명 미만 집단의 점수·인원이 그대로 실려 개인이 드러나는 것을 막는다.
// 화면에 싣는 값만 묶고, 검정은 묶기 전 집단 중 5명 이상인 집단끼리 한 값을 쓴다.
export const MIN_SHOWN_N = 5;
export const MERGED_LABEL = "그 외(5명 미만 항목 포함)";
export const MERGE_NOTE = "주: 개인 식별을 막기 위해 5명 미만 집단은 ‘그 외(5명 미만 항목 포함)’로 묶음. 묶어도 5명 미만이면 다음으로 작은 집단까지 함께 묶음";
export const OMIT_NOTE = "※ 5명 미만 집단이 있어 개인이 드러날 수 있으므로 집단별 점수 비교를 싣지 않음";

/** 인원이 적은 번호부터 골라 담되, 합이 minN 이상이 될 때까지 다음으로 작은 것을 더함(뺄셈으로 역산 방지) */
function pickSmall(ns, minN) {
  const order = ns.map((n, i) => i).filter(i => ns[i] > 0).sort((a, b) => ns[a] - ns[b]);
  const picked = order.filter(i => ns[i] < minN);
  if (!picked.length) return picked;
  let total = picked.reduce((s, i) => s + ns[i], 0);
  for (const i of order.slice(picked.length)) {
    if (total >= minN) break;
    picked.push(i); total += ns[i];
  }
  return picked;
}

/**
 * 집단 인원 → 표시 묶음
 * @param {number[]} ns 집단별 인원
 * @param {{minN?:number, maxGroups?:number}} [opts] maxGroups: 이보다 많으면 작은 집단부터 기타로 묶음
 * @returns {{parts:{idx:number[], merged:boolean}[], merged:boolean, capped:boolean, omitted:boolean}} omitted: 비교할 집단이 2개 미만으로 남음
 */
export function displayParts(ns, { minN = MIN_SHOWN_N, maxGroups = Infinity } = {}) {
  const picked = new Set(pickSmall(ns, minN));
  const hadSmall = picked.size > 0;
  let capped = false;
  const rest = ns.map((n, i) => i).filter(i => !picked.has(i)).sort((a, b) => ns[a] - ns[b] || b - a);
  while (rest.length + (picked.size ? 1 : 0) > maxGroups) { picked.add(rest.shift()); capped = true; }
  const parts = ns.map((n, i) => i).filter(i => !picked.has(i)).map(i => ({ idx: [i], merged: false }));
  if (picked.size) parts.push({ idx: [...picked].sort((a, b) => a - b), merged: true });
  return { parts, merged: picked.size > 0, capped, omitted: hadSmall && parts.length < 2 };
}

/** 응답자 특성 빈도 → 표시 행 [{value, n, pct, merged}] */
export function displayLevels(levels, { maxGroups = 12 } = {}) {
  const plan = displayParts(levels.map(l => l.n), { maxGroups });
  const sum = (idx, k) => idx.reduce((s, i) => s + levels[i][k], 0);
  const rows = plan.omitted
    ? [{ value: "항목별 표시 생략(5명 미만 포함)", n: levels.reduce((s, l) => s + l.n, 0), pct: levels.reduce((s, l) => s + l.pct, 0), merged: true }]
    : plan.parts.map(p => (p.merged
      ? { value: plan.capped ? `기타(${p.idx.length}개 항목 합산)` : MERGED_LABEL, n: sum(p.idx, "n"), pct: sum(p.idx, "pct"), merged: true }
      : { ...levels[p.idx[0]], merged: false }));
  return { ...plan, rows };
}

/**
 * 교차분석 1개 특성 → 표시용 집단과 값
 * @param {object} c crossAnalysis/numericCrossAnalysis 의 항목
 * @param {(mean:number, row:object)=>number} [toScore] 합산 평균 → 표시 점수(100점 환산). 없으면 평균 그대로
 */
export function displayCross(c, toScore = null) {
  const plan = displayParts(c.groups.map(g => g.n));
  const groups = plan.parts.map(p => ({ name: p.merged ? MERGED_LABEL : c.groups[p.idx[0]].name, n: p.idx.reduce((s, i) => s + c.groups[i].n, 0), merged: p.merged }));
  const cache = new Map();
  /** 문항 1개의 표시 값. 무응답 때문에 유효 응답이 5명 미만인 칸은 가림(value=NaN) */
  const cells = row => {
    if (cache.has(row)) return cache.get(row);
    const out = plan.parts.map((p, k) => {
      const st = p.idx.map(i => row.stats[i]).filter(s => s && s.n > 0 && Number.isFinite(s.mean));
      const n = st.reduce((s, x) => s + x.n, 0);
      const mean = n ? st.reduce((s, x) => s + x.n * x.mean, 0) / n : NaN; // 인원 가중 = 원자료를 합쳐 낸 평균
      return { group: groups[k].name, merged: p.merged, n, value: !n ? NaN : toScore ? (st.length === 1 && Number.isFinite(st[0].score100) ? st[0].score100 : toScore(mean, row)) : mean };
    });
    pickSmall(out.map(x => x.n), MIN_SHOWN_N).forEach(i => { out[i].value = NaN; out[i].hidden = true; });
    cache.set(row, out);
    return out;
  };
  return {
    groups, cells, merged: plan.merged, omitted: plan.omitted,
    /** 이름을 붙여 순위를 말할 수 있는 집단(기타·가린 칸 제외), 높은 순 */
    ranked: row => cells(row).filter(x => !x.merged && Number.isFinite(x.value)).sort((a, b) => b.value - a.value),
    /** 이름 붙인 집단끼리의 '가장 높음·낮음'이 묶거나 가린 집단까지 넣으면 달라질 수 있을 때 덧붙일 말 */
    rankNote: row => {
      const all = cells(row), named = all.filter(x => !x.merged && Number.isFinite(x.value)).map(x => x.value);
      return named.length && all.some(x => x.hidden || (x.merged && Number.isFinite(x.value) && (x.value > Math.max(...named) || x.value < Math.min(...named)))) ? "(5명 미만 집단 제외)" : "";
    },
    /** 묶었을 때는 평균차 신뢰구간의 가운데 값으로 원래 집단 점수를 역산할 수 있어 구간을 뺌 */
    shownTest: test => (test && plan.merged ? { ...test, ci: null } : test),
    notes: rows => [plan.merged && MERGE_NOTE, plan.merged && "검정은 묶기 전 집단 중 5명 이상인 집단끼리 계산함", rows.some(r => cells(r).some(x => x.hidden)) && "유효 응답이 5명 미만이거나 뺄셈으로 알 수 있는 칸은 ‘-’로 표시함"].filter(Boolean),
  };
}
