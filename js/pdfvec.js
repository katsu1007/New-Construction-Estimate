/* PDF の図面を、中の線と文字のまま読む。
 * カクジェネ（katsu1007/kaku_generation の js/pdfvec.js）から写した物（同じ持ち主・くらちゃんが書いた物）。
 * 線（描いた線・塗った形のふち）・円弧・文字（中身・位置・大きさ・向き）を、PDF のポイント（y は上向き）で返す。
 * 縮尺は、図面の「1/50」などの文字か、寸法の数字と寸法線の長さから決める。 */

const PT_MM = 25.4 / 72;                     // PDF の1ポイント＝用紙の mm
const SCALES = [10, 20, 30, 50, 60, 80, 100, 150, 200, 250, 300, 400, 500, 600, 1000];   // 1/80 はインテリアの展開図キープランなどで使う（2026-12-22）

/* Safari（iPhone・iPad）は、流れてくるデータを for await で順に読む機能を持っていないので、PDF.js が文字を取り出す所で止まる。無い時だけ足す（PDF.js のファイルは変えない） */
export function streamLoop(R = globalThis.ReadableStream) {
  if (!R || R.prototype[Symbol.asyncIterator]) return;
  Object.defineProperty(R.prototype, Symbol.asyncIterator, { configurable: true, writable: true, value: async function* () {
    const r = this.getReader(); let end = false;
    try { for (;;) { const { done, value } = await r.read(); if (done) { end = true; return; } yield value; } }
    finally { if (!end) await r.cancel().catch(() => {}); r.releaseLock(); }
  } });
}

export async function pdfLib() {
  streamLoop();
  const base = new URL('../vendor/pdfjs/', import.meta.url).href;
  const lib = window.pdfjsLib || (window.pdfjsLib = await import(base + 'pdf.min.mjs'));
  lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  return { lib, base };
}

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const app = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* 3次曲線が円の一部か（両端と真ん中を通る円に、1/4・3/4 の点も乗るか）。乗れば {x,y,r,a0,sw}（sw は反時計回りの角度） */
function bezArc(P) {
  const B = t => { const u = 1 - t; return [u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]]; };
  const a = P[0], b = B(.5), c = P[3];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const s = v => v[0] * v[0] + v[1] * v[1];
  const x = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, y = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d;
  const r = Math.hypot(a[0] - x, a[1] - y);
  if (!(r > 0) || [.25, .75].some(t => { const q = B(t); return Math.abs(Math.hypot(q[0] - x, q[1] - y) - r) > Math.max(r * .01, 1e-3); })) return null;
  const ang = q => Math.atan2(q[1] - y, q[0] - x);
  let a0 = ang(a), am = ang(b), a1 = ang(c);
  const norm = v => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let sw = norm(a1 - a0); const mid = norm(am - a0);
  if (mid > sw) { sw = sw - 2 * Math.PI; }                     // 時計回り
  if (Math.abs(sw) > 1.9) return null;                          // 1つの3次曲線で円の 1/4 程度まで
  return { x, y, r, a0, sw };
}

/* 道の命令（PDF.js の DrawOPS：0 移る・1 線・2 3次曲線・3 2次曲線・4 閉じる）を線分と円弧にする。
 * 円の一部の曲線は円弧のまま（ドアの開き・便器・丸の見分けに使う）、ほかの曲線は8つに折る */
