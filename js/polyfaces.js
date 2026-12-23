/* 区画（線で囲まれた所）を抜く。カクジェネ（katsu1007/kaku_generation）の js/polygonize.js の
 * polygonizeFaces と、その下ごしらえ（面積・周り・点が中か・内のり幅）をそのまま写した物（同じ持ち主の自前の実装）。
 * 座標はメートル。画面に触らない。 */

const shoe = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const perim = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); } return s; };
const centroidOf = P => {
  let s = 0, cx = 0, cy = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; const w = a[0] * b[1] - b[0] * a[1]; s += w; cx += (a[0] + b[0]) * w; cy += (a[1] + b[1]) * w; }
  if (Math.abs(s) < 1e-12) { let x = 0, y = 0; P.forEach(q => { x += q[0]; y += q[1]; }); return [x / P.length, y / P.length]; }
  return [cx / (3 * s), cy / (3 * s)];
};
const pipPt = (pt, P) => { let c = false; const x = pt[0], y = pt[1]; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/* 輪の「内側の太さ」：格子で内側を塗り、壁から一番遠い内側のマスまでの距離（m）を返す。
 * 周長の比（2×面積÷周長）では、境界が細かく折れる実物の輪（本物の床）まで落ちてしまう
 * ため、太さは格子で直接測る。壁の帯（厚さ 0.35m 以下）は 0.2m 未満になる */
export function innerWidth(P, holes = []) {
  const rings = [P, ...(holes || [])].filter(r => r && r.length >= 3);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const q of r) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  const bw = x1 - x0, bh = y1 - y0;
  if (!(bw > 0) || !(bh > 0)) return 0;
  let step = 0.1;
  if (bw * bh > 120) step = 0.2; else if (bw * bh > 30) step = 0.15;
  const W = Math.max(1, Math.ceil(bw / step)), H = Math.max(1, Math.ceil(bh / step));
  if (W * H > 400000) return Infinity; /* 大きすぎる輪は格子で測らず、太さでは落とさない */
  const inside = new Uint8Array(W * H);
  for (let row = 0; row < H; row++) {
    const y = y0 + (row + 0.5) * step;
    const cross = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      if ((a[1] > y) !== (b[1] > y)) cross.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
    cross.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((cross[k] - x0) / step - 0.5)), c1 = Math.min(W - 1, Math.floor((cross[k + 1] - x0) / step - 0.5));
      for (let c = c0; c <= c1; c++) inside[row * W + c] = 1;
    }
  }
  const dist = new Int32Array(W * H).fill(-1);
  const queue = [];
  for (let i = 0; i < W * H; i++) {
    if (!inside[i]) continue;
    const x = i % W, y = (i / W) | 0;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W]) { dist[i] = 1; queue.push(i); }
  }
  let head = 0, max = 0;
  while (head < queue.length) {
    const c = queue[head++], d = dist[c]; if (d > max) max = d;
    const x = c % W, y = (c / W) | 0;
    if (x > 0 && inside[c - 1] && dist[c - 1] < 0) { dist[c - 1] = d + 1; queue.push(c - 1); }
    if (x < W - 1 && inside[c + 1] && dist[c + 1] < 0) { dist[c + 1] = d + 1; queue.push(c + 1); }
    if (y > 0 && inside[c - W] && dist[c - W] < 0) { dist[c - W] = d + 1; queue.push(c - W); }
    if (y < H - 1 && inside[c + W] && dist[c + W] < 0) { dist[c + W] = d + 1; queue.push(c + W); }
  }
  return Math.max(0, (max - 0.5) * step);
}

/* 線の集まりから閉じた輪（面）を抜く。戻り値：[{ poly（外側の輪・反時計回り）, area（穴を引いた㎡）, peri, holes }]
 * snap：端点を寄せる距離（m）。細分の統合が主目的で、隙間を埋める用途には使わない。 */
