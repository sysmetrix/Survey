// 지난 조사와 비교 (DOM 비의존): 지난 자료는 문항별 인원·평균·표준편차만 남기고, 원자료는 보관하지 않는다.
// 두 조사의 응답자를 한 사람씩 이을 수 없으므로 독립표본(Welch)으로 비교한다.
import { applySavedCodebook } from "../model/codebook.js";
import { buildSurvey } from "../model/survey.js";
import { analyzeSurvey } from "./run.js";
import { currentNps, naturalOrder, score100 } from "./items.js";
import { welchFromStats } from "../stats/ttest.js";
import { holm } from "../stats/adjust.js";
import { chiSquare } from "../stats/categorical.js";
import { normKey } from "../model/detect.js";
import { hash } from "../core/util.js";
import { kpiValues, cleanKpiValues } from "../evaluation/past-kpi.js";
import { MIN_SHOWN_N, MERGED_LABEL, displayParts } from "../narrative/small-groups.js";

const fin = Number.isFinite;
const str = (v, n = 300) => String(v ?? "").slice(0, n);

/** 분석 결과 → 비교에 쓰는 문항 목록. kind: item(한 번 물은 문항) | post(사전·사후 문항의 사후 점수) */
function itemsOf(A, codebook) {
  const header = key => codebook.columns.find(c => c.key === key)?.header || "", rev = key => !!codebook.columns.find(c => c.key === key)?.reverse;
  return [
    ...A.items.map(i => ({ key: i.key, kind: "item", header: i.header, label: i.label, n: i.n, mean: i.mean, sd: i.sd, min: i.min, max: i.max, overall: !!i.isOverall, reverse: !!i.reverse })),
    ...(A.prepost?.items || []).map(i => ({ key: i.post, kind: "post", header: header(i.post), label: i.label, n: i.unpaired ? i.nPost : i.n, mean: i.mPost, sd: i.sdPost, min: i.scale.min, max: i.scale.max, overall: false, reverse: rev(i.post) })),
  ];
}
const npsOf = (A, codebook) => currentNps(A.nps).map(x => ({ key: x.key, header: codebook.columns.find(c => c.key === x.key)?.header || "", label: x.label, n: x.n, pro: x.promoters, det: x.detractors }));

export const MAX_EARLIER = 3;   // 바로 앞 조사 말고 추이에 더 넣을 수 있는 조사 수
const MAX_LEVELS = 12;          // 항목이 이보다 많은 특성(학교 이름 등)은 구성을 비교하지 않고 저장하지도 않는다

/** 응답자 구성(성별·학년 등) → 저장할 인원. 5명 미만 항목은 이름만 남기고 인원은 합쳐서 저장한다 */
function profileOf(r, header) {
  if (!r.levels.length || r.levels.length > MAX_LEVELS) return null;
  const plan = displayParts(r.levels.map(l => l.n));
  if (plan.omitted) return null;
  const small = plan.parts.find(x => x.merged);
  return { header, label: r.label, levels: plan.parts.filter(x => !x.merged).map(x => ({ value: str(r.levels[x.idx[0]].value, 100), n: r.levels[x.idx[0]].n })),
    ...(small ? { small: { of: small.idx.map(i => str(r.levels[i].value, 100)), n: small.idx.reduce((s, i) => s + r.levels[i].n, 0) } } : {}) };
}

/** 직접 이은 문항은 지난 열의 제목을 이번 제목으로 바꿔 읽는다(지난 자료 자체는 바꾸지 않음) */
const withLinks = (source, links) => (!links.length ? source : { ...source, sheets: source.sheets.map((s, i) => ({ ...s, headers: s.headers.map((h, j) => links.find(l => l.sheet === i && l.index === j)?.header ?? h) })) });
/** 같은 지난 응답을 다시 골랐는지 알아보는 표시. 응답 내용은 되살릴 수 없다 */
export const sourceId = source => hash(JSON.stringify(source.sheets.map(s => [s.headers, s.rows])));

