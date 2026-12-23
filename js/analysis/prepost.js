// 사전·사후 성과 변화 분석
import { mean, describe } from "../stats/descriptive.js";
import { pairedT, welchT } from "../stats/ttest.js";
import { wilcoxonSignedRank, mannWhitney } from "../stats/nonparametric.js";
import { shapiroWilk } from "../stats/normality.js";
import { dLabel, rLabel, dCiIndependent } from "../stats/effectsize.js";
import { rawColumn } from "../model/codebook.js";
import { recodeColumn } from "../model/recode.js";
import { score100 } from "./items.js";
import { pairQuality } from "../evaluation/pair-quality.js";
import { holm } from "../stats/adjust.js";

export function compositeComparison(survey, pairs, options = {}) {
  if (!pairs.length) return null;
  const columns = pairs.flatMap(p => [p.pre, p.post]).map(key => survey.codebook.columns.find(c => c.key === key));
  const scale = columns[0]?.scale;
  if (!scale || columns.some(c => c?.scale?.min !== scale.min || c?.scale?.max !== scale.max)) return null;
  // 같은 사람이 양 시점에 응답한 동일 문항만 평균한다. 최소 절반 이상 필요.
  const pre = [], post = [];
  for (let row = 0; row < survey.n; row++) {
    const valid = pairs.filter(p => Number.isFinite(p.preValues[row]) && Number.isFinite(p.postValues[row]));
    const enough = valid.length >= Math.ceil(pairs.length / 2);
    pre.push(enough ? mean(valid.map(p => p.preValues[row])) : null);
    post.push(enough ? mean(valid.map(p => p.postValues[row])) : null);
  }
  return pairedComparison(pre, post, scale, options);
}

/**
 * 대응 자료 검정 자동 선택
 *  n ≥ 30 → 대응표본 t / n < 30 → 차이점수 Shapiro-Wilk p<.05 이면 Wilcoxon, 아니면 대응표본 t
 */
export function pairedComparison(pre, post, scale = null, { scoreBasis = "exact" } = {}) {
  const pt = pairedT(pre, post);
  const wx = wilcoxonSignedRank(pre, post);
  if (!pt) return null;
  const n = pt.n;
  const sw = n >= 3 && n < 30 ? shapiroWilk(pt.diffs) : null;
  const useW = n < 30 && sw && sw.p < 0.05;
  const improved = pt.diffs.filter(d => d > 0).length, same = pt.diffs.filter(d => d === 0).length, worse = pt.diffs.filter(d => d < 0).length;
  const { min, max } = scale || {};
  const hasScale = Number.isFinite(min) && Number.isFinite(max) && max > min;
  const range = hasScale ? max - min : NaN;
  const pairsArr = [];
  for (let i = 0; i < pre.length; i++) if (pre[i] !== null && post[i] !== null) pairsArr.push([pre[i], post[i]]);
  const gains = hasScale ? pairsArr.filter(([a]) => max - a > 0).map(([a, b]) => (b - a) / (max - a)) : [];
  const primary = useW
    ? { name: "Wilcoxon 부호순위", stat: wx.V, statLabel: "V", z: wx.z, p: wx.p, effect: wx.rb, effectName: "r", effectLabel: rLabel(wx.rb) }
    : { name: "대응표본 t", stat: pt.t, statLabel: "t", df: pt.df, p: pt.p, ci: pt.ci, effect: pt.dz, effectName: "d", effectLabel: dLabel(pt.dz),
      ...(pt.dzCi.every(Number.isFinite) ? { effectCi: pt.dzCi } : {}), ...(pt.untestable ? { untestable: pt.untestable } : {}) };
  const alt = useW ? { name: "대응표본 t", p: pt.p } : { name: "Wilcoxon 부호순위", p: wx?.p ?? NaN };
  return {
    alt, n, mPre: pt.mPre, mPost: pt.mPost, sdPre: pt.sdPre, sdPost: pt.sdPost, diff: pt.diff, ci: pt.ci,
    score100Pre: hasScale ? score100(pt.mPre, min, max, scoreBasis) : NaN, score100Post: hasScale ? score100(pt.mPost, min, max, scoreBasis) : NaN, diff100: hasScale ? pt.diff / range * 100 : NaN,
    changePct: pt.mPre ? pt.diff / pt.mPre * 100 : NaN,
    dz: pt.dz, dav: pt.dav, primary, rule: useW ? "n<30 & 차이점수 비정규(Shapiro-Wilk p<.05)" : n < 30 ? "n<30 & 정규성 기각 안 됨" : "n≥30",
    pairedT: { t: pt.t, df: pt.df, p: pt.p }, wilcoxon: { V: wx.V, z: wx.z, p: wx.p, r: wx.r },
    shapiro: sw ? { W: sw.W, p: sw.p } : null,
    improved, same, worse, improvedPct: improved / n * 100, worsePct: worse / n * 100,
    hakeG: gains.length ? mean(gains) : NaN,
  };
}

