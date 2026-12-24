// '같은 설문, 새 자료': 지난 작업의 설정을 새 파일에 이어받은 결과 요약·누락 문항 연결 (DOM 비의존)
// 어떤 열이 어디서 왔는지는 새 코드북의 열에 carriedFrom(지난 열 키)으로 적어 두므로, 되돌리기를 하면 연결도 함께 되돌아간다.
import { METRICS, resolveTarget } from "../evaluation/kpi.js";

const ITEM = "@item:";
export const MISSING_REF = "@item:missing-confirmation-required";

/** 지난 설정에서 새 열로 옮길 값(자료마다 달라지는 위치·자동 판별 값은 새 열의 것을 쓴다) */
export function mergeColumn(saved, fresh, { carry = false } = {}) {
  const { key, sheet, index, header, detected, auto } = fresh;
  const col = { ...saved, key, sheet, index, header, detected, auto };
  delete col.carriedFrom;
  // 저장할 때 역할이 자동 판별 그대로였는지 남겨, 지금 기준으로 바꿀 만한 문항을 안내할 수 있게 한다
  delete col.autoWas;
  if (saved.role !== auto?.role && (saved.auto?.role === saved.role || saved.autoWas === saved.role)) col.autoWas = saved.role;
  // 척도 범위도 마찬가지: 손대지 않은 범위가 지금 기준과 다르면 예전 자동값을 적어 둔다("1-7")
  const span = s => (s ? `${s.min}-${s.max}` : "");
  delete col.scaleWas;
  if (saved.role === "likert" && auto?.role === "likert" && auto.labelSetId && span(saved.scale) !== span(auto.scale) && [span(saved.auto?.scale), saved.scaleWas].includes(span(saved.scale))) col.scaleWas = span(saved.scale);
  if (!carry) return col;
  // 지난 자료에 없던 보기 문구가 새로 나올 수 있어, 척도가 같으면 새로 찾은 문구의 점수도 함께 쓴다(지난 지정이 우선)
  const sameScale = saved.scale && fresh.scale && saved.scale.min === fresh.scale.min && saved.scale.max === fresh.scale.max;
  if (fresh.labelMap && sameScale) col.labelMap = { ...fresh.labelMap, ...(saved.labelMap || {}) };
  // 복수응답 보기는 해마다 바뀌므로 새 자료에서 찾은 보기를 쓴다
  if (col.role === "multi") { col.options = fresh.role === "multi" ? fresh.options : null; col.delimiter = fresh.role === "multi" ? fresh.delimiter : null; }
  if (fresh.valueLabels && !saved.variantsOff) col.valueLabels = { ...fresh.valueLabels, ...(saved.valueLabels || {}) };
  col.missingSuggest = fresh.missingSuggest;
  col.carriedFrom = saved.key;
  return col;
}

const used = c => c.role !== "ignore" && !c.pii;

/** 이어받기 결과: 그대로 이어진 열·이름이 달라 맞춘 열·새 파일에 없는 열·새로 생긴 열·대상을 잃은 성과지표 */
export function carrySummary(carry, codebook, kpis = []) {
  if (!carry?.codebook || !codebook) return null;
  const saved = new Map(carry.codebook.columns.map(c => [c.key, c]));
  const linked = new Set(), exact = [], renamed = [], added = [];
  for (const c of codebook.columns) {
    const s = c.carriedFrom ? saved.get(c.carriedFrom) : null;
    if (!s) { added.push(c); continue; }
    linked.add(s.key);
    (s.header === c.header ? exact : renamed).push(s.header === c.header ? c : { from: s, to: c });
  }
  const missing = carry.codebook.columns.filter(c => !linked.has(c.key) && used(c));
  const lostKpis = kpis.filter(k => (METRICS[k.metric] || METRICS.manual).kind !== "manual" && k.metric !== "responseCount" && k.targetRef && resolveTarget(k.targetRef, codebook, k.metric).missing.length);
  const total = carry.codebook.columns.filter(used).length;
  const kept = total - missing.length;
  return { exact, renamed, missing, added, lostKpis, total, kept, poor: kept < total / 2 };
}

/** 새 파일에 없다고 나온 지난 문항을 새로 생긴 열에 직접 연결한다. 연결할 수 없으면 null */
export function linkCarried(carry, codebook, kpis, savedKey, freshKey) {
  const s = carry?.codebook?.columns.find(c => c.key === savedKey), i = codebook.columns.findIndex(c => c.key === freshKey);
  if (!s || i < 0 || codebook.columns[i].carriedFrom || codebook.columns.some(c => c.carriedFrom === savedKey)) return null;
  const columns = codebook.columns.slice();
  columns[i] = mergeColumn(s, columns[i], { carry: true });
  const back = new Set(Object.entries(carry.kpiRefs || {}).filter(([, ref]) => ref === ITEM + savedKey).map(([id]) => id));
  return {
    codebook: { ...codebook, columns },
    kpis: kpis.map(k => (back.has(k.id) && k.targetRef === MISSING_REF ? { ...k, targetRef: ITEM + freshKey } : k)),
  };
}

/** 문항을 가리키는 성과지표의 연결을 새 열 키로 바꾼다. 없으면 '다시 확인' 표시 */
export const remapKpiRefs = (kpis, keyMap) => kpis.map(k => {
  if (typeof k.targetRef !== "string" || !k.targetRef.startsWith(ITEM)) return k;
  const key = keyMap[k.targetRef.slice(ITEM.length)];
  return { ...k, targetRef: key ? ITEM + key : MISSING_REF };
});
