// 그래프 대체 텍스트: 화면 낭독기·한글·파워포인트가 같은 설명을 쓰도록 차트 사양에서 문장을 만든다.
// 그림에 보이는 값만 적는다(그림에 없는 집단·응답자 정보를 새로 드러내지 않는다).
import { round } from "../core/util.js";
const MAX_ROWS = 15;
const num = (v, d = 1) => (Number.isFinite(v) ? round(v, d).toFixed(d) : "-");
const list = rows => rows.slice(0, MAX_ROWS).join(", ") + (rows.length > MAX_ROWS ? ` 외 ${rows.length - MAX_ROWS}개` : "");

const KINDS = {
  hbar: (c, o) => {
    const f = v => (Number.isFinite(v) ? `${o.valueFmt ? o.valueFmt(v) : num(v)}${o.unit || ""}` : "값 없음");
    const ref = Number.isFinite(o.refValue) ? ` ${o.refLabel || "기준"} ${f(o.refValue)}.` : "";
    return `가로 막대 그래프. ${list(c.data.map(d => `${d.label} ${f(d.value)}`))}.${ref}`;
  },
  likertDiverging: c => `응답 분포 그래프. ${list(c.rows.map(r => `${r.label}: ${r.pct.map((p, i) => `${c.levelLabels[i] ?? i + 1} ${num(p, 0)}%`).join(" · ")}`))}.`,
  dumbbell: (c, o) => {
    const f = o.valueFmt || (v => num(v, 2));
    return `사전·사후 비교 그래프. ${list(c.data.map(r => `${r.label} 사전 ${f(r.pre)}에서 사후 ${f(r.post)}${r.sig ? "(유의함)" : ""}`))}.`;
  },
  kpiBullet: c => `성과지표 달성률 그래프. ${list(c.data.map(r => `${r.label} ${Number.isFinite(r.rate) ? `${num(r.rate)}%` : "측정 불가"}`))}.`,
  ipaScatter: (c, o) => `중요도와 만족도 산점도. ${list(c.data.map(p => `${p.label} 중요도 ${num(p.importance, 2)} · 만족도 ${num(p.performance)}점${(p.quadrant ? p.quadrant === "집중 개선" : p.importance >= o.meanI && p.performance < o.meanP) ? "(집중 개선)" : ""}`))}.`,
  npsBar: c => `추천 지수 그래프. 추천 ${num(c.data.promoters)}%, 중립 ${num(c.data.passives)}%, 비추천 ${num(c.data.detractors)}%, NPS ${c.data.nps >= 0 ? "+" : ""}${num(c.data.nps)}.`,
  surveyTrend: (c, o) => {
    const f = o.valueFmt || (v => num(v));
    return `조사별 점수 추이 그래프. ${list(c.data.series.map(s => `${s.name}: ${c.data.labels.map((l, i) => `${l} ${Number.isFinite(s.values[i]) ? `${f(s.values[i])}점` : "값 없음"}`).join(" · ")}`))}.`;
  },
  groupedHbar: (c, o) => {
    const f = o.valueFmt || (v => num(v));
    return `집단 비교 그래프. ${list(c.categories.map((name, i) => `${name}: ${c.series.filter(s => Number.isFinite(s.values[i])).map(s => `${s.name} ${f(s.values[i])}`).join(" · ")}`))}.`;
  },
};

/** 차트 사양 → 대체 텍스트. 설명을 만들 수 없는 차트는 빈 이름 대신 "그래프" */
export function chartAlt(chart) {
  const o = { ...(chart?.opts || {}) };
  if (typeof o.valueFmt !== "function") delete o.valueFmt;
  try {
    const body = KINDS[chart.kind]?.(chart, o) || "그래프";
    return (o.title ? `${o.title}. ${body}` : body).replace(/\s+/g, " ").trim();
  } catch { return o.title || "그래프"; }
}
