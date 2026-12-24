// 문항·영역·신뢰도·NPS·복수응답·응답자 특성 분석
import { inOrder } from "../model/ordinal.js";
import { findRanks } from "../model/ranks.js";
import { describe, frequency, mean, sum } from "../stats/descriptive.js";
import { cronbachAlpha } from "../stats/reliability.js";
import { round, maskPII } from "../core/util.js";

/** 평균 → 100점 환산. basis="rounded"면 소수 둘째 자리로 반올림한 평균으로 환산 (보고서에 표시되는 평균과 동일한 반올림) */
export const score100 = (m, min, max, basis = "exact") => {
  if (!Number.isFinite(m) || !(max > min)) return NaN;
  if (basis !== "rounded") return (m - min) / (max - min) * 100;
  // 부동소수 잡음(79.99999999999999 등)이 판정 경계에서 결과를 뒤집지 않도록 9자리로 정리
  return Math.round((round(m, 2) - min) / (max - min) * 100 * 1e9) / 1e9;
};

const Z95 = 1.959963984540054;
/** 비율의 Wilson 95% 신뢰구간(%, [하한, 상한]) — 표본이 작거나 0·100%에 가까워도 구간이 무너지지 않음 */
export function wilsonCi(k, n) {
  if (!(n > 0)) return [NaN, NaN];
  const p = k / n, z2 = Z95 * Z95, den = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / den, half = Z95 * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
  return [Math.max(0, mid - half) * 100, Math.min(1, mid + half) * 100];
}

/** NPS 95% 신뢰구간 — 조정 Wald(가상 응답 3건을 추천·중립·비추천에 0.75·1.5·0.75로 더함). 전원 추천이어도 폭이 0이 되지 않음 */
export function npsInterval(pro, det, n) {
  if (!(n > 0)) return [NaN, NaN];
  const m = n + 3, p = (pro + 0.75) / m, q = (det + 0.75) / m, est = (pro - det) / n * 100;
  const mid = (p - q) * 100, half = Z95 * Math.sqrt((p + q - (p - q) ** 2) / m) * 100;
  return [Math.max(-100, Math.min(est, mid - half)), Math.min(100, Math.max(est, mid + half))];
}

/**
 * 긍정·부정으로 세는 점수: 보통은 위·아래 두 단계. 3점 척도에서 두 단계를 세면 '보통'이 양쪽에 들어가므로 맨 위·맨 아래만,
 * 100점 문항은 5점 척도의 4점·2점에 해당하는 75점 이상·25점 이하로 센다
 */
export function positiveBand({ min, max }) {
  const steps = max - min;
  if (steps <= 2) return { kind: "one", top: max, bottom: min };
  if (steps > 10) return { kind: "wide", top: min + steps * 0.75, bottom: min + steps * 0.25 };
  return { kind: "two", top: max - 1, bottom: min + 1 };
}
/** 표·산식에 덧붙이는 설명 (3점·100점 문항이 있을 때만) */
export function bandNote(scales) {
  const has = kind => scales.some(s => positiveBand(s).kind === kind);
  return [has("one") && "3점 척도는 맨 위·맨 아래 보기만", has("wide") && "100점 문항은 75점 이상·25점 이하"].filter(Boolean).join(", ");
}

/** 척도 문항 1개 요약 */
export function itemStats(survey, col, { scoreBasis = "exact" } = {}) {
  const { values, missing, invalid } = survey.column(col.key);
  const v = values.filter(x => x !== null);
  const { min, max } = col.scale;
  const d = describe(v);
  const levels = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const freq = frequency(v, levels);
  const { top: topMin, bottom: bottomMax } = positiveBand(col.scale); // Top2 / Bottom2
  const nTop2 = v.filter(x => x >= topMin).length;
  const top2 = v.length ? nTop2 / v.length * 100 : NaN;
  const bottom2 = v.length ? v.filter(x => x <= bottomMax).length / v.length * 100 : NaN;
  const mid = (min + max) / 2;
  return {
    key: col.key, label: col.label, header: col.header, domain: col.domain, reverse: col.reverse, isOverall: col.isOverall,
    ...d, obsMin: d.min, obsMax: d.max, min, max, // min/max = 척도 범위 (관측값은 obsMin/obsMax)
    score100: score100(d.mean, min, max, scoreBasis), top2, top2Ci: wilsonCi(nTop2, v.length), bottom2,
    neutral: Number.isInteger(mid) && v.length ? v.filter(x => x === mid).length / v.length * 100 : 0,
    freq, missing, invalid, nTotal: survey.n,
  };
}

