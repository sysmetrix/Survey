// 서술 어휘·수치 표기 규칙 (보고서 전체에서 일관되게 사용)
import { round } from "../core/util.js";

export const DEFAULT_THRESHOLDS = {
  level: [85, 75, 60, 50],       // 100점 환산 구간 경계
  kpiAchieved: 100, kpiMostly: 90, // 달성률 판정
  overallGood: 80, overallFair: 60, // 지표 달성 비율(%)로 종합 등급
  minN: 30, lowAlpha: 0.6, highMissing: 20,
  minGroupN: 10, // 교차분석에서 이 인원 미만인 집단이 있으면 소표본 경고(BMJ/Cochrane 소집단 분석 관행)
};

/** 100점 환산 점수 → 수준 표현 */
export function levelWord(score, t = DEFAULT_THRESHOLDS) {
  if (!Number.isFinite(score)) return "산출 불가";
  const [a, b, c, d] = t.level;
  return score >= a ? "매우 높은 수준" : score >= b ? "높은 수준" : score >= c ? "보통 이상 수준" : score >= d ? "보통 수준" : "낮은 수준";
}

/**
 * 100점 환산 기준 — 분석 엔진이 환산 점수를 계산할 때 쓰는 평균을 정한다.
 *  exact   : 원자료의 평균(반올림 전)으로 환산
 *  rounded : 표에 적힌 평균(소수 둘째 자리로 반올림한 값)으로 환산
 * 환산 점수가 정해지면 정렬·수준 판정·성과지표 판정·차트가 모두 그 값을 따른다.
 */
export const SCORE_BASES = [
  { id: "exact", label: "반올림 전 평균으로 환산", short: "반올림 전 평균", tag: "기본" },
  { id: "rounded", label: "반올림 후 평균으로 환산 (표에 적힌 소수 둘째 자리 평균 기준)", short: "반올림 후 평균", tag: "조정" },
];
export const cleanScoreBasis = v => (v === "rounded" ? "rounded" : "exact");

/** 두 기준의 차이를 보여줄 예시 계산 (평균 → 환산) */
export function scoreBasisExample(mean, min, max) {
  const conv = m => (m - min) / (max - min) * 100;
  const shown = round(mean, 2);
  return { mean, shown, min, max, exact: conv(mean), rounded: conv(shown) };
}

/**
 * 가장 높은(또는 낮은) 항목 이름 — 표에 적히는 값이 같은 항목이 여럿이면 하나만 골라 적지 않는다: ‘가’ / ‘가’ 등 2개 문항
 * @param {object[]} sorted 앞이 가장 높은(낮은) 순
 */
export function topNames(sorted, valueText, nameText, unit = "문항") {
  const same = sorted.filter(x => valueText(x) === valueText(sorted[0]));
  return same.length > 1 ? `${nameText(same[0])} 등 ${same.length}개 ${unit}` : nameText(sorted[0]);
}

/** 문항 제목이 '성별'·'참여 경로'처럼 이름인지, '어떻게 알게 되었나요'처럼 물음·문장인지 */
export const isNounLabel = s => !/(나요|까요?|가요|어요|아요|예요|에요|세요|시오|십시오|은|는|다|지)\s*[.?？]?\s*(\([^)]*\))?$/.test(String(s).trim()) && !/[,.?？]\s/.test(String(s).trim());
/** "성별에 따른" / "‘어떻게 알게 되었나요’ 응답별" */
export const byLabel = (label, tail = "에 따른") => (isNounLabel(label) ? `${label}${tail}` : tail === "에 따른" ? `‘${label}’ 응답별` : `‘${label}’ 응답${tail}`);
/** 만족·평가를 묻는 문항인지 — 아니면 점수를 '만족도'라고 부르지 않는다 */
export const isSatisItem = it => /만족|별점|유익|도움|좋았|좋다|친절|적절|적당|충분|재미|즐거|편리|편안|추천|satisf/i.test(`${it.header || ""} ${it.label || ""}`);
export const isSatisSurvey = items => items.some(it => it.isOverall || isSatisItem(it));

/** 수치 표기 */
export const f2 = x => (Number.isFinite(x) ? round(x, 2).toFixed(2) : "-");
/** -1~1 범위로 정해진 수치(상관·신뢰도 계수 등) 표기 — APA 관행대로 앞자리 0을 뗌: 0.67→.67, -0.37→-.37 */
export const f2b = x => (Number.isFinite(x) ? round(x, 2).toFixed(2).replace(/^(-?)0\./, "$1.") : "-");
export const f1 = x => (Number.isFinite(x) ? round(x, 1).toFixed(1) : "-");
export const f0 = x => (Number.isFinite(x) ? String(Math.round(x)) : "-");
/** 부호는 반올림한 값으로 정함 (−0.003 이 "−0.00"으로 적히지 않도록) */
export const signed = (x, d = 2) => { if (!Number.isFinite(x)) return "-"; const r = round(x, d); return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(d); };
export const pText = p => (!Number.isFinite(p) ? "-" : p < 0.001 ? "p<.001" : `p=${round(p, 3).toFixed(3).replace(/^0/, "")}`);
export const sigStar = p => (!Number.isFinite(p) ? "" : p < 0.001 ? "***" : p < 0.01 ? "**" : p < 0.05 ? "*" : "");

