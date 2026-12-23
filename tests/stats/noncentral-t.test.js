// 비중심 t 분포와 효과크기 신뢰구간 — 기준값: mpmath 수치적분(scipy.stats.nct 와 교차 확인)
import test from "node:test";
import assert from "node:assert/strict";
import { pnct, pt } from "../../js/stats/distributions.js";
import { dzCiPaired, dCiIndependent } from "../../js/stats/effectsize.js";
import { unpairedComparison } from "../../js/analysis/prepost.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} ≠ ${b}`);

test("비중심 t 누적확률", () => {
  for (const [t, df, ncp, p] of [[2, 10, 1, 0.8076115625], [0.5, 5, 2, 0.0659998084], [-1, 20, 1, 0.0247771551], [12.6, 88, 12, 0.657604389], [1, 2, 0, 0.7886751346]]) near(pnct(t, df, ncp), p, 1e-8, `nct(${t},${df},${ncp})`);
  for (const df of [1, 3, 30, 400]) near(pnct(1.3, df, 0), pt(1.3, df), 1e-8, `δ=0 이면 t분포 df=${df}`);
});

test("대응 d_z 95% 신뢰구간", () => {
  for (const [dz, n, lo, hi] of [[0.5, 10, -0.17227907, 1.14823579], [1.34, 89, 1.05115719, 1.62468869], [0.8, 8, -0.02604859, 1.58520361], [-0.6, 24, -1.03015232, -0.15885745],
    [0, 15, -0.50606052, 0.50606052], [2.5, 12, 1.31242183, 3.66264816], [0.3, 300, 0.18407668, 0.4154424], [1.2, 3, -0.42362767, 2.7148639]]) {
    const ci = dzCiPaired(dz, n);
    near(ci[0], lo, 1e-6, `dz=${dz}, n=${n} 하한`); near(ci[1], hi, 1e-6, `dz=${dz}, n=${n} 상한`);
  }
});

test("독립 d 95% 신뢰구간", () => {
  for (const [d, n1, n2, lo, hi] of [[0.5, 10, 12, -0.35922215, 1.3472001], [1.1, 30, 8, 0.27312874, 1.91304753], [-0.4, 60, 55, -0.76870358, -0.02956194], [3, 6, 7, 1.32174876, 4.62012711]]) {
    const ci = dCiIndependent(d, n1, n2);
    near(ci[0], lo, 1e-6, `d=${d} 하한`); near(ci[1], hi, 1e-6, `d=${d} 상한`);
  }
});

test("극단값에서도 멈추지 않고 유한한 구간이거나 NaN", () => {
  for (const [dz, n] of [[100, 3], [8, 5000], [0.01, 20000], [5, 2]]) {
    const [lo, hi] = dzCiPaired(dz, n);
    assert.ok(Number.isFinite(lo) && Number.isFinite(hi) && lo < dz && hi > dz, `dz=${dz}, n=${n}: ${lo}~${hi}`);
  }
  assert.ok(dzCiPaired(NaN, 10).every(Number.isNaN));
  assert.ok(dCiIndependent(0.5, 1, 9).every(Number.isNaN));
});

test("비매칭 비교에도 효과크기 구간이 실리고 g 를 포함한다", () => {
  const r = unpairedComparison([1, 2, 3, 2, 3, 2], [3, 4, 4, 5, 3, 4, 5], { min: 1, max: 5 });
  assert.ok(r.primary.effectCi[0] < r.primary.effect && r.primary.effect < r.primary.effectCi[1]);
});