function pathSegs(data, m, out, arcs) {
  let cx = 0, cy = 0, sx = 0, sy = 0, i = 0, run = null;
  const end = () => { if (run) { arcs.push(run); run = null; } };
  const add = (x, y) => { const a = app(m, cx, cy), b = app(m, x, y); if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1], b[0], b[1]]); cx = x; cy = y; };
  while (i < data.length) {
    const op = data[i++];
    if (op === 0) { end(); cx = sx = data[i++]; cy = sy = data[i++]; }
    else if (op === 1) { end(); add(data[i++], data[i++]); }
    else if (op === 2 || op === 3) {
      const p = op === 2 ? [data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]] : [data[i++], data[i++], data[i++], data[i++]];
      const x0 = cx, y0 = cy;
      const P = op === 2 ? [[x0, y0], [p[0], p[1]], [p[2], p[3]], [p[4], p[5]]] : [[x0, y0], [x0 + 2 / 3 * (p[0] - x0), y0 + 2 / 3 * (p[1] - y0)], [p[2] + 2 / 3 * (p[0] - p[2]), p[3] + 2 / 3 * (p[1] - p[3])], [p[2], p[3]]];
      const arc = bezArc(P.map(q => app(m, q[0], q[1])));
      if (arc) {
        const tol = Math.max(arc.r * .01, 1e-3);
        if (run && Math.hypot(run.x - arc.x, run.y - arc.y) < tol && Math.abs(run.r - arc.r) < tol && Math.sign(run.sw) === Math.sign(arc.sw)
          && Math.abs(Math.atan2(Math.sin(run.a0 + run.sw - arc.a0), Math.cos(run.a0 + run.sw - arc.a0))) < .02) run.sw += arc.sw;
        else { end(); run = { ...arc }; }
        cx = P[3][0]; cy = P[3][1];
      } else {
        end();
        for (let k = 1; k <= 8; k++) {
          const t = k / 8, u = 1 - t;
          add(u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]);
        }
      }
    } else if (op === 4) { end(); add(sx, sy); }
    else break;                                 // 知らない命令はそこで止める
  }
  end();
}

/* 線分を紙（0〜w・0〜h）の中に切る（Liang–Barsky）。全部外なら null */
export function clipSeg(x0, y0, x1, y1, w, h) {
  let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0], [dx, w - x0], [-dy, y0], [dy, h - y0]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  if (t0 === 0 && t1 === 1) return [x0, y0, x1, y1];
  return [x0 + dx * t0, y0 + dy * t0, x0 + dx * t1, y0 + dy * t1];
}

