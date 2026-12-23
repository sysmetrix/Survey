// 다중비교 보정 (R p.adjust 와 동일 — 검정할 수 없는 NaN 은 비교 개수에서 빼고 NaN 으로 돌려줌)

const skipNaN = adjust => ps => {
  const at = ps.map((_, i) => i).filter(i => Number.isFinite(ps[i]));
  const adj = adjust(at.map(i => ps[i]));
  const out = new Array(ps.length).fill(NaN);
  at.forEach((i, k) => { out[i] = adj[k]; });
  return out;
};

export const holm = skipNaN(ps => {
  const n = ps.length;
  const idx = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(n);
  let run = 0;
  idx.forEach(([p, i], r) => { run = Math.max(run, Math.min(1, (n - r) * p)); out[i] = run; });
  return out;
});

export const benjaminiHochberg = skipNaN(ps => {
  const n = ps.length;
  const idx = ps.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]);
  const out = new Array(n);
  let run = 1;
  idx.forEach(([p, i], r) => { const rank = n - r; run = Math.min(run, Math.min(1, p * n / rank)); out[i] = run; });
  return out;
});