/** 연속형 수치 문항 1개 요약. 척도 점수나 100점 환산으로 바꾸지 않는다. */
export function numericStats(survey, col) {
  const { values, missing, invalid } = survey.column(col.key);
  const valid = values.filter(x => x !== null);
  const d = describe(valid);
  return {
    key: col.key, label: col.label, header: col.header,
    ...d, total: sum(valid), values: valid,
    missing, invalid, nTotal: survey.n,
  };
}

/** 응답자별 영역(또는 전체) 점수: 응답 문항 비율 minAnswered 이상일 때 평균 */
export function compositeScores(survey, cols, minAnswered = 0.5) {
  const mats = cols.map(c => {
    const { values } = survey.column(c.key);
    const { min, max } = c.scale;
    return values.map(x => (x === null ? null : (x - min) / (max - min))); // 0~1 정규화 후 평균 (척도 혼합 대비)
  });
  const need = Math.max(1, Math.ceil(cols.length * minAnswered));
  const out = [];
  for (let i = 0; i < survey.n; i++) {
    const v = mats.map(m => m[i]).filter(x => x !== null);
    out.push(v.length >= need ? mean(v) : null);
  }
  return out; // 0~1
}

/** 영역별 요약 (영역 미지정 문항은 "전체"로만 집계) */
export function domainStats(survey, items, { scoreBasis = "exact" } = {}) {
  const scaleCols = survey.scales;
  const groups = [];
  (survey.domains || []).forEach(d => {
    const cols = scaleCols.filter(c => c.domain === d.id);
    if (cols.length) groups.push({ id: d.id, name: d.name, cols });
  });
  const summarize = (id, name, cols) => {
    const comp = compositeScores(survey, cols).filter(x => x !== null);
    const its = items.filter(it => cols.some(c => c.key === it.key));
    const rel = cols.length >= 2 ? cronbachAlpha(cols.map(c => ({ name: c.label, values: survey.values(c.key) }))) : null;
    const d = describe(comp.map(x => x * 100));
    const sameScale = cols.length && cols.every(c => c.scale.min === cols[0].scale.min && c.scale.max === cols[0].scale.max);
    const meanOfItems = mean(its.map(it => it.mean)); // 문항 평균의 평균 (원척도)
    return {
      id, name, keys: cols.map(c => c.key), nItems: cols.length, n: d.n,
      min: sameScale ? cols[0].scale.min : null, max: sameScale ? cols[0].scale.max : null,
      // 반올림 후 기준: 표에 적힌 평균(문항 평균의 평균)으로 환산. 척도가 섞인 영역은 응답자별 0~1 정규화 평균 그대로
      score100: scoreBasis === "rounded" && sameScale ? score100(meanOfItems, cols[0].scale.min, cols[0].scale.max, "rounded") : d.mean, sd100: d.sd,
      mean: sameScale ? meanOfItems : NaN, // 5점·10점 척도의 원점수 평균을 섞은 값은 뜻이 없음
      top2: mean(its.map(it => it.top2)),
      alpha: rel?.alpha ?? null, reliability: rel,
    };
  };
  const out = groups.map(g => summarize(g.id, g.name, g.cols));
  const all = scaleCols.filter(c => !c.isOverall);
  const total = all.length ? summarize("ALL", "전체 문항", all.length >= 1 ? all : scaleCols) : null;
  return { domains: out, total };
}

/** NPS (0~10) */
export function npsStats(survey, col) {
  const v = survey.values(col.key).filter(x => x !== null);
  const n = v.length;
  const pro = v.filter(x => x >= 9).length, pas = v.filter(x => x >= 7 && x <= 8).length, det = v.filter(x => x <= 6).length;
  return {
    key: col.key, label: col.label, time: col.time || null, n, mean: mean(v),
    promoters: n ? pro / n * 100 : NaN, passives: n ? pas / n * 100 : NaN, detractors: n ? det / n * 100 : NaN,
    nps: n ? (pro - det) / n * 100 : NaN, npsCi: npsInterval(pro, det, n),
    freq: frequency(v, Array.from({ length: 11 }, (_, i) => i)),
  };
}

