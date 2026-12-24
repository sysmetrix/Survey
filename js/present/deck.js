// 발표 슬라이드 구성 (순수 모듈): 분석 결과 → 슬라이드 배열
// 원칙(데이터 스토리텔링): 슬라이드당 하나의 메시지, 결론을 말하는 제목(행동형 제목), 핵심 수치 1개 강조,
//   차트는 메시지에 맞는 형태 1개, 근거(n·검정)는 각주·발표자 노트로
import { pastTrendSeries } from "../analysis/past-compare.js";
import { levelWord, f1, f2, signed, pText, statParen, topNames, isSig, sigP, DEFAULT_THRESHOLDS, sigPhrase, isSatisItem, isSatisSurvey, byLabel, meanOnlySig as rankDisagrees } from "../narrative/vocab.js";
import { pastChange } from "../evaluation/past-kpi.js";
import { josa } from "../narrative/josa.js";
import { DESIGN_LABELS } from "../model/codebook.js";
import { labelGroups, reverseTag, REVERSE_FIG_NOTE, RETRO_NOTE, overallOutlook, kpiTargetText, kpiActualText, kpiDiffText, kpiPastText } from "../report/build-report.js";
import { displayCross, MERGED_LABEL } from "../narrative/small-groups.js";
import { rankText, rankChart } from "../narrative/ranks.js";
import { choiceItems, inScaleOrder, score100, currentNps, npsHeadline } from "../analysis/items.js";
import { koDate } from "../core/util.js";
import { isFeatureOn } from "../admin/flags-client.js";
import { measurementResults } from "../evaluation/measurement-results.js";
import { validateKpiEvidence } from "../evaluation/reference-evidence.js";
import { METRICS, shownRate, kpiRateText } from "../evaluation/kpi.js";

const q = s => `‘${s}’`;
const short = (s, n = 18) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

/**
 * @returns {{id:string, type:'cover'|'stats'|'chart'|'hero'|'voice'|'columns'|'end', section:string, title:string,
 *   subtitle?:string, chart?:object, stats?:object[], hero?:object, aside?:object, quotes?:object, columns?:object[],
 *   chips?:string[], notes:string[], source?:string}[]}
 */
