// 성과지표(KPI) 정의·실적 산출·달성률·판정
import { mean } from "../stats/descriptive.js";
import { DEFAULT_THRESHOLDS, judgeWord } from "../narrative/vocab.js";
import { normKey } from "../model/detect.js";
import { currentNps, npsTimeTag, wilsonCi, bandNote } from "../analysis/items.js";
import { round } from "../core/util.js";

export const METRICS = {
  manual: { label: "직접 입력(실적값)", unit: "", kind: "manual" },
  responseCount: { label: "응답자 수", unit: "명", kind: "survey" },
  mean: { label: "평균 점수", unit: "점", kind: "survey", formula: "문항 평균" },
  score100: { label: "만족도(100점 환산)", unit: "점", kind: "survey", formula: "(평균−최소)÷(최대−최소)×100" },
  top2: { label: "긍정응답률(Top2)", unit: "%", kind: "survey", formula: "상위 2개 응답 수÷유효응답×100" },
  nps: { label: "순추천지수(NPS)", unit: "점", kind: "survey", formula: "추천(9~10)%−비추천(0~6)%" },
  prepostDiff: { label: "사전·사후 변화량", unit: "점", kind: "prepost", formula: "사후 평균−사전 평균" },
  prepostDiff100: { label: "사전·사후 변화(100점 환산)", unit: "점", kind: "prepost", formula: "(사후−사전)÷(최대−최소)×100" },
  postScore100: { label: "사후 점수(100점 환산)", unit: "점", kind: "prepost", formula: "(사후 평균−최소)÷(최대−최소)×100" },
  changePct: { label: "사전 대비 향상률", unit: "%", kind: "prepost", formula: "(사후−사전)÷사전×100" },
  effectSize: { label: "효과크기(Cohen d)", unit: "", kind: "prepost", formula: "평균 변화÷차이점수 표준편차" },
  improvedRate: { label: "향상자 비율", unit: "%", kind: "prepost", formula: "사후 점수가 사전보다 높은 응답자÷매칭 응답자×100" },
  numericMean: { label: "연속형 수치 평균", unit: "", kind: "survey", formula: "유효 응답값의 산술평균(원점수)" },
  numericMedian: { label: "연속형 수치 중앙값", unit: "", kind: "survey", formula: "유효 응답값을 크기순으로 놓은 가운데 값(원점수)" },
  numericSum: { label: "연속형 수치 합계", unit: "", kind: "survey", formula: "유효 응답값의 합계(원점수)" },
  numericAboveRate: { label: "기준값 이상 비율", unit: "%", kind: "survey", formula: "입력한 기준값 이상 응답자÷유효 응답자×100" },
  optionRate: { label: "보기 선택 비율", unit: "%", kind: "survey", formula: "고른 보기에 답한 사람÷문항 응답자×100" },
  numericPrepostDiff: { label: "사전·사후 수치 변화량", unit: "", kind: "prepost", formula: "사후 평균−사전 평균(원점수)" },
};

/** 지표 값을 적는 소수 자릿수(정수는 그대로 적음) */
const TWO_DIGITS = new Set(["mean", "prepostDiff", "effectSize", "score100", "postScore100", "prepostDiff100", "numericMean", "numericMedian", "numericPrepostDiff"]);
export const kpiDigits = metric => (TWO_DIGITS.has(metric) ? 2 : 1);