/** 검정통계량 숫자 (순위합 V·W 는 정수 표기) */
export const statNum = test => (!Number.isFinite(test.stat) ? "-" : ["V", "W", "U"].includes(test.statLabel) && Number.isFinite(test.stat) ? String(Math.round(test.stat * 2) / 2) : round(test.stat, 2).toFixed(2));

/** 효과크기 이름 — 순위 검정(Wilcoxon·Mann-Whitney)의 r 은 상관계수가 아니라 순위이연 r 이므로 구분해 적음 */
export const effectNameOf = test => (test?.effectName === "r" && ["V", "W", "U"].includes(test.statLabel) ? "순위이연 r" : test?.effectName || "");
/** 95% 신뢰구간 "[0.32, 1.10]" (값이 없으면 빈 문자열) */
export const ciText = (ci, fmt = f2) => (Array.isArray(ci) && ci.length === 2 && ci.every(Number.isFinite) ? `[${fmt(ci[0])}, ${fmt(ci[1])}]` : "");

/** 검정 결과 괄호 표기: (t=4.12, p<.001, d=0.71, 평균차 95% CI[0.32, 1.10]) — 구간은 효과크기가 아니라 평균 차이의 것 */
export function statParen(test) {
  if (!test) return "";
  const parts = [];
  if (Number.isFinite(test.stat)) parts.push(`${test.statLabel}=${statNum(test)}`);
  parts.push(pText(test.p));
  if (Number.isFinite(test.effect)) parts.push(`${effectNameOf(test)}=${f2(test.effect)}`);
  if (ciText(test.ci)) parts.push(`평균차 95% CI${ciText(test.ci)}`);
  return `(${parts.join(", ")})`;
}

/** p 를 낼 수 없으면(모두 같은 폭으로 변해 분산이 0인 경우 등) '유의하지 않음'과 구분해 적음 */
export const sigPhrase = p => (!Number.isFinite(p) ? "검정할 수 없어 통계적 유의성은 판단하지 않음" : p < 0.05 ? "통계적으로 유의함" : "통계적으로 유의한 차이는 확인되지 않음");
/** 표의 검정 칸: "t=4.12", 계산할 수 없으면 "검정 불가" */
export const statCell = test => (Number.isFinite(test?.stat) ? `${test.statLabel}=${statNum(test)}` : "검정 불가");

/**
 * 본문 유의성 판단에 쓸 유의확률 — 여러 검정을 반복한 결과(문항·영역·집단 비교)는 Holm 보정값,
 * 보정값이 없으면(단일 검정) 원래 p.  x 는 사전·사후 결과의 primary({p, pAdj}) 또는 교차분석 행({test:{p}, pHolm})
 */
export function sigP(x) {
  if (!x) return NaN;
  const adj = x.pAdj ?? x.pHolm;
  if (Number.isFinite(adj)) return adj;
  return x.p ?? x.test?.p ?? NaN;
}
/** Holm 보정 기준 유의 여부 */
export const isSig = (x, alpha = 0.05) => { const p = sigP(x); return Number.isFinite(p) && p < alpha; };

/** 평균 검정과 순위 검정의 유의성 판단이 엇갈리는지(둘 다 보정 p 기준). x 는 사전·사후 결과({primary, alt}) */
export const testsDisagree = x => Number.isFinite(sigP(x?.primary)) && Number.isFinite(sigP(x?.alt)) && isSig(x.primary) !== isSig(x.alt);
/** 집단 비교: 평균 검정은 유의한데 순위 검정은 유의하지 않은 경우만(반대 방향은 본문이 '차이 있음'이라고 말하지 않으므로 알리지 않음) */
export const meanOnlySig = r => !!r?.test && isSig(r) && Number.isFinite(r.nonparam?.pHolm) && r.nonparam.pHolm >= 0.05;

/** 판정 라벨 */
export function judgeWord(rate, t = DEFAULT_THRESHOLDS) {
  if (!Number.isFinite(rate)) return "측정 불가";
  return rate >= t.kpiAchieved ? "달성" : rate >= t.kpiMostly ? "대체로 달성" : "미달성";
}
