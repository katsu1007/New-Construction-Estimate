/* 器具の自動拾い・部屋ごとの集計のテスト（作った点・丸・部屋だけ。図面の正解ではない） */
import assert from 'node:assert/strict';
import { autoFixtures, mergeAuto, kindOfText, roomAt, arcGroups } from '../js/autofix.js';
import { byRoom, markRoom, NO_ROOM } from '../js/byroom.js';

const N = 50, k = 25.4 / 72 * N, pt = mm => mm / k;   // 1/50 の図面で mm → ポイント
const sq = (name, x, y, w, h) => ({ name, poly: [[pt(x), pt(y)], [pt(x + w), pt(y)], [pt(x + w), pt(y + h)], [pt(x), pt(y + h)]] });
/* 丸を4本の弧で描く（PDF の描き方と同じ） */
const circle = (x, y, rmm) => [0, 1, 2, 3].map(i => ({ x: pt(x), y: pt(y), r: pt(rmm), a0: i * Math.PI / 2, sw: Math.PI / 2, ly: 'PDF_C7_W1', dash: false }));
/* 便器の形：小さい円弧をたくさん（中心のまわりに並べる） */
const bowl = (x, y) => Array.from({ length: 12 }, (_, i) => ({ x: pt(x + 100 * Math.cos(i)), y: pt(y + 100 * Math.sin(i)), r: pt(40), a0: i, sw: 0.8, ly: 'PDF_C7_W1', dash: false }));