/** 한국어 지표명 → 메트릭 키 (엑셀 성과지표 시트용) */
export function metricFromText(s) {
  const t = String(s ?? "").replace(/\s/g, "").toLowerCase();
  if (!t || /직접|수동|manual|실적/.test(t)) return "manual";
  if (/보기.*비율|선택비율|선택률/.test(t)) return "optionRate";
  if (/응답자수|응답수/.test(t)) return "responseCount";
  if (/연속형.*중앙|수치.*중앙/.test(t)) return "numericMedian";
  if (/연속형.*합계|수치.*합계/.test(t)) return "numericSum";
  if (/기준.*이상.*비율|이상.*비율/.test(t)) return "numericAboveRate";
  if (/연속형.*변화|수치.*변화/.test(t)) return "numericPrepostDiff";
  if (/연속형.*평균|수치.*평균/.test(t)) return "numericMean";
  if (/nps|순추천/.test(t)) return "nps";
  if (/top2|긍정응답|긍정비율/.test(t)) return "top2";
  if (/향상자|향상비율|개선자/.test(t)) return "improvedRate";
  if (/효과크기|cohen/.test(t)) return "effectSize";
  if (/향상률|증가율|변화율/.test(t)) return "changePct";
  if (/변화.*100|100.*변화/.test(t)) return "prepostDiff100";
  if (/변화|사전사후|차이/.test(t)) return "prepostDiff";
  if (/사후/.test(t)) return "postScore100";
  if (/100점|환산/.test(t)) return "score100";
  if (/평균/.test(t)) return "mean";
  return "manual";
}

/** 저장·입력된 보기 목록 정리. 글로 적은 것은 줄바꿈이나 ; 로 나눈다(쉼표는 보기 문구에 들어갈 수 있어 pickOptions 에서 판단) */
export function cleanOptions(v) {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n;；]/) : [];
  return [...new Set(list.filter(x => typeof x === "string" || typeof x === "number").map(x => String(x).trim().slice(0, 200)).filter(Boolean))].slice(0, 30);
}

export const optionKey = s => String(s).replace(/\s/g, "");
/** 지표에 적힌 보기를 설문의 실제 보기에 맞춘다(띄어쓰기 차이는 무시) → {found: raw[], absent: string[]} */
export function pickOptions(options, raw = []) {
  const exact = new Map(raw.map(o => [o.option, o])), loose = new Map(), found = new Set(), absent = [];
  // 글자가 똑같은 보기를 먼저 찾고, 없으면 띄어쓰기만 다른 보기가 하나일 때 쓴다("1.5시간"과 "2.5시간"을 섞지 않게 번호·점은 떼지 않는다)
  raw.forEach(o => { const k = optionKey(o.option); loose.set(k, loose.has(k) ? null : o); });
  const get = t => exact.get(t) || loose.get(optionKey(t));
  cleanOptions(options).forEach(text => {
    const parts = get(text) ? [text] : text.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    if (parts.length && parts.every(get)) parts.forEach(p => found.add(get(p)));
    else absent.push(text);
  });
  return { found: [...found], absent };
}

/** 선택형·복수응답 집계 찾기 */
export const choiceOf = (analysis, key) => [...(analysis?.single || []), ...(analysis?.multi || [])].find(x => x.key === key);

/** 화면·보고서에 적는 측정 대상 이름 */
export function targetText(kpi, codebook) {
  const ref = String(kpi.targetRef || ""), name = ref.startsWith("@") ? resolveTarget(ref, codebook, kpi.metric) : null;
  const label = name ? (name.missing.length ? "연결이 끊긴 문항" : name.label) : ref, options = kpi.metric === "optionRate" ? cleanOptions(kpi.options) : [];
  return options.length ? `${label}: ${options.join(" · ")}` : label;
}

export function newKpi(i = 1) {
  return { id: `K${i}`, name: "", stage: "단기성과", goalId: "", metric: "manual", targetRef: "", sourceThreshold: null, target: null, actual: null, prevActual: null, direction: "up", unit: "", note: "" };
}