/* 1ページの線と文字（用紙のポイント・y は上向き） */
export async function pdfVectors(file, page = 1) {
  const { lib, base } = await pdfLib();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, cMapUrl: base + 'cmaps/', cMapPacked: true }).promise;
  const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
  const ol = await pg.getOperatorList(), vp = pg.getViewport({ scale: 1 }), pageA = vp.width * vp.height;
  const O = lib.OPS, segs = [], arcs = [], st = [];
  let m = [1, 0, 0, 1, 0, 0], g = { col: 7, dash: false, lw: 1 };
  const rgb = (r, gg, b) => { const c = [r, gg, b].map(v => (v > 1 ? v / 255 : v)); const mx = Math.max(...c), mn = Math.min(...c);
    if (mx - mn < .15) return mx > .85 ? 7 : mx > .45 ? 8 : 7; const h = c.indexOf(mx); return h === 0 ? 1 : h === 1 ? 3 : 5; };
  for (let k = 0; k < ol.fnArray.length; k++) {
    const fn = ol.fnArray[k], a = ol.argsArray[k];
    if (fn === O.save) st.push([m, g]);
    else if (fn === O.restore) { const s = st.pop(); if (s) [m, g] = s; }
    else if (fn === O.transform) m = mul(m, a);
    else if (fn === O.paintFormXObjectBegin) { st.push([m, g]); if (a && a[0]) m = mul(m, a[0]); }
    else if (fn === O.paintFormXObjectEnd) { const s = st.pop(); if (s) [m, g] = s; }
    else if (fn === O.setStrokeRGBColor) {               // 新しい PDF.js は "#rrggbb" の1つ、古い物は数3つ
      const h = typeof a[0] === 'string' && /^#[0-9a-f]{6}$/i.test(a[0]) ? a[0] : null;
      g = { ...g, col: h ? rgb(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)) : rgb(+a[0] || 0, +a[1] || 0, +a[2] || 0) };
    }
    else if (fn === O.setFillRGBColor) {                 // 塗りの色（壁の灰色の塗りを見分ける。2026-12-22）
      const h = typeof a[0] === 'string' && /^#[0-9a-f]{6}$/i.test(a[0]) ? a[0].toLowerCase() : '#' + [a[0], a[1], a[2]].map(x => Math.round((+x > 1 ? +x : +x * 255) || 0).toString(16).padStart(2, '0')).join('');
      g = { ...g, fill: h };
    }
    else if (fn === O.setFillColorN) g = { ...g, fill: 'pat' };   // 模様の塗り（木目・タイルなど）
    else if (fn === O.setLineWidth) g = { ...g, lw: a[0] };
    else if (fn === O.setDash) g = { ...g, dash: !!(a && a[0] && a[0].length) };
    else if (fn === O.constructPath) {
      const draw = a[0], data = Array.isArray(a[1]) ? a[1][0] : a[1];
      if (!data || draw === O.endPath) continue;                  // 描かない道（切り抜き）は使わない
      const filled = draw === O.fill || draw === O.eoFill;           // 塗るだけ
      const out = [], ar = []; pathSegs(data, m, out, ar);
      if (filled && out.length) {                                  // 紙いっぱいの塗り（背景）は使わない
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; out.forEach(q => { x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0], q[2]); y0 = Math.min(y0, q[1], q[3]); y1 = Math.max(y1, q[1], q[3]); });
        if ((x1 - x0) * (y1 - y0) > pageA * .25) continue;
      }
      /* 線の種類＝色・線の太さ（用紙で 0.1mm ごと）・点線。PDF にはレイヤーが無いので、これで線のまとまりを分ける */
      const w = Math.round(Math.max(g.lw * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), 0) * PT_MM * 10);
      const ly = filled ? 'PDF_FILL' : `PDF_C${g.col}_W${w}${g.dash ? '_DASH' : ''}`;
      out.forEach(s => segs.push([...s, ly, g.dash, filled ? (g.fill || '#000000') : null])); ar.forEach(c => arcs.push({ ...c, ly, dash: g.dash }));   // 7番目＝塗りの色
    }
  }
  /* 紙の外の線は捨てる（切り抜きで見えない所まで描いてある PDF がある。見えない線で区画ができないように・2026-12-22）。紙の縁をまたぐ線は縁で切る */
  const pw = vp.width, ph = vp.height, inside = [];
  segs.forEach(s => { const c = clipSeg(s[0], s[1], s[2], s[3], pw, ph); if (c) inside.push([...c, s[4], s[5], s[6]]); });
  segs.length = 0; segs.push(...inside);
  for (let k = arcs.length - 1; k >= 0; k--) { const c = arcs[k]; if (c.x + c.r < 0 || c.x - c.r > pw || c.y + c.r < 0 || c.y - c.r > ph) arcs.splice(k, 1); }
  const tc = await pg.getTextContent();
  const texts = tc.items.filter(it => it.str && it.str.trim()).map(it => { const t = it.transform; return { t: it.str.trim(), x: t[4], y: t[5], h: Math.hypot(t[2], t[3]) || it.height || 0, ang: Math.atan2(t[1], t[0]) * 180 / Math.PI }; });
  return { segs, arcs, texts: texts.filter(t => t.x >= 0 && t.x <= pw && t.y >= 0 && t.y <= ph), pages: doc.numPages, paper: [vp.width * PT_MM, vp.height * PT_MM] };
}