{ // 文字から種類
  assert.equal(kindOfText('洗面化粧台'), 'basin');
  assert.equal(kindOfText('化粧室・WC'), 'wc');
  assert.equal(kindOfText('浴室（UB)'), 'bath');
  assert.equal(kindOfText('mini bar'), 'sink');
  assert.equal(kindOfText('寝室'), null);
  assert.equal(kindOfText('SUB'), null);             // 英字の中の UB は浴室にしない
}
{ // 同じ中心の弧は1つの丸
  const g = arcGroups(circle(1000, 1000, 20));
  assert.equal(g.length, 1); assert.ok(Math.abs(g[0].sw - 2 * Math.PI) < 1e-9);
}
{ // 部屋の名前で種類を決める
  const rooms = [sq('洗面所', 0, 0, 3000, 2000), sq('トイレ', 4000, 0, 1500, 2000), sq('寝室', 0, 3000, 4000, 4000), sq('浴室', 6000, 0, 2000, 2000)];
  const arcs = [
    ...circle(1000, 1000, 20), ...circle(2200, 1000, 20),   // 洗面器2つ（1.2m 離れている）
    ...circle(1000, 5000, 30),                              // 寝室の丸（照明など）→ 置かない
    ...bowl(4700, 1000), ...circle(4700, 1050, 15),         // 便器と、便器の中の丸（便器の一部）
    ...circle(5200, 1800, 25),                              // トイレの隅の丸 → 手洗器
  ];
  const fx = autoFixtures({ arcs, texts: [] }, rooms, N);
  const t = fx.map(m => m.type).sort();
  assert.deepEqual(t, ['basin', 'basin', 'bath', 'hand', 'wc']);
  assert.ok(fx.every(m => m.auto === true && m.why));
  const bath = fx.find(m => m.type === 'bath');               // 浴室は絵が無いので部屋の真ん中
  assert.ok(Math.abs(bath.x - pt(7000)) < 1e-6 && Math.abs(bath.y - pt(1000)) < 1e-6);
}
{ // 浴室の2つ目の丸はシャワー・水栓、温泉の部屋は温泉
  const rooms = [sq('屋外温泉', 0, 0, 4000, 4000)];
  const fx = autoFixtures({ arcs: [...circle(500, 500, 20), ...circle(3500, 3500, 20)], texts: [] }, rooms, N);
  assert.deepEqual(fx.map(m => m.type).sort(), ['bath', 'tap']);
  assert.ok(fx.every(m => m.onsen));
}
{ // 部屋の外の丸は、近くの文字で決める。同じ大きさの丸がたくさんある時（寸法の点）は使わない
  const texts = [{ t: 'mini bar', x: pt(10000), y: pt(10500), h: 5 }];
  const fx = autoFixtures({ arcs: circle(10000, 10000, 20), texts }, [], N);
  assert.deepEqual(fx.map(m => m.type), ['sink']);
  const dots = []; for (let i = 0; i < 15; i++) dots.push(...circle(10000 + i * 300, 10000, 20));
  assert.equal(autoFixtures({ arcs: dots, texts }, [], N).length, 0);
}
{ // 部屋のすぐ外（50cm 以内）の丸は、その部屋（壁の向こうのカウンター）
  const rooms = [sq('洗面化粧台', 0, 0, 3000, 2000)];
  const fx = autoFixtures({ arcs: circle(1500, 2300, 20), texts: [] }, rooms, N);
  assert.deepEqual(fx.map(m => m.type), ['basin']);
  assert.equal(roomAt({ x: pt(1500), y: pt(2300) }, rooms), null);
  assert.equal(roomAt({ x: pt(1500), y: pt(2300) }, rooms, pt(500)).name, '洗面化粧台');
}
{ // 置き直し：前に図面から置いた器具の印だけ入れ替え、人の印とその近くは残す
  let n = 0; const uid = () => 'n' + (++n);
  const marks = [{ id: 'a', type: 'wc', x: 0, y: 0, auto: true }, { id: 'b', type: 'basin', x: pt(5000), y: 0 }, { id: 'p', type: 'ps', x: 0, y: 0, auto: true }];
  const found = [{ type: 'wc', x: pt(100), y: 0, auto: true }, { type: 'basin', x: pt(5100), y: 0, auto: true }];
  const r = mergeAuto(marks, found, N, uid);
  assert.deepEqual(r.marks.map(m => m.id), ['b', 'p', 'n1']);   // 人の洗面器の近く（10cm）には置かない。PS は残す
  assert.equal(r.added, 1); assert.equal(r.removed, 1);
}
{ // 部屋ごとの集計
  const rooms = [sq('トイレ', 0, 0, 2000, 2000), sq('洗面', 3000, 0, 2000, 2000)];
  const marks = [{ id: 'w', type: 'wc', x: pt(1000), y: pt(1000) }, { id: 'b', type: 'basin', x: pt(4000), y: pt(1000) },
    { id: 'h', type: 'hand', x: pt(4000), y: pt(1500), room: 'トイレ' }, { id: 'x', type: 'sink', x: pt(9000), y: pt(9000) }, { id: 'p', type: 'ps', x: 0, y: 0 }];
  assert.equal(markRoom(marks[2], rooms, N), 'トイレ');          // 人が選んだ部屋が先
  const list = [{ id: 's-b-wc1', price: 100 }, { id: 's-pt-wc', price: 10 }, { id: 's-l-wc-on', price: 1 }, { id: 'n-b-basin', price: 200 }, { id: 's-pt-wb', price: 20 }, { id: 's-l-hw-on', price: 2 },
    { id: 's-b-hw', price: 50 }, { id: 'n-b-sink', price: 300 }, { id: 's-l-sk-on', price: 3 }, { id: 'n-p-px16h', price: 1000 }, { id: 's-l-pw', price: 0 }, { id: 's-l-ph', price: 0 }];
  const rows = [{ id: 'w', supply: 1.04, hot: false, drain: '汚水', drainLen: null }];
  const g = byRoom({ plans: [{ key: 'f', name: '1F', marks, rows, rooms, N }], list });
  assert.deepEqual(g.map(x => x.room), ['トイレ', '洗面', NO_ROOM]);
  const toilet = g[0];
  assert.deepEqual(toilet.n, { wc: 1, hand: 1 }); assert.equal(toilet.count, 2);
  assert.equal(toilet.fx, 100 + 10 + 1 + 50 + 20 + 2);
  assert.equal(toilet.pipeAmt, 1000);                           // 給水 1.0m × 1,000円（0.1m に丸める）
  assert.equal(toilet.total, toilet.fx + 1000);
  assert.equal(g[1].fx, 200 + 20 + 2); assert.equal(g[2].fx, 300 + 20 + 3);
  // 器具表に同じ種類の行があれば、その品目の値段
  const g2 = byRoom({ plans: [{ key: 'f', name: '1F', marks: [marks[0]], rows: [], rooms, N }], list: [...list, { id: 'my-wc', price: 999 }], equip: [{ kind: 'wc', priceId: 'my-wc' }] });
  assert.equal(g2[0].fx, 999 + 10 + 1);
}
console.log('autofix.test.mjs ok');
{ // 図面から置いた時に決めた部屋（rm）。部屋の外と決めた物は、近くの部屋に入れない
  const rooms = [sq('トイレ', 0, 0, 2000, 2000)];
  assert.equal(markRoom({ type: 'sink', x: pt(2300), y: pt(1000), rm: '' }, rooms, N), null);
  assert.equal(markRoom({ type: 'sink', x: pt(2300), y: pt(1000) }, rooms, N), 'トイレ');
  assert.equal(markRoom({ type: 'basin', x: pt(2300), y: pt(1000), rm: 'トイレ' }, rooms, N), 'トイレ');
  const fx = autoFixtures({ arcs: circle(10000, 10000, 20), texts: [{ t: 'mini bar', x: pt(10000), y: pt(10500), h: 5 }] }, rooms, N);
  assert.equal(fx[0].rm, '');
  console.log('autofix rm ok');
}
