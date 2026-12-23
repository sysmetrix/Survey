// 서버 없이 쓰는 기능 스위치 — 클라우드(관리자 로그인·기능 플래그 표)가 종료된 뒤로는 관리자 승인을 거칠 수 없으므로,
// 검증이 끝난 기능은 기본으로 켜고 검증 중인 기능은 각자 '로컬 설정'에서 켜고 끈다. 값은 이 브라우저에만 저장된다.
export const LOCAL_FEATURES_KEY = "survey-v5-features";

/** 모두에게 기본으로 켜 두는 기능(계산은 그대로이고 주의 문구·설명만 더함) */
export const ALWAYS_ON = Object.freeze(["smallSampleWarning", "statsTrustBadge", "respondentRepresentativeness", "representativenessInReport"]);

/** 로컬 설정에서 고르는 묶음. keys 는 flags-client 의 기능 키, needs 는 함께 켜져야 하는 다른 묶음 */
export const FEATURE_BUNDLES = Object.freeze([
  { id: "guided", keys: ["guidedKpiSetup"], title: "성과지표 카드형 설정", preview: true, desc: "평가 목적을 고르고 지표를 한 장씩 입력합니다. 목표 없이 실적만 볼 수도 있고, 전체 표 편집도 탭으로 함께 씁니다." },
  { id: "previous", keys: ["kpiTargetAdequacy", "kpiTrendChart"], title: "전년 실적 비교", preview: false, desc: "성과지표 표에 전년 실적 칸과 전년·목표·실적 막대를 더하고, 목표가 전년보다 지나치게 낮으면 알려 줍니다." },
  { id: "evidence", keys: ["referenceEvidence"], title: "지표별 해석 근거", preview: true, needs: ["guided"], desc: "지표마다 참고한 근거와 적용 사유를 적어 보고서에 근거 추적표로 싣습니다." },
  { id: "measurement", keys: ["measurementQuality", "surveyVersioning", "competencyProfile", "standardComparisons"], title: "측정도구 관리·영역별 변화·사업 비교", preview: true, needs: ["guided"], desc: "문항 세트의 버전·출처를 기록하고, 영역별 변화표와 개선 과제, 같은 도구를 쓴 다른 프로젝트와의 비교를 제공합니다." },
]);

const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** 켜 둔 묶음 id 목록(알 수 없는 값·깨진 저장값은 무시) */
export function enabledBundles() {
  try {
    const saved = JSON.parse(storage()?.getItem(LOCAL_FEATURES_KEY) || "[]");
    return Array.isArray(saved) ? FEATURE_BUNDLES.map(b => b.id).filter(id => saved.includes(id)) : [];
  } catch { return []; }
}

/** 켤 때는 필요한 묶음도 같이 켜고, 끌 때는 그 묶음에 기대는 묶음도 같이 끈다. 순수 함수 */
export function toggledBundles(current, id, on) {
  const next = new Set(current), bundle = FEATURE_BUNDLES.find(b => b.id === id);
  if (!bundle) return [...next];
  if (on) [id, ...(bundle.needs || [])].forEach(x => next.add(x));
  else { next.delete(id); FEATURE_BUNDLES.filter(b => b.needs?.includes(id)).forEach(b => next.delete(b.id)); }
  return FEATURE_BUNDLES.map(b => b.id).filter(x => next.has(x));
}

export function saveBundle(id, on) {
  const next = toggledBundles(enabledBundles(), id, on);
  try { storage()?.setItem(LOCAL_FEATURES_KEY, JSON.stringify(next)); return true; } catch { return false; }
}

/** flags-client 가 쓰는 { 기능키: true } 표 */
export function localFlags(bundles = enabledBundles()) {
  const keys = [...ALWAYS_ON, ...FEATURE_BUNDLES.filter(b => bundles.includes(b.id)).flatMap(b => b.keys)];
  return Object.fromEntries(keys.map(k => [k, true]));
}