/** 대표로 쓸 NPS 문항 — 사전·사후를 모두 물었으면 사후만 (사전 문항이 대표값이 되거나 두 시점이 평균되지 않도록) */
export function currentNps(list) {
  const now = (list || []).filter(x => x.time !== "pre");
  return now.length ? now : list || [];
}
/** NPS 문항의 시점 표시: 사전·사후가 함께 있거나 사전만 있을 때 붙임 */
export function npsTimeTag(item, list) {
  const both = list.some(x => x.time === "pre") && list.some(x => x.time === "post");
  return item.time === "pre" ? "(사전)" : both && item.time === "post" ? "(사후)" : "";
}

/** 요약에 쓰는 이름: "순추천지수(NPS)" / "순추천지수(NPS, 사후)" */
export const npsHeadline = (item, list) => { const tag = npsTimeTag(item, list).slice(1, -1); return `순추천지수(NPS${tag ? `, ${tag}` : ""})`; };

export const OTHER_LABEL = "기타";
/**
 * 보기별로 고른 사람 → 많은 순 표시 목록. '기타: …'로 직접 쓴 답과 한두 명만 쓴 답은 개인이 드러날 수 있어 '기타'로 묶는다.
 * @param {{option:string, who:number[]}[]} list who: 고른 응답자 번호
 */