export function polygonizeFaces(segs, { snap = 0.01 } = {}) {
  /* 1) 端点を寄せて頂点表を作る（格子のキーは数値にして速くする） */
  const nodes = [];
  const ngrid = new Map();
  const nodeFor = (x, y) => {
    const cx = Math.floor(x / snap), cy = Math.floor(y / snap);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const lst = ngrid.get((cx + a + 32768) * 65536 + (cy + b + 32768)); if (!lst) continue;
      for (const id of lst) { const dx = nodes[id][0] - x, dy = nodes[id][1] - y; if (dx * dx + dy * dy <= snap * snap) return id; }
    }
    const id = nodes.length; nodes.push([x, y]);
    const k = (cx + 32768) * 65536 + (cy + 32768); if (!ngrid.has(k)) ngrid.set(k, []); ngrid.get(k).push(id);
    return id;
  };
  const raw = [];
  for (const s of segs || []) {
    if (!s) continue;
    const a = nodeFor(s[0], s[1]), b = nodeFor(s[2], s[3]);
    if (a !== b) raw.push([a, b]);
  }
  if (!raw.length) return [];

  /* 2) 交点で線を割る。交点（既存の頂点でない物）は座標で一意に登録する */
  const cross = new Map();
  const crossNode = (x, y) => {
    const k = `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
    if (cross.has(k)) return cross.get(k);
    const id = nodes.length; nodes.push([x, y]); cross.set(k, id);
    return id;
  };
  const splits = raw.map(() => new Map());
  const addSplit = (i, t, node) => { const k = Math.round(t * 1e7); const m = splits[i]; if (!m.has(k)) m.set(k, { t, node }); };
  /* 交わり得る相手は格子（1m）で絞る。同じ相手を二度調べないための印（stamp）と、
   * 外枠が重ならない相手を最初に落とすことで、密な図面でも現実的な速さにする */
  const CS = 1;
  const cells = new Map();
  const sb = raw.map(([a, b]) => {
    const A = nodes[a], B = nodes[b];
    return [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[0], B[0]), Math.max(A[1], B[1])];
  });
  raw.forEach((_, i) => {
    const [x0r, y0r, x1r, y1r] = sb[i];
    const x0 = Math.floor(x0r / CS), x1 = Math.floor(x1r / CS), y0 = Math.floor(y0r / CS), y1 = Math.floor(y1r / CS);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = (cx + 2048) * 4096 + (cy + 2048); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  });
  const stamp = new Int32Array(raw.length);
  raw.forEach(([a1, b1], i) => {
    const [x0r, y0r, x1r, y1r] = sb[i];
    const x0 = Math.floor(x0r / CS), x1 = Math.floor(x1r / CS), y0 = Math.floor(y0r / CS), y1 = Math.floor(y1r / CS);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (const j of cells.get((cx + 2048) * 4096 + (cy + 2048)) || []) {
      if (j <= i || stamp[j] === i + 1) continue;
      stamp[j] = i + 1;
      const bj = sb[j];
      if (bj[0] > x1r || bj[2] < x0r || bj[1] > y1r || bj[3] < y0r) continue;
      const [a2, b2] = raw[j];
      const p = nodes[a1], q = nodes[b1], r = nodes[a2], s2 = nodes[b2];
      const d1x = q[0] - p[0], d1y = q[1] - p[1], d2x = s2[0] - r[0], d2y = s2[1] - r[1];
      const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y);
      const rx = r[0] - p[0], ry = r[1] - p[1];
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) > 1e-12 * L1 * L2) {
        const t = (rx * d2y - ry * d2x) / den, u = (rx * d1y - ry * d1x) / den;
        if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) continue;
        const tc = Math.max(0, Math.min(1, t)), uc = Math.max(0, Math.min(1, u));
        const tIn = tc > 1e-9 && tc < 1 - 1e-9, uIn = uc > 1e-9 && uc < 1 - 1e-9;
        if (tIn && uIn) { const id = crossNode(p[0] + d1x * tc, p[1] + d1y * tc); addSplit(i, tc, id); addSplit(j, uc, id); }
        else if (tIn) addSplit(i, tc, uc <= 0 ? a2 : b2);
        else if (uIn) addSplit(j, uc, tc <= 0 ? a1 : b1);
      } else if (Math.abs(rx * d1y - ry * d1x) / (L1 || 1) < 1e-7) {
        /* 平行で同じ直線の上に乗っている：相手の端点が自分の内側にあれば、そこで割る */
        const pr1 = pt => ((pt[0] - p[0]) * d1x + (pt[1] - p[1]) * d1y) / (L1 * L1);
        const pr2 = pt => ((pt[0] - r[0]) * d2x + (pt[1] - r[1]) * d2y) / (L2 * L2);
        [[r, a2], [s2, b2]].forEach(([pt, nd]) => { const t = pr1(pt); if (t > 1e-9 && t < 1 - 1e-9) addSplit(i, t, nd); });
        [[p, a1], [q, b1]].forEach(([pt, nd]) => { const u = pr2(pt); if (u > 1e-9 && u < 1 - 1e-9) addSplit(j, u, nd); });
      }
    }
  });

  /* 3) 原子の辺（頂点→頂点）に分けて重複を除く */
  const edgeSet = new Set(), edges = [];
  raw.forEach(([a, b], i) => {
    const pts = [{ t: 0, node: a }, ...splits[i].values(), { t: 1, node: b }].sort((x, y) => x.t - y.t);
    for (let k = 0; k < pts.length - 1; k++) {
      const u = pts[k].node, v = pts[k + 1].node; if (u === v) continue;
      const key = u < v ? u + '_' + v : v + '_' + u;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key); edges.push([u, v]);
    }
  });
  if (!edges.length) return [];

  /* 4) 平面グラフ：各頂点で出る辺を角度順に並べ、有向辺の左側の面をたどる。
   * 左側の面をたどる規則：着いた頂点で、戻る辺の「反時計回りで1つ前」の辺へ進む */
  const adj = new Map();
  const push = (u, v) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push({ to: v, ang: Math.atan2(nodes[v][1] - nodes[u][1], nodes[v][0] - nodes[u][0]) }); };
  edges.forEach(([u, v]) => { push(u, v); push(v, u); });
  adj.forEach(lst => lst.sort((a, b) => a.ang - b.ang));
  const visited = new Set();
  const rings = [];
  for (const [u0, v0] of edges) for (const [su, sv] of [[u0, v0], [v0, u0]]) {
    if (visited.has(su + '>' + sv)) continue;
    const cyc = [su];
    let cu = su, cv = sv, guard = 0, ok = true;
    while (true) {
      visited.add(cu + '>' + cv);
      cyc.push(cv);
      const lst = adj.get(cv);
      const idx = lst.findIndex(e => e.to === cu);
      if (idx < 0) { ok = false; break; }
      const nxt = lst[(idx - 1 + lst.length) % lst.length].to;
      cu = cv; cv = nxt;
      if (cu === su && cv === sv) break;
      if (++guard > edges.length * 2 + 10) { ok = false; break; }
    }
    if (!ok || cyc.length < 4) continue;
    if (cyc[cyc.length - 1] === cyc[0]) cyc.pop();
    if (cyc.length < 3) continue;
    const poly = cyc.map(id => nodes[id]);
    const area = shoe(poly);
    if (Math.abs(area) < 1e-7) continue;
    rings.push({ poly, area });
  }

  /* 5) 時計回りの輪は「穴」か外側。反時計回りの輪の内側にある物だけ穴として付け、
   * 面積から引く。どこにも付かない時計回りの輪は外側の境界なので捨てる */
  const outers = rings.filter(r => r.area > 0);
  for (const h of rings.filter(r => r.area < 0)) {
    let best = null;
    for (const o of outers) {
      if (o.area <= -h.area * 1.01) continue;
      if (!pipPt(h.poly[0], o.poly)) continue;
      if (!best || o.area < best.area) best = o;
    }
    if (best) { (best.holes || (best.holes = [])).push(h.poly); best.area += h.area; }
  }
  return outers.filter(o => o.area > 1e-7).map(o => ({ poly: o.poly, area: o.area, peri: perim(o.poly), holes: o.holes || [] }));
}

export { shoe, perim, centroidOf, pipPt };
