// 분석 결과 → 보고서 블록 (규칙 기반 개조식 서술)
import { levelWord, f1, f2, f2b, signed, pText, statParen, statNum, statCell, sigPhrase, sigStar, sigP, isSig, testsDisagree, meanOnlySig, effectNameOf, ciText, DEFAULT_THRESHOLDS, topNames, isNounLabel, byLabel, isSatisItem, isSatisSurvey } from "../narrative/vocab.js";
import { josa } from "../narrative/josa.js";
import { DEFAULT_THEMES } from "../analysis/text.js";
import { literal } from "./inline-marks.js";
import { shortLabel } from "../model/detect.js";
import { pastTrendSeries } from "../analysis/past-compare.js";
import { pastChange } from "../evaluation/past-kpi.js";
import { displayCross, displayLevels, MERGE_NOTE, OMIT_NOTE } from "../narrative/small-groups.js";
import { DESIGN_LABELS } from "../model/codebook.js";
import { LABEL_SETS, mapWithSet } from "../model/label-sets.js";
import { hasLogicModel, hasProgramInfo, LOGIC_STAGES } from "../evaluation/logic-model.js";
import { kpiDigits, METRICS, shownRate, kpiRateText, targetText } from "../evaluation/kpi.js";
import { rankText, rankChart } from "../narrative/ranks.js";
import { choiceItems, inScaleOrder, score100, currentNps, npsTimeTag, npsHeadline, bandNote } from "../analysis/items.js";
import { alphaLabel } from "../stats/effectsize.js";
import { koDate, round } from "../core/util.js";
import { isFeatureOn } from "../admin/flags-client.js";
import { measurementQuality, summarizeQuality, measurementQualityLabel } from "../evaluation/measurement-quality.js";
import { measurementResults } from "../evaluation/measurement-results.js";
import { representativenessCheck, REP_DIFF_CAUTION } from "../analysis/representativeness.js";
import { validateKpiEvidence } from "../evaluation/reference-evidence.js";

// 라벨 사전(label-sets.js)의 표기는 비교용으로 띄어쓰기를 없앤 형태라, 표 머리글에 쓸 표기를 따로 둔다
const SHOWN_LABELS = {
  agree4: ["전혀 그렇지 않다", "그렇지 않다", "그렇다", "매우 그렇다"],
  agree5: ["전혀 그렇지 않다", "그렇지 않다", "보통", "그렇다", "매우 그렇다"],
  agree7: ["전혀 그렇지 않다", "그렇지 않다", "약간 그렇지 않다", "보통", "약간 그렇다", "그렇다", "매우 그렇다"],
  satis4: ["매우 불만족", "불만족", "만족", "매우 만족"],
  satis5: ["매우 불만족", "불만족", "보통", "만족", "매우 만족"],
  satis7: ["매우 불만족", "불만족", "약간 불만족", "보통", "약간 만족", "만족", "매우 만족"],
  help5: ["전혀 도움이 되지 않았다", "도움이 되지 않았다", "보통", "도움이 되었다", "매우 도움이 되었다"],
  quality5: ["매우 미흡", "미흡", "보통", "우수", "매우 우수"],
  agree_3: ["그렇지 않다", "보통", "그렇다"], satis_3: ["불만족", "보통", "만족"], help_3: ["도움이 되지 않았다", "보통", "도움이 되었다"], quality_3: ["미흡", "보통", "우수"], need_3: ["필요 없다", "보통", "필요하다"],
  mood_3: ["별로", "보통", "좋음"], taste_3: ["맛없다", "보통", "맛있다"], fun_3: ["재미없다", "보통", "재미있다"],
  mood5: ["매우 별로", "별로", "보통", "좋음", "매우 좋음"], taste5: ["매우 맛없다", "맛없다", "보통", "맛있다", "매우 맛있다"], fun5: ["매우 재미없다", "재미없다", "보통", "재미있다", "매우 재미있다"],
  freq4: ["전혀 없다", "가끔", "자주", "항상"], freq4n: ["그런 적이 없다", "한두 번", "가끔", "자주"], agree6: ["전혀 그렇지 않다", "그렇지 않다", "약간 그렇지 않다", "약간 그렇다", "그렇다", "매우 그렇다"], satis6: ["매우 불만족", "불만족", "약간 불만족", "약간 만족", "만족", "매우 만족"],
  freq5: ["전혀 없다", "거의 없다", "가끔", "자주", "항상"],
  agree4_en: ["Strongly disagree", "Disagree", "Agree", "Strongly agree"],
  agree5_en: ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"],
  satis5_en: ["Very dissatisfied", "Dissatisfied", "Neutral", "Satisfied", "Very satisfied"],
  likely5_en: ["Very unlikely", "Unlikely", "Neutral", "Likely", "Very likely"],
  quality5_en: ["Very poor", "Poor", "Fair", "Good", "Excellent"],
};
export const RETRO_NOTE = "회고식 사전검사는 참여 이전 상태를 사후에 회상해 답하는 방식으로, 전후를 같은 기준으로 답하게 해 응답 기준이 달라지는 문제(반응 이동)를 줄이는 장점이 있음. 다만 회상이 부정확할 수 있고, 좋게 보이려는 응답(사회적 바람직성)과 긍정 쪽으로 답하는 경향(묵종) 때문에 변화가 실제보다 크게 나타날 수 있음";
const q = s => `‘${literal(s)}’`;   // 문항 이름·주제 이름의 _ · ~~ 가 서식으로 읽히지 않게
const H = (level, text, extra = {}) => ({ type: "heading", level, text, ...extra });
const cellH = text => ({ text, shade: "header", bold: true });
/** alphaLabel(짧은 판정어) → 문장 속 서술어에 붙는 형태("다소 낮음" → "다소 낮은 수준") */
const ALPHA_LEVEL_PHRASE = { "매우 우수": "매우 우수한 수준", "양호": "양호한 수준", "수용 가능": "수용 가능한 수준", "다소 낮음": "다소 낮은 수준", "낮음": "낮은 수준" };

/** 문항 보기가 속한 라벨 세트. 숫자로만 받은 문항은 동의형으로 봄(기존 관행), 사전에 없는 보기는 null */
function labelSetOf(col, min, max) {
  const map = col?.labelMap && Object.keys(col.labelMap).length ? col.labelMap : null;
  if (!map) return max - min === 5 ? null : LABEL_SETS.find(s => s.id === `agree${max - min + 1}`) || null;
  const fits = s => { if (s.min !== min || s.max !== max) return false; const m = mapWithSet(Object.keys(map), s); return m.size > 0 && Object.entries(map).every(([raw, v]) => m.get(raw.trim()) === v); };
  return LABEL_SETS.find(s => s.id === col.labelSetId && fits(s)) || LABEL_SETS.find(fits) || null;
}

/** 원자료 보기 문구 → 수준별 라벨 (응답이 없던 수준은 undefined) */
function rawLabels(col, min, max) {
  const inv = {};
  Object.entries(col?.labelMap || {}).forEach(([raw, v]) => { if (!inv[v] || raw.length < inv[v].length) inv[v] = raw.replace(/^\s*\d+[.)]\s*/, ""); });
  return Array.from({ length: max - min + 1 }, (_, i) => inv[min + i]);
}

/** 척도 수준 라벨: 원자료 보기가 다 있으면 그대로, 빠진 수준이 있으면 같은 라벨 세트의 표기, 세트도 모르면 n점 */
export function levelLabels(col, min, max) {
  const raw = rawLabels(col, min, max);
  if (raw.every(Boolean)) return raw;
  const set = labelSetOf(col, min, max);
  if (set) return SHOWN_LABELS[set.id] || set.shown || set.levels.map(l => l[0]);
  return raw.map((l, i) => l || `${min + i}점`);
}

const LEVEL_LIMIT = 6; // 최대점 - 최소점이 이보다 크면(0~10점 등) 분포표를 만들지 않음
/**
 * 응답 분포를 함께 실을 수 있는 문항끼리 묶음 — 동의형·만족형처럼 보기가 다르면 한 머리글을 쓸 수 없음 (문항 수가 많은 묶음부터)
 * @returns {{min:number, max:number, name:string, labels:string[], items:object[]}[]}
 */
