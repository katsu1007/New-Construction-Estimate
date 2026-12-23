/* 単価表と見積もりの計算のテスト（作ったデータだけ） */
import assert from 'node:assert/strict';
import { priceList, bodyFor, estimate, priceCsvRows, priceCsvImport, parseCsv, BASE_PRICES } from '../js/prices.js';

const ids = new Set(BASE_PRICES.map(p => p.id)); assert.equal(ids.size, BASE_PRICES.length);           // 番号が重ならない
BASE_PRICES.forEach(p => { assert.ok(p.name && p.unit && p.cat); assert.ok(p.price >= 0); });
['s-b-wc1', 's-l-wc-on', 's-pt-wc', 's-p-px16', 's-h-16', 'n-p-px16h', 's-l-pw', 's-p-vp75', 's-p-vp50', 's-p-htvp40', 's-l-pd', 's-l-ph', 's-b-bf', 's-b-lf', 'n-b-shower', 's-b-kf'].forEach(id => assert.ok(ids.has(id), id));

/* 会社の変更 */
const local = { over: { 's-b-wc1': { price: 80000 } }, added: [{ id: 'my-1', cat: 'body', name: '会社の便器', unit: '台', price: 99000, code: 'ABC-1' }] };
const list = priceList(local);
assert.equal(list.find(p => p.id === 's-b-wc1').price, 80000); assert.ok(list.find(p => p.id === 's-b-wc1').changed);
assert.ok(list.find(p => p.id === 'my-1').added);

/* 本体の当て方：品番 → 種類 */
assert.equal(bodyFor({ kind: 'wc', code: 'TOTOネオレストLS2 CES9820系' }, list), 'n-b-ces9820');
assert.equal(bodyFor({ kind: 'wc', code: 'abc1' }, list), 'my-1');
assert.equal(bodyFor({ kind: 'wc', code: 'XYZ' }, list), 's-b-wc1');
assert.equal(bodyFor({ kind: 'tap', item: 'サーモ混合水栓' }, list), 's-b-bf');
assert.equal(bodyFor({ kind: 'tap', item: 'ハンドシャワー / Hand shower' }, list), 'n-b-shower');
assert.equal(bodyFor({ kind: 'wc', priceId: 's-b-wc2', code: 'CES9820' }, list), 's-b-wc2');                   // 選んだ物が先

/* 見積もり */
const e = estimate({ equip: [{ kind: 'wc', code: 'XYZ', item: '便器', total: 2 }, { kind: 'basin', item: '洗面器', total: 2 }, { kind: 'sink', item: 'バーシンク', total: 1 }], pipe: { 給水: 10, 汚水: 4.04, 雑排水: 0 }, list });
const L = id => e.lines.filter(l => l.id === id);
assert.equal(L('s-b-wc1')[0].amount, 160000);
assert.equal(L('s-l-wc-on')[0].qty, 2); assert.equal(L('s-pt-wc')[0].qty, 2);
assert.equal(L('n-b-sink')[0].zero, true); assert.equal(L('n-b-basin')[0].zero, false);                                                                     // 値段の入っていない品目
assert.equal(L('n-p-px16h')[0].qty, 10); assert.equal(L('s-h-16').length, 0); assert.equal(L('s-l-pd')[0].qty, 4);
assert.equal(e.lines.filter(l => l.note === '雑排水').length, 0);
assert.equal(e.total, e.lines.reduce((t, l) => t + l.amount, 0)); assert.equal(e.tax, Math.round(e.total * 0.1));
const e2 = estimate({ pipe: { 給水: 10 }, list, pipeSel: { 給水: { pipe: 's-p-hivp20' } } });
assert.ok(e2.lines.some(l => l.id === 's-p-hivp20') && !e2.lines.some(l => l.id === 'n-p-px16h'));
/* Web の平均にした品目は件数と出どころを持つ */
BASE_PRICES.filter(p => p.web).forEach(p => { assert.ok(p.web >= 1 && /^https:/.test(p.url) && p.asOf && p.price > 0, p.id); });
assert.ok(BASE_PRICES.filter(p => p.web).length >= 20);

/* CSV の受け渡し：書き出して、値段を1つ変えて読み戻す */
const rows = priceCsvRows(priceList({}));
const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
const back = parseCsv('\ufeff' + csv); assert.equal(back.length, rows.length);
const i = back.findIndex(r => r[0] === 's-l-wc-on'); back[i][6] = '27,000';
back.push(['co-9', '器具（本体）', '会社の流し', '', 'K-9', '台', '12000', '', '']);
const imp = priceCsvImport(back, {});
assert.deepEqual(imp.local.over, { 's-l-wc-on': { price: 27000 } });
assert.equal(imp.local.added.length, 1); assert.equal(imp.local.added[0].cat, 'body');
assert.throws(() => priceCsvImport([['a', 'b']]));
assert.deepEqual(parseCsv('a,"b,c","d""e"\r\n1,2,3'), [['a', 'b,c', 'd"e'], ['1', '2', '3']]);
console.log('prices ok');