/* 図面の中の「1/100」「S=1:50」などから縮尺を決める（いちばん多い物。無ければ null） */
export function pdfScale(texts) {
  const n = {};
  texts.forEach(({ t }) => { const s = t.normalize('NFKC'); const re = /(?:^|[^\d./:])1\s*[/:]\s*(\d{2,4})(?![\d./:])/g; let r;   // 日付（2026/1/20）の中の 1/20 は数えない
    while ((r = re.exec(s))) { const v = +r[1]; if (SCALES.includes(v)) n[v] = (n[v] || 0) + 1; } });
  const k = Object.keys(n).sort((a, b) => n[b] - n[a] || Math.abs(a - 100) - Math.abs(b - 100))[0];   // 同じ数なら 1/100 に近い方
  return k ? +k : null;
}

/* 縮尺の文字が無い時に、寸法の数字と寸法線の長さから縮尺を見る（2026-12-22。縮尺の欄が空いた図面があった）。
 * 3〜5桁の数字（mm）の文字ごとに、文字のすぐそば（文字の高さの 2.5 倍以内）にあって文字と同じ向きの線のうち、
 * 文字の真ん中に一番近い線の長さで「数字÷紙の上の長さ」を出し、決まった縮尺に 3% 以内で合う物を数える。
 * 8 個以上あって、縮尺に合った物の6割以上が同じ縮尺の時だけ使う（人が最後に確かめる）。返す物：{ N, votes, of } か null */
export function dimScale(v) {
  const T = (v.texts || []).map(t => ({ ...t, n: +String(t.t).normalize('NFKC').replace(/,/g, '') })).filter(t => /^\d{3,5}$/.test(String(t.t).normalize('NFKC').replace(/,/g, '')) && t.h > 0);
  if (T.length < 8) return null;
  const S = v.segs.filter(s => s[4] !== 'PDF_FILL').map(s => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]); return { s, L, mx: (s[0] + s[2]) / 2, my: (s[1] + s[3]) / 2, a: Math.atan2(s[3] - s[1], s[2] - s[0]) }; }).filter(o => o.L > 0);
  const G = new Map(), C = 20, key = (x, y) => Math.floor(x / C) * 100003 + Math.floor(y / C);
  S.forEach(o => { const k = key(o.mx, o.my); if (!G.has(k)) G.set(k, []); G.get(k).push(o); });
  const votes = {}; let of = 0;
  T.forEach(t => { const a = t.ang * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), w = t.h * 0.55 * String(t.n).length;
    const cx = t.x + ux * w / 2 - uy * t.h / 2, cy = t.y + uy * w / 2 + ux * t.h / 2, R = t.h * 2.5;
    let best = null, bd = Infinity;
    for (let gx = Math.floor((cx - R) / C); gx <= Math.floor((cx + R) / C); gx++) for (let gy = Math.floor((cy - R) / C); gy <= Math.floor((cy + R) / C); gy++) (G.get(gx * 100003 + gy) || []).forEach(o => {
      const da = Math.abs(Math.sin(o.a - a)); if (da > 0.05) return;
      const ox = cx - o.s[0], oy = cy - o.s[1], ex = (o.s[2] - o.s[0]) / o.L, ey = (o.s[3] - o.s[1]) / o.L, along = ox * ex + oy * ey, perp = Math.abs(ox * ey - oy * ex);
      if (along < -t.h || along > o.L + t.h || perp > R || o.L < w) return;
      if (perp < bd) { bd = perp; best = o; } });
    if (!best) return; of++;
    const N = t.n / (best.L * PT_MM), hit = SCALES.find(s => Math.abs(N / s - 1) < 0.03);
    if (hit) votes[hit] = (votes[hit] || 0) + 1; });
  const k = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
  const all = Object.values(votes).reduce((a, b) => a + b, 0);
  if (!k || votes[k] < 8 || votes[k] < all * 0.6 || votes[k] < of * 0.25) return null;   // 木目などの近くの線に当たって外れる数字もあるので、合った物の中の6割以上
  return { N: +k, votes: votes[k], of };
}

/* 線が少ない PDF（スキャン・写真）は線として読まない */
export const isVectorPdf = v => v && v.segs.length >= 50;

export { SCALES as PDF_SCALES };
export { PT_MM };
