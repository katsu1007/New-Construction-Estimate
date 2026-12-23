/* 寸法（測った所を図面に書き足す線と数字）の形を出す。画面にも PDF にも同じ形で描く。画面に触らない。
 * 点は PDF のポイント（y は上向き）。大きさは紙の上の mm で決める（印刷した時の見え方）。 */
import { PT_MM } from './pdfvec.js';

export const DIM_STYLE = { text: 2.5, tick: 1.8, over: 1.2, gap: 0.8, line: 0.25, step: 3 };   // mm（文字の高さ・斜めの印・はみ出し・文字のすき間・線の太さ・ずらす幅）
export const mmPt = mm => mm / PT_MM;

/* 向き：ほぼ横なら横の寸法、ほぼ縦なら縦の寸法、ほかは斜め（2点を結ぶ長さ） */
export function dimDir(a, b) {
  const ang = Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) * 180 / Math.PI;
  if (ang < 8 || ang > 172) return 'h';
  if (Math.abs(ang - 90) < 8) return 'v';
  return 'a';
}

/* 寸法の長さ（ポイント） */
export function dimLenPt(d) {
  const { a, b } = d;
  return d.dir === 'h' ? Math.abs(b.x - a.x) : d.dir === 'v' ? Math.abs(b.y - a.y) : Math.hypot(b.x - a.x, b.y - a.y);
}
/* 実寸の mm（整数） */
export const dimMM = (d, N) => Math.round(dimLenPt(d) * PT_MM * N);

/* 描く形：{ lines: [[x0,y0,x1,y1],...], text: { x, y, ang, s } }（ang は度。文字は左から右・下から上に読める向き） */
export function dimShape(d, N) {
  const { a, b } = d, off = d.off || 0;
  let p1, p2;
  if (d.dir === 'h') { const y = (a.y + b.y) / 2 + off; p1 = { x: a.x, y }; p2 = { x: b.x, y }; }
  else if (d.dir === 'v') { const x = (a.x + b.x) / 2 + off; p1 = { x, y: a.y }; p2 = { x, y: b.y }; }
  else { const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L; p1 = { x: a.x + nx * off, y: a.y + ny * off }; p2 = { x: b.x + nx * off, y: b.y + ny * off }; }
  let ux = p2.x - p1.x, uy = p2.y - p1.y; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
  if (ux < -1e-9 || (Math.abs(ux) < 1e-9 && uy < 0)) { ux = -ux; uy = -uy; }          // 読める向きに
  const nx = -uy, ny = ux, S = DIM_STYLE, lines = [];
  lines.push([p1.x, p1.y, p2.x, p2.y]);
  [[a, p1], [b, p2]].forEach(([q, p]) => {                                            // 引き出し線（少しはみ出す）
    const dx = p.x - q.x, dy = p.y - q.y, l = Math.hypot(dx, dy);
    if (l > 1e-6) lines.push([q.x, q.y, p.x + dx / l * mmPt(S.over), p.y + dy / l * mmPt(S.over)]);
  });
  const t = mmPt(S.tick) / 2, tx = (ux + nx) * Math.SQRT1_2 * t, ty = (uy + ny) * Math.SQRT1_2 * t;   // 斜めの印（建築の寸法の止め）
  [p1, p2].forEach(p => lines.push([p.x - tx, p.y - ty, p.x + tx, p.y + ty]));
  const mx = (p1.x + p2.x) / 2 + nx * mmPt(S.gap), my = (p1.y + p2.y) / 2 + ny * mmPt(S.gap);
  return { lines, text: { x: mx, y: my, ang: Math.atan2(uy, ux) * 180 / Math.PI, s: String(dimMM(d, N)) } };
}
