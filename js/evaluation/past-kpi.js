// 성과지표의 지난 조사 실적 (DOM 비의존): 지난 응답을 읽을 때 지표로 쓸 수 있는 값을 kpiActual 로 미리 계산해 두고, 원자료는 남기지 않는다.
// 같은 문항·척도·점수 방향·계산식일 때만 견주도록 조건을 요약한 표시(signature)로 찾는다.
import { METRICS, kpiActual, kpiDigits, resolveTarget } from "./kpi.js";
import { currentNps } from "../analysis/items.js";
import { normKey } from "../model/detect.js";
import { hash, round } from "../core/util.js";
import { MIN_SHOWN_N } from "../narrative/small-groups.js";

const fin = Number.isFinite;
const NUMERIC = new Set(["numericMean", "numericMedian", "numericSum", "numericAboveRate"]);
const MAX_VALUES = 3000;

/** 지표가 실제로 계산에 쓰는 문항 → {sig, keys}. 직접 입력 지표이거나 대상을 정할 수 없으면 null */
export function kpiSignature(kpi, A, codebook) {
  const m = METRICS[kpi.metric];
  if (!m || m.kind === "manual") return null;
  if (kpi.metric === "responseCount") return { sig: "responseCount", keys: [] };
  const tgt = resolveTarget(kpi.targetRef, codebook), P = A.prepost;
  if (tgt.missing.length) return null;
  const inScope = key => (tgt.type === "items" ? tgt.ids.includes(key) : tgt.type === "domain" ? codebook.columns.find(c => c.key === key)?.domain === tgt.ids[0] : true);
  let keys, how = "";
  if (NUMERIC.has(kpi.metric)) { keys = tgt.type === "items" ? tgt.ids : []; if (kpi.metric === "numericAboveRate") how = String(Number(kpi.sourceThreshold)); }
  else if (kpi.metric === "nps") keys = currentNps(tgt.type === "items" ? A.nps.filter(x => tgt.ids.includes(x.key)) : A.nps).map(x => x.key);
  else if (m.kind === "survey") {
    keys = A.items.filter(i => inScope(i.key) && (tgt.type !== "all" || !i.isOverall)).map(i => i.key);
    if (kpi.metric === "score100" && tgt.type !== "items") how = "group";   // 전체·영역은 문항 평균이 아니라 응답자별 평균
  } else {
    if (!P) return null;
    keys = (kpi.metric === "numericPrepostDiff" ? P.numericItems || [] : P.items).filter(i => inScope(i.pre) || inScope(i.post)).flatMap(i => [i.pre, i.post]);
    how = `${tgt.type === "items" ? "items" : "group"}|${A.meta.design}|${P.unpaired ? "unpaired" : "paired"}`;
  }
  if (!keys.length) return null;
  const parts = keys.map(key => { const c = codebook.columns.find(x => x.key === key); return [normKey(c.header), codebook.sheets?.[c.sheet]?.role || "", c.time || "", c.role === "likert" ? `${c.scale?.min}~${c.scale?.max}` : "", c.reverse ? "R" : ""].join("|"); });
  return { sig: hash(JSON.stringify([kpi.metric, how, parts.sort()])), keys };
}

/**
 * 지난 응답의 지표 값 목록. 지표는 나중에 추가·수정할 수 있으므로 고를 수 있는 대상(전체·영역·문항)을 모두 계산해 둔다
 * @param {Set<string>} unfit 지금 척도로 읽을 수 없는 문항(이 문항이 들어간 값은 만들지 않음)
 */
