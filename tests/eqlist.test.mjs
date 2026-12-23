/* 衛生器具表の読み取りのテスト（作った文字だけ。お客さんの図面は使わない） */
import assert from 'node:assert/strict';
import { parseEquipList, isWaterItem, kindOf, jaPart } from '../js/eqlist.js';

/* カード1枚分の文字を、左下の LOCATION の位置 (x, y) から作る（実際の表の並び：欄は 14pt おき、QTY は上 270pt・右 230pt） */
function card(x, y, f, qtySplit = false) {
  const T = [], rows = [['LOCATION:', f.loc], ['ITEM:', f.item], ['MANUFACTURE:', f.maker], ['ITEM #:', f.code], ['FINISH:', f.finish || ''], ['NOTE:', f.note || '']];
  rows.forEach(([lb, v], i) => { const yy = y - i * 14; T.push({ t: lb, x, y: yy, h: 7 }); if (v) T.push({ t: v, x: x + 66, y: yy, h: 7 }); });
  T.push({ t: f.title, x: x + 10, y: y + 270, h: 12 });
  if (qtySplit) { T.push({ t: 'QTY :', x: x + 230, y: y + 270, h: 10 }); T.push({ t: String(f.qty), x: x + 260, y: y + 270, h: 10 }); }
  else T.push({ t: `QTY : ${f.qty}`, x: x + 230, y: y + 270, h: 10 });
  return T;
}
const A = { title: '便器 / Toilet bowl', loc: 'トイレ / WC', item: '便器 / Toilet bowl', maker: 'メーカーA', code: 'AB123', qty: 2 };
const B = { title: '水栓 / Faucet', loc: 'バニティ / Vanity', item: '混合水栓 / Faucet', maker: 'メーカーB', code: 'X-9', qty: 3 };
const C = { title: 'タオルバー / Towel bar', loc: 'バニティ / Vanity', item: 'タオルバー / Towel bar', maker: 'メーカーC', code: 'T-1', qty: 1 };
const D = { title: '洗面器', loc: 'バニティ', item: '洗面器 /wash basin', maker: 'メーカーD', code: 'PJ1', qty: 2 };

{ // 2行2列のカードを読む。数が別の文字でも読む
  const T = [...card(50, 516, A), ...card(330, 516, B, true), ...card(50, 155, C), ...card(330, 155, D, true)];
  const r = parseEquipList(T);
  assert.equal(r.length, 4);
  assert.deepEqual(r.map(c => [c.code, c.qty]), [['AB123', 2], ['X-9', 3], ['T-1', 1], ['PJ1', 2]]);
  assert.equal(r[0].maker, 'メーカーA');
  assert.equal(r[1].loc, 'バニティ / Vanity');
}
{ // 同じ文字が二重に描いてあっても1件
  const T = [...card(50, 516, A), ...card(50, 516, A)];
  assert.equal(parseEquipList(T).length, 1);
}
{ // 表でない図面（欄の名前が無い）は空
  assert.deepEqual(parseEquipList([{ t: '洗面化粧台', x: 10, y: 10, h: 5 }, { t: 'PS', x: 30, y: 30, h: 5 }]), []);
}
{ // 水道の工事に入る物・入らない物
  assert.equal(isWaterItem({ item: '便器 / Toilet bowl' }), true);
  assert.equal(isWaterItem({ item: 'ハンドシャワーセット / Hand shower set' }), true);
  assert.equal(isWaterItem({ item: '吐水口 / Spouts' }), true);
  assert.equal(isWaterItem({ item: 'バーシンク/SINK' }), true);
  assert.equal(isWaterItem({ item: 'タオルバー / Towel bar' }), false);
  assert.equal(isWaterItem({ item: 'ウォールバー / Wall bars' }), false);
  assert.equal(isWaterItem({ item: 'ペーパーホルダー / Paper holder' }), false);
  assert.equal(isWaterItem({ item: 'リモコン / Remote controls' }), false);
  assert.equal(isWaterItem({ item: '拡大鏡 / Shaving mirror' }), false);
}
{ // 種類
  assert.equal(kindOf('便器 / Toilet bowl'), 'wc');
  assert.equal(kindOf('小便器'), 'urinal');
  assert.equal(kindOf('手洗い器 / Hand wash basin'), 'hand');
  assert.equal(kindOf('洗面器 /wash basin'), 'basin');
  assert.equal(kindOf('バーシンク/SINK'), 'sink');
  assert.equal(kindOf('サーモスタッド混合水栓'), 'tap');
  assert.equal(kindOf('ドアハンドル'), 'other');
  assert.equal(jaPart('便器 / Toilet bowl'), '便器');
  assert.equal(jaPart('TOTO'), 'TOTO');
}
console.log('eqlist ok');
{ // 温泉に使う器具の最初の印
  const { onsenDefault, isOnsen } = await import('../js/eqlist.js');
  assert.equal(onsenDefault({ item: '湯水混合栓', maker: 'セラトレーディング', code: 'Vola VL500X-60' }), true);
  assert.equal(onsenDefault({ loc: '露天風呂 / Outdoor ONSEN', item: '水栓' }), true);
  assert.equal(onsenDefault({ loc: 'トイレ', item: '便器', maker: 'TOTO', code: 'CES9820' }), false);
  assert.equal(onsenDefault({ item: '水栓', code: 'VOLAR-1' }), false);                        // 似た品番は違う
  assert.equal(isOnsen({ code: 'Vola VL500X-60', onsen: false }), false);                     // 外したら外したまま
  assert.equal(isOnsen({ code: 'Vola VL500X-60' }), true);                                    // 前に作った案件（印の無い行）は最初の印
  console.log('eqlist onsen ok');
}
