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

/* p の近く（半径 r ポイント）で吸着する点。何も無ければ p のまま。
 * 角（線の端・交わる所）を先に取るが、指が角から離れていて線のすぐそばにある時は、線の上（壁の途中）を取る
 * （角の近くの壁の途中も測れるように）。返す物：{ x, y, kind: 'end' | 'cross' | 'on' | 'free', seg? } */
export function snapPoint(idx, p, r) {
  if (!idx) return { x: p.x, y: p.y, kind: 'free' };
  const segs = near(idx, p, r);
  let best = null;
  const take = (x, y, kind) => { const d = Math.hypot(p.x - x, p.y - y); if (d <= r && (!best || d < best.d)) best = { x, y, kind, d }; };
  segs.forEach(s => { take(s[0], s[1], 'end'); take(s[2], s[3], 'end'); });
  const close = segs.map(s => ({ s, d: onSeg(s, p).d })).filter(o => o.d <= r).sort((a, b) => a.d - b.d).slice(0, 120).map(o => o.s);
  for (let i = 0; i < close.length; i++) for (let j = i + 1; j < close.length; j++) { const c = cross(close[i], close[j]); if (c) take(c.x, c.y, 'cross'); }
  let on = null; close.forEach(s => { const q = onSeg(s, p); if (!on || q.d < on.d) on = { ...q, seg: s }; });
  if (best && (!on || best.d <= r * 0.45 || best.d <= on.d * 2.5)) return { x: best.x, y: best.y, kind: best.kind };
  return on ? { x: on.x, y: on.y, kind: 'on', seg: on.seg } : { x: p.x, y: p.y, kind: 'free' };
}

/* 図面の線を「強い線」（壁など：用紙で 4mm 以上の長さで、0.2mm 以上の太さの線か、模様でない塗りのふち）と、全部の線に分けて網を作る。
 * 床の柄・タイルの目地・家具の細かい線に吸い付かないように、先に強い線で探す（2026-12-23、かつ「強めの吸着」） */
const PT_MM = 25.4 / 72;
export function isStrongSeg(s) {
  const L = Math.hypot(s[2] - s[0], s[3] - s[1]) * PT_MM;
  if (L < 4) return false;
  if (s[4] === 'PDF_FILL') return s[6] !== 'pat';
  const w = /_W(\d+)/.exec(String(s[4] || '')); return !w || +w[1] >= 2;      // 太さの分からない線（DXF など）は強い線に入れる
}
export function buildLayered(segs) { return { strong: buildIndex((segs || []).filter(isStrongSeg)), all: buildIndex(segs) }; }
/* 強い線で探して、無ければ全部の線で（狭めに）探す */
export function snapLayered(ix, p, r) {
  if (!ix) return { x: p.x, y: p.y, kind: 'free' };
  const q = snapPoint(ix.strong, p, r);
  return q.kind !== 'free' ? q : snapPoint(ix.all, p, r * 0.5);
}

/* 2点目が線の上（壁の途中）の時、1点目からまっすぐ（横か縦）に当たる所へ寄せる。
 * 縦の線なら1点目と同じ高さ、横の線なら1点目と同じ横の位置。線の外に出る時は寄せない */
export function alignOnSeg(q, from) {
  const s = q && q.seg; if (!s || q.kind !== 'on') return q;
  const dx = s[2] - s[0], dy = s[3] - s[1];
  if (Math.abs(dx) < Math.abs(dy) * 0.15) {                  // ほぼ縦の線
    const t = (from.y - s[1]) / dy; if (t < 0 || t > 1) return q;
    return { ...q, x: s[0] + dx * t, y: from.y };
  }
  if (Math.abs(dy) < Math.abs(dx) * 0.15) {                  // ほぼ横の線
    const t = (from.x - s[0]) / dx; if (t < 0 || t > 1) return q;
    return { ...q, x: from.x, y: s[1] + dy * t };
  }
  return q;
}
