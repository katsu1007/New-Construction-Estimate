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
const wc = r.rooms.find(x => x.names.includes('トイレ')); assert.deepEqual(wc.names, ['トイレ', 'WC']); assert.equal(wc.multi, false); assert.equal(Math.round(wc.area), 6);   // トイレと WC は同じ部屋の書き方
assert.deepEqual(r.missing, ['玄関']);

/* 2回目：細い線（0.2mm）の仕切りで、合体した部屋を分ける。分けた輪が元の広さの85%未満なら分けない */
const W2 = 'PDF_C7_W2';
const s2 = [
  L(0, 0, 4000, 0), L(4000, 0, 4000, 3000), L(4000, 3000, 0, 3000), L(0, 3000, 0, 0),                     // 収納と廊下（太い線の外まわり）
  L(0, 1800, 4000, 1800, W2),                                                                               // 細い線の仕切り
  L(10000, 0, 16000, 0), L(16000, 0, 16000, 4000), L(16000, 4000, 10000, 4000), L(10000, 4000, 10000, 0),   // リビング・ダイニング（1つの部屋）
  L(10500, 2500, 12500, 2500, W2), L(12500, 2500, 12500, 3500, W2), L(12500, 3500, 10500, 3500, W2), L(10500, 3500, 10500, 2500, W2),   // 敷物（細い線）
  L(20000, 0, 21500, 0), L(21500, 0, 21500, 2000), L(21500, 2000, 20000, 2000), L(20000, 2000, 20000, 0),    // 玄関（ぜんぶ細い線）
].map((x, i) => i >= 14 ? [x[0], x[1], x[2], x[3], W2, false, null] : x);
const t2 = [T('衣類収納室', 1000, 2300), T('廊下', 1000, 800), T('リビング', 11000, 2900), T('ダイニング', 13000, 1000), T('玄関', 20300, 900)];
const r2 = findRooms({ segs: s2, texts: t2 }, N);
const by = n => r2.rooms.find(x => x.names.includes(n));
assert.equal(Math.round(by('衣類収納室').area * 10) / 10, 4.8); assert.equal(Math.round(by('廊下').area * 10) / 10, 7.2); assert.equal(by('廊下').split, '衣類収納室・廊下');
assert.equal(by('リビング'), by('ダイニング')); assert.equal(Math.round(by('リビング').area), 24); assert.equal(by('リビング').split, '');
assert.equal(by('玄関').thin, true); assert.equal(Math.round(by('玄関').area * 10) / 10, 3); assert.deepEqual(r2.missing, []);
assert.equal(isRoomName('温泉排'), false);

/* 洗面化粧台とトイレ（仕上表で別の行）：細長い箱で描いた仕切りが壁に届いていない（0.9m 手前）。PS は部屋に入れない（かつ 2026-12-24） */
const B2 = (x0, y0, x1, y1) => [L(x0, y0, x1, y0, W2), L(x1, y0, x1, y1, W2), L(x1, y1, x0, y1, W2), L(x0, y1, x0, y0, W2)];
const s3 = [L(0, 0, 3000, 0), L(3000, 0, 3000, 3000), L(3000, 3000, 0, 3000), L(0, 3000, 0, 0), ...B2(900, 1800, 3000, 1815), ...B2(0, 0, 700, 1200)];
const t3 = [T('洗面化粧台', 1200, 2400), T('トイレ', 1800, 900), T('WC', 1800, 500), T('PS', 200, 500)];
const r3 = findRooms({ segs: s3, texts: t3 }, N);
const v3 = r3.rooms.find(x => x.names.includes('洗面化粧台')), w3 = r3.rooms.find(x => x.names.includes('トイレ'));
assert.ok(v3 && w3 && v3 !== w3); assert.equal(r3.rooms.length, 2);
assert.equal(Math.round(v3.area * 100) / 100, 3.56); assert.equal(Math.round(w3.area * 100) / 100, 4.56);   // トイレは PS（0.84㎡）を引いた広さ
assert.deepEqual(w3.names, ['トイレ', 'WC']); assert.ok(w3.split.includes('洗面化粧台'));
/* 伸ばして閉じるのは器具の名前の区画を分ける時だけ：部屋名2つで仕切りが届いていない時は分けない */
const r4 = findRooms({ segs: s3.slice(0, 8), texts: [T('寝室', 1200, 2400), T('居間', 1800, 900)] }, N);
assert.equal(r4.rooms.length, 1); assert.equal(r4.rooms[0].name.split('・').length, 2);
assert.deepEqual(v3.mixed, []); assert.deepEqual(w3.mixed, []);                                     // 分けられた時は注意を出さない
/* 分けられなかった時は、部屋の中に残った洗面化粧台・PS の文字で注意を出す（むぎの提案・2026-12-24）。仕切りが壁から 2m 離れていて伸ばしても届かない */
const s5 = [L(0, 0, 3000, 0), L(3000, 0, 3000, 3000), L(3000, 3000, 0, 3000), L(0, 3000, 0, 0), ...B2(2000, 1800, 3000, 1815)];
const r5 = findRooms({ segs: s5, texts: [T('洗面化粧台', 1200, 2400), T('トイレ', 1800, 900), T('PS', 200, 500)] }, N);
assert.equal(r5.rooms.length, 1); assert.deepEqual(r5.rooms[0].mixed, ['洗面化粧台', 'PS']); assert.equal(r5.rooms[0].name, 'トイレ');
console.log('rooms ok');