/** 전년 실적 대비 목표가 지나치게 낮게(하향 지표는 지나치게 느슨하게) 잡혔는지 점검. 전년 실적을 입력하지 않으면 null */
export function targetAdequacy(target, prevActual, direction = "up", { minGrowthPct = 1 } = {}) {
  if (!Number.isFinite(target) || !Number.isFinite(prevActual)) return null;
  if (direction === "down") {
    return target > prevActual ? `목표(${target})가 전년 실적(${prevActual})보다 완화되어 있어 재검토가 필요합니다` : null;
  }
  if (target <= prevActual) return `목표(${target})가 전년 실적(${prevActual}) 이하로 설정되어 있어 재검토가 필요합니다`;
  const growthPct = (target - prevActual) / Math.abs(prevActual || 1) * 100;
  return growthPct < minGrowthPct ? `목표가 전년 실적 대비 ${growthPct.toFixed(1)}%만 상향되어 있어 목표 설정이 소극적인지 검토가 필요합니다` : null;
}

/**
 * 대상 참조 해석: "전체" | 영역명 | 문항명(쉼표 구분). 보기 선택 비율은 선택형·복수응답 문항 하나만 찾는다
 * @returns {{type:'all'|'domain'|'items'|'overall', ids:string[], label:string, missing:string[]}}
 */
export function resolveTarget(ref, codebook, metric = "") {
  const choice = metric === "optionRate", roles = choice ? ["single", "multi"] : ["likert", "nps", "numeric"];
  const text = String(ref ?? "").trim();
  if (text.startsWith("@item:")) {
    const column = codebook.columns.find(c => c.key === text.slice(6));
    return { type:"items", ids:column ? [column.key] : [], label:column?.label || text, missing:column ? [] : [text] };
  }
  if (text.startsWith("@domain:")) {
    const domain = codebook.domains.find(d => d.id === text.slice(8));
    return { type:"domain", ids:domain ? [domain.id] : [], label:domain?.name || text, missing:domain ? [] : [text] };
  }
  if (!text || /^(전체|모든|all)/i.test(text)) return { type: "all", ids: [], label: "전체 문항", missing: [] };
  const dom = !choice && codebook.domains.find(d => normKey(d.name) === normKey(text));
  if (dom) return { type: "domain", ids: [dom.id], label: dom.name, missing: [] };
  const names = (choice ? [text] : text.split(/[,，;]/)).map(s => s.trim()).filter(Boolean);
  const ids = [], missing = [];
  names.forEach(nm => {
    const k = normKey(nm);
    const cand = codebook.columns.filter(c => roles.includes(c.role) && (!choice || codebook.design !== "prepost-sheets" || c.sheet === codebook.responseSheets?.[1]));
    let hits = cand.filter(c => normKey(c.label) === k || normKey(c.header) === k || c.pairKey === k);
    if (!hits.length) hits = cand.filter(c => normKey(c.label).includes(k) || c.pairKey?.includes(k));
    // 이름을 줄이기 전에 적어 둔 지표: 원래 제목의 일부로 찾는다
    if (!hits.length) hits = cand.filter(c => normKey(c.header).includes(k));
    const logicalItems = new Set(hits.map(c => c.pairKey || c.key));
    if (logicalItems.size > 1) missing.push(`${nm} (동일·유사 문항명 여러 개: 문항을 직접 선택하세요)`);
    else if (hits.length) hits.forEach(c => ids.push(c.key)); else missing.push(nm);
  });
  return { type: "items", ids, label: names.join(", "), missing };
}

const unique = a => [...new Set(a)];