export function kpiValues(A, codebook, kpis = [], unfit = new Set()) {
  const cols = codebook.columns, metrics = Object.keys(METRICS).filter(k => METRICS[k].kind !== "manual"), found = new Map();
  const add = kpi => {
    const s = kpiSignature(kpi, A, codebook);
    if (!s || s.keys.some(k => unfit.has(k))) return;
    const r = kpiActual({ ...kpi, requireTarget: false }, A, codebook);
    if (r.error || !fin(r.value) || !(r.n >= MIN_SHOWN_N)) return;
    const old = found.get(s.sig);
    // 제목이 같은 문항이 둘이면 어느 값인지 알 수 없어 쓰지 않는다
    found.set(s.sig, old === null || (old && Math.abs(old.v - r.value) > 1e-9) ? null : { k: s.sig, n: r.n, v: r.value });
  };
  add({ metric: "responseCount" });
  const scales = ["전체", ...codebook.domains.map(d => `@domain:${d.id}`), ...cols.filter(c => ["likert", "nps"].includes(c.role)).map(c => `@item:${c.key}`)];
  metrics.filter(m => !NUMERIC.has(m) && !["responseCount", "numericPrepostDiff"].includes(m)).forEach(metric => scales.forEach(targetRef => add({ metric, targetRef })));
  const limits = [...new Set(kpis.filter(k => k.metric === "numericAboveRate" && !["", null, undefined].includes(k.sourceThreshold)).map(k => Number(k.sourceThreshold)).filter(fin))];
  cols.filter(c => c.role === "numeric").forEach(c => {
    ["numericMean", "numericMedian", "numericSum", "numericPrepostDiff"].forEach(metric => add({ metric, targetRef: `@item:${c.key}` }));
    limits.forEach(sourceThreshold => add({ metric: "numericAboveRate", targetRef: `@item:${c.key}`, sourceThreshold }));
  });
  kpis.filter(k => !String(k.targetRef || "").startsWith("@")).forEach(add);   // 여러 문항을 쉼표로 묶은 지표
  return { basis: A.meta.scoreBasis, list: [...found.values()].filter(Boolean).slice(0, MAX_VALUES) };
}

export function cleanKpiValues(x) {
  if (!x || !Array.isArray(x.list)) return null;
  return { basis: x.basis === "rounded" ? "rounded" : "exact", list: x.list.slice(0, MAX_VALUES).filter(r => r && fin(r.v) && fin(r.n) && r.n >= MIN_SHOWN_N && r.k).map(r => ({ k: typeof r.k === "number" ? r.k : String(r.k).slice(0, 40), n: r.n, v: r.v })) };
}

/** 지난 조사에 지표 값이 없거나(이전 버전에서 저장) 환산 방식이 달라 지난 실적을 쓸 수 없는지 */
export const kpiValuesStale = (past, basis) => !past.kpi || past.kpi.basis !== basis;

/**
 * 성과지표에 지난 실적을 붙인 사본. pastActuals 는 최근 → 이전 조사 순서.
 * 담당자가 적은 '전년 실적'이 있으면 바로 앞 조사의 값으로 그 숫자를 쓴다
 * @param {object[]} surveys pastList(state.past)
 */
export function withPastActuals(kpis, surveys, A, codebook) {
  if (!surveys.length) return kpis;
  const maps = surveys.map(s => new Map(kpiValuesStale(s, A.meta.scoreBasis) ? [] : s.kpi.list.map(x => [x.k, x.v])));
  return kpis.map(k => {
    const s = kpiSignature(k, A, codebook), auto = maps.map(m => (s && m.has(s.sig) ? m.get(s.sig) : NaN));
    const typed = k.prevActual === null || k.prevActual === undefined || k.prevActual === "" ? NaN : Number(k.prevActual);
    return { ...k, pastActuals: [fin(typed) ? typed : auto[0], ...auto.slice(1)], pastTyped: fin(typed), prevActual: fin(typed) ? k.prevActual : fin(auto[0]) ? round(auto[0], 2) : k.prevActual ?? null };
  });
}

/** 바로 앞 조사와의 차이: better 1 나아짐 · -1 나빠짐 · 0 같음(표시 자릿수에서) */
export function pastChange(r) {
  const prev = r.pastActuals?.[0];
  if (!fin(prev) || !fin(r.actualValue)) return null;
  const diff = r.actualValue - prev, shown = Math.sign(round(diff, kpiDigits(r.metric)));
  return { prev, diff, better: shown * (r.direction === "down" ? -1 : 1) || 0 };
}