const SCORE = new Set(["likert", "nps", "numeric"]), groupOf = c => (SCORE.has(c.role) ? "score" : c.role === "demographic" ? "who" : "");
/** 제목이 얼마나 비슷한지(0~1, 이어진 두 글자 단위) — 고를 순서를 정하는 데만 쓰고 자동으로 잇지 않는다 */
export function similarity(a, b) {
  const grams = s => { const t = normKey(s), m = new Map(); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a), B = grams(b), size = m => [...m.values()].reduce((s, n) => s + n, 0), total = size(A) + size(B);
  return total ? 2 * [...A].reduce((s, [g, n]) => s + Math.min(n, B.get(g) || 0), 0) / total : 0;
}
/**
 * 지난 응답에서 짝을 찾지 못한 이번 문항과, 이을 수 있는 지난 열(비슷한 제목부터)
 * @returns {{header:string, label:string, sheetName:string, options:{sheet:number, index:number, header:string}[]}[]}
 */
export function linkChoices(source, current, links = []) {
  const { codebook, keyMap } = applySavedCodebook(current, withLinks(source, links), { carry: true });
  const role = (cb, c) => cb.sheets?.[c.sheet]?.role || "", ref = (cb, c) => `${role(cb, c)}|${normKey(c.header)}`;
  const count = cb => cb.columns.reduce((m, c) => m.set(ref(cb, c), (m.get(ref(cb, c)) || 0) + 1), new Map()), nNow = count(current), nPast = count(codebook);
  const free = codebook.columns.filter(c => !c.carriedFrom && !c.pii && groupOf(c) && String(c.header || "").trim());
  // 제목이 같은 열이 둘 이상이면 이어도 어느 것인지 알 수 없어 고르게 하지 않는다
  return current.columns.filter(c => groupOf(c) && !c.pii && !keyMap[c.key] && nNow.get(ref(current, c)) === 1 && !nPast.has(ref(current, c))).map(c => ({
    header: c.header, label: c.label, sheetName: current.sheets?.[c.sheet]?.name || "",
    options: free.filter(o => groupOf(o) === groupOf(c) && role(codebook, o) === role(current, c)).map(o => ({ sheet: o.sheet, index: o.index, header: o.header, like: similarity(o.header, c.header) })).sort((a, b) => b.like - a.like),
  })).filter(x => x.options.length);
}

/** 한 문항을 고르면 다른 시트(사전·사후)에서 제목이 똑같이 바뀐 문항도 함께 잇는다 */
export function linkWithTwins(choices, header, picked) {
  const from = choices.flatMap(c => c.options).find(o => o.sheet === picked.sheet && o.index === picked.index)?.header;
  const own = choices.find(c => c.header === header && c.options.some(o => o.sheet === picked.sheet && o.index === picked.index));
  if (!own) return [];
  const twins = choices.filter(c => c !== own && c.header === header).map(c => c.options.filter(o => o.header === from)).filter(o => o.length === 1).map(([o]) => o);
  return [picked, ...twins].map(o => ({ sheet: o.sheet, index: o.index, header }));
}

/**
 * 지난 응답 → 저장할 집계값. 두 조사를 같은 잣대로 재도록 지금 확인해 둔 문항 설정(역할·척도·점수 방향)으로 읽는다. 응답이 5명 미만인 문항은 싣지 않는다
 * @param {{sheet:number, index:number, header:string}[]} links 이어받기 때 직접 이은 문항: 지난 열 위치 → 이번 문항 제목
 * @param {object[]} kpis 지금 성과지표(지난 실적을 같은 계산식으로 구해 둠)
 */