/** KPI 실적 계산 → {value, n, facts} 또는 {error} */
export function kpiActual(kpi, analysis, codebook) {
  const m = METRICS[kpi.metric] || METRICS.manual;
  if (kpi.requireTarget && m.kind !== "manual" && kpi.metric !== "responseCount" && !kpi.targetRef) return { error: "측정할 문항·영역을 선택하세요." };
  if (m.kind === "manual") {
    const v = kpi.actual === null || kpi.actual === "" ? NaN : Number(kpi.actual);
    return Number.isFinite(v) ? { value: v, facts: "직접 입력한 실적값" } : { error: "실적값 미입력" };
  }
  if (kpi.metric === "responseCount") return { value: analysis.meta.n, n: analysis.meta.n, facts: `유효 응답자 수 n=${analysis.meta.n}` };
  const tgt = resolveTarget(kpi.targetRef, codebook, kpi.metric);
  if (tgt.missing.length) return { error: `대상 문항을 찾을 수 없음: ${tgt.missing.join(", ")}` };

  if (kpi.metric === "optionRate") {
    const item = tgt.type === "items" && tgt.ids.length === 1 ? choiceOf(analysis, tgt.ids[0]) : null;
    if (!item) return { error: "보기에서 고르는 문항(선택형·복수응답) 하나를 선택하세요." };
    if (!cleanOptions(kpi.options).length) return { error: "비율을 계산할 보기를 선택하세요." };
    const { found, absent } = pickOptions(kpi.options, item.raw), names = list => list.map(x => `‘${x}’`).join("·");
    if (!found.length) return { error: `${names(absent)} 보기를 고른 응답이 없습니다. 보기 문구를 확인하세요.` };
    // 여러 보기를 함께 고른 사람은 한 번만 셈
    const k = new Set(found.flatMap(o => o.who)).size, n = item.answered;
    return { value: n ? k / n * 100 : NaN, n, ci: wilsonCi(k, n), absent, facts: `${item.label} ${names(found.map(o => o.option))} ${k}명 (n=${n}, ${m.formula})${absent.length ? ` · ${names(absent)} 응답 없음` : ""}` };
  }
  if (m.kind === "survey") {
    if (["numericMean", "numericMedian", "numericSum", "numericAboveRate"].includes(kpi.metric)) {
      if (tgt.type !== "items" || tgt.ids.length !== 1) return { error: "연속형 수치 지표는 숫자 문항 하나를 선택하세요." };
      const item = (analysis.numerics || []).find(x => x.key === tgt.ids[0]);
      if (!item) return { error: "선택한 문항은 연속형 수치 문항이 아닙니다." };
      if (kpi.metric === "numericAboveRate") {
        if (kpi.sourceThreshold === null || kpi.sourceThreshold === undefined || kpi.sourceThreshold === "") return { error: "계산 기준값을 입력하세요." };
        const threshold = Number(kpi.sourceThreshold);
        if (!Number.isFinite(threshold)) return { error: "계산 기준값을 숫자로 입력하세요." };
        return { value: item.n ? item.values.filter(v => v >= threshold).length / item.n * 100 : NaN, n: item.n, facts: `${item.label} (n=${item.n}, ${threshold} 이상)` };
      }
      const map = { numericMean: "mean", numericMedian: "median", numericSum: "total" };
      return { value: item[map[kpi.metric]], n: item.n, facts: `${item.label} (n=${item.n}, ${m.formula})` };
    }
    if (kpi.metric === "nps") {
      const list = currentNps(tgt.type === "items" ? analysis.nps.filter(x => tgt.ids.includes(x.key)) : analysis.nps);
      if (!list.length) return { error: "NPS 문항 없음" };
      return { value: mean(list.map(x => x.nps)), n: list[0].n, facts: `${list.map(x => x.label + npsTimeTag(x, analysis.nps)).join(", ")} (n=${list[0].n})` };
    }
    let items;
    if (tgt.type === "all") items = analysis.items.filter(it => !it.isOverall);
    else if (tgt.type === "domain") items = analysis.items.filter(it => it.domain === tgt.ids[0]);
    else items = analysis.items.filter(it => tgt.ids.includes(it.key));
    if (!items.length) return { error: "대상 만족도 문항 없음 (사전·사후 문항은 변화 지표를 사용)" };
    if (kpi.metric === "mean" && items.some(it => it.min !== items[0].min || it.max !== items[0].max)) return { error: "척도 범위가 다른 문항이 섞여 원점수 평균을 낼 수 없음(100점 환산 지표를 사용)" };
    // 전체·영역의 100점 환산은 만족도 장과 같은 값(응답자별 평균)을 써야 무응답이 있을 때도 두 곳의 점수가 같음
    const group = kpi.metric !== "score100" ? null : tgt.type === "all" ? analysis.total : tgt.type === "domain" ? analysis.domains?.find(d => d.id === tgt.ids[0]) : null;
    if (group && Number.isFinite(group.score100)) return { value: group.score100, n: group.n, facts: `${items.length === 1 ? items[0].label : `${tgt.label} ${items.length}개 문항의 응답자별 평균`} (n=${group.n}, ${m.formula})` };
    const vals = items.map(it => it[kpi.metric]);
    const n = Math.min(...items.map(it => it.n)), band = kpi.metric === "top2" ? bandNote(items) : "";
    return { value: mean(vals), n, ci: kpi.metric === "top2" && items.length === 1 ? items[0].top2Ci : null, facts: `${items.length === 1 ? items[0].label : `${tgt.label} ${items.length}개 문항 평균`} (n=${n}, ${m.formula}${band ? `, ${band}` : ""})` };
  }

  // 사전·사후
  const pp = analysis.prepost;
  if (!pp) return { error: "사전·사후 자료 없음" };
  const relevantKeys = new Set(tgt.type === "all" ? (pp.scopeKeys || codebook.columns.map(c => c.key)) : tgt.type === "domain" ? codebook.columns.filter(c => c.domain === tgt.ids[0] && (!pp.scopeKeys || pp.scopeKeys.includes(c.key))).map(c => c.key) : tgt.ids);
  const blocking = (pp.qualityIssues || []).filter(issue => issue.keys?.some(key => relevantKeys.has(key)));
  if (blocking.length) return { error: `계산 불가: ${blocking.map(issue => issue.msg).join(" · ")}` };
  let src;
  if (kpi.metric === "numericPrepostDiff") {
    if (tgt.type !== "items" || tgt.ids.length !== 1) return { error: "사전·사후 수치 변화는 연결된 숫자 문항 하나를 선택하세요." };
    src = (pp.numericItems || []).find(it => tgt.ids.includes(it.pre) || tgt.ids.includes(it.post));
  } else if (tgt.type === "all") src = pp.domains.find(d => d.id === "ALL") || (pp.items.length === 1 ? pp.items[0] : null);
  else if (tgt.type === "domain") src = pp.domains.find(d => d.id === tgt.ids[0]);
  else {
    const its = pp.items.filter(it => tgt.ids.includes(it.pre) || tgt.ids.includes(it.post));
    const count = new Set(codebook.columns.filter(c=>tgt.ids.includes(c.key)).map(c=>c.pairKey || c.key)).size;
    if (count > 1) { const composite = pp.composite?.(tgt.ids); if (composite) src = { ...composite, label: `${count}개 문항 합성점수` }; }
    else if (its.length === 1) src = its[0];
  }
  if (!src) return { error: "대상 사전·사후 문항 없음" };
  const map = { prepostDiff: "diff", prepostDiff100: "diff100", postScore100: "score100Post", changePct: "changePct", effectSize: "dz", improvedRate: "improvedPct", numericPrepostDiff: "diff" };
  const value = src[map[kpi.metric]];
  if (!Number.isFinite(value)) return { error: "산출 불가 (비매칭 자료는 효과크기·향상자 비율 불가)" };
  return { value, n: src.n, facts: `${src.label || src.name} (${src.unpaired ? `비매칭, 사전 n=${src.nPre}·사후 n=${src.nPost}` : `매칭 n=${src.n}`}, ${m.formula})`, p: src.primary?.p };
}