export function buildDeck({ analysis: A, evaluation: E = null, logicModel: LM = null, codebook: CB, settings: S = {}, past = null }) {
  const t = { ...DEFAULT_THRESHOLDS, ...(S.thresholds || {}) };
  const slides = [];
  const add = s => slides.push({ notes: [], ...s });
  const P = A.prepost;
  const ALLP = P?.domains.find(d => d.id === "ALL") || (P?.items.length === 1 ? P.items[0] : null);
  const overall = A.overallItem, tot = A.total;
  const detail = A.items.filter(it => !it.isOverall).sort((a, b) => b.score100 - a.score100);
  const sat = overall ? overall.score100 : tot?.score100;
  const n = A.meta.n, satis = isSatisSurvey(A.items), scoreWord = overall || satis ? "만족도" : "척도 문항 평균";
  const title = S.reportTitle || (LM?.programName ? LM.programName : "설문조사 결과");
  const colOf = key => CB?.columns.find(c => c.key === key);

  // 1. 표지
  add({ id: "cover",
    type: "cover", section: "결과 보고", title,
    subtitle: [S.orgName, S.author, S.date || koDate()].filter(Boolean).join(" · "),
    chips: [LM?.period, LM?.target, `응답자 ${n}명`, DESIGN_LABELS[A.meta.design]].filter(Boolean),
    notes: [LM?.purpose ? `사업목적: ${LM.purpose}` : "", `분석 대상 ${n}명, ${DESIGN_LABELS[A.meta.design]}`].filter(Boolean),
  });

  // 2. 한눈에 보기 (핵심 수치 타일)
  const stats = [{ id: "n", label: "응답자", value: String(n), unit: "명", sub: P?.matching && !P.unpaired ? `사전·사후 매칭 ${P.matchedN}명` : DESIGN_LABELS[A.meta.design] }];
  if (E?.results.length) stats.push({ id: "kpi", label: "성과지표 달성", value: E.summary.measured ? `${E.summary.achieved}/${E.summary.measured}` : "-", unit: E.summary.measured ? "개" : "", sub: E.summary.measured ? "판정 가능한 지표 기준" : "판정 가능한 지표 없음", tone: "neutral" });
  if (ALLP) stats.push({ id: "prepost", label: "참여 전후 변화", value: signed(ALLP.diff), unit: "점", sub: `${f2(ALLP.mPre)} → ${f2(ALLP.mPost)} · ${pText(ALLP.primary.p)}`, tone: ALLP.primary.p < 0.05 && ALLP.diff > 0 ? "good" : "neutral" });
  if (Number.isFinite(sat)) stats.push({ id: "sat", label: overall ? "전반적 만족도" : scoreWord, value: f2(sat), unit: "점", sub: `100점 환산 · ${levelWord(sat, t)}` });
  const nps0 = currentNps(A.nps)[0], npsName = nps0 ? npsHeadline(nps0, A.nps) : "";
  if (nps0) stats.push({ id: "nps", label: npsName, value: signed(nps0.nps, 1), unit: "", sub: `추천 ${f1(nps0.promoters)}% · 비추천 ${f1(nps0.detractors)}%` });
  const outlook = overallOutlook(A, E, t);
  const head = [];
  if (E?.summary.measured) head.push(`성과지표 ${E.summary.measured}개 중 ${E.summary.achieved}개 달성`);
  if (ALLP && ALLP.primary.p < 0.05 && ALLP.diff > 0) head.push(`참여 후 성과 점수 ${signed(ALLP.diff)}점 향상`);
  if (ALLP && ALLP.primary.p < 0.05 && ALLP.diff < 0) head.push(`참여 후 성과 점수 ${signed(ALLP.diff)}점 하락`);
  if (head.length < 2 && Number.isFinite(sat)) head.push(`${scoreWord} ${f2(sat)}점(${levelWord(sat, t)})`);
  add({ id: "summary", type: "stats", section: "한눈에 보기", title: head.slice(0, 2).join(", ") || "조사 결과 요약", stats: stats.slice(0, 5), notes: stats.map(s => `${s.label}: ${s.value}${s.unit} (${s.sub})`) });

  // 3. 성과지표
  if (E?.results.length) {
    const s = E.summary;
    const measured = E.results.filter(r => Number.isFinite(r.rate));
    const miss = E.results.filter(r => r.judgment === "미달성");
    const undecided = E.results.filter(r => r.error || r.judgment === "목표 미설정");
    const withRate = r => `${r.name} ${kpiRateText(r, t)}`;
    add({ id: "kpi",
      type: "chart", section: "성과지표",
      title: s.measured ? `성과지표 ${s.measured}개 중 ${s.achieved}개 달성${s.mostly ? `, ${s.mostly}개 대체로 달성` : ""}` : "목표 달성 여부를 판정할 수 있는 지표가 없습니다",
      subtitle: [s.measured && `목표 달성 정도: ${s.grade}`, s.total > s.measured && `판정하지 못한 지표 ${s.total - s.measured}개 제외`, Number.isFinite(s.avgRate) && `평균 달성률 ${f1(E.results.some(r => Number.isFinite(r.rate) && r.judgment !== "달성") && s.avgRate < 100 ? Math.min(s.avgRate, 99.9) : s.avgRate)}%`].filter(Boolean).join(" · "),
      chart: measured.length ? { kind: "kpiBullet", data: measured.map(r => ({ label: r.name, rate: shownRate(r, t) })), opts: { mostly: t.kpiMostly, width: 900 } } : null,
      aside: miss.length ? { title: "미달성 지표", items: miss.map(withRate) }
        : undecided.length ? { title: "판정하지 못한 지표", items: undecided.map(withRate).slice(0, 4) }
        : { title: s.mostly ? "모든 지표 목표 근접" : "모든 지표 목표 달성", items: E.results.map(withRate).slice(0, 4) },
      notes: E.results.map(r => { const validation = isFeatureOn("referenceEvidence") ? validateKpiEvidence(r, (METRICS[r.metric] || METRICS.manual).kind) : { valid:false }; const evidence = validation.valid ? validation.evidence : null; return `${r.name}: 목표 ${kpiTargetText(r)}, 실적 ${kpiActualText(r)}, ${r.judgment}${pastChange(r) ? `, 지난 조사 ${kpiPastText(r, r.pastActuals[0])}(${kpiDiffText(r, pastChange(r).diff)})` : ""}${r.facts ? ` (${r.facts})` : ""}${evidence ? ` · 해석 근거 [${evidence.id}] ${evidence.title}: ${evidence.principle} · 적용 사유 ${r.evidenceRationale}` : ""}`; }),
      source: `달성률 = 실적 ÷ 목표 × 100 · 판정: ${t.kpiAchieved}% 이상 달성, ${t.kpiMostly}% 이상 대체로 달성${isFeatureOn("referenceEvidence") ? ` · 검토 완료 근거 ${E.results.filter(r => validateKpiEvidence(r, (METRICS[r.metric] || METRICS.manual).kind).valid).length}건` : ""}`,
    });
  }

  // 4. 사전·사후 (핵심 수치 + 영역/문항 덤벨)
  const ppN = P?.unpaired && ALLP ? `비매칭 사전 n=${ALLP.nPre}·사후 n=${ALLP.nPost}` : `매칭 n=${P?.matchedN}`;
  if (ALLP) {
    const sig = ALLP.primary.p < 0.05; // 전체 평균은 단일 검정 — 원래 p
    const doms = P.domains.filter(d => d.id !== "ALL");
    // 영역·문항별 표시는 여러 검정을 반복한 결과이므로 Holm 보정 p 기준
    const rowsFrom = list => list.slice(0, 8).map(d => ({ label: d.name || d.label, pre: d.mPre, post: d.mPost, sig: isSig(d.primary) }));
    const scale = P.items[0].scale;
    // 발표용: 변화가 보이도록 가로축을 값 범위(정수 단위)로 확대 — 각주에 명시
    const zoom = rows => {
      const v = rows.flatMap(r => [r.pre, r.post]).filter(Number.isFinite);
      return v.length ? { min: Math.max(scale.min, Math.floor(Math.min(...v) - 0.2)), max: Math.min(scale.max, Math.ceil(Math.max(...v) + 0.2)) } : { min: scale.min, max: scale.max };
    };
    add({ id: "prepost",
      type: "hero", section: "성과 변화",
      title: sig && ALLP.diff > 0 ? `참여 후 성과 점수가 ${signed(ALLP.diff)}점 향상됐습니다` : sig && ALLP.diff < 0 ? `참여 후 성과 점수가 ${f2(Math.abs(ALLP.diff))}점 낮아졌습니다` : `참여 전후 성과 점수 변화는 ${signed(ALLP.diff)}점입니다`,
      subtitle: sig ? `통계적으로 유의한 ${ALLP.diff < 0 ? "하락" : "변화"}${Number.isFinite(ALLP.primary.effect) ? ` · 효과크기: ${ALLP.primary.effectLabel}` : ""}` : Number.isFinite(ALLP.primary.p) ? "통계적으로 유의한 변화는 확인되지 않음" : "검정할 수 없어 통계적 유의성은 판단하지 않음",
      hero: {
        value: signed(ALLP.diff), unit: "점", caption: `사전 ${f2(ALLP.mPre)} → 사후 ${f2(ALLP.mPost)}`,
        facts: [`${ALLP.primary.name} ${statParen(ALLP.primary)}`, Number.isFinite(ALLP.improvedPct) ? `참여자 ${f1(ALLP.improvedPct)}% 향상` : "", `100점 환산 ${f2(ALLP.score100Pre)} → ${f2(ALLP.score100Post)}`].filter(Boolean),
      },
      chart: { kind: "dumbbell", data: rowsFrom(doms.length >= 2 ? doms : P.items), opts: { ...zoom(rowsFrom(doms.length >= 2 ? doms : P.items)), width: 620, labelWidth: 130 } },
      notes: [...P.domains.map(d => `${d.name}: ${f2(d.mPre)} → ${f2(d.mPost)} ${statParen(d.primary)}`), P.retrospective ? RETRO_NOTE : "", P.unpaired ? "같은 사람을 이어 비교한 것이 아니므로 개인의 변화로 단정할 수 없음" : P.matchedN < t.minN ? `매칭 ${P.matchedN}명으로 표본이 작음` : ""].filter(Boolean),
      source: `${ppN} · * Holm 보정 p<.05 · 가로축은 값이 있는 구간만 확대`,
    });
    if (doms.length >= 2 && P.items.length >= 2) {
      const up = P.items.filter(i => isSig(i.primary) && i.diff > 0).sort((a, b) => b.diff - a.diff);
      const flat = P.items.filter(i => Number.isFinite(sigP(i.primary)) && !isSig(i.primary)), down = [...outlook.declined].sort((a, b) => a.diff - b.diff);
      add({ id: "prepost-items",
        type: "chart", section: "성과 변화",
        title: down.length > up.length ? `${q(short(down[0].label, 20))} 문항이 가장 크게 떨어졌습니다(${signed(down[0].diff)}점)` : up.length ? `${q(short(up[0].label, 20))} 문항이 가장 크게 올랐습니다(${signed(up[0].diff)}점)` : flat.length ? "유의한 변화가 확인된 문항이 없습니다" : "문항별 변화를 검정할 수 없습니다",
        subtitle: up.length === P.items.length ? "모든 문항에서 유의한 향상" : down.length === P.items.length ? "모든 문항에서 유의한 하락"
          : [P.items.length > up.length + down.length + flat.length && "검정할 수 없는 문항 있음", up.length && down.length && `유의한 향상 ${up.length}개`, down.length && `유의한 하락 ${down.length}개`, flat.length && `변화가 유의하지 않은 문항 ${flat.length}개`].filter(Boolean).join(" · "),
        chart: { kind: "dumbbell", data: rowsFrom(P.items.slice(0, 10)), opts: { ...zoom(rowsFrom(P.items.slice(0, 10))), width: 900, labelWidth: 280 } },
        notes: P.items.map(i => `${i.label}: ${f2(i.mPre)} → ${f2(i.mPost)} ${statParen(i.primary)}`),
        source: `${ppN} · * Holm 보정 p<.05 · 가로축은 값이 있는 구간만 확대`,
      });
    }
  }

  // 5. 만족도 순위
  if (detail.length >= 2) {
    const hi = detail[0], lo = detail.at(-1);
    add({ id: "ranking",
      type: "chart", section: satis ? "만족도" : "문항별 점수",
      title: f2(hi.score100) === f2(lo.score100) ? `세부 문항 ${detail.length}개의 점수가 모두 ${f2(hi.score100)}점으로 같습니다`
        : `${topNames(detail, i => f2(i.score100), i => q(short(reverseTag(i), 16)))} ${f2(hi.score100)}점으로 가장 높고, ${topNames([...detail].reverse(), i => f2(i.score100), i => q(short(reverseTag(i), 16)))} ${f2(lo.score100)}점으로 가장 낮습니다`,
      subtitle: tot && Number.isFinite(tot.score100) ? `세부 문항 평균 ${f2(tot.score100)}점(100점 환산, ${levelWord(tot.score100, t)})` : "",
      chart: { kind: "hbar", data: detail.slice(0, 12).map(i => ({ label: reverseTag(i), value: i.score100 })), opts: { max: 100, refValue: tot?.score100 ?? null, refLabel: "평균", unit: "점", width: 900, labelWidth: 280, valueFmt: f2 } },
      notes: detail.map(i => `${i.label}: ${f2(i.mean)}점(100점 ${f2(i.score100)}, 긍정 ${f1(i.top2)}%, 부정 ${f1(i.bottom2)}%)`),
      source: `100점 환산 = (평균 - 최소) ÷ (최대 - 최소) × 100${A.meta.scoreBasis === "rounded" ? "(표시된 소수 둘째 자리 평균 기준)" : "(반올림 전 평균 기준)"} · n=${Math.min(...detail.map(i => i.n))}`,
    });
  }

  // 6. 응답 분포
  const withOverall = [overall, ...detail].filter(Boolean);
  {
    // 보기(동의형·만족형 등)가 같은 문항이 가장 많은 묶음만 한 장에 실음
    const groups = labelGroups(withOverall, colOf), top = groups.flatMap(g => g.items).sort((a, b) => b.bottom2 - a.bottom2)[0];
    // 부정응답이 가장 많은 문항이 그림에 꼭 들어가도록, 그 문항이 있는 묶음을 싣고 10개를 넘으면 마지막 자리에 넣는다
    const group = top?.bottom2 >= 10 ? groups.find(g => g.items.includes(top)) : groups[0], dist = group ? group.items.slice(0, 10) : [];
    if (dist.length) {
      const worst = [...group.items].sort((a, b) => b.bottom2 - a.bottom2)[0];
      if (worst.bottom2 >= 10 && !dist.includes(worst)) dist[dist.length - 1] = worst;
      const minTop = Math.min(...dist.map(i => i.top2));
      add({ id: "dist",
        type: "chart", section: "응답 분포",
        title: worst.bottom2 >= 10 ? `${q(short(reverseTag(worst), 18))} 부정응답이 ${f1(worst.bottom2)}%로 가장 많습니다` : `${dist.length === withOverall.length ? "모든 문항" : `문항 ${dist.length}개`}의 긍정응답률이 ${f1(minTop)}% 이상입니다`,
        subtitle: "가운데 선 왼쪽은 부정, 오른쪽은 긍정 응답(%)",
        chart: { kind: "likertDiverging", rows: dist.map(it => ({ label: reverseTag(it), pct: it.freq.pct, n: it.n })), levelLabels: group.labels, opts: { width: 900, labelWidth: 260 } },
        notes: [...dist.map(i => `${reverseTag(i)}: 긍정 ${f1(i.top2)}%, 부정 ${f1(i.bottom2)}%`), dist.some(i => i.reverse) ? REVERSE_FIG_NOTE : ""].filter(Boolean),
      });
    }
  }

  // 7. 추천의향
  if (nps0) {
    const s = nps0;
    add({ id: "nps",
      type: "chart", section: "추천의향",
      title: `${npsName}는 ${signed(s.nps, 1)}점입니다`,
      subtitle: `추천 ${f1(s.promoters)}% · 중립 ${f1(s.passives)}% · 비추천 ${f1(s.detractors)}%`,
      chart: { kind: "npsBar", data: s, opts: { width: 900 } },
      notes: ["NPS = 추천(9~10점) 비율 - 비추천(0~6점) 비율, 범위 -100~+100", ...(Array.isArray(s.npsCi) && s.npsCi.every(Number.isFinite) ? [`95% 신뢰구간 ${s.npsCi.map(v => signed(v, 1)).join(" ~ ")}점`] : [])],
      source: `n=${s.n}`,
    });
  }

  // 7-1. 지난 조사와 비교 (지난 조사를 고른 경우만)
  if (past?.rows.length) {
    const o = past.rows.find(r => r.overall), rest = past.rows.filter(r => !r.overall), up = rest.filter(r => isSig(r) && r.diff100 > 0).length, down = rest.filter(r => isSig(r) && r.diff100 < 0).length;
    const shown = [...(o ? [o] : []), ...[...rest].sort((a, b) => Math.abs(b.diff100) - Math.abs(a.diff100))].slice(0, 7), what = r => (r.overall ? "전반 만족도가" : `${josa(q(short(r.label, 16)), "이")}`);
    const lead = o && isSig(o) ? o : rest.length === 1 && isSig(rest[0]) ? rest[0] : null;
    add({ id: "past",
      type: "chart", section: "지난 조사와 비교",
      title: lead ? `지난 조사보다 ${what(lead)} ${f2(Math.abs(lead.diff100))}점 ${lead.diff100 > 0 ? "높습니다" : "낮습니다"}`
        : up || down ? `지난 조사보다 유의하게 ${[up && `높은 문항이 ${up}개`, down && `낮은 문항이 ${down}개`].filter(Boolean).join(", ")}입니다` : "지난 조사와 통계적으로 유의한 차이는 확인되지 않았습니다",
      subtitle: `제목과 척도가 같은 문항 ${past.rows.length}개${past.rows.length > shown.length ? ` 중 차이가 큰 ${shown.length}개` : ""} · 100점 환산`,
      chart: { kind: "groupedHbar", categories: shown.map(r => r.label), series: [{ name: "지난 조사", values: shown.map(r => r.past.score100) }, { name: "이번 조사", values: shown.map(r => r.now.score100) }], opts: { max: 100, width: 900, labelWidth: 280, valueFmt: f2 } },
      notes: [...past.rows.map(r => `${r.label}: ${f2(r.past.score100)} → ${f2(r.now.score100)}(${signed(r.diff100)}점, ${sigPhrase(sigP(r))})`), ...past.nps.map(n => `${n.label} NPS: ${signed(n.past, 1)} → ${signed(n.now, 1)}`), "응답자가 서로 다를 수 있어 차이를 사업 효과로 단정할 수 없음"],
      source: `${past.name} ${past.nPast}명 · 이번 조사 ${past.nNow}명 · 세부 문항은 Holm 보정 p<.05 기준`,
    });
  }

  const trendSeries = past?.trend ? pastTrendSeries(past.trend) : [];
  if (trendSeries.length) {
    const T = past.trend, s0 = trendSeries[0], seen = s0.values.map((v, i) => ({ v, i })).filter(x => Number.isFinite(x.v)), from = seen[0], to = seen.at(-1);
    add({ id: "past-trend",
      type: "chart", section: "조사별 추이",
      title: `${josa(s0.name, "은")} ${f2(from.v)}점에서 ${f2(to.v)}점이 됐습니다`,
      subtitle: `${T.surveys[from.i].name}부터 ${T.surveys[to.i].name}까지 · 100점 환산`,
      chart: { kind: "surveyTrend", data: { labels: T.surveys.map(s => `${s.name}(${s.n}명)`), series: trendSeries }, opts: { width: 900, height: 420, valueFmt: f2 } },
      notes: [...trendSeries.map(s => `${s.name}: ${s.values.map(v => (Number.isFinite(v) ? f2(v) : "자료 없음")).join(" → ")}`), "추이는 통계 검정을 하지 않은 점수이며, 응답자와 운영 조건이 해마다 다를 수 있음"],
      source: "통계 검정 없이 점수만 비교 · 세로축은 값이 있는 구간만 확대",
    });
  }

  // 7-1. 선택형·복수응답 문항 (설문 순서대로 최대 4장)
  choiceItems(A, CB).filter(m => m.options.filter(o => !o.other).length >= 2).slice(0, 4).forEach(m => {
    if (m.depth) {
      const say = rankText(m, { polite: true, name: s => short(s, 18) }), all = m.all, plain = rankText(m);
      add({ id: `choice-${m.key}`,
        type: "chart", section: "선택 문항", title: say.sum || say.first, subtitle: all ? `${m.label} · 그래프는 1순위로 고른 비율` : m.label,
        chart: rankChart(m, { max: 10, width: 900, labelWidth: 280 }),
        notes: [plain.first, ...m.options.map(o => `${o.option}: ${o.at.slice(0, 5).map((n, k) => `${k + 1}순위 ${n}명`).join(", ")}, ${all ? `평균 순위 ${f2(o.avg)}` : `합계 ${o.n}명(${f1(o.pct)}%)`}`)].filter(Boolean),
        source: `응답자 ${m.answered}명 · ${all ? "평균 순위는 작을수록 앞선 순위" : "합계는 몇 순위로든 고른 사람의 비율"}`,
      });
      return;
    }
    const named = m.options.filter(o => !o.other), top = named[0], tied = named.filter(o => o.n === top.n), etc = m.options.some(o => o.other && o.n > top.n);
    add({ id: `choice-${m.key}`,
      type: "chart", section: "선택 문항",
      title: tied.length > 2 && tied.length === m.options.length ? `${q(short(m.label, 24))}에 대한 답이 고르게 나뉩니다` : `${etc ? "기타를 빼면 " : ""}${josa(tied.length > 2 ? `${q(short(top.option, 18))} 등 ${tied.length}개 항목` : tied.map(o => q(short(o.option, 18))).join(", "), "이")} ${tied.length > 1 ? "각각 " : ""}${f1(top.pct)}%로 가장 많습니다`,
      subtitle: m.label,
      chart: { kind: "hbar", data: inScaleOrder(m).slice(0, 10).map(o => ({ label: o.option, value: o.pct })), opts: { max: 100, width: 900, labelWidth: 280, unit: "%", valueFmt: f1 } },
      notes: inScaleOrder(m).map(o => `${o.option}: ${o.n}명(${f1(o.pct)}%)`),
      source: `응답자 ${m.answered}명${m.one ? "" : " · 복수응답으로 합계가 100%를 넘을 수 있음"}`,
    });
  });

  // 8. 중요도–만족도
  if (A.ipa) {
    const focus = A.ipa.points.filter(p => p.quadrant === "집중 개선"), hold = A.ipa.points.some(p => p.quadrant === "판단 보류");
    add({ id: "ipa",
      type: "chart", section: "개선 우선순위",
      title: focus.length ? `우선 개선 대상은 ${focus.slice(0, 2).map(p => q(short(p.label, 14))).join(", ")}입니다` : hold ? "우선 개선할 항목이 뚜렷하게 드러나지 않습니다" : "중요한 항목의 만족도가 모두 평균 이상입니다",
      subtitle: "중요도(전반 만족도와의 관련성)는 높은데 만족도가 낮은 항목 = 집중 개선",
      chart: { kind: "ipaScatter", data: A.ipa.points, opts: { meanI: A.ipa.meanImportance, meanP: A.ipa.meanPerformance, width: 900, height: 470 } },
      notes: A.ipa.points.map(p => `${p.label}: ${p.quadrant} (만족도 ${f1(p.performance)}, 중요도 ${p.importance.toFixed(2)})`),
      source: A.ipa.importanceMethod,
    });
  }

  // 9. 집단 차이 (유의한 경우만, 최대 2장)
  // 같은 특성 안의 문항별 비교는 Holm 보정 p(r.pHolm) 기준
  // 5명 미만 집단은 보고서와 같은 규칙으로 묶고, 묶어서 비교할 집단이 남지 않으면 싣지 않음
  const toScore = (m, row) => { const it = A.items.find(x => x.key === row.key); return it ? score100(m, it.min, it.max, A.meta.scoreBasis) : m; };
  A.cross.filter(c => c.rows.some(r => r.test && isSig(r))).map(c => ({ c, view: displayCross(c, toScore) })).filter(x => !x.view.omitted && x.c.rows.some(r => r.test && isSig(r) && !rankDisagrees(r))).slice(0, 2).forEach(({ c, view }) => {
    const sigRows = c.rows.filter(r => r.test && isSig(r)).sort((a, b) => rankDisagrees(a) - rankDisagrees(b)).slice(0, 5);
    const r0 = sigRows[0];   // 순위로 견주면 유의하지 않은 문항은 제목으로 내세우지 않는다
    const st = view.ranked(r0);
    add({ id: `cross-${c.label}`,
      type: "chart", section: "집단 비교",
      title: `${byLabel(c.label, "에 따라")} ${q(short(r0.label, 16))} ${isSatisItem(A.items.find(x => x.key === r0.key) || r0) ? "만족도가" : "점수가"} 다릅니다${st.length >= 2 ? `(${st[0].group} ${f2(st[0].value)} > ${st.at(-1).group} ${f2(st.at(-1).value)})` : ""}`,
      subtitle: `통계적으로 유의한 차이가 있는 문항 ${sigRows.length}개`,
      chart: { kind: "groupedHbar", categories: sigRows.map(r => r.label), series: view.groups.slice(0, 4).map((g, gi) => ({ name: g.name, values: sigRows.map(r => view.cells(r)[gi].value) })), opts: { max: 100, width: 900, labelWidth: 240, valueFmt: f2 } },
      notes: [...sigRows.map(r => `${r.label}: ${statParen(view.shownTest(r.test))}`), view.merged ? `5명 미만 집단은 ‘${MERGED_LABEL}’로 묶어 표시하며, 검정은 묶기 전 집단 기준` : ""].filter(Boolean),
      source: `100점 환산 · ${view.groups.map(g => `${g.name} n=${g.n}`).join(", ")} · 유의 판단은 Holm 보정 p<.05 기준`,
    });
  });

  // 10. 참여자 목소리
  const texts = A.text.filter(tx => tx.nSubstantive > 0);
  if (texts.length) {
    const improveTx = [...texts].sort((a, b) => (b.types.negative + b.types.suggestion) - (a.types.negative + a.types.suggestion))[0];
    const positiveTx = [...texts].sort((a, b) => b.types.positive - a.types.positive)[0];
    const themes = [...improveTx.themes].sort((a, b) => b.negative - a.negative).filter(th => th.negative > 0).slice(0, 6);
    const topTheme = themes[0]?.negative >= 3 ? themes[0] : null, nImprove = improveTx.types.negative + improveTx.types.suggestion;
    add({ id: "voice",
      type: "voice", section: "참여자 목소리",
      title: topTheme ? themes[1]?.negative === topTheme.negative ? `개선 의견은 ${q(topTheme.name)}, ${q(themes[1].name)} 관련이 많습니다(각 ${topTheme.negative}건)` : `개선 의견은 ${q(topTheme.name)} 관련이 가장 많습니다(${topTheme.negative}건)` : positiveTx.types.positive > nImprove ? `긍정 의견이 ${positiveTx.types.positive}건 모였습니다` : nImprove ? `개선 의견 ${nImprove}건은 원문으로 확인할 필요가 있습니다` : `의견이 ${improveTx.nSubstantive}건 모였습니다`,
      subtitle: `${q((!topTheme && positiveTx.types.positive > nImprove ? positiveTx : improveTx).label)} 응답 ${(!topTheme && positiveTx.types.positive > nImprove ? positiveTx : improveTx).nSubstantive}건 ${improveTx.nReviewed || positiveTx.nReviewed ? "자동 분류 후 담당자 수정" : "자동 분류"}`,
      chart: themes.length ? { kind: "hbar", data: themes.map(th => ({ label: th.name, value: th.negative })), opts: { width: 560, labelWidth: 150, unit: "건", valueFmt: v => String(Math.round(v)) } } : null,
      quotes: { positive: positiveTx.quotes.positive.slice(0, 2), improve: improveTx.quotes.improve.slice(0, 2) },
      notes: texts.map(tx => `${tx.label}: 긍정 ${tx.types.positive}, 개선·건의 ${tx.types.negative + tx.types.suggestion}, 주요 키워드 ${tx.keywords.slice(0, 6).map(k => k.word).join(", ")}`),
      source: texts.some(tx => tx.nReviewed) ? "키워드 규칙 기반 자동 분류를 담당자가 고침" : "키워드 규칙 기반 자동 분류 · 원문 검토 권장",
    });
  }

  // 11. 종합: 잘된 점 / 개선할 점 / 다음 단계
  const good = [], improve = [], next = [];
  if (E) E.results.filter(r => r.judgment === "달성").slice(0, 2).forEach(r => good.push(`${r.name} 목표 달성(${kpiRateText(r, t)})`));
  if (ALLP && ALLP.primary.p < 0.05 && ALLP.diff > 0) good.push(`참여 후 성과 점수 ${signed(ALLP.diff)}점 향상(${ALLP.primary.effectLabel})`);
  else if (P) {
    const up = P.items.filter(i => isSig(i.primary) && i.diff > 0).sort((a, b) => b.diff - a.diff);
    if (up.length) good.push(`${short(up[0].label, 18)} ${signed(up[0].diff)}점 향상${up.length > 1 ? ` 등 ${up.length}개 문항` : ""}`);
  }
  detail.filter(i => i.score100 >= t.level[1]).slice(0, 2).forEach(i => good.push(`${short(i.label, 20)} ${f2(i.score100)}점`));
  if (E) E.results.filter(r => r.judgment === "미달성").slice(0, 2).forEach(r => { improve.push(`${r.name} 미달성(${kpiRateText(r, t)})`); next.push(`${r.name}: 원인 검토·운영 방식 보완`); });
  if (outlook.satLow) { improve.push(`${overall ? "전반적 만족도" : scoreWord} ${f2(sat)}점(${levelWord(sat, t)})`); next.push(satis ? "불만족 원인 확인·운영 전반 점검" : "점수가 낮은 원인 확인"); }
  if (outlook.declined.length) { const d = [...outlook.declined].sort((a, b) => a.diff - b.diff)[0]; improve.push(`${short(d.label, 18)} ${signed(d.diff)}점 하락${outlook.declined.length > 1 ? ` 등 ${outlook.declined.length}개 문항` : ""}`); next.push("점수가 떨어진 문항의 원인 점검"); }
  else if (outlook.allDeclined) { improve.push(`참여 후 성과 점수 ${signed(ALLP.diff)}점 하락`); next.push("점수가 떨어진 원인 점검"); }
  if (outlook.droppedNoTest.length) { const d = [...outlook.droppedNoTest].sort((a, b) => a.diff - b.diff)[0]; improve.push(`${short(d.label, 18)} ${signed(d.diff)}점 하락(검정 불가)`); next.push("점수가 떨어진 문항의 원인 점검"); }
  const pastDown = (past?.rows || []).filter(r => isSig(r) && r.diff100 < 0).sort((a, b) => a.diff100 - b.diff100), pastUp = (past?.rows || []).filter(r => isSig(r) && r.diff100 > 0).sort((a, b) => b.diff100 - a.diff100);
  if (pastUp.length && good.length < 4) good.push(`${short(pastUp[0].label, 16)} 지난 조사보다 ${signed(pastUp[0].diff100)}점${pastUp.length > 1 ? ` 등 ${pastUp.length}개 문항` : ""}`);
  if (pastDown.length) { improve.push(`${short(pastDown[0].label, 16)} 지난 조사보다 ${signed(pastDown[0].diff100)}점${pastDown.length > 1 ? ` 등 ${pastDown.length}개 문항` : ""}`); next.push("지난 조사보다 낮아진 문항의 원인 점검"); }
  const focusKeys = new Set((A.ipa?.points || []).filter(p => p.quadrant === "집중 개선").slice(0, 2).map(p => p.key));
  const lows = detail.filter(i => i.score100 < t.level[2] && !focusKeys.has(i.key)).reverse();
  (A.ipa?.points || []).filter(p => p.quadrant === "집중 개선").slice(0, 2).forEach(p => { improve.push(`${short(p.label, 20)} 만족도 ${f2(p.performance)}점`); next.push(`${short(p.label, 20)} 개선 과제 수립`); });
  if (lows.length) { improve.push(`${short(reverseTag(lows[0]), 20)} ${f2(lows[0].score100)}점${lows.length > 1 ? ` 등 낮은 문항 ${lows.length}개` : ""}`); next.push("점수가 낮은 문항의 세부 원인 점검"); }
  texts.forEach(tx => tx.themes.filter(th => th.negative >= 3).slice(0, 1).forEach(th => improve.push(`주관식 ${th.name} 개선 요구 ${th.negative}건`)));
  if (P) P.items.filter(i => Number.isFinite(sigP(i.primary)) && !isSig(i.primary)).slice(0, 1).forEach(i => next.push(`${short(i.label, 18)} 관련 활동 보강`));
  if (E) next.push("차년도 성과지표 목표(안) 검토");
  if (good.length || improve.length) {
    add({ id: "wrap",
      type: "columns", section: "종합 평가",
      title: E ? "설정한 목표의 달성 요약과 검토 과제" : "관찰된 결과와 검토 과제",
      columns: [
        { title: "잘된 점", tone: "good", items: good.slice(0, 4) },
        { title: "개선할 점", tone: "critical", items: improve.slice(0, 4) },
        { title: "다음 단계", tone: "neutral", items: (next.length ? [...new Set(next)] : [outlook.good ? "현행 운영 유지 및 우수 요소 확산" : "개별 의견을 살펴 보완할 점 검토"]).slice(0, 4) },
      ],
      notes: ["보고서 ‘종합 평가 및 개선 방안’ 장과 같은 근거"],
    });
  }

  if (isFeatureOn("competencyProfile")) {
    const measurement = measurementResults(A, CB);
    for (let i = 0; i < measurement.domains.length; i += 6) {
      const domains = measurement.domains.slice(i, i+6);
      add({ id: `measurement-${i}`, type:"chart", section:"측정 영역", title:"영역별 관찰된 변화", subtitle:measurement.limitation,
        chart:{kind:"hbar",data:domains.map(d=>({label:d.name,value:d.diff})),opts:{width:560,labelWidth:150,unit:"점"}},
        notes:[measurement.scoring,...domains.map(d=>`${d.name}: ${d.nItems}문항, n=${d.n}, ${f2(d.pre)} → ${f2(d.post)}, 변화 ${f2(d.diff)}, d=${f2(d.effect)}`)],source:"계산 규칙 v2"});
    }
    for (let i = 0; i < measurement.improvements.length; i += 3) add({id:`improvements-${i}`,type:"columns",section:"사업 개선",title:"담당자가 작성한 개선 과제",columns:measurement.improvements.slice(i,i+3).map(task=>({title:task.action || "과제 미입력",tone:"neutral",items:[`근거: ${task.evidence || "미입력"}`,`담당: ${task.owner || "미정"}`,`확인: ${task.reviewDate || "미정"}`]})),notes:["담당자가 해석하고 작성한 내용이며 시스템의 원인 판정이 아님"]});
  }
  add({ id: "end", type: "end", section: "", title: "감사합니다", subtitle: [S.orgName, title].filter(Boolean).join(" · "), notes: ["질의응답"] });
  return slides;
}
