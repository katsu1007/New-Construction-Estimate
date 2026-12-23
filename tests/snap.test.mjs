/* 吸着と寸法の形のテスト（作った線だけ） */
import assert from 'node:assert/strict';
import { buildIndex, snapPoint, alignOnSeg } from '../js/snap.js';
import { dimDir, dimMM, dimLenPt, dimShape, mmPt } from '../js/dims.js';

const idx = buildIndex([[0, 0, 100, 0], [50, -50, 50, 50], [0, 0, 0, 80], [200, 200, 400, 260]]);
{ // 端に吸い付く（交わる所より近ければ端）
  const q = snapPoint(idx, { x: 3, y: 4 }, 10); assert.equal(q.kind, 'end'); assert.deepEqual([q.x, q.y], [0, 0]);
}
{ // 交わる所（線の端ではない）
  const q = snapPoint(idx, { x: 53, y: 3 }, 10); assert.equal(q.kind, 'cross'); assert.ok(Math.abs(q.x - 50) < 1e-9 && Math.abs(q.y) < 1e-9);
}
{ // 線の上（端も交わる所も遠い）
  const q = snapPoint(idx, { x: 80, y: 4 }, 10); assert.equal(q.kind, 'on'); assert.ok(Math.abs(q.y) < 1e-9 && Math.abs(q.x - 80) < 1e-9);
}
{ // 斜めの長い線の真ん中でも見つかる
  const q = snapPoint(idx, { x: 300, y: 235 }, 10); assert.equal(q.kind, 'on');
}
{ // 何も無い所はそのまま
  const q = snapPoint(idx, { x: 150, y: 120 }, 10); assert.equal(q.kind, 'free'); assert.deepEqual([q.x, q.y], [150, 120]);
}
{ // 角から離れて線のすぐそばなら、角でなく線の上（壁の途中）
  const q = snapPoint(idx, { x: 0.5, y: 8 }, 10); assert.equal(q.kind, 'on'); assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y - 8) < 1e-9);
  const c = snapPoint(idx, { x: 2, y: 3 }, 10); assert.equal(c.kind, 'end');          // 角のすぐ近くなら角
}
{ // 2点目が壁の途中なら、1点目からまっすぐの所へ寄せる
  const w = buildIndex([[100, 0, 100, 100], [0, 200, 100, 200]]);
  const q = alignOnSeg(snapPoint(w, { x: 98, y: 63 }, 10), { x: 10, y: 40 });
  assert.deepEqual([Math.round(q.x), Math.round(q.y)], [100, 40]);
  const h = alignOnSeg(snapPoint(w, { x: 55, y: 203 }, 10), { x: 30, y: 120 });
  assert.deepEqual([Math.round(h.x), Math.round(h.y)], [30, 200]);
  const out = alignOnSeg(snapPoint(w, { x: 98, y: 63 }, 10), { x: 10, y: 150 });       // 線の外になる時は寄せない
  assert.equal(Math.round(out.y), 63);
}
{ // 寸法の向きと長さ（1/50）
  assert.equal(dimDir({ x: 0, y: 0 }, { x: 100, y: 5 }), 'h');
  assert.equal(dimDir({ x: 0, y: 0 }, { x: -3, y: -100 }), 'v');
  assert.equal(dimDir({ x: 0, y: 0 }, { x: 60, y: 80 }), 'a');
  const d = { a: { x: 0, y: 0 }, b: { x: mmPt(36.4), y: 2 }, dir: 'h', off: 0 };   // 紙の上 36.4mm → 1/50 で 1820mm
  assert.equal(dimMM(d, 50), 1820);
  assert.equal(dimMM({ a: { x: 0, y: 0 }, b: { x: 60, y: 80 }, dir: 'a' }, 1) , Math.round(100 * 25.4 / 72));
  assert.equal(dimLenPt({ a: { x: 0, y: 0 }, b: { x: 60, y: 80 }, dir: 'v' }), 80);
}
{ // 形：線は 寸法線1・引き出し線2・印2。文字は読める向き
  const sh = dimShape({ a: { x: 100, y: 0 }, b: { x: 0, y: 0 }, dir: 'h', off: 10 }, 50);
  assert.equal(sh.lines.length, 5);
  assert.deepEqual(sh.lines[0].map(v => Math.round(v)), [100, 10, 0, 10]);
  assert.equal(Math.round(sh.text.ang) + 0, 0);
  const sv = dimShape({ a: { x: 0, y: 100 }, b: { x: 0, y: 0 }, dir: 'v', off: 0 }, 50);
  assert.equal(Math.round(sv.text.ang), 90);
  assert.ok(sv.text.x < 0);                                                      // 縦の寸法の数字は線の左に
}
console.log('snap ok');
{ // 強い線を先に：細かい柄の線の端より、壁の線を取る
  const { buildLayered, snapLayered, isStrongSeg } = await import('../js/snap.js');
  const wall = [0, 0, 0, 300, 'PDF_C7_W3'], tex = [5, 50, 7, 52, 'PDF_C7_W1'], tile = [0, 100, 300, 100, 'PDF_C7_W1'];
  assert.equal(isStrongSeg(wall), true); assert.equal(isStrongSeg(tex), false); assert.equal(isStrongSeg(tile), false);
  assert.equal(isStrongSeg([0, 0, 50, 0, 'PDF_FILL', false, '#ffffff']), true); assert.equal(isStrongSeg([0, 0, 50, 0, 'PDF_FILL', false, 'pat']), false);
  const ix = buildLayered([wall, tex, tile]);
  const q = snapLayered(ix, { x: 5, y: 51 }, 12); assert.equal(q.kind, 'on'); assert.equal(Math.round(q.x), 0);
  const t = snapLayered(ix, { x: 150, y: 103 }, 12); assert.equal(t.kind, 'on'); assert.equal(Math.round(t.y), 100);   // 強い線が無い所は全部の線で
  console.log('snap layered ok');
}