/** 비매칭(독립) 사전·사후 비교 — 동일인 비교 아님 */
export function unpairedComparison(pre, post, scale = null, { scoreBasis = "exact" } = {}) {
  const a = pre.filter(x => x !== null), b = post.filter(x => x !== null);
  const t = welchT(b, a), mw = mannWhitney(b, a);
  if (!t) return null;
  const { min, max } = scale || {};
  const hasScale = Number.isFinite(min) && Number.isFinite(max) && max > min;
  const range = hasScale ? max - min : NaN;
  const gCi = dCiIndependent(t.d, t.n1, t.n2).map(x => x * t.J);
  return {
    unpaired: true, nPre: a.length, nPost: b.length, n: Math.min(a.length, b.length),
    mPre: t.m2, mPost: t.m1, sdPre: t.sd2, sdPost: t.sd1, diff: t.diff, ci: t.ci,
    score100Pre: hasScale ? score100(t.m2, min, max, scoreBasis) : NaN, score100Post: hasScale ? score100(t.m1, min, max, scoreBasis) : NaN, diff100: hasScale ? t.diff / range * 100 : NaN,
    changePct: t.m2 ? t.diff / t.m2 * 100 : NaN,
    primary: { name: "Welch t (비매칭)", stat: t.t, statLabel: "t", df: t.df, p: t.p, ci: t.ci, effect: t.g, effectName: "g", effectLabel: dLabel(t.g), ...(gCi.every(Number.isFinite) ? { effectCi: gCi } : {}), ...(t.untestable ? { untestable: t.untestable } : {}) },
    alt: { name: "Mann-Whitney", p: mw?.p ?? NaN },
    mannWhitney: mw && { W: mw.W, p: mw.p, effect: mw.rb, effectName: "r" },
  };
}