export function tidyOptions(list, answered) {
  const isOther = o => /^기타(\s*$|\s*[:：(,])/.test(o.option);
  if (list.some(o => o.who.length)) list = list.filter(o => o.who.length);   // 지난 설정에만 있고 이번에 아무도 고르지 않은 보기
  let rare = list.filter(o => (isOther(o) || (answered >= 20 && o.who.length <= 2)));
  // 적게 고른 항목이 하나뿐이면 원래 보기일 가능성이 커 그대로 두되, 한 사람이 길게 쓴 글이나 이름이 든 글은 가린다
  const personal = o => answered >= 20 && o.who.length === 1 && (o.option.replace(/\s/g, "").length >= 10 || maskPII(o.option) !== o.option);
  if (rare.length === list.length || (rare.length === 1 && !isOther(rare[0]) && !personal(rare[0]))) rare = [];
  const row = (option, who, other) => ({ option, n: who.length, pct: answered ? who.length / answered * 100 : 0, ...(other ? { other: true } : {}) });
  const out = list.filter(o => !rare.includes(o)).map(o => row(o.option, o.who)).sort((a, b) => b.n - a.n);
  if (rare.length) out.push(row(OTHER_LABEL, [...new Set(rare.flatMap(o => o.who))], true));
  return { options: out, merged: rare.length > 1 || (rare.length === 1 && !isOther(rare[0])) ? rare.length : 0 };
}

/** 선택형·복수응답·순위 문항을 설문지에 나온 순서로 (보고서·발표 공용). one: 하나만 고른 문항, depth: 순위 문항. 순위로 묶인 열은 따로 싣지 않는다 */
export function choiceItems(A, codebook) {
  const at = new Map((codebook?.columns || []).map((c, i) => [c.key, i]));
  const ranked = new Set((A.ranks || []).flatMap(m => m.keys));
  return [...(A.single || []).filter(m => !ranked.has(m.key)).map(m => ({ ...m, one: true })), ...(A.multi || []), ...(A.ranks || [])].filter(m => m.options.length).sort((a, b) => (at.get(a.key) ?? 0) - (at.get(b.key) ?? 0));
}

/** 표와 그래프에 싣는 보기 순서: '없다 · 1~2번 · 3번 이상'처럼 순서가 있으면 설문지 순서로, 없으면 많은 순. options 는 늘 많은 순이다 */
export function inScaleOrder(m) {
  const order = m.one || m.ordinal ? inOrder(m.options.map(o => o.option)) : null;
  return order ? order.map(name => m.options.find(o => o.option === name)) : m.options;
}

/** 선택형: 보기에서 하나를 고른 의견 문항 (분모: 해당 문항 응답자) */
export function singleStats(survey, col) {
  const by = new Map();
  let answered = 0;
  survey.values(col.key).forEach((v, i) => { if (v === null) return; answered++; if (!by.has(v)) by.set(v, []); by.get(v).push(i); });
  return { key: col.key, label: col.label, answered, raw: [...by].map(([option, who]) => ({ option, who })), ...tidyOptions([...by].map(([option, who]) => ({ option, who })), answered) };
}

/** 복수응답 (분모: 해당 문항 응답자) */
export function multiStats(survey, col) {
  const { options, matrix, answered } = survey.column(col.key);
  const raw = options.map((option, i) => ({ option, who: matrix[i].flatMap((x, k) => (x === 1 ? [k] : [])) }));
  const { options: opts, merged } = tidyOptions(raw, answered);
  return { merged, raw, key: col.key, label: col.label, answered, options: opts, totalSelections: opts.reduce((s, o) => s + o.n, 0) };
}

/**
 * 순위 문항: 1순위·2순위…로 나뉜 열을 보기별로 모은다 (분모: 어느 순위에든 답한 사람)
 * options[].n 은 순위와 상관없이 고른 사람 수, at[k] 는 k+1순위로 고른 사람 수, avg 는 고른 사람의 평균 순위.
 * all: 보기 수만큼 순위를 매겨 합계가 뜻이 없는 문항. 이때는 평균 순위가 앞선 순으로 놓는다
 */
export function rankStats(survey) {
  return findRanks(survey.singles || [], c => survey.values(c.key)).map(({ label, columns }) => {
    const lists = columns.map(c => survey.values(c.key)), by = new Map();
    let answered = 0;
    for (let i = 0; i < survey.n; i++) {
      const seen = new Set();
      lists.forEach((l, k) => { const v = l[i]; if (v === null || seen.has(v)) return; seen.add(v); if (!by.has(v)) by.set(v, []); by.get(v).push([i, k]); });
      if (seen.size) answered++;
    }
    const raw = [...by].map(([option, picks]) => ({ option, who: picks.map(p => p[0]) })), { options, merged } = tidyOptions(raw, answered);
    const shown = new Set(options.filter(o => !o.other).map(o => o.option)), rest = [...by].filter(([o]) => !shown.has(o)).flatMap(([, p]) => p);
    const all = by.size <= columns.length;
    const out = options.map(o => {
      const picks = o.other ? rest : by.get(o.option), at = lists.map((_, k) => new Set(picks.filter(p => p[1] === k).map(p => p[0])).size);
      return { ...o, at, avg: picks.length ? mean(picks.map(p => p[1] + 1)) : NaN };
    });
    if (all) out.sort((a, b) => !!a.other - !!b.other || a.avg - b.avg);
    return { key: columns[0].key, keys: columns.map(c => c.key), label, answered, depth: columns.length, all, options: out, merged };
  });
}

/** 응답자 특성 빈도 */
export function respondentProfile(survey, col) {
  const v = survey.values(col.key);
  const valid = v.filter(x => x !== null);
  const counts = new Map();
  valid.forEach(x => counts.set(x, (counts.get(x) || 0) + 1));
  const levels = [...counts.entries()].map(([value, n]) => ({ value, n, pct: n / survey.n * 100 }));
  const order = sortValues(levels.map(l => l.value));
  levels.sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
  return { key: col.key, label: col.label, n: survey.n, valid: valid.length, missing: survey.n - valid.length, levels };
}

/** 응답자 특성의 값 정렬: '1년 미만 · 1~2년 · 3년 이상'처럼 순서가 있으면 그 순서로 */
export const sortValues = list => inOrder(list) || [...list].sort(naturalOrder);

const ORDER_HINTS = ["초", "중", "고", "대", "남", "여"];
/** "중1 < 중2 < 고1", "초등 < 중등 < 고등", "10대 < 20대" 등 자연 정렬 */
export function naturalOrder(a, b) {
  const sa = String(a), sb = String(b);
  const ia = ORDER_HINTS.findIndex(h => sa.startsWith(h)), ib = ORDER_HINTS.findIndex(h => sb.startsWith(h));
  if (ia >= 0 && ib >= 0 && ia !== ib) return ia - ib;
  const na = sa.match(/\d+/), nb = sb.match(/\d+/);
  if (na && nb && +na[0] !== +nb[0]) return +na[0] - +nb[0];
  return sa.localeCompare(sb, "ko");
}