/** 달성률 */
export function achievementRate(actual, target, direction = "up") {
  if (!Number.isFinite(actual) || !Number.isFinite(target)) return NaN;
  if (target <= 0) return NaN; // 0·음수 목표는 달성률 없이 기준 충족 여부만 판정(evaluateKpis 의 criterion)
  if (direction === "down") return 100 - (actual - target) * 100 / Math.abs(target);
  return actual * 100 / target;
}

/** 표시용 달성률(소수 첫째 자리) — 기준에 못 미쳤는데 반올림으로 기준에 닿아 보이면 한 단계 낮춰 적음(99.96 → 99.9) */
export function shownRate(r, thresholds = DEFAULT_THRESHOLDS) {
  if (!Number.isFinite(r.rate)) return NaN;
  const v = round(r.rate, 1);
  const limit = r.judgment === "대체로 달성" ? thresholds.kpiAchieved : r.judgment === "미달성" ? thresholds.kpiMostly : Infinity;
  return v >= limit ? round(Math.ceil(limit * 10) / 10 - 0.1, 1) : v;
}

/** 달성률 문구 — 달성률이 없는 지표는 이유를 적음("-%" 방지) */
export function kpiRateText(r, thresholds = DEFAULT_THRESHOLDS) {
  if (Number.isFinite(r.rate)) return `${shownRate(r, thresholds).toFixed(1)}%`;
  if (r.criterion) return r.judgment === "달성" ? "기준 충족" : "기준 미충족";
  return r.judgment === "목표 미설정" ? "목표 미설정" : "측정 불가";
}