export function pastSummary(source, current, { name = "", excludeStraight = false, links = [], kpis = [], scoreBasis = "exact" } = {}) {
  const dataset = withLinks(source, links);
  const { codebook } = applySavedCodebook(current, dataset, { carry: true });
  let survey = buildSurvey(dataset, codebook);
  if (excludeStraight && survey.straightLiners.length) survey = buildSurvey(dataset, codebook, { exclude: new Set(survey.straightLiners) });
  const A = analyzeSurvey(survey, { scoreBasis }), keep = x => x.n >= MIN_SHOWN_N;
  // 지난 응답에 지금 척도를 벗어난 값이 많으면(5점 → 7점 등) 다른 척도로 물은 것이라 비교하지 않는다
  const unfit = key => { const c = survey.column(key); return c.invalid > (c.values.filter(v => v !== null).length + c.invalid) * 0.1; };
  const slim = ({ key, ...x }) => ({ ...x, ...("kind" in x && unfit(key) ? { unfit: true } : {}) });
  return cleanPast({ v: 1, name, sid: sourceId(source), linked: links.map(l => ({ ...l, from: source.sheets[l.sheet]?.headers[l.index] })).filter(l => l.from !== l.header),   // 이어받은 문항은 제목이 그대로인 것까지 넘어온다
     fileName: dataset.fileName, excludeStraight, n: A.meta.n, items: itemsOf(A, codebook).filter(keep).map(slim), nps: npsOf(A, codebook).filter(keep).map(slim),
    profiles: A.respondents.map(r => profileOf(r, codebook.columns.find(c => c.key === r.key)?.header || "")).filter(Boolean),
    kpi: kpiValues(A, codebook, kpis, new Set(codebook.columns.filter(c => c.role === "likert" && survey.column(c.key) && unfit(c.key)).map(c => c.key))) });
}

/** 저장 파일에서 읽은 값 점검: 형식이 다르면 버린다 */
export function cleanPast(p, nested = false) {
  if (!p || typeof p !== "object" || !Array.isArray(p.items)) return null;
  const text = x => ({ header: str(x.header), label: str(x.label || x.header) });
  const items = p.items.slice(0, 300).filter(x => x && [x.n, x.mean, x.min, x.max].every(fin) && x.n >= MIN_SHOWN_N && x.max > x.min)
    .map(x => ({ kind: x.kind === "post" ? "post" : "item", ...text(x), n: x.n, mean: x.mean, sd: fin(x.sd) ? x.sd : 0, min: x.min, max: x.max, overall: !!x.overall, reverse: !!x.reverse, ...(x.unfit ? { unfit: true } : {}) }));
  const nps = (Array.isArray(p.nps) ? p.nps : []).slice(0, 20).filter(x => x && [x.n, x.pro, x.det].every(fin) && x.n >= MIN_SHOWN_N).map(x => ({ ...text(x), n: x.n, pro: x.pro, det: x.det }));
  const count = x => x && Number.isInteger(x.n) && x.n >= MIN_SHOWN_N;
  const profiles = (Array.isArray(p.profiles) ? p.profiles : []).slice(0, 30).filter(x => x && Array.isArray(x.levels) && x.levels.length <= MAX_LEVELS && x.levels.every(count)).map(x => ({
    ...text(x), levels: x.levels.map(l => ({ value: str(l.value, 100), n: l.n })),
    ...(count(x.small) && Array.isArray(x.small.of) ? { small: { of: x.small.of.slice(0, MAX_LEVELS).map(v => str(v, 100)), n: x.small.n } } : {}) }));
  const kpi = cleanKpiValues(p.kpi), at = v => Number.isInteger(v) && v >= 0;
  const linked = (Array.isArray(p.linked) ? p.linked : []).slice(0, 300).filter(l => l && at(l.sheet) && at(l.index) && l.header && l.from).map(l => ({ sheet: l.sheet, index: l.index, header: str(l.header, 1000), from: str(l.from, 1000) }));
  const earlier = nested ? [] : (Array.isArray(p.earlier) ? p.earlier : []).slice(0, MAX_EARLIER).map(x => cleanPast(x, true)).filter(Boolean);
  return { v: 1, name: str(p.name, 60) || "지난 조사", fileName: str(p.fileName, 200), excludeStraight: !!p.excludeStraight, n: fin(p.n) ? p.n : 0, items, nps, profiles, ...(kpi ? { kpi } : {}), ...(p.sid ? { sid: str(p.sid, 20) } : {}), ...(linked.length ? { linked } : {}), ...(earlier.length ? { earlier } : {}) };
}

