/* 吸着（測る時に、図面の線の端・交わる所・線の上に点を合わせる）。画面に触らない。
 * 点はすべて PDF のポイント（y は上向き）。 */

const CELL = 12;
const key = (gx, gy) => gx * 100003 + gy;

/* 線 [x0,y0,x1,y1,...] の一覧から、近くの線をすぐ探せる網を作る */
export function buildIndex(segs) {
  const G = new Map(), S = [];
  (segs || []).forEach(s => {
    const x0 = s[0], y0 = s[1], x1 = s[2], y1 = s[3];
    if (!(Math.abs(x1 - x0) + Math.abs(y1 - y0) > 1e-6)) return;
    const i = S.push([x0, y0, x1, y1]) - 1;
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / (CELL / 2)));
    const seen = new Set();
    for (let k = 0; k <= n; k++) {                       // 線に沿って網の目に入れる（斜めの長い線でも目の数が増えすぎない）
      const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n, kk = key(Math.floor(x / CELL), Math.floor(y / CELL));
      if (seen.has(kk)) continue; seen.add(kk);
      let a = G.get(kk); if (!a) G.set(kk, a = []); a.push(i);
    }
  });
  return { G, S };
}

function near(idx, p, r) {
  const out = new Set();
  for (let gx = Math.floor((p.x - r) / CELL); gx <= Math.floor((p.x + r) / CELL); gx++)
    for (let gy = Math.floor((p.y - r) / CELL); gy <= Math.floor((p.y + r) / CELL); gy++)
      (idx.G.get(key(gx, gy)) || []).forEach(i => out.add(i));
  return [...out].map(i => idx.S[i]);
}
const onSeg = (s, p) => {                                   // 線の上で一番近い点と距離
  const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((p.x - s[0]) * dx + (p.y - s[1]) * dy) / L2));
  const x = s[0] + dx * t, y = s[1] + dy * t; return { x, y, d: Math.hypot(p.x - x, p.y - y) };
};
const cross = (a, b) => {                                   // 2本の線が交わる点（線の中だけ）
  const d = (a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0]);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b[0] - a[0]) * (b[3] - b[1]) - (b[1] - a[1]) * (b[2] - b[0])) / d, u = ((b[0] - a[0]) * (a[3] - a[1]) - (b[1] - a[1]) * (a[2] - a[0])) / d;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return { x: a[0] + (a[2] - a[0]) * t, y: a[1] + (a[3] - a[1]) * t };
};

/* p の近く（半径 r ポイント）で吸着する点。端・交わる所を先に、無ければ線の上。何も無ければ p のまま。
 * 返す物：{ x, y, kind: 'end' | 'cross' | 'on' | 'free' } */
export function snapPoint(idx, p, r) {
  if (!idx) return { x: p.x, y: p.y, kind: 'free' };
  const segs = near(idx, p, r);
  let best = null;
  const take = (x, y, kind) => { const d = Math.hypot(p.x - x, p.y - y); if (d <= r && (!best || d < best.d)) best = { x, y, kind, d }; };
  segs.forEach(s => { take(s[0], s[1], 'end'); take(s[2], s[3], 'end'); });
  const close = segs.map(s => ({ s, d: onSeg(s, p).d })).filter(o => o.d <= r).sort((a, b) => a.d - b.d).slice(0, 120).map(o => o.s);
  for (let i = 0; i < close.length; i++) for (let j = i + 1; j < close.length; j++) { const c = cross(close[i], close[j]); if (c) take(c.x, c.y, 'cross'); }
  if (best) return { x: best.x, y: best.y, kind: best.kind };
  let on = null; close.forEach(s => { const q = onSeg(s, p); if (!on || q.d < on.d) on = q; });
  return on ? { x: on.x, y: on.y, kind: 'on' } : { x: p.x, y: p.y, kind: 'free' };
}
