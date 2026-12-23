/* 部屋を探す（試し）のテスト（作った線と文字だけ） */
import assert from 'node:assert/strict';
import { findRooms, isRoomName, isWallLine } from '../js/rooms.js';
import { PT_MM } from '../js/pdfvec.js';

const N = 100, mm = v => v / 1000 / (PT_MM * N / 1000) * 1;            // 実寸 mm → ポイント（1/100）
const L = (x0, y0, x1, y1, ly = 'PDF_C7_W5') => [mm(x0), mm(y0), mm(x1), mm(y1), ly, false, null];
const T = (t, x, y) => ({ t, x: mm(x), y: mm(y), h: 2.5 / PT_MM, ang: 0 });
assert.equal(isRoomName('寝室'), true); assert.equal(isRoomName('洗面化粧台'), false); assert.equal(isRoomName('給水'), false); assert.equal(isRoomName('1800'), false);
assert.equal(isWallLine(L(0, 0, 1, 0)), true); assert.equal(isWallLine(L(0, 0, 1, 0, 'PDF_C7_W1')), false); assert.equal(isWallLine(L(0, 0, 1, 0, 'PDF_C7_W5_DASH')), false);

/* 2部屋（4m×3m と 2m×3m）。左の部屋にはベッド（太い線の箱）。右の部屋は名前2つ。床の目地（細い線）は使わない */
const segs = [
  L(0, 0, 6000, 0), L(6000, 0, 6000, 3000), L(6000, 3000, 0, 3000), L(0, 3000, 0, 0), L(4000, 0, 4000, 3000),
  L(500, 500, 2500, 500), L(2500, 500, 2500, 2000), L(2500, 2000, 500, 2000), L(500, 2000, 500, 500),       // ベッド
  L(0, 1500, 4000, 1500, 'PDF_C7_W1'),                                                                      // 目地
  L(8000, 0, 9000, 0), L(9000, 0, 9000, 1000),                                                              // 閉じていない線
];
const texts = [T('寝室', 1000, 1000), T('トイレ', 4400, 2000), T('WC', 4400, 1000), T('玄関', 8500, 500), T('給水', 3000, 2500)];
const r = findRooms({ segs, texts }, N);
assert.equal(r.rooms.length, 2);
const bed = r.rooms.find(x => x.name === '寝室'); assert.ok(bed); assert.equal(Math.round(bed.area), 12);   // ベッドの中の文字でも部屋の外側を取る・家具は引かない
const wc = r.rooms.find(x => x.names.includes('トイレ')); assert.ok(wc.multi); assert.equal(Math.round(wc.area), 6);
assert.deepEqual(r.missing, ['玄関']);
console.log('rooms ok');
