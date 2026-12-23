/* 平面図の PDF に、寸法と印を書き足した PDF を作る（印刷・共有用）。元の図面の線はそのまま残す。
 * 数字は PDF の標準の字（Helvetica）、日本語の字（印の名前など）は小さい絵にして貼る（字の部品を持たなくてよいように）。 */
import { PDFDocument, StandardFonts, rgb, degrees } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { dimShape, DIM_STYLE, mmPt } from './dims.js';
import { KINDS, elbowPath, drainOf } from './takeoff.js';

const hex = h => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
export const COLORS = { dim: '#d4002a', fx: '#d22222', ps: '#12813a', src: '#1d5f8c', onsen: '#b4660a' };

/* 字を絵（PNG）にする（日本語用）。高さ px の 4 倍で描いて縮める */
async function textPng(doc, s, color, hPx = 40) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), font = `bold ${hPx}px -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  g.font = font; const w = Math.ceil(g.measureText(s).width) + 8; c.width = w; c.height = Math.ceil(hPx * 1.3);
  g.font = font; g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(s, 4, c.height / 2);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return { img: await doc.embedPng(new Uint8Array(await blob.arrayBuffer())), ratio: c.width / c.height };
}

/* bytes：元の PDF、dims・marks・rows（pipeRuns の行）、N：縮尺、opt：{ marks, pipes } → 新しい PDF のバイト列 */
export async function planPdf(bytes, { dims = [], marks = [], rows = [], N = 50, opt = {} }) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (let i = doc.getPageCount() - 1; i > 0; i--) doc.removePage(i);              // 使っているのは1ページ目だけ
  const page = doc.getPage(0), font = await doc.embedFont(StandardFonts.Helvetica);
  const S = DIM_STYLE, lw = mmPt(S.line), dimC = hex(COLORS.dim);

  if (opt.pipes) {
    const byId = Object.fromEntries(marks.map(m => [m.id, m]));
    rows.forEach(r => { const m = byId[r.id];
      [[r.src, COLORS.src], [r.ps, drainOf(m) === '温泉排水' ? COLORS.onsen : COLORS.ps]].forEach(([id, col]) => {
        if (!id) return; const p = elbowPath(m, byId[id]);
        for (let k = 1; k < p.length; k++) page.drawLine({ start: { x: p[k - 1][0], y: p[k - 1][1] }, end: { x: p[k][0], y: p[k][1] }, thickness: lw * 1.4, color: hex(col), dashArray: [mmPt(1.5), mmPt(1)] });
      }); });
  }
  if (opt.marks) {
    const R = mmPt(2.2); let n = 0; const cache = {};
    for (const m of marks) {
      const fx = !!KINDS[m.type], col = fx ? COLORS.fx : COLORS[m.type] || COLORS.fx;
      if (fx) page.drawCircle({ x: m.x, y: m.y, size: R, color: hex(col), borderColor: rgb(1, 1, 1), borderWidth: lw, opacity: 0.9 });
      else page.drawRectangle({ x: m.x - R, y: m.y - R, width: 2 * R, height: 2 * R, color: hex(col), borderColor: rgb(1, 1, 1), borderWidth: lw, opacity: 0.9 });
      const label = fx ? String(++n) : m.type === 'ps' ? 'PS' : 'W';
      const size = label.length > 1 ? R * 0.9 : R * 1.2, w = font.widthOfTextAtSize(label, size);
      page.drawText(label, { x: m.x - w / 2, y: m.y - size * 0.35, size, font, color: rgb(1, 1, 1) });
      if (m.onsen) { const t = cache.onsen || (cache.onsen = await textPng(doc, '温泉', COLORS.onsen)); const h = mmPt(2); page.drawImage(t.img, { x: m.x - h * t.ratio / 2, y: m.y + R + mmPt(0.4), width: h * t.ratio, height: h }); }
    }
  }
  dims.forEach(d => {
    const sh = dimShape(d, N);
    sh.lines.forEach(l => page.drawLine({ start: { x: l[0], y: l[1] }, end: { x: l[2], y: l[3] }, thickness: lw, color: dimC }));
    const size = mmPt(S.text), w = font.widthOfTextAtSize(sh.text.s, size), a = sh.text.ang * Math.PI / 180;
    page.drawText(sh.text.s, { x: sh.text.x - Math.cos(a) * w / 2, y: sh.text.y - Math.sin(a) * w / 2, size, font, color: dimC, rotate: degrees(sh.text.ang) });
  });
  /* 左下の余白に、何を書き足したか（日本語なので絵で） */
  const note = await textPng(doc, `書き足した寸法の単位：mm（縮尺 1/${N}）${opt.marks ? '　●器具　■PS　■W＝給水元' : ''}`, '#333333');
  const nh = mmPt(2.6); page.drawImage(note.img, { x: mmPt(6), y: mmPt(1.2), width: nh * note.ratio, height: nh });
  return doc.save();
}