/** 저장값 ↔ 조사 목록(최근 → 이전 순). 맨 앞이 문항별로 검정하는 기준 조사이고 나머지는 추이에만 쓴다 */
export const pastList = p => (p ? [{ ...p, earlier: undefined }, ...(p.earlier || [])] : []);
export const fromPastList = list => (list.length ? cleanPast({ ...list[0], earlier: list.slice(1) }) : null);

/** 제목으로 찾기. 같은 제목이 둘 이상이면 어느 것인지 알 수 없어 잇지 않는다 */
function indexBy(list, ref) {
  const m = new Map();
  for (const x of list) { const k = ref(x); if (normKey(x.header)) m.set(k, m.has(k) ? null : x); }
  return m;
}
const Z95 = 1.959963984540054;
const npsVar = x => { const p = x.pro / 100, q = x.det / 100; return (p + q - (p - q) ** 2) / x.n; };

/** 해마다 달리 적기 쉬운 보기 이름을 한 가지로: 여자·여성·여학생 → 여, 중학교 1학년·중1학년 → 중1, 만 14세·14살 → 14세 */
export function levelKey(value) {
  const t = String(value ?? "").replace(/[\s·.,_-]/g, "").toLowerCase();
  if (/^(남|남자|남성|남학생|male|m)$/.test(t)) return "남";
  if (/^(여|여자|여성|여학생|female|f)$/.test(t)) return "여";
  const grade = t.match(/^(초|중|고)(?:등학교|등|학교)?([1-6])(?:학년)?$/), school = t.match(/^(초|중|고)(?:등학생|등학교|등부|등|학생|학교|학부)?$/), age = t.match(/^만?(\d{1,2})(?:세|살)$/);
  return grade ? grade[1] + grade[2] : school ? `${school[1]}학교` : age ? `${age[1]}세` : t;
}
/** 지난 보기 이름 → 이번 보기 이름. 양쪽에서 하나씩만 맞을 때만 바꾼다 */
function levelNames(nowNames, pastNames) {
  const only = (list, other) => { const m = new Map(); list.filter(v => !other.includes(v)).forEach(v => { const k = levelKey(v); m.set(k, m.has(k) ? null : v); }); return m; };
  const N = only(nowNames, pastNames), P = only(pastNames, nowNames), out = new Map(), taken = new Set(nowNames.filter(v => pastNames.includes(v)).map(levelKey));
  for (const [k, v] of P) if (v && N.get(k) && !taken.has(k)) out.set(v, N.get(k));
  return v => out.get(v) ?? v;
}

/**
 * 응답자 구성 비교. 어느 한 조사에서라도 5명 미만인 항목은 두 조사 모두 '기타'로 묶어 견준다
 * @returns {{rows:object[], unlike:string[]}} unlike: 보기 이름이 서로 달라(여/여자 등) 견줄 수 없는 특성
 */
