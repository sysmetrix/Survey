// 지난 조사와 비교 (DOM 비의존): 지난 자료는 문항별 인원·평균·표준편차만 남기고, 원자료는 보관하지 않는다.
// 두 조사의 응답자를 한 사람씩 이을 수 없으므로 독립표본(Welch)으로 비교한다.
import { applySavedCodebook } from "../model/codebook.js";
import { buildSurvey } from "../model/survey.js";
import { analyzeSurvey } from "./run.js";
import { currentNps, score100 } from "./items.js";
import { welchFromStats } from "../stats/ttest.js";
import { holm } from "../stats/adjust.js";
import { normKey } from "../model/detect.js";
import { MIN_SHOWN_N } from "../narrative/small-groups.js";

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

/**
 * 지난 응답 → 저장할 집계값. 두 조사를 같은 잣대로 재도록 지금 확인해 둔 문항 설정(역할·척도·점수 방향)으로 읽는다. 응답이 5명 미만인 문항은 싣지 않는다
 * @param {{sheet:number, index:number, header:string}[]} links 이어받기 때 직접 이은 문항: 지난 열 위치 → 이번 문항 제목
 */
export function pastSummary(source, current, { name = "", excludeStraight = false, links = [] } = {}) {
  const dataset = !links.length ? source : { ...source, sheets: source.sheets.map((s, i) => ({ ...s, headers: s.headers.map((h, j) => links.find(l => l.sheet === i && l.index === j)?.header ?? h) })) };
  const { codebook } = applySavedCodebook(current, dataset, { carry: true });
  let survey = buildSurvey(dataset, codebook);
  if (excludeStraight && survey.straightLiners.length) survey = buildSurvey(dataset, codebook, { exclude: new Set(survey.straightLiners) });
  const A = analyzeSurvey(survey), keep = x => x.n >= MIN_SHOWN_N;
  // 지난 응답에 지금 척도를 벗어난 값이 많으면(5점 → 7점 등) 다른 척도로 물은 것이라 비교하지 않는다
  const unfit = key => { const c = survey.column(key); return c.invalid > (c.values.filter(v => v !== null).length + c.invalid) * 0.1; };
  const slim = ({ key, ...x }) => ({ ...x, ...("kind" in x && unfit(key) ? { unfit: true } : {}) });
  return cleanPast({ v: 1, name, fileName: dataset.fileName, excludeStraight, n: A.meta.n, items: itemsOf(A, codebook).filter(keep).map(slim), nps: npsOf(A, codebook).filter(keep).map(slim) });
}

/** 저장 파일에서 읽은 값 점검: 형식이 다르면 버린다 */
export function cleanPast(p) {
  if (!p || typeof p !== "object" || !Array.isArray(p.items)) return null;
  const text = x => ({ header: str(x.header), label: str(x.label || x.header) });
  const items = p.items.slice(0, 300).filter(x => x && [x.n, x.mean, x.min, x.max].every(fin) && x.n >= MIN_SHOWN_N && x.max > x.min)
    .map(x => ({ kind: x.kind === "post" ? "post" : "item", ...text(x), n: x.n, mean: x.mean, sd: fin(x.sd) ? x.sd : 0, min: x.min, max: x.max, overall: !!x.overall, reverse: !!x.reverse, ...(x.unfit ? { unfit: true } : {}) }));
  const nps = (Array.isArray(p.nps) ? p.nps : []).slice(0, 20).filter(x => x && [x.n, x.pro, x.det].every(fin) && x.n >= MIN_SHOWN_N).map(x => ({ ...text(x), n: x.n, pro: x.pro, det: x.det }));
  return { v: 1, name: str(p.name, 60) || "지난 조사", fileName: str(p.fileName, 200), excludeStraight: !!p.excludeStraight, n: fin(p.n) ? p.n : 0, items, nps };
}

/** 제목으로 찾기. 같은 제목이 둘 이상이면 어느 것인지 알 수 없어 잇지 않는다 */
function indexBy(list, ref) {
  const m = new Map();
  for (const x of list) { const k = ref(x); if (normKey(x.header)) m.set(k, m.has(k) ? null : x); }
  return m;
}
const Z95 = 1.959963984540054;
const npsVar = x => { const p = x.pro / 100, q = x.det / 100; return (p + q - (p - q) ** 2) / x.n; };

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
  return {
    name: past.name, nPast: past.n, nNow: A.meta.n, rows, nps, mismatch,
    onlyPast: past.items.filter(x => !used.has(ref(x))).map(x => x.label), onlyNow: now.filter(x => !used.has(ref(x))).map(x => x.label),
    common: detail.length >= 2 ? { k: detail.length, past: avg(r => r.past.score100), now: avg(r => r.now.score100) } : null,
  };
}
