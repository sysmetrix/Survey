// 성과지표의 지난 조사 실적 (DOM 비의존): 지난 응답을 읽을 때 지표로 쓸 수 있는 값을 kpiActual 로 미리 계산해 두고, 원자료는 남기지 않는다.
// 같은 문항·척도·점수 방향·계산식일 때만 견주도록 조건을 요약한 표시(signature)로 찾는다.
import { METRICS, kpiActual, kpiDigits, resolveTarget, choiceOf, cleanOptions, pickOptions, optionKey } from "./kpi.js";
import { currentNps, positiveBand } from "../analysis/items.js";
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
  const tgt = resolveTarget(kpi.targetRef, codebook, kpi.metric), P = A.prepost;
  if (tgt.missing.length) return null;
  const inScope = key => (tgt.type === "items" ? tgt.ids.includes(key) : tgt.type === "domain" ? codebook.columns.find(c => c.key === key)?.domain === tgt.ids[0] : true);
  let keys, how = "";
  if (NUMERIC.has(kpi.metric)) { keys = tgt.type === "items" ? tgt.ids : []; if (kpi.metric === "numericAboveRate") how = String(Number(kpi.sourceThreshold)); }
  else if (kpi.metric === "optionRate") {
    const item = tgt.type === "items" && tgt.ids.length === 1 ? choiceOf(A, tgt.ids[0]) : null, picked = item && pickOptions(kpi.options, item.raw);
    keys = picked && (picked.found.length || picked.absent.length) ? tgt.ids : [];
    if (keys.length) how = JSON.stringify([codebook.columns.find(c => c.key === keys[0])?.role, [...picked.found.map(o => o.option), ...picked.absent].map(optionKey).sort()]);
  }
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
  // 3점·100점 문항의 긍정응답률은 세는 기준이 달라져, 예전 기준으로 저장한 값과 견주지 않는다
  if (kpi.metric === "top2" && keys.some(key => positiveBand(codebook.columns.find(c => c.key === key).scale).kind !== "two")) how = "band";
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
    // 고른 보기 가운데 지난 조사에 없는 것이 있으면 보기 구성이 달라졌을 수 있어 견주지 않는다
    if (r.error || r.absent?.length || !fin(r.value) || !(r.n >= MIN_SHOWN_N)) return;
    const old = found.get(s.sig);
    // 제목이 같은 문항이 둘이면 어느 값인지 알 수 없어 쓰지 않는다
    found.set(s.sig, old === null || (old && Math.abs(old.v - r.value) > 1e-9) ? null : { k: s.sig, n: r.n, v: r.value });
  };
  add({ metric: "responseCount" });
  const scales = ["전체", ...codebook.domains.map(d => `@domain:${d.id}`), ...cols.filter(c => ["likert", "nps"].includes(c.role)).map(c => `@item:${c.key}`)];
  metrics.filter(m => !NUMERIC.has(m) && !["responseCount", "numericPrepostDiff", "optionRate"].includes(m)).forEach(metric => scales.forEach(targetRef => add({ metric, targetRef })));
  const limits = [...new Set(kpis.filter(k => k.metric === "numericAboveRate" && !["", null, undefined].includes(k.sourceThreshold)).map(k => Number(k.sourceThreshold)).filter(fin))];
  cols.filter(c => c.role === "numeric").forEach(c => {
    ["numericMean", "numericMedian", "numericSum", "numericPrepostDiff"].forEach(metric => add({ metric, targetRef: `@item:${c.key}` }));
    limits.forEach(sourceThreshold => add({ metric: "numericAboveRate", targetRef: `@item:${c.key}`, sourceThreshold }));
  });
  // 보기 선택 비율: 보기 하나씩, 보기가 적으면 묶음까지 미리 계산해 나중에 만든 지표에도 지난 실적이 나오게 한다
  const chosen = kpis.filter(k => k.metric === "optionRate").map(k => cleanOptions(k.options)).filter(x => x.length);
  cols.filter(c => ["single", "multi"].includes(c.role)).forEach(c => {
    const names = (choiceOf(A, c.key)?.options || []).filter(o => !o.other).map(o => o.option).slice(0, 30);
    // 하나만 고르는 문항의 묶음은 보기별 비율을 더해 구하므로(pastValue) 보기가 많으면 하나씩만, 복수응답은 두 개씩 묶은 것까지 둔다
    const pairs = c.role === "multi" ? names.slice(0, 15).flatMap((a, i) => names.slice(i + 1, 15).map(b => [a, b])) : [];
    const sets = names.length <= 7 ? Array.from({ length: 2 ** names.length - 1 }, (_, i) => names.filter((_, k) => (i + 1) >> k & 1)) : [...names.map(x => [x]), ...pairs];
    [...sets, ...chosen].forEach(options => add({ metric: "optionRate", targetRef: `@item:${c.key}`, options }));
  });
  kpis.filter(k => !String(k.targetRef || "").startsWith("@")).forEach(add);   // 여러 문항을 쉼표로 묶은 지표
  return { basis: A.meta.scoreBasis, options: true, list: [...found.values()].filter(Boolean).slice(0, MAX_VALUES) };
}

export function cleanKpiValues(x) {
  if (!x || !Array.isArray(x.list)) return null;
  return { basis: x.basis === "rounded" ? "rounded" : "exact", ...(x.options === true ? { options: true } : {}), list: x.list.slice(0, MAX_VALUES).filter(r => r && fin(r.v) && fin(r.n) && r.n >= MIN_SHOWN_N && r.k).map(r => ({ k: typeof r.k === "number" ? r.k : String(r.k).slice(0, 40), n: r.n, v: r.v })) };
}

/** 지난 조사에 지표 값이 없거나(이전 버전에서 저장) 환산 방식이 달라 지난 실적을 쓸 수 없는지 */
export const kpiValuesStale = (past, basis, kpis = []) => !past.kpi || past.kpi.basis !== basis || (!past.kpi.options && kpis.some(k => k.metric === "optionRate"));

/** 지난 조사에 저장된 지표 값. 하나만 고르는 문항에서 묶은 보기의 값이 없으면 보기별 비율을 더한다(한 사람이 두 번 세어지지 않음) */
function pastValue(map, kpi, A, codebook) {
  const s = kpiSignature(kpi, A, codebook);
  if (s && map.has(s.sig)) return map.get(s.sig);
  if (!s || kpi.metric !== "optionRate" || codebook.columns.find(c => c.key === s.keys[0])?.role !== "single") return NaN;
  const { found, absent } = pickOptions(kpi.options, choiceOf(A, s.keys[0]).raw), each = [...found.map(o => o.option), ...absent];
  return each.length > 1 ? each.reduce((sum, option) => { const one = kpiSignature({ ...kpi, options: [option] }, A, codebook); return sum + (one && map.has(one.sig) ? map.get(one.sig) : NaN); }, 0) : NaN;
}

/**
 * 성과지표에 지난 실적을 붙인 사본. pastActuals 는 최근 → 이전 조사 순서.
 * 담당자가 적은 '전년 실적'이 있으면 바로 앞 조사의 값으로 그 숫자를 쓴다
 * @param {object[]} surveys pastList(state.past)
 */
export function withPastActuals(kpis, surveys, A, codebook) {
  if (!surveys.length) return kpis;
  const maps = surveys.map(s => new Map(kpiValuesStale(s, A.meta.scoreBasis) ? [] : s.kpi.list.map(x => [x.k, x.v])));
  return kpis.map(k => {
    const auto = maps.map(m => pastValue(m, k, A, codebook));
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