export function labelGroups(items, colOf) {
  const groups = new Map();
  items.filter(it => it.max - it.min <= LEVEL_LIMIT).forEach(it => {
    const col = colOf(it.key), set = labelSetOf(col, it.min, it.max), labels = levelLabels(col, it.min, it.max);
    const key = `${it.min}-${it.max}/${set ? set.id : labels.join("|")}`;
    const g = groups.get(key) || groups.set(key, { min: it.min, max: it.max, name: set ? set.name.replace(/\(.*$/, "") : "", labels, items: [] }).get(key);
    if (rawLabels(col, it.min, it.max).every(Boolean) && !g.hasRaw) { g.labels = labels; g.hasRaw = true; }
    g.items.push(it);
  });
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
}
/** 역채점 문항 표시 (문항명에 이미 적혀 있으면 덧붙이지 않음) */
export const reverseTag = it => (it.reverse && !/역\s*(문항|채점)|\(R\)|\[R\]/i.test(it.label) ? `${it.label}(역채점)` : it.label);
export const REVERSE_FIG_NOTE = "역채점 문항은 점수를 뒤집은 뒤의 분포로, 실제로 고른 보기는 범례와 반대임";

function fmtKpi(v, metric) {
  if (!Number.isFinite(v)) return "-";
  if (kpiDigits(metric) === 2) return f2(v);
  if (Number.isInteger(v)) return v.toLocaleString("ko-KR");
  return f1(v);
}
/** 목표·실적 문구. 목표가 없으면 "미설정", 기준에 못 미친 실적이 반올림으로 목표와 같아 보이면 자릿수를 늘림(79.97 → "80.0" 방지) */
const kpiTarget = r => (Number.isFinite(r.targetValue) ? `${fmtKpi(r.targetValue, r.metric)}${r.unit || ""}` : "미설정");
const kpiActualValue = r => {
  if (!Number.isFinite(r.actualValue)) return "-";
  let s = fmtKpi(r.actualValue, r.metric);
  if (Number.isFinite(r.targetValue) && r.judgment !== "달성" && r.actualValue !== r.targetValue) {
    for (let d = 2; d <= 4 && Number(s.replace(/,/g, "")) === r.targetValue; d++) s = round(r.actualValue, d).toFixed(d);
  }
  return `${s}${r.unit || ""}`;
};
/** 지난 조사 대비 차이 문구: 비율 지표는 %p */
export const kpiDiffText = (r, diff) => `${!round(diff, kpiDigits(r.metric)) ? "0" : `${diff > 0 ? "+" : "−"}${fmtKpi(Math.abs(diff), r.metric)}`}${(r.unit || "") === "%" ? "%p" : r.unit || ""}`;
export const kpiPastText = (r, v) => (Number.isFinite(v) ? `${fmtKpi(v, r.metric)}${r.unit || ""}` : "-");
export { kpiTarget as kpiTargetText, kpiActualValue as kpiActualText };

/**
 * 종합 판단 재료 (보고서·발표 공용): 유의한 하락과 낮은 전반 점수를 먼저 가려내고, 근거가 있을 때만 '양호'라고 함
 * @returns {{sat:number, satLow:boolean, declined:object[], droppedNoTest:object[], allDeclined:boolean, good:boolean}}
 */
export function overallOutlook(A, E, t) {
  const P = A.prepost, all = P?.domains.find(d => d.id === "ALL") || (P?.items.length === 1 ? P.items[0] : null);
  const sat = A.overallItem ? A.overallItem.score100 : A.total?.score100 ?? NaN;
  const satLow = Number.isFinite(sat) && sat < t.level[2];
  const declined = (P?.items || []).filter(i => isSig(i.primary) && i.diff < 0);
  const droppedNoTest = (P?.items || []).filter(i => !Number.isFinite(sigP(i.primary)) && i.diff < 0); // 모두 같은 폭으로 떨어져 검정은 못 하지만 '양호'는 아님
  const allDeclined = !!all && isSig(all.primary) && all.diff < 0;
  const manyNegative = A.items.some(i => i.bottom2 >= 20);
  const allUp = !!P?.items.length && P.items.every(i => isSig(i.primary) && i.diff > 0);
  const allAchieved = !!E?.summary?.measured && E.summary.achieved === E.summary.measured;
  const good = !satLow && !declined.length && !droppedNoTest.length && !allDeclined && !manyNegative && (Number.isFinite(sat) || allUp || allAchieved);
  return { sat, satLow, declined, droppedNoTest, allDeclined, good };
}
const PCT_LIKE = new Set(["score100", "top2", "postScore100", "improvedRate", "prepostDiff100", "optionRate"]);

export function buildReport({ analysis: A, evaluation: E = null, lint = [], logicModel: LM = null, codebook: CB, settings: S = {}, survey = null, past = null }) {
  const t = { ...DEFAULT_THRESHOLDS, ...(S.thresholds || {}) };
  const blocks = [];
  const push = b => blocks.push(b);
  const bullets = items => { const its = items.filter(Boolean); if (its.length) push({ type: "bullets", items: its }); };
  const B = (key, level, text, frag) => ({ key, level, text, frag });
  const colOf = key => CB.columns.find(c => c.key === key);
  const P = A.prepost, ALLP = P?.domains.find(d => d.id === "ALL") || (P?.items.length === 1 ? P.items[0] : null);
  const overall = A.overallItem, tot = A.total;
  const detailItems = A.items.filter(it => !it.isOverall).sort((a, b) => b.score100 - a.score100);
  const satis = isSatisSurvey(A.items), scoreWord = satis ? "만족도" : "척도 문항";   // 만족을 묻지 않은 설문의 점수를 만족도라고 부르지 않는다
  const kpiOn = E && E.results?.length;
  const score = i => f2(i.score100), flat100 = detailItems.length > 1 && score(detailItems[0]) === score(detailItems.at(-1));
  const hiName = detailItems.length ? topNames(detailItems, score, i => q(reverseTag(i))) : "", loName = detailItems.length ? topNames([...detailItems].reverse(), score, i => q(reverseTag(i))) : "";

  // ───── 표지·요약 ─────
  const title = S.reportTitle || (LM?.programName ? `${LM.programName} 결과 분석 보고서` : "설문조사 결과 분석 보고서");
  push({ type: "title", text: title, subtitle: [S.orgName, S.author, S.date || koDate()].filter(Boolean).join(" · ") });
  const sum = [];
  sum.push(B("sum.survey", 1, `□ 조사 개요: ${DESIGN_LABELS[A.meta.design]}, 응답자 ${A.meta.n}명${P && !P.unpaired && A.meta.design === "prepost-sheets" ? `(사전·사후 매칭 ${P.matchedN}명)` : ""}`, true));
  if (kpiOn) {
    const s = E.summary;
    sum.push(B("sum.kpi", 1, !s.measured ? `□ 설정한 목표의 달성 요약: 달성 여부를 판정할 수 있는 지표 없음(목표 미설정 ${s.unsetTarget}개, 측정 불가 ${s.unmeasured}개)` : `□ 설정한 목표의 달성 요약: 판정 가능한 ${s.measured}개 중 **${s.achieved}개 달성**${s.mostly ? `, ${s.mostly}개 대체로 달성` : ""}${s.notAchieved ? `, ${s.notAchieved}개 미달성` : ""}${s.unsetTarget ? `, ${s.unsetTarget}개 목표 없이 측정` : ""}${s.unmeasured ? `, ${s.unmeasured}개 측정 불가` : ""}`, true));
  }
  if (ALLP) sum.push(B("sum.prepost", 1, `□ 성과 변화: 사전 ${f2(ALLP.mPre)}점 → 사후 ${f2(ALLP.mPost)}점(**${signed(ALLP.diff)}점**), ${sigPhrase(ALLP.primary.p)}`));
  if (overall) sum.push(B("sum.overall", 1, `□ 만족도: ${overall.label} 평균 ${overall.min === 0 && overall.max === 100 ? `**${f2(overall.score100)}점**(100점 만점)` : `${f2(overall.mean)}점(100점 환산 **${f2(overall.score100)}점**)`}으로 ${levelWord(overall.score100, t)}임`));
  else if (tot && Number.isFinite(tot.score100)) sum.push(B("sum.total", 1, `□ ${satis ? "만족도: 척도" : "척도 문항: 척도"} 문항 전체 평균 100점 환산 **${f2(tot.score100)}점**으로 ${levelWord(tot.score100, t)}임`));
  const nps0 = currentNps(A.nps)[0];
  if (nps0) sum.push(B("sum.nps", 1, `□ ${npsHeadline(nps0, A.nps)}: ${signed(nps0.nps, 1)}점`, true));
  if (detailItems.length >= 2) sum.push(B("sum.items", 1, flat100 ? `□ 세부 문항 ${detailItems.length}개의 점수가 모두 ${f2(detailItems[0].score100)}점으로 같음` : `□ 최고 문항 ${hiName}(${f2(detailItems[0].score100)}점), 최저 문항 ${loName}(${f2(detailItems.at(-1).score100)}점)`, true));
  const pastTop = past && (past.rows.find(r => r.overall) || (past.rows.length === 1 ? past.rows[0] : null));
  if (pastTop) sum.push(B("sum.past", 1, `□ 지난 조사 대비: ${pastTop.label} ${f2(pastTop.past.score100)}점 → ${f2(pastTop.now.score100)}점(**${signed(pastTop.diff100)}점**, 100점 환산), ${sigPhrase(pastTop.p)}`));
  else if (past?.common) sum.push(B("sum.past", 1, `□ 지난 조사 대비: 공통 문항 ${past.common.k}개 평균 ${f2(past.common.past)}점 → ${f2(past.common.now)}점(**${signed(past.common.now - past.common.past)}점**, 100점 환산)`));
  const impTheme = A.text.flatMap(tx => tx.themes.filter(th => th.negative >= 3)).sort((a, b) => b.negative - a.negative)[0]?.name;
  if (impTheme) sum.push(B("sum.text", 1, `□ 주요 개선 요구: ${q(impTheme)} 관련 의견`, true));
  push({ type: "box", lines: sum.map(s => ({ key: s.key, text: s.text, frag: s.frag })) });
  if (kpiOn && isFeatureOn("referenceEvidence")) {
    const linked = E.results.map(r => ({ r, validation: validateKpiEvidence(r, (METRICS[r.metric] || METRICS.manual).kind) })).filter(x => x.validation.valid).map(({ r, validation }) => ({ r, evidence:validation.evidence }));
    if (linked.length) {
      push(H(2, "분석 해석 근거"));
      bullets(linked.map(({ r, evidence }) => B(`evidence.${r.id}`, 1, `${q(r.name)} 해석에는 [${evidence.id}] ${evidence.title}의 원칙을 적용함: ${evidence.principle} 적용 사유: ${r.evidenceRationale}. 적용 한계: ${evidence.caution}`)));
      push({ type: "table", caption: "성과지표 해석 근거 추적표", columns: [{ weight: 1.8 }, { weight: 2.3 }, { weight: 3.9, align: "LEFT" }], rows: [["성과지표", "근거 출처", "검증 기록"].map(cellH), ...linked.map(({ r, evidence }) => [r.name, `${evidence.title}\n${evidence.url}`, { text: `원문 위치: ${evidence.locator}\n확인일: ${evidence.checkedAt}\n적용 사유: ${r.evidenceRationale}\n적용 한계: ${evidence.caution}`, align: "LEFT" }])], notes: ["주: 담당자가 원문 검토를 확인하고 적용 사유를 입력한 출처만 표시함. 통계 계산값은 설문 원자료와 계산식에서 산출되며, 출처는 해석 원칙과 적용 한계를 제공함."] });
    }
  }
  const quality = summarizeQuality(measurementQuality(CB, A), CB.columns);
  if (quality.length) {
    push(H(2, "측정의 한계와 확인 사항"));
    bullets(quality.map((issue, i) => B(`quality.${issue.code}.${issue.domainId || issue.keys?.[0] || i}`, 1, `${measurementQualityLabel[issue.level]}: ${issue.msg}`)));
  }
  if (P) bullets([B("measurement.rule", 1, "참여 전후 관찰된 변화이며 대조군 없이 사업의 인과적 효과로 단정할 수 없음. 복수 문항은 동일 척도에서 응답자별 양 시점 공통 응답 문항이 절반 이상인 경우 평균을 계산함(계산 규칙 v2).")]);

  // ───── Ⅰ. 사업 개요 ─────
  if (hasProgramInfo(LM) || hasLogicModel(LM)) {
    push(H(1, "사업 개요"));
    const info = [
      LM.programName && B("p.name", 1, `사업명: ${LM.programName}`, true),
      LM.period && B("p.period", 1, `사업기간: ${LM.period}`, true),
      LM.target && B("p.target", 1, `참여대상: ${LM.target}`, true),
      LM.budget && B("p.budget", 1, `사업예산: ${LM.budget}`, true),
      LM.department && B("p.dept", 1, `추진부서: ${LM.department}`, true),
      LM.background && B("p.bg", 1, `추진배경: ${LM.background}`, true),
      LM.purpose && B("p.purpose", 1, `사업목적: ${LM.purpose}`, true),
    ];
    if (LM.goals?.length) {
      info.push(B("p.goals", 1, "추진목표", true));
      LM.goals.forEach((g, i) => info.push(B(`p.goal.${g.id}`, 2, `목표${i + 1}: ${g.text}`, true)));
    }
    bullets(info);
    if (hasLogicModel(LM)) {
      push(H(2, "사업 논리모형"));
      const stages = LOGIC_STAGES.filter(s => LM[s.key]?.length);
      push({
        type: "table", caption: "사업 논리모형", compact: stages.length > 5,
        columns: stages.map(() => ({ weight: 1, align: "LEFT" })),
        rows: [stages.map(s => cellH(s.label)), stages.map(s => ({ text: LM[s.key].map(v => `· ${v}`).join("\n"), align: "LEFT" }))],
        notes: ["주: 투입→활동→산출→성과(단기·중기)→영향으로 이어지는 사업 논리 구조"],
      });
    }
  }

  // ───── Ⅱ. 조사 개요 ─────
  push(H(1, "조사 개요"));
  const scaleCols = A.items.map(it => colOf(it.key)).filter(Boolean);
  const band = bandNote(A.items);
  const scaleRanges = [...new Set([...scaleCols.map(c => c.scale), ...(scaleCols.length ? [] : (P?.items || []).map(i => i.scale))].filter(Boolean).map(s => `${s.min}~${s.max}점`))];
  const rankedCols = (A.ranks || []).flatMap(m => m.keys).length;
  const parts = [
    A.items.length && `척도 문항 ${A.items.length}개`, A.numerics?.length && `연속형 수치 문항 ${A.numerics.length}개`, P && `사전·사후 척도 문항 ${P.items.length}쌍`, P?.numericItems?.length && `사전·사후 연속형 수치 ${P.numericItems.length}쌍`,
    A.nps.length && `추천의향 ${A.nps.length}개`, rankedCols < (A.single?.length || 0) && `선택형 ${A.single.length - rankedCols}개`, A.ranks?.length && `순위형 ${A.ranks.length}개`, A.multi.length && `복수응답 ${A.multi.length}개`, A.text.length && `주관식 ${A.text.length}개`,
  ].filter(Boolean);
  const ov = [
    B("s.design", 1, `조사 설계: ${DESIGN_LABELS[A.meta.design]}`, true),
    B("s.n", 1, `응답자: ${A.meta.n}명${S.excludedCount ? `(불성실 응답 ${S.excludedCount}명 제외 후)` : ""}`, true),
  ];
  if (P?.matching) ov.push(B("s.match", 2, `사전·사후 매칭 ${P.matching.pairs}명(사전만 응답 ${P.matching.preOnly}명, 사후만 응답 ${P.matching.postOnly}명) · 매칭 기준: ${P.matching.keyDesc}`, true));
  ov.push(B("s.items", 1, `조사 내용: ${parts.join(", ")}`, true));
  if (scaleRanges.length) ov.push(B("s.scale", 1, `척도: ${scaleRanges.join(", ")}(점수가 높을수록 긍정)`, true), B("s.score100", 2, `100점 환산 점수 = (평균 - 최소점) ÷ (최대점 - 최소점) × 100${A.meta.scoreBasis === "rounded" ? "(표에 적힌 소수 둘째 자리 평균으로 계산)" : "(반올림 전 평균으로 계산)"}, 긍정응답률 = 상위 2개 척도 응답 비율${band ? `(${band})` : ""}`, true));
  const revItems = [...new Map(CB.columns.filter(c => c.role === "likert" && c.reverse && (A.items.some(i => i.key === c.key) || P?.items.some(i => i.pre === c.key || i.post === c.key))).map(c => [c.label, c])).values()];
  if (revItems.length) ov.push(B("s.reverse", 2, `점수가 높을수록 긍정이 되도록 뒤집어 계산한 문항 ${revItems.length}개: ${revItems.slice(0, 5).map(i => q(i.label)).join(", ")}${revItems.length > 5 ? " 등" : ""}`, true));
  if (A.reliability && Number.isFinite(A.reliability.alpha)) {
    const { alpha } = A.reliability;
    const [aLo, aHi] = A.reliability.alphaCi || [];
    const hasCi = Number.isFinite(aLo) && Number.isFinite(aHi);
    const phrase = ALPHA_LEVEL_PHRASE[alphaLabel(alpha)] || alphaLabel(alpha);
    const evidence = `Cronbach α=${f2b(alpha)}${A.reliability.n < A.meta.n * 0.8 ? `, 모든 문항에 답한 ${A.reliability.n}명 기준` : ""}${hasCi ? `, 95% 신뢰구간 [${f2b(aLo)}, ${f2b(aHi)}]` : ""}`;
    // 신뢰구간 폭이 넓으면(문항 수·표본이 적어 추정이 불안정하면) 그 사실도 함께 판단해 줌
    const unstable = hasCi && (aHi - aLo) > 0.5;
    ov.push(B("s.alpha", 1, alpha < 0 ? `신뢰도가 음수로 나와(${evidence}) 해석할 수 없음. 역문항 지정이 맞는지, 서로 다른 내용의 문항이 섞였는지 먼저 확인할 필요가 있음` : unstable
      ? `신뢰도는 ${phrase}이며(${evidence}), 신뢰도 추정의 안정성도 낮았음`
      : `신뢰도는 ${phrase}임(${evidence})`));
  }
  if (A.meta.straightLiners && !S.excludedCount) ov.push(B("s.clean", 1, `자료 점검: 모든 척도 문항에 같은 값으로 응답한 사례 ${A.meta.straightLiners}명 확인(분석에 포함)`, true));
  ov.push(B("s.method", 1, "분석 방법: 기술통계, 집단 간 차이 검정(Welch t검정·분산분석), 사전·사후 차이 검정(대응표본 t검정 또는 Wilcoxon 부호순위 검정), 유의수준 .05, 여러 문항·집단을 반복 비교한 결과는 Holm 보정 유의확률로 판단(다층모형·요인분석 등 고급 분석은 별도 통계 패키지 사용을 권장)", true));
  bullets(ov);

  if (A.respondents.length) {
    push(H(2, "응답자 특성"));
    const rows = [[cellH("구분"), cellH("항목"), cellH("응답자 수"), cellH("비율")]];
    const respSubj = l => (isNounLabel(l) ? josa(l, "은") : `${q(l)}에 대한 답은`), narr = [], shownLevels = A.respondents.map(r => displayLevels(r.levels));
    A.respondents.forEach((r, ri) => {
      const levels = shownLevels[ri].rows;
      const list = [...levels.map(l => [l.value, l.n, l.pct])];
      if (r.missing) list.push(["무응답", r.missing, r.missing / r.n * 100]);
      list.forEach((l, i) => {
        const row = [];
        if (i === 0) row.push({ text: r.label, rowSpan: list.length, bold: true });
        row.push(String(l[0]), l[1].toLocaleString("ko-KR"), f1(l[2]));
        rows.push(row);
      });
      const byN = levels.filter(l => !l.merged).sort((a, b) => b.n - a.n), top = byN[0], tied = byN.filter(l => l.n === top?.n);
      if (tied.length > 1 && tied.length === levels.length) narr.push(B(`resp.${r.key}`, 1, `${respSubj(r.label)} ${tied.length}개 항목이 ${f1(top.pct)}%(${top.n}명)로 같음`));
      else if (top) narr.push(B(`resp.${r.key}`, 1, `${respSubj(r.label)} ${josa(topNames(byN, l => String(l.n), l => q(l.value), "항목"), "이")} ${tied.length > 1 ? "각각 " : ""}${f1(top.pct)}%(${top.n}명)로 가장 많음`));
    });
    rows.push([{ text: "전체", colSpan: 2, shade: "total", bold: true }, { text: A.meta.n.toLocaleString("ko-KR"), shade: "total", bold: true }, { text: "100.0", shade: "total", bold: true }]);
    push({ type: "table", caption: "응답자 일반 특성", unit: "(단위: 명, %)", columns: [{ weight: 1.4 }, { weight: 2 }, { weight: 1 }, { weight: 1 }], rows,
      notes: [shownLevels.some(s => s.merged && !s.capped) && MERGE_NOTE.replace("집단은", "항목은").replace("작은 집단", "작은 항목"), shownLevels.some(s => s.capped) && "주: 항목이 12개를 넘는 특성은 인원이 적은 항목부터 ‘기타’로 묶음"].filter(Boolean) });
    bullets(narr);
  }

  // ───── Ⅲ. 성과지표 달성 현황 ─────
  if (kpiOn) {
    push(H(1, "성과지표 달성 현황"));
    const s = E.summary;
    const top = [B("kpi.summary", 1, `성과지표 ${s.total}개 중 **${s.achieved}개 달성**${s.mostly ? `, ${s.mostly}개 대체로 달성` : ""}${s.notAchieved ? `, ${s.notAchieved}개 미달성` : ""}${s.unmeasured ? `, ${s.unmeasured}개 측정 불가` : ""}${s.unsetTarget ? `, ${s.unsetTarget}개 목표 없이 측정` : ""}. 목표 달성은 사업 효과나 사업 전체의 품질 평가와 구분함`)];
    s.byStage.forEach(st => top.push(B(`kpi.stage.${st.stage}`, 2, `${st.stage} 지표 ${st.total}개 중 ${st.achieved}개 달성`)));
    bullets(top);
    const rows = [["성과지표", "단계", "측정 방법", "목표", "실적", "달성률(%)", "판정"].map(cellH)];
    E.results.forEach(r => {
      const m = METRICS[r.metric] || METRICS.manual;
      const shade = r.judgment === "달성" ? "good" : r.judgment === "대체로 달성" ? "mid" : r.judgment === "미달성" ? "bad" : null;
      rows.push([
        { text: r.name, align: "LEFT" }, r.stage, { text: m.label + (r.targetRef && m.kind !== "manual" ? `\n(${targetText(r, CB)})` : ""), align: "LEFT" },
        kpiTarget(r), kpiActualValue(r),
        Number.isFinite(r.rate) ? f1(shownRate(r, t)) : r.criterion ? kpiRateText(r, t) : "-", { text: r.judgment, shade, bold: true },
      ]);
    });
    push({
      type: "table", caption: "성과지표 달성 현황", columns: [{ weight: 2.6, align: "LEFT" }, { weight: 1.1 }, { weight: 2.3, align: "LEFT" }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1.1 }], rows,
      notes: [
        `주: 달성률 = 실적 ÷ 목표 × 100(하향 지표는 {1 - (실적 - 목표) ÷ |목표|} × 100). 판정: ${t.kpiAchieved}% 이상 달성, ${t.kpiMostly}% 이상 ${t.kpiAchieved}% 미만 대체로 달성, ${t.kpiMostly}% 미만 미달성`,
        "목표 미설정은 미달성으로 판정하지 않음. 0·음수 목표는 방향에 따른 기준 충족 여부만 판정하고 달성률을 산출하지 않음",
      ],
    });
    const measured = E.results.filter(r => Number.isFinite(r.rate));
    if (measured.length) push({ type: "figure", caption: "성과지표 달성률", chart: { kind: "kpiBullet", data: measured.map(r => ({ label: r.name, rate: shownRate(r, t) })), opts: { mostly: t.kpiMostly } } });
    const det = [B("kpi.detail", 1, "지표별 결과", true)];
    E.results.forEach(r => {
      const tv = kpiTarget(r), av = kpiActualValue(r);
      const line = r.error ? `측정 불가(${r.error})`
        : r.criterion ? `목표 ${tv} 기준에 실적 ${josa(av, "으로")} ${r.judgment === "달성" ? "**기준을 충족함**" : "기준을 충족하지 못함"}(0·음수 목표는 달성률을 산출하지 않음)`
        : !Number.isFinite(r.targetValue) ? `실적 ${av}(목표 미설정으로 달성 여부를 판정하지 않음)`
        : r.judgment === "달성" ? `목표 ${tv} 대비 실적 ${josa(av, "으로")} **${kpiRateText(r, t)} 달성**`
        : `목표 ${tv} 대비 실적 ${josa(av, "으로")} 달성률 ${kpiRateText(r, t)}(${r.judgment})`;
      det.push(B(`kpi.${r.id}`, 2, `${q(r.name)}: ${line}`));
      if (r.facts && r.metric !== "manual") det.push(B(`kpi.${r.id}.facts`, 3, `산출 근거: ${r.facts}`));
    });
    bullets(det);
    const cmp = past ? E.results.map(r => ({ r, c: pastChange(r) })) : [], hit = cmp.filter(x => x.c);
    if (hit.length) {
      push(H(2, "지난 조사 대비 성과지표 실적"));
      const names = (list, head) => list.length && `${head}(${list.length}개): ${list.map(({ r, c }) => `${q(r.name)}(${kpiDiffText(r, c.diff)})`).join(", ")}`;
      const better = names(hit.filter(x => x.c.better > 0), "지난 조사보다 나아진 지표"), worse = names(hit.filter(x => x.c.better < 0), "지난 조사에 못 미친 지표"), same = hit.filter(x => !x.c.better);
      const typed = hit.filter(x => x.r.pastTyped);
      bullets([
        better && B("kpi.past.up", 1, better), worse && B("kpi.past.down", 1, worse),
        same.length && B("kpi.past.same", 1, `지난 조사와 같은 지표(${same.length}개): ${same.map(x => q(x.r.name)).join(", ")}`),
        B("kpi.past.note", 2, "지표 값을 단순히 견준 것으로 통계 검정을 하지 않았으며, 차이를 사업의 효과로 단정할 수 없음"),
      ]);
      const older = past.earlier.map((e, i) => ({ name: e.name, i: i + 1 })).filter(e => E.results.some(r => Number.isFinite(r.pastActuals?.[e.i]))).reverse();
      push({ type: "table", caption: "지난 조사 대비 성과지표 실적", compact: older.length > 1,
        columns: [{ weight: 2.6, align: "LEFT" }, ...older.map(() => ({ weight: 1.1 })), { weight: 1.1 }, { weight: 1.1 }, { weight: 1 }, { weight: 1 }],
        rows: [["성과지표", ...older.map(e => e.name), past.name, "이번 조사", "차이", "이번 목표"].map(cellH), ...cmp.filter(({ r }) => r.pastActuals?.some(Number.isFinite)).map(({ r, c }) => [{ text: r.name, align: "LEFT" }, ...older.map(e => kpiPastText(r, r.pastActuals[e.i])), kpiPastText(r, r.pastActuals[0]), kpiActualValue(r), { text: c ? kpiDiffText(r, c.diff) : "-", bold: true }, kpiTarget(r)])],
        notes: [`주: 지난 실적은 지난 응답을 이번과 같은 문항·척도·계산식으로 다시 계산한 값임. 차이 = 이번 조사 - ${past.name}`,
          typed.length && `담당자가 적은 전년 실적을 쓴 지표: ${typed.map(x => q(x.r.name)).join(", ")}`,
          cmp.some(x => !x.r.pastActuals?.some(Number.isFinite)) && "지난 조사에서 같은 조건으로 계산할 수 없는 지표는 표에서 뺌"].filter(Boolean) });
    }
  }

  // ───── Ⅳ. 사전·사후 성과 변화 ─────
  if (P && P.items.length) {
    push(H(1, "사전·사후 성과 변화"));
    const pb = [];
    if (ALLP) {
      pb.push(B("pp.all", 1, `사업 참여 전후 성과 문항 평균이 ${f2(ALLP.mPre)}점에서 ${f2(ALLP.mPost)}점으로 **${signed(ALLP.diff)}점** 변화하였으며, ${sigPhrase(ALLP.primary.p)} ${statParen(ALLP.primary)}`));
      pb.push(B("pp.all.100", 2, `100점 환산 ${f2(ALLP.score100Pre)}점 → ${f2(ALLP.score100Post)}점(${signed(ALLP.score100Post - ALLP.score100Pre)}점)`));
      if (Number.isFinite(ALLP.improvedPct)) pb.push(B("pp.all.improved", 2, `참여자의 ${f1(ALLP.improvedPct)}%(${ALLP.improved}명)가 사전보다 점수가 향상됨`));
      if (Number.isFinite(ALLP.primary.effect)) pb.push(B("pp.all.effect", 2, `효과크기 ${effectNameOf(ALLP.primary)} = ${f2(ALLP.primary.effect)}(${ALLP.primary.effectLabel})`));
    }
    // 영역·문항별 판단은 여러 검정을 반복한 결과이므로 Holm 보정 p(primary.pAdj) 기준
    P.domains.filter(d => d.id !== "ALL").forEach(d => pb.push(B(`pp.dom.${d.id}`, 1, `${q(d.name)} 영역: ${f2(d.mPre)}점 → ${f2(d.mPost)}점(${signed(d.diff)}점), ${sigPhrase(sigP(d.primary))}${sigStar(sigP(d.primary))}`)));
    const sigUp = P.items.filter(i => isSig(i.primary) && i.diff > 0), nonSig = P.items.filter(i => Number.isFinite(sigP(i.primary)) && !isSig(i.primary)), noTest = P.items.filter(i => !Number.isFinite(sigP(i.primary)));
    const sigDown = P.items.filter(i => isSig(i.primary) && i.diff < 0);
    if (sigUp.length) pb.push(B("pp.sigup", 1, `유의한 향상을 보인 문항(${sigUp.length}개): ${sigUp.map(i => `${q(i.label)}(${signed(i.diff)}점)`).join(", ")}`));
    if (nonSig.length) pb.push(B("pp.nonsig", 1, `유의한 변화가 확인되지 않은 문항(${nonSig.length}개): ${nonSig.map(i => q(i.label)).join(", ")}`));
    if (noTest.length) pb.push(B("pp.notest", 1, `응답자의 변화 폭이 모두 같아 검정할 수 없는 문항(${noTest.length}개): ${noTest.map(i => `${q(i.label)}(${signed(i.diff)}점)`).join(", ")}`));
    if (sigDown.length) pb.push(B("pp.sigdown", 1, `유의하게 감소한 문항(원인 점검 필요): ${sigDown.map(i => `${q(i.label)}(${signed(i.diff)}점)`).join(", ")}`));
    const split = P.items.filter(testsDisagree);
    if (split.length) pb.push(B("pp.rank", 2, `검정 방법에 따라 유의성 판단이 달라지는 문항(${split.length}개, 보정 p 기준): ${split.map(i => `${q(i.label)}(${i.primary.name} ${pText(sigP(i.primary))}, ${i.alt.name} ${pText(sigP(i.alt))})`).join(", ")}. 한쪽 결과로 단정하지 말고 변화량과 신뢰구간을 함께 볼 필요가 있음`));
    bullets(pb);
    const ppRows = [...P.domains, ...P.items];
    const hasCounts = ppRows.some(x => Number.isFinite(x.improved)); // 비매칭 자료는 개인별 변화를 알 수 없음
    const hasRankR = ppRows.some(x => effectNameOf(x.primary) === "순위이연 r"), hasEffectCi = ppRows.some(x => ciText(x.primary.effectCi));
    const rows = [["구분", "n", "사전 M(SD)", "사후 M(SD)", "변화량", "변화량\n95% CI", "검정", "p", "보정 p", "효과크기", hasCounts && "향상/유지\n/하락"].filter(Boolean).map(cellH)];
    const pCell = p => pText(p).replace("p=", "").replace("p", "");
    const row = (r, isDom) => [
      { text: isDom ? `[${r.name}]` : r.label, align: "LEFT", bold: isDom, shade: isDom ? "sub" : null },
      { text: String(r.unpaired ? `${r.nPre}/${r.nPost}` : r.n), shade: isDom ? "sub" : null },
      { text: `${f2(r.mPre)}\n(${f2(r.sdPre)})`, shade: isDom ? "sub" : null }, { text: `${f2(r.mPost)}\n(${f2(r.sdPost)})`, shade: isDom ? "sub" : null },
      { text: signed(r.diff), bold: isSig(r.primary), shade: isDom ? "sub" : null },
      { text: ciText(r.ci) || "-", shade: isDom ? "sub" : null },
      { text: statCell(r.primary), shade: isDom ? "sub" : null },
      { text: pCell(r.primary.p), shade: isDom ? "sub" : null },
      { text: `${pCell(sigP(r.primary))}${sigStar(sigP(r.primary))}`, shade: isDom ? "sub" : null },
      { text: Number.isFinite(r.primary.effect) ? `${effectNameOf(r.primary)}=${f2(r.primary.effect)}${ciText(r.primary.effectCi) ? `\n${ciText(r.primary.effectCi)}` : ""}` : "-", shade: isDom ? "sub" : null },
      ...(hasCounts ? [{ text: Number.isFinite(r.improved) ? `${r.improved}/${r.same}/${r.worse}` : "-", shade: isDom ? "sub" : null }] : []),
    ];
    P.domains.forEach(d => rows.push(row(d, true)));
    P.items.forEach(i => rows.push(row(i, false)));
    push({
      type: "table", caption: "사전·사후 점수 변화", unit: "(단위: 점)", compact: true,
      columns: [{ weight: 1.8, align: "LEFT" }, { weight: 0.55 }, { weight: 0.75 }, { weight: 0.75 }, { weight: 0.75 }, { weight: 1.3 }, { weight: 0.95 }, { weight: 0.65 }, { weight: 0.95 }, { weight: 1.35 }, ...(hasCounts ? [{ weight: 1.1 }] : [])], rows,
      notes: [
        P.unpaired ? "주: 사전·사후 응답자가 매칭되지 않아 독립표본 Welch t검정 적용(n=사전/사후)" : "주: 매칭 n≥30은 대응표본 t검정, n<30이고 차이점수가 정규분포를 따르지 않으면(Shapiro-Wilk p<.05) Wilcoxon 부호순위 검정(V) 적용",
        "보정 p는 영역끼리, 문항끼리 각각 Holm 방법으로 다중비교를 보정한 유의확률(전체 평균은 단일 검정이라 p와 같음). 유의 표시(*)와 굵은 변화량은 Holm 보정 유의확률 기준임",
        `변화량 95% CI는 평균 변화의 t분포 신뢰구간${hasRankR ? "으로, Wilcoxon 검정을 쓴 행에서는 검정 결과와 다를 수 있는 참고값임" : "임"}${hasCounts ? ". 향상/유지/하락은 사전보다 점수가 오른/같은/내린 응답자 수(명)" : ""}`,
        `효과크기 ${P.unpaired ? "g = 평균 차이 ÷ 두 시점 통합 표준편차(소표본 보정" : "d = 평균 변화 ÷ 차이점수 표준편차("}${P.unpaired ? ", " : ""}0.2 작음, 0.5 중간, 0.8 큼), * p<.05, ** p<.01, *** p<.001`,
        hasRankR && "순위이연 r = (오른 순위합 - 내린 순위합) ÷ 전체 순위합으로 -1~1 사이 값(0.1 작음, 0.3 중간, 0.5 큼)이며, d나 상관계수와 크기를 직접 비교할 수 없음",
        hasEffectCi && "효과크기 아래 [ ]는 비중심 t분포로 계산한 효과크기의 95% 신뢰구간",
      ].filter(Boolean),
    });
    const sc = P.items[0].scale;
    push({ type: "figure", caption: "사전·사후 점수 비교", chart: { kind: "dumbbell", data: P.items.slice(0, 15).map(i => ({ label: i.label, pre: i.mPre, post: i.mPost, sig: isSig(i.primary) })), opts: { min: sc.min, max: sc.max } }, notes: ["○ 사전 ● 사후, * Holm 보정 p<.05"] });
    const note = (key, text) => push({ type: "paragraph", style: "note", key, text });
    if (P.retrospective) note("pp.c.retro", `※ ${RETRO_NOTE}`);
    // 사전만 응답하고 빠진 사람의 시작 점수가 다르면, 남은 사람의 변화를 전체 참여자의 변화로 넓혀 말할 수 없음
    const at = P.attrition;
    if (at && at.nPreOnly >= 5 && Number.isFinite(at.diff) && (at.p < 0.05 || Math.abs(at.effect) >= 0.5)) note("pp.c.attrition", `※ 사전만 응답한 ${at.nPreOnly}명의 사전 평균(${f2(at.meanPreOnly)}점)이 끝까지 응답한 ${at.nMatched}명(${f2(at.meanMatched)}점)과 달라, 위 변화를 전체 참여자의 변화로 넓혀 해석하는 데 주의가 필요함`);
    if (P.unpaired) note("pp.c.unpaired", "※ 동일 응답자 비교가 아니므로 개인의 변화로 단정할 수 없음");
    else if (P.matchedN < t.minN) note("pp.c.small", `※ 분석 대상 ${P.matchedN}명으로 표본이 작아 결과 일반화에 유의 필요`);
  }

  // ───── Ⅴ. 만족도 분석 ─────
  if (A.numerics?.length) {
    push(H(1, "연속형 수치 분석"));
    const numericRows = [["문항", "유효 응답", "평균", "중앙값", "표준편차", "최솟값", "최댓값", "합계"].map(cellH)];
    A.numerics.forEach(it => numericRows.push([
      { text: it.label, align: "LEFT" }, String(it.n), f2(it.mean), f2(it.median), f2(it.sd), f2(it.min), f2(it.max), f2(it.total),
    ]));
    push({
      type: "table", caption: "연속형 수치 문항 요약", unit: "(원점수 기준)",
      columns: [{ weight: 2.8, align: "LEFT" }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1.2 }], rows: numericRows,
      notes: ["주: 연속형 수치는 만족도 척도로 환산하지 않고, 평균·중앙값·분포와 합계를 원래 단위로 해석함"],
    });
    push({ type: "figure", caption: "연속형 수치 문항 평균", chart: { kind: "hbar", data: A.numerics.map(it => ({ label: it.label, value: it.mean })), opts: { unit: "", valueFmt: f2 } }, notes: ["문항별 원점수 평균"] });
  }

  if (P?.numericItems?.length) {
    push(H(1, "사전·사후 연속형 수치 변화"));
    const numericPairRows = [["문항", "n", "사전 평균(SD)", "사후 평균(SD)", "변화량", "검정", "p", "보정 p", "효과크기"].map(cellH)];
    const pCell = p => pText(p).replace("p=", "").replace("p", "");
    P.numericItems.forEach(it => numericPairRows.push([
      { text: it.label, align: "LEFT" }, String(it.unpaired ? `${it.nPre}/${it.nPost}` : it.n), `${f2(it.mPre)}(${f2(it.sdPre)})`, `${f2(it.mPost)}(${f2(it.sdPost)})`,
      { text: signed(it.diff), bold: isSig(it.primary) }, statCell(it.primary), pCell(it.primary.p), `${pCell(sigP(it.primary))}${sigStar(sigP(it.primary))}`, Number.isFinite(it.primary.effect) ? `${effectNameOf(it.primary)}=${f2(it.primary.effect)}` : "-",
    ]));
    push({
      type: "table", caption: "사전·사후 연속형 수치 변화", unit: "(원점수 기준)", compact: true,
      columns: [{ weight: 2.5, align: "LEFT" }, { weight: 0.6 }, { weight: 1.2 }, { weight: 1.2 }, { weight: 0.9 }, { weight: 1 }, { weight: 0.8 }, { weight: 0.9 }, { weight: 1 }], rows: numericPairRows,
      notes: ["주: 연속형 수치의 변화량은 사후 평균에서 사전 평균을 뺀 원점수이며, 100점 환산이나 영역 합성에는 포함하지 않음", P.unpaired ? "사전·사후 응답자가 매칭되지 않아 동일인 변화로 해석할 수 없음" : "대응 자료 검정은 표본 수와 차이점수 분포에 따라 대응표본 t검정 또는 Wilcoxon 부호순위 검정을 사용함", "보정 p는 연속형 수치 문항끼리 Holm 방법으로 다중비교를 보정한 유의확률이며, 유의 표시(*)는 Holm 보정 유의확률 기준임"],
    });
  }

  if (A.items.length) {
    push(H(1, satis ? "만족도 분석" : "척도 문항 분석"));
    push(H(2, satis ? "전반적 만족도" : "전체 점수"));
    const sb = [];
    if (overall) sb.push(B("sat.overall", 1, `${josa(q(overall.label), "은")} 평균 ${f2(overall.mean)}점(100점 환산 **${f2(overall.score100)}점**)으로 ${levelWord(overall.score100, t)}이며, 긍정응답률은 ${f1(overall.top2)}%임`));
    if (tot && Number.isFinite(tot.score100)) sb.push(B("sat.total", 1, `세부 문항 ${tot.nItems}개의 100점 환산 평균은 ${f2(tot.score100)}점으로 ${levelWord(tot.score100, t)}임`));
    if (A.domains.length) sb.push(B("sat.domains", 1, `영역별 점수: ${A.domains.map(d => `${d.name} ${f2(d.score100)}점`).join(", ")}`));
    bullets(sb);

    push(H(2, satis ? "문항별 만족도" : "문항별 점수"));
    const ib = [];
    if (detailItems.length >= 2) {
      const hi = detailItems[0], lo = detailItems.at(-1);
      ib.push(B("sat.hilo", 1, flat100 ? `세부 문항 ${detailItems.length}개의 점수가 모두 ${f2(hi.score100)}점으로 같음` : `문항별로는 ${josa(hiName, "이")} ${f2(hi.score100)}점으로 가장 높고, ${josa(loName, "이")} ${f2(lo.score100)}점으로 가장 낮음`));
      const high = detailItems.filter(i => i.score100 >= t.level[1]), low = detailItems.filter(i => i.score100 < t.level[2]);
      if (high.length) ib.push(B("sat.high", 2, `높은 수준(${t.level[1]}점 이상): ${high.map(i => q(reverseTag(i))).join(", ")}`));
      if (low.length) ib.push(B("sat.low", 2, `보통 이하(${t.level[2]}점 미만, 개선 검토 필요): ${low.map(i => q(reverseTag(i))).join(", ")}`));
      const neg = detailItems.filter(i => i.bottom2 >= 20);
      if (neg.length) ib.push(B("sat.neg", 2, `부정응답${band ? "" : "(하위 2개 척도)"}이 20% 이상인 문항: ${neg.map(i => `${q(reverseTag(i))}(${f1(i.bottom2)}%)`).join(", ")}`));
    }
    bullets(ib);
    const rows = [["문항", "n", "평균", "표준편차", "100점 환산", "긍정응답률(%)", "부정응답률(%)"].map(cellH)];
    const itemRow = (it, shade) => [{ text: reverseTag(it), align: "LEFT", shade, bold: !!shade }, { text: String(it.n), shade }, { text: f2(it.mean), shade }, { text: f2(it.sd), shade }, { text: f2(it.score100), shade, bold: true }, { text: f1(it.top2), shade }, { text: f1(it.bottom2), shade }];
    if (overall) rows.push(itemRow(overall, "sub"));
    detailItems.forEach(it => rows.push(itemRow(it, null)));
    if (tot && Number.isFinite(tot.score100)) rows.push([{ text: "세부 문항 전체", align: "LEFT", shade: "total", bold: true }, { text: String(tot.n), shade: "total" }, { text: f2(tot.mean), shade: "total" }, { text: "-", shade: "total" }, { text: f2(tot.score100), shade: "total", bold: true }, { text: f1(tot.top2), shade: "total" }, { text: "-", shade: "total" }]);
    push({ type: "table", caption: satis ? "문항별 만족도" : "문항별 점수", unit: "(단위: 명, 점, %)", columns: [{ weight: 3.2, align: "LEFT" }, { weight: 0.8 }, { weight: 0.9 }, { weight: 1 }, { weight: 1.1 }, { weight: 1.2 }, { weight: 1.2 }], rows, notes: ["주: 문항은 100점 환산 점수가 높은 순으로 정렬, 긍정응답률은 상위 2개 척도, 부정응답률은 하위 2개 척도 응답 비율" + (band ? `(${band})` : ""), tot && Number.isFinite(tot.score100) && !Number.isFinite(tot.mean) && "주: 척도 범위가 다른 문항이 섞여 전체 원점수 평균은 내지 않고(-) 100점 환산 점수로만 합침", A.meta.scoreBasis === "rounded" ? "주: 100점 환산은 표에 적힌 평균(소수 둘째 자리로 반올림한 값)으로 계산했으며, 정렬·수준 판정·성과지표 판정도 이 값을 기준으로 함" : "주: 100점 환산은 반올림 전 평균으로 계산하므로, 표의 평균(소수 둘째 자리)으로 직접 환산한 값과 ±0.1점 안팎 차이가 날 수 있음"].filter(Boolean) });
    if (detailItems.length) push({ type: "figure", caption: `문항별 ${satis ? "만족도" : "점수"}(100점 환산)`, chart: { kind: "hbar", data: detailItems.map(i => ({ label: reverseTag(i), value: i.score100 })), opts: { max: 100, refValue: tot?.score100 ?? null, refLabel: "평균", unit: "점", valueFmt: f2 } } });
    // 분포: 보기가 같은 문항끼리 그림 하나 (가장 흔한 척도 범위만)
    const distGroups = labelGroups([overall, ...detailItems].filter(Boolean), colOf);
    distGroups.filter(g => g.min === distGroups[0].min && g.max === distGroups[0].max).forEach((g, _, all) => {
      const list = g.items.slice(0, 15);
      push({ type: "figure", caption: `문항별 응답 분포${all.length > 1 && g.name ? `(${g.name}형 보기)` : ""}`, chart: { kind: "likertDiverging", rows: list.map(it => ({ label: reverseTag(it), pct: it.freq.pct, n: it.n })), levelLabels: g.labels }, notes: ["단위: %, 가운데 선 기준 왼쪽은 부정, 오른쪽은 긍정 응답", list.some(it => it.reverse) && REVERSE_FIG_NOTE].filter(Boolean) });
    });

    if (A.nps.length) {
      push(H(2, "추천의향(NPS)"));
      A.nps.forEach(n => {
        bullets([B(`nps.${n.key}`, 1, `${josa(q(n.label + npsTimeTag(n, A.nps)), "의")} 순추천지수(NPS)는 **${signed(n.nps, 1)}점**(추천 ${f1(n.promoters)}%, 중립 ${f1(n.passives)}%, 비추천 ${f1(n.detractors)}%)임`)]);
        push({ type: "figure", caption: `${n.label}${npsTimeTag(n, A.nps)} 응답 구성`, chart: { kind: "npsBar", data: n }, widthMm: 150 });
      });
    }
    if (A.ipa) {
      push(H(2, "중요도–만족도 분석(IPA)"));
      const focus = A.ipa.points.filter(p => p.quadrant === "집중 개선"), keep = A.ipa.points.filter(p => p.quadrant === "유지·강화"), hold = A.ipa.points.filter(p => p.quadrant === "판단 보류");
      bullets([
        focus.length && B("ipa.focus", 1, `집중 개선 영역(중요도는 높으나 만족도가 낮음): ${focus.map(p => q(p.label)).join(", ")}`),
        keep.length && B("ipa.keep", 1, `유지·강화 영역(중요도와 만족도 모두 높음): ${keep.map(p => q(p.label)).join(", ")}`),
        hold.length && B("ipa.hold", 1, `전반 만족도와의 관련이 통계적으로 확인되지 않아 우선순위를 판단하지 않은 문항: ${hold.map(p => q(p.label)).join(", ")}`),
        B("ipa.method", 2, `중요도는 ${A.ipa.importanceMethod}로 산출함`),
      ]);
      push({ type: "figure", caption: "중요도–만족도 매트릭스", chart: { kind: "ipaScatter", data: A.ipa.points, opts: { meanI: A.ipa.meanImportance, meanP: A.ipa.meanPerformance } }, notes: [`점선: 평균, 음영: 집중 개선 영역${hold.length ? "(음영 안이라도 전반 만족도와의 관련이 통계적으로 확인된 문항만 집중 개선으로 봄)" : ""}`] });
    }
  }

  // ───── 선택형·복수응답 문항 (척도 문항이 없는 설문에서도 실린다) ─────
  const choices = choiceItems(A, CB);
  const rankBlocks = m => {
    const t = rankText(m), cols = Math.min(m.depth, 5), pct = n => (m.answered ? n / m.answered * 100 : 0), cell = n => `${n}(${f1(pct(n))})`;
    bullets([t.first && B(`rank.${m.key}.first`, 1, t.first), t.sum && B(`rank.${m.key}.sum`, 1, t.sum)]);
    push({ type: "table", caption: `${m.label}${/순위/.test(m.label) ? "" : "(순위)"}`, unit: "(단위: 명, %)", columns: [{ weight: 2.4, align: "LEFT" }, ...Array.from({ length: cols + 1 }, () => ({ weight: 1 }))],
      rows: [["항목", ...Array.from({ length: cols }, (_, k) => `${k + 1}순위`), m.all ? "평균 순위" : `1~${m.depth}순위\n합계`].map(cellH), ...m.options.map(o => [{ text: o.option, align: "LEFT" }, ...o.at.slice(0, cols).map(cell), m.all ? f2(o.avg) : cell(o.n)])],
      notes: [`주: 비율의 분모는 이 문항에 답한 ${m.answered}명${m.all ? ". 평균 순위는 그 항목에 순위를 매긴 사람의 평균이며 작을수록 앞선 순위임" : `. 합계는 몇 순위로든 그 항목을 고른 사람의 비율이라 더하면 100%를 넘을 수 있음`}`,
        m.depth > cols && `주: 표에는 ${cols}순위까지만 실음`, m.merged && `주: 직접 쓴 답과 한두 명만 고른 항목 ${m.merged}가지는 개인이 드러나지 않도록 ‘기타’로 묶음`].filter(Boolean) });
    if (t.named.length >= 3) push({ type: "figure", caption: `${m.label} ${m.all ? "1순위" : "순위별"} 응답 비율`, chart: rankChart(m) });
  };
  if (choices.length) {
    push(H(1, "선택 문항 분석"));
    choices.forEach(m => {
      const named = m.options.filter(o => !o.other), top = named[0], tied = named.filter(o => o.n === top?.n);
      push(H(2, m.label));
      if (m.depth) { rankBlocks(m); return; }
      if (top) bullets([B(`${m.one ? "single" : "multi"}.${m.key}`, 1, tied.length > 1 && tied.length === m.options.length ? `${tied.length}개 항목이 ${f1(top.pct)}%(${top.n}명)로 같음` : `${m.options.some(o => o.other && o.n > top.n) ? "기타를 제외하면 " : ""}${josa(topNames(named, o => String(o.n), o => q(o.option), "항목"), "이")} ${tied.length > 1 ? "각각 " : ""}${f1(top.pct)}%(${top.n}명)로 가장 많${m.one ? "음" : "이 선택됨"}`)]);
      push({ type: "table", caption: `${m.label}${m.one ? "" : "(복수응답)"}`, unit: "(단위: 명, %)", columns: [{ weight: 3, align: "LEFT" }, { weight: 1 }, { weight: 1 }], rows: [[cellH("항목"), cellH("응답 수"), cellH("비율")], ...inScaleOrder(m).map(o => [{ text: o.option, align: "LEFT" }, String(o.n), f1(o.pct)])],
        notes: [`주: 비율의 분모는 해당 문항 응답자 ${m.answered}명${m.one ? "" : "(복수응답으로 합계가 100%를 넘을 수 있음)"}`, m.merged && `주: 직접 쓴 답과 한두 명만 고른 항목 ${m.merged}가지는 개인이 드러나지 않도록 ‘기타’로 묶음`].filter(Boolean) });
      if (named.length >= 3) push({ type: "figure", caption: `${m.label} 응답 비율`, chart: { kind: "hbar", data: inScaleOrder(m).slice(0, 12).map(o => ({ label: o.option, value: o.pct })), opts: { max: 100, unit: "%", valueFmt: f1 } } });
    });
  }

  // ───── 지난 조사와 비교 (지난 조사를 고른 경우만) ─────
  if (past?.rows.length || past?.nps.length) {
    push(H(1, "지난 조사와 비교"));
    const rows = past.rows, tested = rows.filter(r => !r.overall), change = r => `${q(r.label)}(${signed(r.diff100)}점)`;
    const up = tested.filter(r => isSig(r) && r.diff100 > 0), down = tested.filter(r => isSig(r) && r.diff100 < 0), flat = tested.filter(r => Number.isFinite(sigP(r)) && !isSig(r)), noTest = tested.filter(r => !Number.isFinite(sigP(r)));
    const o = rows.find(r => r.overall), c = past.common;
    bullets([
      B("past.base", 1, `${josa(q(past.name), "과")} 이번 조사에서 제목과 척도가 같은 문항 ${rows.length + past.nps.length}개를 비교함(응답자 지난 ${past.nPast}명, 이번 ${past.nNow}명)`),
      o && B("past.overall", 1, `${josa(q(o.label), "은")} 100점 환산 ${f2(o.past.score100)}점에서 ${f2(o.now.score100)}점으로 **${signed(o.diff100)}점** 차이가 나며, ${sigPhrase(o.p)}`),
      c && B("past.common", 1, `두 조사에 모두 있는 세부 문항 ${c.k}개의 평균은 ${f2(c.past)}점에서 ${f2(c.now)}점으로 ${signed(c.now - c.past)}점 차이가 남`),
      up.length && B("past.up", 1, `지난 조사보다 유의하게 높은 문항(${up.length}개): ${up.map(change).join(", ")}`),
      down.length && B("past.down", 1, `지난 조사보다 유의하게 낮은 문항(${down.length}개, 원인 점검 필요): ${down.map(change).join(", ")}`),
      flat.length && B("past.flat", 1, `유의한 차이가 확인되지 않은 문항(${flat.length}개): ${flat.map(r => q(r.label)).join(", ")}`),
      noTest.length && B("past.notest", 1, `응답이 모두 같아 검정할 수 없는 문항(${noTest.length}개): ${noTest.map(change).join(", ")}`),
      ...past.nps.map(n => B(`past.nps.${n.key}`, 1, `${q(n.label)} 순추천지수(NPS)는 ${signed(n.past, 1)}점에서 ${signed(n.now, 1)}점으로 ${signed(n.diff, 1)}점 차이가 남(차이의 95% 신뢰구간 ${signed(n.ci[0], 1)}~${signed(n.ci[1], 1)}점)`)),
      past.linked.length && B("past.linked", 2, `제목이 달라 담당자가 같은 문항으로 이은 문항: ${past.linked.filter((l, i, xs) => xs.findIndex(y => y.survey === l.survey && y.from === l.from && y.to === l.to) === i).map(l => `${q(literal(shortLabel(l.to)))}(${literal(l.survey)}에서는 ${q(literal(shortLabel(l.from)))})`).join(", ")}`),
      past.mismatch.length && B("past.mismatch", 2, `척도나 점수 방향이 달라 비교하지 않은 문항: ${past.mismatch.map(q).join(", ")}`),
      ...past.profiles.rows.filter(r => isSig(r)).map(r => B(`past.mix.${r.key}`, 1, `응답자의 ${r.label} 구성이 지난 조사와 유의하게 다름(차이가 가장 큰 항목: ${q(r.top.value)} ${f1(r.top.pastPct)}% → ${f1(r.top.nowPct)}%). 점수 차이에 구성 차이가 섞여 있을 수 있음`)),
      B("past.caution", 2, "두 조사의 응답자가 서로 다를 수 있어 개인의 변화로 볼 수 없고, 참여자 구성·운영 조건이 달라진 영향이 섞여 있어 차이를 사업의 효과로 단정할 수 없음"),
    ]);
    if (rows.length) {
      const cells = r => [
        { text: `${r.label}${r.kind === "post" ? "(사후)" : ""}`, align: "LEFT", bold: r.overall }, `${r.past.n}/${r.now.n}`, `${f2(r.past.mean)}\n(${f2(r.past.sd)})`, `${f2(r.now.mean)}\n(${f2(r.now.sd)})`,
        f2(r.past.score100), f2(r.now.score100), { text: signed(r.diff100), bold: isSig(r) }, ciText(r.ci100) || "-", `${pText(sigP(r)).replace(/^p=?/, "")}${sigStar(sigP(r))}`,
      ];
      push({
        type: "table", caption: "지난 조사와 문항별 비교", unit: "(단위: 명, 점)", compact: true,
        columns: [{ weight: 2.2, align: "LEFT" }, { weight: 0.95 }, { weight: 0.8 }, { weight: 0.8 }, { weight: 0.85 }, { weight: 0.85 }, { weight: 0.8 }, { weight: 1.3 }, { weight: 0.85 }],
        rows: [["문항", "n\n지난/이번", "지난\nM(SD)", "이번\nM(SD)", "지난\n100점", "이번\n100점", "차이", "차이\n95% CI", "보정 p"].map(cellH), ...[...rows].sort((a, b) => b.overall - a.overall).map(cells)],
        notes: ["주: 차이와 95% CI는 100점 환산 점수 기준이며, 서로 다른 응답자로 보고 Welch t검정을 적용함",
          "보정 p는 세부 문항끼리 Holm 방법으로 보정한 유의확률(전반 만족도는 단일 검정이라 보정하지 않음). * p<.05, ** p<.01, *** p<.001"],
      });
      const shown = [...rows].sort((a, b) => b.overall - a.overall).slice(0, 12);
      push({ type: "figure", caption: "지난 조사와 이번 조사 점수(100점 환산)", chart: { kind: "groupedHbar", categories: shown.map(r => r.label), series: [{ name: "지난 조사", values: shown.map(r => r.past.score100) }, { name: "이번 조사", values: shown.map(r => r.now.score100) }], opts: { max: 100, valueFmt: f2 } },
        ...(rows.length > shown.length ? { notes: [`${rows.length}개 문항 중 앞 ${shown.length}개만 표시. 전체는 위 표 참고`] } : {}) });
    }
    if (past.profiles.rows.length) push({
      type: "table", caption: "지난 조사와 응답자 구성 비교", unit: "(단위: 명, %)", compact: true,
      columns: [{ weight: 1.3 }, { weight: 2, align: "LEFT" }, { weight: 1.3 }, { weight: 1.3 }, { weight: 1 }, { weight: 1 }],
      rows: [["특성", "항목", "지난 조사", "이번 조사", "차이(%p)", "보정 p"].map(cellH), ...past.profiles.rows.flatMap(r => r.levels.map((l, i) => [
        i === 0 ? { text: r.label, rowSpan: r.levels.length, bold: true } : null, { text: l.value, align: "LEFT" }, `${l.past}(${f1(l.pastPct)})`, `${l.now}(${f1(l.nowPct)})`, signed(l.diff, 1),
        i === 0 ? { text: `${pText(sigP(r)).replace(/^p=?/, "")}${sigStar(sigP(r))}`, rowSpan: r.levels.length } : null,
      ].filter(x => x !== null)))],
      notes: ["주: 비율은 해당 문항에 답한 사람 기준. 카이제곱 검정의 유의확률을 특성끼리 Holm 방법으로 보정함. * p<.05, ** p<.01, *** p<.001",
        past.profiles.rows.some(r => r.levels.some(l => l.merged)) && "어느 한 조사에서라도 5명 미만인 항목은 두 조사 모두 ‘기타’로 묶음"].filter(Boolean),
    });
    if (past.trend) {
      const T = past.trend, last = T.surveys.length - 1, o3 = T.rows.find(r => r.overall && r.values.filter(Number.isFinite).length >= 3), path = v => T.surveys.map((s, i) => `${s.name} ${Number.isFinite(v[i]) ? `${f2(v[i])}점` : "자료 없음"}`).map(literal).join(" → ");
      push(H(2, "조사별 추이"));
      bullets([
        o3 && B("past.trend.overall", 1, `${q(o3.label)}의 100점 환산 점수: ${path(o3.values)}`),
        T.common && B("past.trend.common", 1, `모든 조사에 있는 세부 문항 ${T.common.k}개의 평균: ${path(T.common.values)}`),
        B("past.trend.note", 2, "추이는 점수를 차례로 늘어놓은 것으로 통계 검정을 하지 않았으며, 유의성은 바로 앞 조사와의 비교 표에서만 판단함"),
      ]);
      const series = pastTrendSeries(T);
      if (series.length) push({ type: "figure", caption: "조사별 점수 추이(100점 환산)", chart: { kind: "surveyTrend", data: { labels: T.surveys.map(s => `${s.name}(${s.n}명)`), series }, opts: { valueFmt: f2 } }, notes: ["세로축은 값이 있는 구간만 확대함"] });
      const line = (label, values, fmt, bold) => [{ text: label, align: "LEFT", bold }, ...values.map((v, i) => ({ text: Number.isFinite(v) ? fmt(v) : "-", bold: bold || i === last }))];
      push({
        type: "table", caption: "문항별 점수 추이", unit: "(단위: 점)", compact: true, columns: [{ weight: 2.4, align: "LEFT" }, ...T.surveys.map(() => ({ weight: 1 }))],
        rows: [[cellH("문항"), ...T.surveys.map(s => cellH(`${s.name}\n(${s.n}명)`))], ...[...T.rows].sort((a, b) => b.overall - a.overall).map(r => line(`${r.label}${r.kind === "post" ? "(사후)" : ""}`, r.values, f2, r.overall)), ...T.nps.map(n => line(`${n.label}(NPS)`, n.values, v => signed(v, 1), false))],
        notes: ["주: 100점 환산 점수(NPS는 -100~+100점). ‘-’는 그 조사에 같은 문항이 없거나 척도가 다르거나 응답이 5명 미만인 경우"],
      });
    }
  }

  // ───── Ⅵ. 응답자 특성별 비교 ─────
  const crossUse = A.cross.filter(c => c.rows.length);
  const numericCrossUse = (A.numericCross || []).filter(c => c.rows.length);
  if (crossUse.length || numericCrossUse.length) {
    push(H(1, "응답자 특성별 비교"));
    const rankBullet = (c, prefix = "") => { const list = c.rows.filter(meanOnlySig); return B(`${prefix}cross.${c.key}.rank`, 2, `평균 비교에서는 유의하지만 순위 비교에서는 유의하지 않은 문항(보정 p 기준): ${list.map(r => `${q(r.label)}(${r.test.name} ${pText(sigP(r))}, ${r.nonparam.name} ${pText(r.nonparam.pHolm)})`).join(", ")}. 일부 큰 값이나 작은 값의 영향일 수 있어 분포를 함께 볼 필요가 있음`); };
    // 검정을 못 한 것(응답이 모두 같거나 인원이 적음)과 '차이가 없음'을 구분한다
    const noDiffText = (c, text) => {
      const n = c.rows.filter(r => !r.test || !Number.isFinite(sigP(r))).length;
      return !n ? text : n === c.rows.length ? `응답이 모두 같거나 인원이 적어 ${byLabel(c.label)} 차이를 검정할 수 없음` : `검정할 수 있는 문항 ${c.rows.length - n}개에서 ${byLabel(c.label)} 유의한 차이는 확인되지 않음(검정 불가 ${n}개)`;
    };
    const omitNote = c => push({ type: "paragraph", style: "note", key: `cross.${c.key}.omit`, text: OMIT_NOTE });
    crossUse.forEach(c => {
      push(H(2, `${byLabel(c.label)} 비교`));
      const view = displayCross(c, (m, row) => { const it = A.items.find(x => x.key === row.key); return it ? score100(m, it.min, it.max, A.meta.scoreBasis) : m; });
      if (view.omitted) return omitNote(c);
      // 문항별 집단 차이는 같은 특성 안에서 여러 문항을 반복 검정하므로 Holm 보정 p(r.pHolm) 기준, 문항 평균(c.total)은 단일 검정이라 원래 p
      const sigRows = c.rows.filter(r => r.test && isSig(r));
      const others = c.rows.filter(r => !sigRows.includes(r));
      const shown = [...sigRows, ...others].slice(0, 5);
      const cols = [...(c.total ? [{ label: "문항 평균", r: c.total, isTotal: true }] : []), ...shown.map(r => ({ label: r.label, r }))];
      const header = [cellH("구분"), cellH("n"), ...cols.map(cl => cellH(cl.label))];
      const rows = [header];
      view.groups.forEach((g, gi) => rows.push([{ text: g.name, bold: true }, String(g.n), ...cols.map(cl => f2(view.cells(cl.r)[gi].value))]));
      rows.push([{ text: "검정", bold: true, shade: "total" }, { text: "", shade: "total" }, ...cols.map(cl => ({ text: cl.r.test ? `${statCell(cl.r.test)}${sigStar(cl.isTotal ? cl.r.test.p : sigP(cl.r))}` : "-", shade: "total" }))]);
      push({ type: "table", caption: `${byLabel(c.label)} ${satis ? "만족도" : "점수"}(100점 환산)`, unit: "(단위: 명, 점)", compact: cols.length > 4, columns: [{ weight: 1.4 }, { weight: 0.7 }, ...cols.map(() => ({ weight: 1.2 }))], rows,
        notes: [`주: 2집단은 Welch t검정, 3집단 이상은 Welch 분산분석(F). * p<.05, ** p<.01, *** p<.001${c.rows.length > shown.length ? ". 나머지 문항은 부록 참조" : ""}`, `유의 표시(*)는 문항끼리 Holm 방법으로 다중비교를 보정한 유의확률 기준임${c.total ? "(문항 평균은 단일 검정이라 보정 전 유의확률 기준)" : ""}`, ...view.notes(cols.map(cl => cl.r))] });
      const cb2 = [];
      if (c.total?.test) {
        const st = view.ranked(c.total);
        cb2.push(B(`cross.${c.key}.total`, 1, `${byLabel(c.label)} 문항 평균 점수의 차이는 ${!Number.isFinite(c.total.test.p) ? "검정할 수 없음" : c.total.test.p < 0.05 ? "통계적으로 유의함" : "통계적으로 유의하지 않음"} ${statParen(view.shownTest(c.total.test))}${c.total.test.p < 0.05 && st.length >= 2 ? `, ${josa(q(st[0].group), "이")} ${f2(st[0].value)}점으로 가장 높고 ${josa(q(st.at(-1).group), "이")} ${f2(st.at(-1).value)}점으로 가장 낮음${view.rankNote(c.total)}` : ""}`));
      }
      if (sigRows.length) {
        cb2.push(B(`cross.${c.key}.sig`, 1, `집단 간 유의한 차이가 있는 문항: ${sigRows.map(r => { const st = view.ranked(r); return st.length >= 2 ? `${q(r.label)}(${st[0].group} 최고 ${f2(st[0].value)}점${view.rankNote(r) ? ", 5명 미만 집단 제외" : ""})` : q(r.label); }).join(", ")}`));
      } else if (c.total?.test?.p < 0.05) cb2.splice(0, cb2.length, B(`cross.${c.key}.total`, 1, `문항 평균 점수는 ${byLabel(c.label)} 차이가 있으나 ${statParen(view.shownTest(c.total.test))}, 문항별로는 보정 후 유의한 차이가 확인되지 않아 집단 간 차이가 있다고 단정하기 어려움`));
      else cb2.push(B(`cross.${c.key}.nosig`, 1, noDiffText(c, `모든 문항에서 ${byLabel(c.label)} 유의한 차이는 확인되지 않음`)));
      if (c.rows.some(meanOnlySig)) cb2.push(rankBullet(c));
      bullets(cb2);
      if (sigRows.length) push({ type: "figure", caption: `${byLabel(c.label)} 차이가 있는 문항`, chart: { kind: "groupedHbar", categories: sigRows.slice(0, 6).map(r => r.label), series: view.groups.map((g, gi) => ({ name: g.name, values: sigRows.slice(0, 6).map(r => view.cells(r)[gi].value) })), opts: { max: 100, valueFmt: f2 } } });
    });
    numericCrossUse.forEach(c => {
      push(H(2, `${byLabel(c.label)} 연속형 수치 비교`));
      const view = displayCross(c);
      if (view.omitted) return omitNote({ key: `numeric.${c.key}` });
      const sigRows = c.rows.filter(r => r.test && isSig(r));
      const others = c.rows.filter(r => !sigRows.includes(r));
      const shown = [...sigRows, ...others].slice(0, 5);
      const header = [cellH("구분"), cellH("n"), ...shown.map(r => cellH(r.label))];
      const rows = [header];
      view.groups.forEach((g, gi) => rows.push([{ text: g.name, bold: true }, String(g.n), ...shown.map(r => f2(view.cells(r)[gi].value))]));
      rows.push([{ text: "검정", bold: true, shade: "total" }, { text: "", shade: "total" }, ...shown.map(r => ({ text: r.test ? `${statCell(r.test)}${sigStar(sigP(r))}` : "-", shade: "total" }))]);
      push({
        type: "table", caption: `${byLabel(c.label)} 연속형 수치(원점수)`, unit: "(단위: 원점수)", compact: shown.length > 4,
        columns: [{ weight: 1.4 }, { weight: 0.7 }, ...shown.map(() => ({ weight: 1.2 }))], rows,
        notes: [`주: 연속형 수치는 100점 환산 없이 원점수 평균으로 비교함. 2집단은 Welch t검정, 3집단 이상은 Welch 분산분석을 사용함. * p<.05, ** p<.01, *** p<.001${c.rows.length > shown.length ? ". 나머지 문항은 부록 참고" : ""}`, "유의 표시(*)는 문항끼리 Holm 방법으로 다중비교를 보정한 유의확률 기준임", ...view.notes(shown)],
      });
      const summary = sigRows.map(r => {
        const stat = view.ranked(r);
        return stat.length >= 2 ? `${q(r.label)}(${stat[0].group} ${f2(stat[0].value)} > ${stat.at(-1).group} ${f2(stat.at(-1).value)})` : q(r.label);
      });
      bullets([B(`numeric.cross.${c.key}`, 1, sigRows.length ? `${byLabel(c.label, "에 따라")} 차이가 확인된 연속형 수치: ${summary.join(", ")}` : noDiffText(c, `${byLabel(c.label)} 연속형 수치의 통계적으로 유의한 차이는 확인되지 않음`)), ...(c.rows.some(meanOnlySig) ? [rankBullet(c, "numeric.")] : [])]);
      if (sigRows.length) push({ type: "figure", caption: `${byLabel(c.label)} 연속형 수치 차이`, chart: { kind: "groupedHbar", categories: sigRows.slice(0, 6).map(r => r.label), series: view.groups.map((g, gi) => ({ name: g.name, values: sigRows.slice(0, 6).map(r => view.cells(r)[gi].value) })), opts: { valueFmt: f2 } }, notes: ["집단별 원점수 평균"] });
    });
  }

  // ───── Ⅶ. 주관식 응답 분석 ─────
  const texts = A.text.filter(tx => tx.nSubstantive > 0), nReviewed = texts.reduce((s, tx) => s + (tx.nReviewed || 0), 0);
  if (texts.length) {
    push(H(1, "주관식 응답 분석"));
    texts.forEach(tx => {
      push(H(2, tx.label));
      const ty = tx.types, added = tx.themeList.length - DEFAULT_THEMES.length;
      const tb = [B(`text.${tx.key}.types`, 1, `유효 응답 ${tx.nSubstantive}건(무응답·‘없음’ 제외) 중 긍정 의견 ${ty.positive}건, 개선 요구·건의 ${ty.negative + ty.suggestion}건, 기타 ${ty.neutral}건`)];
      if (tx.themes.length) tb.push(B(`text.${tx.key}.themes`, 1, `주요 언급 주제: ${tx.themes.slice(0, 3).map(th => `${th.name}(${th.n}건)`).join(", ")}`));
      if (tx.keywords.length) tb.push(B(`text.${tx.key}.kw`, 1, `주요 키워드: ${tx.keywords.slice(0, 8).map(k => k.word).join(", ")}`));
      if (tx.quotes.positive.length) { tb.push(B(`text.${tx.key}.qp`, 1, "대표 의견(긍정)", true)); tx.quotes.positive.forEach((qt, i) => tb.push(B(`text.${tx.key}.qp${i}`, 3, `“${literal(qt)}”`))); }
      if (tx.quotes.improve.length) { tb.push(B(`text.${tx.key}.qi`, 1, "대표 의견(개선 요구)", true)); tx.quotes.improve.forEach((qt, i) => tb.push(B(`text.${tx.key}.qi${i}`, 3, `“${literal(qt)}”`))); }
      bullets(tb);
      if (tx.themes.length) push({
        type: "table", caption: `${tx.label} 주제별 분류`, unit: "(단위: 건, %)",
        columns: [{ weight: 2.2, align: "LEFT" }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1 }],
        rows: [["주제", "언급 건수", "비율", "긍정", "개선 요구"].map(cellH), ...tx.themes.map(th => [{ text: th.name, align: "LEFT" }, String(th.n), f1(th.pct), String(th.positive), String(th.negative)])],
        notes: [
          `주: 미리 정한 8개 주제${added ? `와 담당자가 추가한 ${added}개 주제` : ""}의 키워드 일치로 분류하는 규칙 기반 자동 분류로, 사람이 직접 읽고 분류한 것보다 정확도가 낮을 수 있고 한 응답이 여러 주제에 포함될 수 있음. 원문·대표 의견 검토를 권장함`,
          tx.nReviewed ? `주: 담당자가 원문을 보고 ${tx.nReviewed}건의 분류를 고쳤음` : null,
          tx.unclassified ? `주: 유효 응답 ${tx.nSubstantive}건 중 ${tx.unclassified}건(${f1(tx.unclassified / tx.nSubstantive * 100)}%)은 위 ${8 + added}개 주제 중 어느 것에도 해당하지 않아 표에서 빠짐` : null,
        ].filter(Boolean),
      });
    });
  }

  // ───── Ⅷ. 종합 평가 및 개선 방안 ─────
  push(H(1, "종합 평가 및 개선 방안"));
  push(H(2, "종합 평가"));
  const ev = [];
  if (kpiOn) {
    ev.push(B("ev.kpi", 1, !E.summary.measured ? "(성과지표) 목표가 설정되고 측정된 지표가 없어 달성 여부를 판정하지 않음" : `(성과지표) 목표가 설정되고 판정 가능한 ${E.summary.measured}개 지표 중 ${E.summary.achieved}개 달성. 사업의 인과적 효과나 전체 품질을 판정한 결과는 아님`));
    const notA = E.results.filter(r => r.judgment === "미달성");
    if (notA.length) ev.push(B("ev.kpi.not", 2, `미달성 지표: ${notA.map(r => `${q(r.name)}(${kpiRateText(r, t)})`).join(", ")}`));
    (LM?.goals || []).forEach((g, i) => {
      const rs = E.results.filter(r => r.goalId === g.id), judged = rs.filter(r => Number.isFinite(r.rate) || r.criterion);
      if (rs.length) ev.push(B(`ev.goal.${g.id}`, 2, `목표${i + 1} ${q(g.text)}: 연계 지표 ${rs.length}개${judged.length === rs.length ? " 중" : judged.length ? ` 가운데 판정 가능한 ${judged.length}개 중` : "는 아직 판정할 수 없음"}${judged.length ? ` ${rs.filter(r => r.judgment === "달성").length}개 달성` : ""}`));
    });
  }
  if (ALLP) ev.push(B("ev.pp", 1, `(관찰된 변화) 참여 전후 점수가 ${signed(ALLP.diff)}점 변화함. ${!Number.isFinite(ALLP.primary.p) ? "검정할 수 없어 통계적 유의성은 판단하지 않음" : ALLP.primary.p < 0.05 ? "통계적으로 유의한 차이가 관찰됨" : "통계적으로 유의한 차이는 확인되지 않음"}. 대조군이 없는 비교만으로 사업의 인과적 효과를 확정할 수 없음`));
  if (overall || tot) {
    const s100 = overall ? overall.score100 : tot.score100;
    ev.push(B("ev.sat", 1, `(${scoreWord}) ${overall ? "전반적 만족도는" : satis ? "만족도는" : "척도 문항 평균은"} 100점 환산 ${f2(s100)}점으로 ${levelWord(s100, t)}임`));
  }
  const pastTested = (past?.rows || []).filter(r => Number.isFinite(sigP(r))), pastDown = pastTested.filter(r => isSig(r) && r.diff100 < 0);
  if (pastTested.length) {
    const nUp = pastTested.filter(r => isSig(r) && r.diff100 > 0).length;
    ev.push(B("ev.past", 1, `(지난 조사 대비) 검정한 문항 ${pastTested.length}개 중 ${nUp || pastDown.length ? `지난 조사보다 유의하게 높은 문항 ${nUp}개, 낮은 문항 ${pastDown.length}개임` : "유의한 차이가 확인된 문항은 없음"}${past.profiles.rows.some(r => isSig(r)) ? ". 응답자 구성이 달라져 점수 차이에 그 영향이 섞여 있을 수 있음" : ""}`));
  }
  if (!ev.length) ev.push(B("ev.none", 1, "성과지표·사전사후 비교·만족도 점수가 없어 종합 수준을 판단하지 않음. 앞 장의 응답 현황과 의견을 함께 살펴볼 필요가 있음"));
  bullets(ev);

  push(H(2, "개선 방안"));
  const imp = [], outlook = overallOutlook(A, E, t);
  if (overall && outlook.satLow) imp.push(B("imp.overall", 1, `전반적 만족도가 ${f2(outlook.sat)}점(100점 환산)으로 ${levelWord(outlook.sat, t)}에 그쳐, 불만족 원인을 확인하고 운영 전반을 개선할 필요가 있음`));
  outlook.declined.forEach(i => imp.push(B(`imp.down.${i.pairKey}`, 1, `${q(i.label)}: 사전보다 유의하게 낮아져(${signed(i.diff)}점) 원인 점검과 관련 활동 재검토 필요`)));
  outlook.droppedNoTest.forEach(i => imp.push(B(`imp.down.${i.pairKey}`, 1, `${q(i.label)}: 응답자 점수가 모두 같은 폭으로 낮아져(${signed(i.diff)}점) 원인 점검 필요`)));
  if (outlook.allDeclined && !outlook.declined.length) imp.push(B("imp.down.all", 1, `참여 전후 전체 점수가 유의하게 낮아져(${signed(ALLP.diff)}점) 원인 점검 필요`));
  pastDown.forEach(r => imp.push(B(`imp.past.${r.key}`, 1, `${q(r.label)}: 지난 조사보다 유의하게 낮아(${signed(r.diff100)}점, 100점 환산) 원인 점검과 운영 변화 확인 필요`)));
  const used = new Set();
  if (kpiOn) E.results.filter(r => r.judgment === "미달성").forEach(r => imp.push(B(`imp.kpi.${r.id}`, 1, `${q(r.name)} 목표 미달성(${Number.isFinite(r.rate) ? `달성률 ${kpiRateText(r, t)}` : kpiRateText(r, t)}): 원인 분석을 통한 운영 방식 보완 및 차년도 목표 재설정 검토`)));
  (A.ipa?.points || []).filter(p => p.quadrant === "집중 개선").forEach(p => { used.add(p.key); imp.push(B(`imp.ipa.${p.key}`, 1, `${q(p.label)}: 전반 만족도와의 관련성이 높으나 만족도(${f2(p.performance)}점)가 상대적으로 낮아 우선 개선 필요`)); });
  detailItems.filter(i => i.score100 < t.level[2] && !used.has(i.key)).forEach(i => imp.push(B(`imp.low.${i.key}`, 1, `${q(reverseTag(i))}(${f2(i.score100)}점): ${isSatisItem(i) || i.isOverall ? "만족도가 낮아 세부 원인 점검 및 개선 필요" : "점수가 낮아 원인을 확인할 필요가 있음"}`)));
  A.text.forEach(tx => [...tx.themes].filter(th => th.negative >= 2).sort((a, b) => b.negative - a.negative).slice(0, 2).forEach(th => {
    imp.push(B(`imp.text.${tx.key}.${th.id}`, 1, `${q(th.name)} 관련 개선 요구 ${th.negative}건(주관식 ${q(tx.label)})`));
    const qt = tx.themeQuotes?.[th.id]?.[0];
    if (qt) imp.push(B(`imp.text.${tx.key}.${th.id}.q`, 3, `“${literal(qt)}”`));
  }));
  if (P) P.items.filter(i => Number.isFinite(sigP(i.primary)) && !isSig(i.primary)).slice(0, 3).forEach(i => imp.push(B(`imp.pp.${i.pairKey}`, 1, `${q(i.label)}: 사전·사후 변화가 유의하지 않아 관련 활동 내용 보강 검토`)));
  if (!imp.length) imp.push(B("imp.none", 1, !outlook.good ? "이번 분석 기준으로 우선 개선 과제가 뚜렷하게 드러나지 않음. 부정응답과 개별 의견을 함께 살펴 보완할 점을 검토할 필요가 있음" : "전반적으로 양호한 수준으로, 현행 운영 방식을 유지하고 우수 요소를 타 사업에 확산하는 방안 검토"));
  bullets(imp);

  if (S.suggestNextTargets === true && kpiOn && E.results.some(r => Number.isFinite(r.targetValue))) {
    push(H(2, "차년도 목표(안)"));
    const rows = [["성과지표", "당해 목표", "당해 실적", "판정", "차년도 목표(안)"].map(cellH)];
    E.results.forEach(r => {
      let next = r.targetValue;
      if (r.judgment === "달성" && Number.isFinite(r.actualValue)) {
        next = r.direction === "down" ? Math.min(r.targetValue, r.actualValue * 0.95) : Math.max(r.targetValue, r.actualValue * 1.05);
        if (PCT_LIKE.has(r.metric) || r.unit === "%") next = Math.min(100, next);
        next = Number.isInteger(r.targetValue) ? (r.direction === "down" ? Math.floor(next) : Math.ceil(next)) : Math.round(next * 100) / 100;
      }
      rows.push([{ text: r.name, align: "LEFT" }, kpiTarget(r), kpiActualValue(r), r.judgment, { text: Number.isFinite(next) ? `${fmtKpi(next, r.metric)}${r.unit || ""}` : "-", bold: true }]);
    });
    push({ type: "table", caption: "차년도 성과지표 목표(안)", columns: [{ weight: 3, align: "LEFT" }, { weight: 1 }, { weight: 1 }, { weight: 1 }, { weight: 1.2 }], rows, notes: ["주: 달성 지표는 당해 실적의 105%(하향 지표 95%) 수준, 미달성 지표는 당해 목표 유지를 기계적으로 제안한 값으로, 사업 여건을 고려해 조정 필요"] });
  }

  const cau = [];
  if (A.meta.n < t.minN) cau.push(B("c.n", 1, `응답자 수(${A.meta.n}명)가 적어 결과 해석 및 일반화에 유의 필요`));
  if (A.reliability && A.reliability.alpha < t.lowAlpha) cau.push(B("c.alpha", 1, `척도 신뢰도(α=${f2(A.reliability.alpha)})가 낮아 문항 구성 검토 필요`));
  const hiMiss = A.items.filter(i => i.missing / Math.max(1, i.nTotal) * 100 > t.highMissing);
  if (hiMiss.length) cau.push(B("c.missing", 1, `무응답 비율이 ${t.highMissing}%를 넘는 문항: ${hiMiss.map(i => q(i.label)).join(", ")}`));
  const lost = A.items.filter(i => i.invalid > 0);
  if (lost.length) cau.push(B("c.invalid", 1, `점수로 읽지 못해 무응답으로 처리한 답이 있는 문항: ${lost.slice(0, 5).map(i => `${q(i.label)}(${i.invalid}건)`).join(", ")}${lost.length > 5 ? ` 외 ${lost.length - 5}개` : ""}`));
  const allCrossUse = [...crossUse, ...numericCrossUse];
  const crossMulti = allCrossUse.some(c => c.rows.filter(r => r.test).length >= 2);
  const ppMulti = P && (P.items.length >= 2 || P.numericItems?.length >= 2 || P.domains.filter(d => d.id !== "ALL").length >= 2);
  if (crossMulti || ppMulti) cau.push(B("c.multi", 1, `${[ppMulti && "사전·사후 문항·영역별 변화", crossMulti && "응답자 특성별 비교"].filter(Boolean).join("와 ")}는 여러 검정을 반복한 결과이므로, 우연히 유의하게 나타날 가능성을 줄이기 위해 본문의 유의성 판단과 * 표시는 Holm 보정 유의확률 기준임${crossMulti ? "(부록에 보정 전 p와 Holm·BH 보정값 함께 제시)" : ""}`));
  if (allCrossUse.some(c => c.rows.some(r => r.smallGroupN) || c.total?.smallGroupN)) cau.push(B("c.smalln", 1, "응답자 특성별 비교 중 일부는 집단 인원이 10명 미만으로 결과를 신중히 해석할 필요가 있음"));
  if (texts.length) cau.push(B("c.text", 1, nReviewed ? `주관식 분류는 규칙 기반 자동 분류에서 담당자가 ${nReviewed}건을 고친 결과이므로 원문과 함께 해석할 필요가 있음` : "주관식 분류는 규칙 기반 자동 분류 결과이므로 원문 검토와 병행 필요"));
  if (P?.retrospective) cau.push(B("c.retro", 1, RETRO_NOTE));
  if (cau.length) { push(H(2, "해석 시 유의사항")); bullets(cau); }

  // ───── 부록 ─────
  push({ type: "pageBreak" });
  push(H(1, "[부록] 세부 분석표", { appendix: true }));
  const appGroups = labelGroups(A.items, colOf);
  appGroups.forEach(g => {
    const sameRange = appGroups.filter(x => x.min === g.min && x.max === g.max).length > 1;
    // 역채점 문항은 점수 순서와 보기 순서가 반대라 머리글을 뒤집은 표로 따로 실음
    [false, true].forEach(rev => {
      const list = g.items.filter(it => !!it.reverse === rev);
      if (!list.length) return;
      const labels = rev ? [...g.labels].reverse() : g.labels;
      push({ type: "table", caption: `문항별 응답 분포(${[`${g.min}~${g.max}점 척도`, sameRange && g.name && `${g.name}형 보기`, rev && "역채점 문항"].filter(Boolean).join(", ")})`, unit: "(단위: %)", compact: true,
        columns: [{ weight: 2.8, align: "LEFT" }, { weight: 0.7 }, ...labels.map(() => ({ weight: 1 })), { weight: 0.9 }],
        rows: [[cellH("문항"), cellH("n"), ...labels.map(l => cellH(l)), cellH("평균")], ...list.map(it => [{ text: it.label, align: "LEFT" }, String(it.n), ...it.freq.pct.map(p => f1(p)), f2(it.mean)])],
        ...(rev ? { notes: ["주: 부정형으로 물은 문항이라 점수를 뒤집어 계산함(역채점). 왼쪽 보기일수록 낮은 점수이며, 평균은 뒤집은 뒤의 점수임"] } : {}) });
    });
  });
  const ciRows = [...A.items.filter(it => ciText(it.top2Ci)).map(it => [{ text: it.label, align: "LEFT" }, String(it.n), "긍정응답률(%)", f1(it.top2), ciText(it.top2Ci, f1)]),
    ...A.nps.filter(x => ciText(x.npsCi)).map(x => [{ text: `${x.label}${npsTimeTag(x, A.nps)}`, align: "LEFT" }, String(x.n), "NPS(점)", signed(x.nps, 1), `[${x.npsCi.map(v => signed(v, 1)).join(", ")}]`])];
  if (ciRows.length) push({ type: "table", caption: "긍정응답률·NPS의 표본 오차 범위", compact: true, columns: [{ weight: 3, align: "LEFT" }, { weight: 0.7 }, { weight: 1.3 }, { weight: 1 }, { weight: 1.6 }],
    rows: [["문항", "n", "지표", "결과", "95% 신뢰구간"].map(cellH), ...ciRows],
    notes: ["주: 긍정응답률은 Wilson 방법, NPS는 조정 Wald 방법으로 계산함. 응답자가 전체 참여자에서 고르게 뽑혔다고 볼 때의 오차 범위이며, 응답하지 않은 사람의 영향은 반영하지 않음"] });
  if (crossUse.length) {
    const rows = [["특성", "문항", "검정", "통계량", "p", "보정 p(Holm)", "보정 p(BH)", "효과크기"].map(cellH)];
    crossUse.forEach(c => c.rows.forEach((r, i) => rows.push([i === 0 ? { text: c.label, rowSpan: c.rows.length, bold: true } : null, { text: `${r.label}${r.smallGroupN ? " †" : ""}`, align: "LEFT" }, r.test?.name || "-", r.test ? statNum(r.test) : "-", r.test ? pText(r.test.p).replace(/^p=?/, "") : "-", Number.isFinite(r.pHolm) ? pText(r.pHolm).replace(/^p=?/, "") : "-", Number.isFinite(r.pBH) ? pText(r.pBH).replace(/^p=?/, "") : "-", r.test && Number.isFinite(r.test.effect) ? `${effectNameOf(r.test)}=${f2(r.test.effect)}` : "-"].filter(x => x !== null))));
    push({ type: "table", caption: "응답자 특성별 차이 검정 전체 결과", compact: true, columns: [{ weight: 1.2 }, { weight: 2.4, align: "LEFT" }, { weight: 1.1 }, { weight: 0.9 }, { weight: 0.8 }, { weight: 0.9 }, { weight: 0.9 }, { weight: 1 }], rows,
      notes: crossUse.some(c => c.rows.some(r => r.smallGroupN)) ? ["† 집단 인원 10명 미만 포함(신중히 해석)"] : undefined });
  }
  if (numericCrossUse.length) {
    const rows = [["특성", "연속형 수치 문항", "검정", "통계량", "p", "보정 p(Holm)", "보정 p(BH)", "효과크기"].map(cellH)];
    numericCrossUse.forEach(c => c.rows.forEach((r, i) => rows.push([
      i === 0 ? { text: c.label, rowSpan: c.rows.length, bold: true } : null,
      { text: `${r.label}${r.smallGroupN ? " †" : ""}`, align: "LEFT" }, r.test?.name || "-", r.test ? statNum(r.test) : "-", r.test ? pText(r.test.p).replace(/^p=?/, "") : "-",
      Number.isFinite(r.pHolm) ? pText(r.pHolm).replace(/^p=?/, "") : "-", Number.isFinite(r.pBH) ? pText(r.pBH).replace(/^p=?/, "") : "-", r.test && Number.isFinite(r.test.effect) ? `${effectNameOf(r.test)}=${f2(r.test.effect)}` : "-",
    ].filter(x => x !== null))));
    push({ type: "table", caption: "응답자 특성별 연속형 수치 차이 검정 전체 결과", unit: "(원점수 기준)", compact: true, columns: [{ weight: 1.2 }, { weight: 2.4, align: "LEFT" }, { weight: 1.1 }, { weight: 0.9 }, { weight: 0.8 }, { weight: 0.9 }, { weight: 0.9 }, { weight: 1 }], rows,
      notes: numericCrossUse.some(c => c.rows.some(r => r.smallGroupN)) ? ["† 집단 인원 10명 미만 포함(신중히 해석)"] : undefined });
  }
  if (survey && isFeatureOn("representativenessInReport")) {
    const rep = representativenessCheck(survey, CB.columns);
    if (rep.some(g => g.rows.some(row => row.popPct !== null))) {
      const rows = [["구분", "항목", "응답자 비율(%)", "모집단 비율(%)", "차이(%p)"].map(cellH)];
      rep.forEach(g => g.rows.filter(row => row.popPct !== null).forEach((row, i) => rows.push([
        i === 0 ? { text: g.label, rowSpan: g.rows.filter(x => x.popPct !== null).length, bold: true } : null,
        { text: row.category, align: "LEFT" }, f1(row.observedPct), f1(row.popPct),
        { text: signed(row.diffPts, 1), bold: Math.abs(row.diffPts) > REP_DIFF_CAUTION },
      ].filter(x => x !== null))));
      push({ type: "table", caption: "응답자 대표성(모집단 비율 대비)", compact: true, columns: [{ weight: 1.2 }, { weight: 1.6, align: "LEFT" }, { weight: 1.2 }, { weight: 1.2 }, { weight: 1 }], rows,
        notes: [`주: 담당자가 데이터 설정에서 입력한 모집단 비율과 실제 응답자 분포를 비교한 값으로, 차이가 ${REP_DIFF_CAUTION}%p를 넘으면 굵게 표시함(표본 대표성 참고용)`] });
    }
  }
  push({ type: "table", caption: "주요 산식 정의", compact: true, columns: [{ weight: 1.6, align: "LEFT" }, { weight: 4, align: "LEFT" }], rows: [
    [cellH("지표"), cellH("산식·기준")],
    ["100점 환산 점수", "(평균 - 척도 최소점) ÷ (척도 최대점 - 척도 최소점) × 100"],
    ["긍정응답률(Top2)", `상위 2개 척도 응답 수 ÷ 유효 응답 수 × 100${band ? `(${band})` : ""}`],
    ["순추천지수(NPS)", "추천(9~10점) 비율 - 비추천(0~6점) 비율"],
    ["달성률", "실적 ÷ 목표 × 100 (하향 지표: {1 - (실적 - 목표) ÷ |목표|} × 100)"],
    ["효과크기 d·g", "평균 차이 ÷ 표준편차 (0.2 작음, 0.5 중간, 0.8 큼)"],
    ["순위이연 r", "(오른 순위합 - 내린 순위합) ÷ 전체 순위합 (0.1 작음, 0.3 중간, 0.5 큼, Wilcoxon 검정에 사용)"],
    ["수준 구분(100점 환산)", `${t.level[0]}점 이상 매우 높음, ${t.level[1]}점 이상 높음, ${t.level[2]}점 이상 보통 이상, ${t.level[3]}점 이상 보통, 그 미만 낮음`],
    ["Cronbach α", "0.9 이상 매우 우수, 0.8 이상 양호, 0.7 이상 수용 가능, 0.6 미만 낮음"],
  ] });
  if (isFeatureOn("competencyProfile")) {
    const measurement = measurementResults(A, CB);
    if (measurement.domains.length) push({ type: "table", caption: "측정 영역별 관찰된 변화", columns: Array.from({length:7}, () => ({weight:1})), rows: [
      ["영역","문항 수","유효 응답자","사전","사후","변화량","효과크기 d"].map(cellH),
      ...measurement.domains.map(d => [d.name,String(d.nItems),String(d.n),f2(d.pre),f2(d.post),f2(d.diff),f2(d.effect)]),
    ], notes: [measurement.scoring, measurement.limitation] });
    if (measurement.improvements.length) {
      push(H(2, "담당자가 작성한 사업 개선 과제"));
      bullets(measurement.improvements.map((task,i)=> B(`improvement.${task.id || i}`,1, `근거: ${task.evidence || "미입력"} / 과제: ${task.action || "미입력"} / 담당: ${task.owner || "미정"} / 확인: ${task.reviewDate || "미정"}`)));
    }
  }
  return blocks;
}