/** 사전·사후 전체 분석: 문항 짝 + 영역(짝 문항 평균) */
export function prepostAnalysis(survey, { scoreBasis = "exact" } = {}) {
  if (survey.design === "single" || !survey.pairs.length) return null;
  const cb = survey.codebook;
  const scopeKeys = survey.pairs.flatMap(p=>[p.pre,p.post]);
  const qualityIssues = pairQuality(cb.columns);
  if (survey.matching?.dupPre || survey.matching?.dupPost) qualityIssues.push({level:"error",code:"respondent-duplicate",msg:"사전·사후 응답자 식별자가 중복되어 동일인을 확정할 수 없습니다. 중복 자료를 정리한 뒤 다시 분석하세요.",keys:survey.pairs.flatMap(p=>[p.pre,p.post])});
  const invalidKeys = new Set(qualityIssues.flatMap(w => w.keys));
  survey = { ...survey, pairs: survey.pairs.filter(p => !invalidKeys.has(p.pre) && !invalidKeys.has(p.post)) };
  const colOf = k => cb.columns.find(c => c.key === k);
  const matchedN = survey.design === "prepost-sheets" ? survey.matching.pairs.length : countCompleteRows(survey);
  const useUnpaired = survey.design === "prepost-sheets" && matchedN < 5;

  // 비매칭용 원자료 전체 (사전 시트 전체 응답)
  const fullValues = key => { const col = colOf(key); return recodeColumn(col, rawColumn(survey.dataset, col)).values; };

  const scalePairs = survey.pairs.filter(p => colOf(p.pre)?.role !== "numeric" && colOf(p.post)?.role !== "numeric");
  const numericPairs = survey.pairs.filter(p => colOf(p.pre)?.role === "numeric" && colOf(p.post)?.role === "numeric");
  const items = scalePairs.map(p => {
    const col = colOf(p.post);
    const scale = col.scale || { min: 0, max: 10 };
    const res = useUnpaired ? unpairedComparison(fullValues(p.pre), fullValues(p.post), scale, { scoreBasis }) : pairedComparison(p.preValues, p.postValues, scale, { scoreBasis });
    return res && { pairKey: p.pairKey, label: p.label, domain: p.domain, pre: p.pre, post: p.post, scale, ...res };
  }).filter(Boolean);

  // 연속형 수치는 원점수로 비교한다. 100점 환산·영역 합성에 섞지 않는다.
  const numericItems = numericPairs.map(p => {
    const res = useUnpaired ? unpairedComparison(fullValues(p.pre), fullValues(p.post), null, { scoreBasis }) : pairedComparison(p.preValues, p.postValues, null, { scoreBasis });
    return res && { pairKey: p.pairKey, label: p.label, pre: p.pre, post: p.post, continuous: true, ...res };
  }).filter(Boolean);

  // 영역 점수 (짝 문항의 응답자별 평균, 원척도)
  const domains = [];
  const domainIds = [...new Set(scalePairs.map(p => p.domain).filter(Boolean))];
  const groupDefs = domainIds.map(id => ({ id, name: cb.domains.find(d => d.id === id)?.name || id, pairs: scalePairs.filter(p => p.domain === id) }));
  if (scalePairs.length >= 2 && (!cb.instrument || cb.instrument.allowTotal === true)) groupDefs.push({ id: "ALL", name: "전체", pairs: scalePairs });
  for (const g of groupDefs) {
    if (useUnpaired || g.pairs.length < 1) continue;
    if (cb.columns.some(c=>scopeKeys.includes(c.key) && invalidKeys.has(c.key) && (g.id === "ALL" || c.domain === g.id))) continue;
    const scale = colOf(g.pairs[0].post).scale || { min: 0, max: 10 };
    if (g.pairs.some(p=>colOf(p.post).scale?.min !== scale.min || colOf(p.post).scale?.max !== scale.max)) {
      qualityIssues.push({level:"error",code:"mixed-composite-scale",msg:`${g.name}: 서로 다른 척도의 합성점수는 계산하지 않습니다.`,keys:[],domainId:g.id});
      continue;
    }
    const res = compositeComparison(survey, g.pairs, { scoreBasis });
    if (res) domains.push({ id: g.id, name: g.name, nItems: g.pairs.length, scale, ...res });
  }

  // 다중비교 보정: 척도 문항·연속형 수치·영역을 각각 한 묶음으로 Holm 보정(본문 유의성 판단 기준). 전체(ALL) 합성점수는 단일 검정이라 원래 p 그대로
  adjustFamily(items);
  adjustFamily(numericItems);
  adjustFamily(domains.filter(d => d.id !== "ALL"));
  domains.filter(d => d.id === "ALL").forEach(d => { d.primary.pAdj = d.primary.p; });

  const result = {
    scopeKeys,
    qualityIssues,
    design: survey.design, matchedN, unpaired: useUnpaired,
    retrospective: survey.design === "retrospective",
    matching: survey.matching && {
      pairs: survey.matching.pairs.length, preOnly: survey.matching.preOnly.length, postOnly: survey.matching.postOnly.length,
      dupPre: survey.matching.dupPre, dupPost: survey.matching.dupPost, candidates: survey.matching.candidates.length, keyDesc: survey.matching.keyDesc,
    },
    attrition: useUnpaired ? null : attritionCheck(survey, scalePairs, fullValues, colOf),
    items, numericItems, domains,
    significantItems: items.filter(it => it.primary.pAdj < 0.05 && it.diff > 0).length,
  };
  Object.defineProperty(result, "composite", { value: keys => useUnpaired ? null : compositeComparison(survey, scalePairs.filter(p => keys.includes(p.pre) || keys.includes(p.post)), { scoreBasis }) });
  return result;
}