function compareProfiles(A, past, codebook) {
  const P = indexBy(past.profiles || [], x => normKey(x.header)), rows = [], unlike = [];
  for (const r of A.respondents) {
    const o = P.get(normKey(codebook.columns.find(c => c.key === r.key)?.header));
    if (!o || r.levels.length > MAX_LEVELS) continue;
    const now = new Map(r.levels.map(l => [str(l.value, 100), l.n])), name = levelNames([...now.keys()], [...o.levels.map(l => l.value), ...(o.small?.of || [])]);
    const old = new Map(o.levels.map(l => [name(l.value), l.n])), small = new Set((o.small?.of || []).map(name));
    const all = [...new Set([...now.keys(), ...old.keys(), ...small])].sort(naturalOrder);
    const nNow = [...now.values()].reduce((s, n) => s + n, 0), nPast = [...old.values()].reduce((s, n) => s + n, 0) + (o.small?.n || 0);
    if (nNow < MIN_SHOWN_N || nPast < MIN_SHOWN_N) continue;
    const both = all.filter(v => now.has(v) && (old.has(v) || small.has(v)));
    if (both.reduce((s, v) => s + now.get(v), 0) < nNow / 2 || both.reduce((s, v) => s + (old.get(v) || 0), 0) + (both.some(v => small.has(v)) ? o.small.n : 0) < nPast / 2) { unlike.push(r.label); continue; }
    const etc = new Set([...small, ...all.filter(v => now.has(v) && now.get(v) < MIN_SHOWN_N)]);
    const sums = () => [[...etc].reduce((s, v) => s + (old.get(v) || 0), o.small?.n || 0), [...etc].reduce((s, v) => s + (now.get(v) || 0), 0)];
    const rest = all.filter(v => !etc.has(v)).sort((a, b) => (now.get(b) || 0) + (old.get(b) || 0) - (now.get(a) || 0) - (old.get(a) || 0));
    while (etc.size && rest.length && sums().some(n => n > 0 && n < MIN_SHOWN_N)) etc.add(rest.pop());
    if (sums().some(n => n > 0 && n < MIN_SHOWN_N)) continue;
    const levels = all.filter(v => !etc.has(v)).map(v => ({ value: v, past: old.get(v) || 0, now: now.get(v) || 0 }));
    if (etc.size) { const [a, b] = sums(); levels.push({ value: MERGED_LABEL, past: a, now: b, merged: true }); }
    if (levels.length < 2) continue;
    levels.forEach(l => { l.pastPct = l.past / nPast * 100; l.nowPct = l.now / nNow * 100; l.diff = l.nowPct - l.pastPct; });
    rows.push({ key: r.key, label: r.label, nPast, nNow, levels, p: chiSquare([levels.map(l => l.past), levels.map(l => l.now)])?.p ?? NaN, pAdj: NaN, top: [...levels].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0] });
  }
  const adj = holm(rows.map(r => r.p));
  rows.forEach((r, i) => { r.pAdj = adj[i]; });
  return { rows, unlike };
}

/** 조사 3개 이상의 추이(오래된 조사 → 이번 조사). 점수만 늘어놓고 검정하지 않는다 */
function trendOf(base, earlier) {
  if (!earlier.length) return null;
  const comps = [...earlier].reverse().concat(base), keys = new Map();
  comps.forEach(c => c.rows.forEach(r => keys.set(r.key, r)));
  const rows = [...keys.values()].map(r => ({ key: r.key, kind: r.kind, label: r.label, overall: r.overall, values: [...comps.map(c => c.rows.find(x => x.key === r.key)?.past.score100 ?? NaN), r.now.score100] }));
  const npsKeys = new Map();
  comps.forEach(c => c.nps.forEach(n => npsKeys.set(n.key, n)));
  const nps = [...npsKeys.values()].map(n => ({ key: n.key, label: n.label, values: [...comps.map(c => c.nps.find(x => x.key === n.key)?.past ?? NaN), n.now] }));
  if (!rows.length && !nps.length) return null;
  // 평균은 모든 조사에 다 있는 문항으로만 낸다(해마다 다른 문항이 섞이면 추이가 아니라 문항 차이가 된다)
  const same = rows.filter(r => r.kind === "item" && !r.overall && r.values.every(fin));
  return {
    surveys: [...comps.map(c => ({ name: c.name, n: c.nPast })), { name: "이번 조사", n: base.nNow }], rows, nps,
    common: same.length >= 2 ? { k: same.length, values: same[0].values.map((_, i) => same.reduce((s, r) => s + r.values[i], 0) / same.length) } : null,
  };
}

/**
 * 이번 분석과 지난 집계값 비교
 * @returns {null|{name:string, nPast:number, nNow:number, rows:object[], nps:object[], mismatch:string[], onlyPast:string[], onlyNow:string[], common:null|{k:number,past:number,now:number}}}
 */
