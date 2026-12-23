// 서버 없는 기능 스위치: 기본 공개 기능은 켜져 있고, 시험 중 기능은 이 브라우저 설정으로만 켜진다
import test from "node:test";
import assert from "node:assert/strict";

const map = new Map();
globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
globalThis.sessionStorage = globalThis.localStorage;

const { ALWAYS_ON, FEATURE_BUNDLES, LOCAL_FEATURES_KEY, enabledBundles, toggledBundles, saveBundle, localFlags } = await import("../../js/admin/local-features.js");
const { isFeatureOn, applyLocalFeatures, loadFeatureFlags, _resetForTest } = await import("../../js/admin/flags-client.js");
const { FEATURE_STATUS } = await import("../../js/admin/feature-status.js");

test.beforeEach(() => { map.clear(); _resetForTest(); });

test("서버가 없어도 검증이 끝난 기능은 모두에게 켜지고 시험 중 기능은 꺼져 있다", async () => {
  await loadFeatureFlags();
  for (const key of ALWAYS_ON) assert.equal(isFeatureOn(key), true, key);
  assert.equal(isFeatureOn("guidedKpiSetup"), false);
  assert.equal(isFeatureOn("ageSurveyTemplates"), false, "미구현 기능은 항상 꺼짐");
});

test("구현된 기능은 빠짐없이 켤 방법이 있다(클라우드 전용 통계 제외)", () => {
  const reachable = new Set([...ALWAYS_ON, ...FEATURE_BUNDLES.flatMap(b => b.keys)]);
  const missing = Object.entries(FEATURE_STATUS).filter(([k, s]) => s !== "planned" && k !== "operationalUsageStats" && !reachable.has(k));
  assert.deepEqual(missing, []);
});

test("묶음을 켜면 저장되고 필요한 묶음도 함께 켜지며, 끄면 기대는 묶음도 꺼진다", () => {
  assert.equal(saveBundle("measurement", true), true);
  assert.deepEqual(enabledBundles(), ["guided", "measurement"]);
  applyLocalFeatures();
  assert.equal(isFeatureOn("standardComparisons"), true, "의존 기능까지 충족");
  assert.deepEqual(toggledBundles(["guided", "previous", "measurement"], "guided", false), ["previous"]);
});

test("저장값이 깨졌거나 모르는 값이어도 기본 상태로 동작한다", () => {
  for (const raw of ["{", "null", '"guided"', '["없는기능"]']) { map.set(LOCAL_FEATURES_KEY, raw); assert.deepEqual(enabledBundles(), []); }
  assert.deepEqual(Object.keys(localFlags()).sort(), [...ALWAYS_ON].sort());
});