/** 한 시트 자료: 사전·사후 짝을 하나라도 모두 응답한 사람 수(사후 무응답자는 '매칭'으로 세지 않음) */
function countCompleteRows(survey) {
  let n = 0;
  for (let i = 0; i < survey.n; i++) if (survey.pairs.some(p => Number.isFinite(p.preValues[i]) && Number.isFinite(p.postValues[i]))) n++;
  return n;
}

/**
 * 이탈 점검: 사전만 응답한 사람과 사전·사후 모두 응답한 사람의 '사전 점수' 비교(문항 절반 이상 응답자의 평균, 원척도).
 * 차이가 크면 매칭 응답자의 변화가 전체 참여자를 대표하지 못할 수 있음. 비교할 수 없으면 null
 * @returns {{nMatched:number, nPreOnly:number, meanMatched:number, meanPreOnly:number, diff:number, p:number, effect:number, effectName:string, untestable?:string}|null}
 */
function attritionCheck(survey, pairs, fullValues, colOf) {
  const scale = colOf(pairs[0]?.pre)?.scale;
  if (!scale || pairs.some(p => { const s = colOf(p.pre).scale; return s?.min !== scale.min || s?.max !== scale.max; })) return null;
  const sheets = survey.design === "prepost-sheets";
  const cols = pairs.map(p => (sheets ? fullValues(p.pre) : p.preValues));
  const done = sheets ? new Set(survey.matching.pairs.map(p => p.pre)) : null;
  const matched = [], preOnly = [];
  for (let i = 0; i < cols[0].length; i++) {
    const v = cols.map(c => c[i]).filter(Number.isFinite);
    if (v.length < Math.ceil(pairs.length / 2)) continue;
    const complete = sheets ? done.has(i) : pairs.some(p => Number.isFinite(p.preValues[i]) && Number.isFinite(p.postValues[i]));
    (complete ? matched : preOnly).push(mean(v));
  }
  const t = welchT(matched, preOnly);
  if (!t) return null;
  return { nMatched: t.n1, nPreOnly: t.n2, meanMatched: t.m1, meanPreOnly: t.m2, diff: t.diff, p: t.p, effect: t.g, effectName: "g", ...(t.untestable ? { untestable: t.untestable } : {}) };
}

/** 한 묶음 검정 결과의 primary 에 Holm 보정 p(pAdj)를 붙인다. 검정할 수 없는 항목(p=NaN)은 비교 개수에서 빼고 NaN 으로 둔다.
 *  쓰지 않은 쪽 검정(alt)도 같은 방법으로 보정해 두 방법의 결론이 다른지 같은 기준으로 견준다 */
function adjustFamily(list) {
  const alt = holm(list.map(x => x.alt?.p ?? NaN));
  list.forEach((x, i) => { if (x.alt) x.alt.pAdj = alt[i]; });
  const adj = holm(list.map(x => x.primary.p));
  list.forEach((x, i) => { x.primary.pAdj = adj[i]; });
}

export { describe };