export function comparePast(A, past, codebook, { scoreBasis = "exact" } = {}) {
  if (!past) return null;
  const now = itemsOf(A, codebook), ref = x => `${x.kind}|${normKey(x.header)}`;
  const P = indexBy(past.items, ref), N = indexBy(now, ref);
  const rows = [], mismatch = [], used = new Set();
  for (const x of now) {
    const k = ref(x), o = N.get(k) ? P.get(k) : null;
    if (!o || x.n < MIN_SHOWN_N) continue;
    used.add(k);
    if (o.unfit || o.min !== x.min || o.max !== x.max || o.reverse !== x.reverse) { mismatch.push(x.label); continue; }
    const t = welchFromStats(x.n, x.mean, x.sd ** 2, o.n, o.mean, o.sd ** 2), to100 = v => v / (x.max - x.min) * 100;
    const a = score100(o.mean, x.min, x.max, scoreBasis), b = score100(x.mean, x.min, x.max, scoreBasis);
    rows.push({ key: x.key, kind: x.kind, label: x.label, overall: x.overall, past: { n: o.n, mean: o.mean, sd: o.sd, score100: a }, now: { n: x.n, mean: x.mean, sd: x.sd, score100: b },
      diff100: b - a, ci100: (t?.ci || [NaN, NaN]).map(to100), p: t?.p ?? NaN, pAdj: NaN });
  }
  // 전반 만족도는 한 번만 보는 대표 문항이라 보정하지 않고, 나머지는 종류별로 한 묶음으로 보정
  rows.filter(r => r.overall).forEach(r => { r.pAdj = r.p; });
  for (const kind of ["item", "post"]) { const g = rows.filter(r => r.kind === kind && !r.overall), adj = holm(g.map(r => r.p)); g.forEach((r, i) => { r.pAdj = adj[i]; }); }
  const PN = indexBy(past.nps, x => normKey(x.header));
  const nps = npsOf(A, codebook).filter(x => x.n >= MIN_SHOWN_N && PN.get(normKey(x.header))).map(x => {
    const o = PN.get(normKey(x.header)), a = o.pro - o.det, b = x.pro - x.det, half = Z95 * Math.sqrt(npsVar(o) + npsVar(x)) * 100;
    return { key: x.key, label: x.label, past: a, now: b, nPast: o.n, nNow: x.n, diff: b - a, ci: [b - a - half, b - a + half] };
  });
  const detail = rows.filter(r => r.kind === "item" && !r.overall), avg = f => detail.reduce((s, r) => s + f(r), 0) / detail.length;
  const out = {
    name: past.name, nPast: past.n, nNow: A.meta.n, rows, nps, mismatch,
    onlyPast: past.items.filter(x => !used.has(ref(x))).map(x => x.label), onlyNow: now.filter(x => !used.has(ref(x))).map(x => x.label),
    common: detail.length >= 2 ? { k: detail.length, past: avg(r => r.past.score100), now: avg(r => r.now.score100) } : null,
    linked: (past.linked || []).filter(l => normKey(l.from) !== normKey(l.header)).map(l => ({ survey: past.name, from: l.from, to: l.header })), profiles: compareProfiles(A, past, codebook), earlier: [], trend: null,
  };
  if (past.earlier?.length) {
    const older = past.earlier.map(e => comparePast(A, { ...e, earlier: undefined }, codebook, { scoreBasis }));
    out.earlier = older.map(c => ({ name: c.name, nPast: c.nPast, count: c.rows.length + c.nps.length, onlyNow: c.onlyNow.length }));
    out.linked.push(...older.flatMap(c => c.linked));
    out.trend = trendOf(out, older);
  }
  return out;
}

/** 추이 그래프에 그릴 선: 전반 만족도와 공통 문항 평균(값이 2개 이상인 것만) */
export const pastTrendSeries = t => [t.rows.find(r => r.overall) && { name: "전반 만족도", values: t.rows.find(r => r.overall).values }, t.common && { name: `공통 문항 ${t.common.k}개 평균`, values: t.common.values }]
  .filter(s => s && s.values.filter(fin).length >= 2);
