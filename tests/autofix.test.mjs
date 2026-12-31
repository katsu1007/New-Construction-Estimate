/* 器具の自動拾い・部屋ごとの集計のテスト（作った点・丸・部屋だけ。図面の正解ではない） */
import assert from 'node:assert/strict';
import { autoFixtures, mergeAuto, kindOfText, roomAt, arcGroups, sheetRole, floorOf, dupOf } from '../js/autofix.js';
import { isCandidate, adopted, pipeRuns, isUnknown, adopt } from '../js/takeoff.js';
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
{ // 浴室に丸が2つ以上ある時は種類を決めない（どれが浴槽か水栓か分からない）、温泉の部屋は温泉。描いた順を逆にしても同じ
  const rooms = [sq('屋外温泉', 0, 0, 4000, 4000)];
  const arcs = [...circle(500, 500, 20), ...circle(3500, 3500, 20)];
  const fx = autoFixtures({ arcs, texts: [] }, rooms, N);
  assert.deepEqual(fx.map(m => m.type).sort(), ['other', 'other']);
  assert.ok(fx.every(m => m.onsen));
  assert.deepEqual(autoFixtures({ arcs: circle(500, 500, 20), texts: [] }, rooms, N).map(m => m.type), ['bath']);   // 1つだけなら浴槽
  assert.deepEqual(autoFixtures({ arcs: [...arcs].reverse(), texts: [] }, rooms, N), fx);
}
{ // 描いた順を変えても結果が同じ（上の部屋ごとの例も、弧を混ぜて確かめる）
  const rooms = [sq('洗面所', 0, 0, 3000, 2000), sq('トイレ', 4000, 0, 1500, 2000), sq('浴室', 6000, 0, 2000, 2000)];
  const arcs = [...circle(1000, 1000, 20), ...circle(1000, 1000, 30), ...bowl(4700, 1000), ...circle(5200, 1800, 25), ...circle(6500, 500, 20), ...circle(7500, 1500, 20)];
  const a = autoFixtures({ arcs, texts: [] }, rooms, N);
  const mixed = arcs.map((x, i) => [((i * 7919) % 101), x]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
  assert.deepEqual(autoFixtures({ arcs: mixed, texts: [] }, rooms, N), a);
  assert.deepEqual(autoFixtures({ arcs: [...arcs].reverse(), texts: [] }, rooms, N), a);
}
{ // トイレの中の丸：便器が見つからない時は種類を決めない（便器のタンクの丸かもしれない）
  const rooms = [sq('トイレ', 0, 0, 1500, 2000)];
  const fx = autoFixtures({ arcs: circle(700, 1500, 20), texts: [] }, rooms, N);
  assert.deepEqual(fx.map(m => m.type), ['other']);
  assert.match(fx[0].why, /タンク/);
  // 便器から 40〜60cm の丸も決めない
  const fx2 = autoFixtures({ arcs: [...bowl(700, 800), ...circle(700, 1300, 20)], texts: [] }, rooms, N);
  assert.deepEqual(fx2.map(m => m.type).sort(), ['other', 'wc']);
}
{ // 部屋の名前に器具が2つ以上（洗面・洗濯室）は種類を決めない。日本語の「ミニバー」も流し台
  const fx = autoFixtures({ arcs: circle(1000, 1000, 20), texts: [] }, [sq('洗面・洗濯室', 0, 0, 3000, 2000)], N);
  assert.deepEqual(fx.map(m => m.type), ['other']);
  assert.equal(kindOfText('ミニバー'), 'sink');
}
{ // 何重もの丸（排水口）は、同じ物が12個以上並んでいても残す。1重の丸だけ外す
  const rooms = [sq('洗面所', 0, 0, 20000, 2000)];
  const arcs = []; for (let i = 0; i < 13; i++) arcs.push(...circle(700 + i * 1500, 1000, 20), ...circle(700 + i * 1500, 1000, 32));
  assert.equal(autoFixtures({ arcs, texts: [] }, rooms, N).length, 13);
  const one = []; for (let i = 0; i < 13; i++) one.push(...circle(700 + i * 1500, 1000, 20));
  assert.equal(autoFixtures({ arcs: one, texts: [] }, rooms, N).length, 0);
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
{ // 床伏図・天井図などは拾わない図面、平面図は拾う
  const T = s => [{ t: s }];
  assert.equal(sheetRole(T('1階床伏図')), 'ref');
  assert.equal(sheetRole(T('2階天井伏図')), 'ref');
  assert.equal(sheetRole(T('2階展開図キープラン')), 'ref');
  assert.equal(sheetRole(T('1階平面図')), 'plan');
  assert.equal(sheetRole([{ t: '1階平面図' }, { t: '天井伏図による' }]), 'plan');   // 平面図と書いてあれば平面図
  assert.equal(sheetRole([{ t: '天井伏図参照' }]), null);                           // 注記は見ない
  assert.equal(sheetRole([]), null);
  assert.equal(floorOf(T('2階平面図')), '2'); assert.equal(floorOf(T('B1F 平面図')), 'B1'); assert.equal(floorOf(T('平面図')), null);
}
{ // 同じ階の別の図面に同じ所の候補がもうある時だけ重なりと見る（階が分からない時は見ない）
  const f = [{ type: 'wc', x: 0, y: 0 }, { type: 'basin', x: pt(2000), y: 0 }, { type: 'bath', x: pt(5000), y: 0 }];
  const same = [{ type: 'wc', x: pt(100), y: 0 }, { type: 'basin', x: pt(2050), y: 0 }];
  assert.equal(dupOf(f, [{ name: 'A', floor: '1', marks: same }], N).name, 'A');
  assert.equal(dupOf(f, [{ name: 'A', floor: null, marks: same }], N), null);
  assert.equal(dupOf(f, [{ name: 'A', floor: '1', marks: [{ type: 'wc', x: pt(100), y: 0 }] }], N), null);
}
{ // 確かめていない候補は、配管に入れない
  const ms = [{ id: 's', type: 'src', x: 0, y: 0 }, { id: 'p', type: 'ps', x: 0, y: 0, auto: true }, { id: 'a', type: 'wc', x: pt(1000), y: 0, auto: true }, { id: 'b', type: 'wc', x: pt(2000), y: 0 }];
  assert.deepEqual(ms.filter(isCandidate).map(m => m.id), ['a']);
  assert.deepEqual(adopted(ms).map(m => m.id), ['s', 'p', 'b']);                // PS・給水元は図面から置いても入れる
  assert.deepEqual(pipeRuns(adopted(ms), N).rows.map(r => r.id), ['b']);
}
{ // 種類が分からない候補には unk が付く（人が種類を選ぶまで採用にできない）。種類の分かる候補には付かない
  const t = autoFixtures({ arcs: circle(700, 1500, 20), texts: [] }, [sq('トイレ', 0, 0, 1500, 2000)], N);
  assert.ok(t.every(m => m.type === 'other' && isUnknown(m)));
  const b = autoFixtures({ arcs: [...circle(500, 500, 20), ...circle(3500, 3500, 20)], texts: [] }, [sq('浴室', 0, 0, 4000, 4000)], N);
  assert.ok(b.length === 2 && b.every(isUnknown));
  const w = autoFixtures({ arcs: circle(1000, 1000, 20), texts: [] }, [sq('洗面・洗濯室', 0, 0, 3000, 2000)], N);
  assert.ok(w.every(isUnknown));
  const ok = autoFixtures({ arcs: circle(1000, 1000, 20), texts: [] }, [sq('洗面所', 0, 0, 3000, 2000)], N);
  assert.ok(ok.length === 1 && !isUnknown(ok[0]));
  // 採用すると札が全部外れる
  const m = adopt({ type: 'wc', auto: true, why: 'x', unk: true });
  assert.deepEqual(m, { type: 'wc' }); assert.ok(!isCandidate(m));
}
{ // 種類が分からない物・部屋も文字も違う物は、近くてもまとめない
  const texts = [{ t: 'mini bar', x: pt(10000), y: pt(10500), h: 5 }];
  const fx = autoFixtures({ arcs: [...circle(10000, 10000, 20), ...circle(10400, 10000, 20)], texts }, [], N);   // 40cm 離れた丸2つ（部屋の外・同じ文字から）→ 1つ
  assert.equal(fx.length, 1);
  const fx3 = autoFixtures({ arcs: [...circle(10000, 10000, 20), ...circle(10400, 10000, 20)], texts: [...texts, { t: 'キッチン', x: pt(10400), y: pt(9600), h: 5 }] }, [], N);   // 別の文字から → 2つ
  assert.equal(fx3.length, 2);
  const t2 = autoFixtures({ arcs: [...circle(300, 1500, 20), ...circle(700, 1500, 20)], texts: [] }, [sq('トイレ', 0, 0, 1500, 2000)], N);   // トイレの中の分からない丸2つ
  assert.equal(t2.length, 2);
  const b2 = autoFixtures({ arcs: [...circle(500, 1000, 20), ...circle(1000, 1000, 20)], texts: [] }, [sq('洗面所', 0, 0, 3000, 2000)], N);   // 同じ部屋の洗面器 50cm はまとめる
  assert.equal(b2.length, 1);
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