export function evaluateKpis(kpis, analysis, codebook, thresholds = DEFAULT_THRESHOLDS) {
  const results = (kpis || []).map(k => {
    const target = k.target === null || k.target === "" ? NaN : Number(k.target);
    const a = kpiActual(k, analysis, codebook);
    const unit = k.unit || METRICS[k.metric]?.unit || "";
    if (a.error) return { ...k, unit, targetValue: target, actualValue: NaN, rate: NaN, judgment: "측정 불가", error: a.error };
    const rate = achievementRate(a.value, target, k.direction);
    const targetCaution = targetAdequacy(target, k.prevActual === null || k.prevActual === "" ? NaN : Number(k.prevActual), k.direction);
    const criterion = Number.isFinite(target) && target <= 0;
    const judgment = criterion ? ((k.direction === "down" ? a.value <= target : a.value >= target) ? "달성" : "미달성") : Number.isFinite(target) ? judgeWord(rate, thresholds) : "목표 미설정";
    // 판정은 그대로 두고, 목표가 신뢰구간 안이면 우연히 갈릴 수 있는 차이임을 근거에 적음
    const nearTarget = Number.isFinite(target) && Array.isArray(a.ci) && target >= a.ci[0] && target <= a.ci[1];
    return { ...k, unit, targetValue: target, actualValue: a.value, n: a.n, p: a.p, facts: `${a.facts}${nearTarget ? " (목표가 표본 오차 범위 안)" : ""}`, rate, targetCaution, judgment, calculationVersion: "2", criterion, error: null };
  });
  const measured = results.filter(r => Number.isFinite(r.rate) || r.criterion);
  const achieved = measured.filter(r => r.judgment === "달성").length;
  const mostly = measured.filter(r => r.judgment === "대체로 달성").length;
  // 종합: 달성 1, 대체로 달성 0.5 가중
  const ratio = measured.length ? (achieved + 0.5 * mostly) / measured.length * 100 : NaN;
  const grade = !measured.length ? "평가 불가" : ratio >= thresholds.overallGood ? "우수" : ratio >= thresholds.overallFair ? "보통" : "미흡";
  return {
    results,
    summary: {
      total: results.length, measured: measured.length, achieved, mostly, notAchieved: measured.length - achieved - mostly,
      unmeasured: results.filter(r => r.error).length, unsetTarget: results.filter(r => r.judgment === "목표 미설정").length, achievedRatio: ratio,
      avgRate: mean(measured.filter(r => Number.isFinite(r.rate)).map(r => Math.min(r.rate, 150))), grade,
      byStage: ["산출", "단기성과", "중기성과", "영향"].map(st => ({ stage: st, total: results.filter(r => r.stage === st).length, achieved: results.filter(r => r.stage === st && r.judgment === "달성").length })).filter(s => s.total),
    },
  };
}

export { unique };
