/* 赤ペンの見た目の部品：手で付けた丸と、「正」の字の数。見せるための絵だけで、数は変えない */

/* 手で描いたような丸（1周して少し行き過ぎる）。同じ印はいつも同じ形になるように、番号から形を決める */
export function ringPath(r, seed = 0) {
  const k = n => { const v = Math.sin((seed + 1) * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
  const a0 = -2.2 + k(1) * 0.9, N = 14, over = 0.55, pts = [];
  for (let i = 0; i <= N; i++) { const t = i / N, a = a0 + t * (Math.PI * 2 + over), q = r * (0.93 + t * 0.13 + Math.sin(a * 2 + k(2) * 6) * 0.045); pts.push([Math.cos(a) * q * (1.02 + k(3) * 0.08), Math.sin(a) * q]); }
  let d = `M${pts[0].map(v => v.toFixed(2)).join(' ')}`;
  for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]].map(v => v.toFixed(2)).join(' ')}`; }
  return d;
}

/* 「正」の字の画（書く順）。20×20 の升 */
const SEI = ['M3 3.6L17 3.1', 'M10.2 3.6L10 16.8', 'M10.3 9.6L15.8 9.3', 'M5.6 8.8L5.5 16.9', 'M1.6 17.2L18.6 16.7'];
/* n を 5 ずつ「正」で。多い時は max 個の字まで出して、残りは数字に任せる */
export function tally(n, max = 6) {
  n = Math.max(0, Math.floor(n || 0)); const g = Math.min(max, Math.ceil(n / 5)); if (!g) return '';
  let s = '';
  for (let i = 0; i < g; i++) { const c = Math.min(5, n - i * 5); s += `<path transform="translate(${i * 23},0)" d="${SEI.slice(0, c).join('')}"/>`; }
  return `<svg class="tally" viewBox="0 0 ${g * 23} 20" style="width:${g * 23}px" aria-hidden="true">${s}</svg>`;
}
