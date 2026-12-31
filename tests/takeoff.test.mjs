/* 配管の目安のテスト（作った点だけ） */
import assert from 'node:assert/strict';
import { pipeRuns, ptToM, autoPoints, elbowPath, sysOfText, drainTo, rereadSystems, tableMatch } from '../js/takeoff.js';

const mm = v => v / (25.4 / 72) / 50;                 // 1/50 の図面で v mm になるポイント
const P = (id, type, x, y, o = {}) => ({ id, type, x: mm(x), y: mm(y), ...o });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

{ // 給水は給水元から、排水は一番近い PS へ（縦＋横）
  const marks = [P('s', 'src', 0, 0), P('p1', 'ps', 10000, 0), P('p2', 'ps', 0, 5000),
    P('w', 'wc', 3000, 4000), P('b', 'basin', 9000, 1000), P('t', 'tap', 1000, 6000, { onsen: true })];
  const { rows, total } = pipeRuns(marks, 50);
  const r = Object.fromEntries(rows.map(x => [x.id, x]));
  near(r.w.supply, 7); near(r.w.drainLen, 4); assert.equal(r.w.ps, 'p2'); assert.equal(r.w.drain, '汚水');
  near(r.b.supply, 10); near(r.b.drainLen, 2); assert.equal(r.b.ps, 'p1'); assert.equal(r.b.drain, '雑排水');
  assert.equal(r.t.drain, '温泉排水'); near(r.t.drainLen, 2);
  near(total['給水'], 7 + 10 + 7); near(total['給湯'], 10 + 7);        // 便器は水だけ
  near(total['汚水'], 4); near(total['雑排水'], 2); near(total['温泉排水'], 2);
}
{ // 給水元・PS が無い時は長さを出さない
  const { rows, total } = pipeRuns([P('w', 'wc', 0, 0)], 50);
  assert.equal(rows[0].supply, null); assert.equal(rows[0].drainLen, null); near(total['給水'], 0);
}
{ // 縮尺
  near(ptToM(72, 100), 25.4 * 100 / 1000);
  assert.deepEqual(elbowPath({ x: 0, y: 0 }, { x: 3, y: 4 }), [[0, 0], [3, 0], [3, 4]]);
}
{ // 図面の文字から PS と給水元
  const p = autoPoints([{ t: 'PS', x: 10, y: 10, h: 4 }, { t: 'PS', x: 10.5, y: 10, h: 4 }, { t: 'P.S-2', x: 100, y: 10, h: 4 }, { t: '給水', x: 50, y: 50, h: 4 }, { t: '給湯', x: 60, y: 50, h: 4 }, { t: 'PS1800', x: 0, y: 0, h: 4 }, { t: 'EPS', x: 0, y: 0, h: 4 }]);
  assert.deepEqual(p.map(q => q.type), ['ps', 'ps', 'src']);
}
{ // PS の横の「雑排水」「温泉排水」「汚水」の文字（縦書きで分かれた物も）→ その PS に通る管
  assert.deepEqual(sysOfText('雑排'), ['雑排水']); assert.deepEqual(sysOfText('温泉排'), ['温泉排水']); assert.deepEqual(sysOfText('汚水'), ['汚水']);
  assert.deepEqual(sysOfText('水'), []); assert.deepEqual(sysOfText('給水'), []); assert.deepEqual(sysOfText('排水'), []);   // 「排水」だけでは決めない
  const N = 50, mm = v => v / (25.4 / 72) / N;   // 実寸 mm → PDF ポイント
  const t = [{ t: 'PS', x: mm(0), y: mm(0), h: 4 }, { t: '雑排', x: mm(-700), y: mm(0), h: 3 }, { t: '水', x: mm(-700), y: mm(-200), h: 3 },
    { t: '温泉排', x: mm(-600), y: mm(0), h: 3 }, { t: 'PS', x: mm(5000), y: mm(0), h: 4 }, { t: '汚水', x: mm(9000), y: mm(0), h: 3 }];
  const p = autoPoints(t, N);
  assert.deepEqual(p.map(q => q.sys || null), [['雑排水', '温泉排水'], null]);   // 2つ目の PS から 4m 離れた「汚水」は使わない
  assert.deepEqual(autoPoints(t).map(q => q.sys || null), [null, null]);         // 縮尺が分からない時は読まない
  assert.deepEqual(p.map(q => q.sysBy || null), ['text', null]);
  // 縮尺が変わったら読み直す。人が選んだ PS（全部外した物も）はそのまま
  const ms = autoPoints(t, N); rereadSystems(ms, t, 150);
  assert.deepEqual(ms.map(q => q.sys || null), [null, null]);                      // 1/150 だと 0.7m の文字が 2.1m 相当なので外れる
  const ms2 = autoPoints(t, N); ms2[0].sys = ['汚水']; ms2[0].sysBy = 'hand'; ms2[1].sys = []; ms2[1].sysBy = 'hand';
  rereadSystems(ms2, t, 150); assert.deepEqual(ms2.map(q => q.sys), [['汚水'], []]);
  // 人が選んだ PS のそばの文字が、隣の書いていない PS に移らない（Codex の測定：手で全部外す → 縮尺を往復）
  const t2 = [{ t: 'PS', x: mm(0), y: mm(0), h: 4 }, { t: 'PS', x: mm(1200), y: mm(0), h: 4 }, { t: '雑排水', x: mm(-500), y: mm(0), h: 3 }];
  const ms3 = autoPoints(t2, N); assert.deepEqual(ms3.map(q => q.sys || null), [['雑排水'], null]);
  ms3[0].sys = []; ms3[0].sysBy = 'hand';
  rereadSystems(ms3, t2, 150); rereadSystems(ms3, t2, N);
  assert.deepEqual(ms3.map(q => q.sys || null), [[], null]);
  ms3[0].sys = ['汚水']; rereadSystems(ms3, t2, N); assert.deepEqual(ms3.map(q => q.sys || null), [['汚水'], null]);
}
{ // 文字だけで外れる例（Codex の測定）：撤去・桝・排気は使わない、「汚・雑排水」は両方、空白が入っても読む
  assert.deepEqual(sysOfText('汚排気'), []); assert.deepEqual(sysOfText('汚水桝'), []); assert.deepEqual(sysOfText('雑排水管撤去'), []);
  assert.deepEqual(sysOfText('汚・雑排水'), ['汚水', '雑排水']); assert.deepEqual(sysOfText('汚 水'), ['汚水']); assert.deepEqual(sysOfText('温泉 排水'), ['温泉排水']);
  assert.deepEqual(sysOfText('汚水通気'), []);
  assert.deepEqual(sysOfText('汚水管なし'), []); assert.deepEqual(sysOfText('汚水ます'), []); assert.deepEqual(sysOfText('汚水槽'), []);
  assert.deepEqual(sysOfText('汚雑排水'), ['汚水', '雑排水']);
  ['汚水マス', '汚水管無', '汚水管不要', '汚水管は通りません', '汚水管無し'].forEach(w => assert.deepEqual(sysOfText(w), [], w));
  assert.deepEqual(sysOfText('汚水管を通します'), ['汚水']);
}
{ // 排水は、その管が通る PS（書いてない PS も）の中で一番近い所へ。合う PS が無ければ一番近い PS
  const ps1 = { id: 'a', type: 'ps', x: 0, y: 0, sys: ['雑排水', '温泉排水'] }, ps2 = { id: 'b', type: 'ps', x: 300, y: 0 }, ps3 = { id: 'c', type: 'ps', x: 600, y: 0, sys: ['汚水'] };
  const wc = { id: 'w', type: 'wc', x: 50, y: 0 }, bath = { id: 'o', type: 'other', onsen: true, x: 280, y: 0 }, basin = { id: 'b1', type: 'basin', x: 590, y: 0 };
  const rows = Object.fromEntries(pipeRuns([ps1, ps2, ps3, wc, bath, basin], 50).rows.map(r => [r.id, r]));
  assert.equal(rows.w.ps, 'b');    // 便器（汚水）は「雑排水・温泉排水」の PS を通らず、書いてない PS へ
  assert.equal(rows.o.ps, 'b');    // 温泉は「温泉排水」の PS か書いてない PS の近い方
  assert.equal(rows.b1.ps, 'b');   // 洗面器（雑排水）は「汚水」だけの PS を使わない
  assert.ok(Object.values(rows).every(r => r.psMatch));
  assert.equal(rows.w.psBy, 'free'); assert.equal(rows.w.nearPs, 'a');   // 一番近いのは「雑排水・温泉排水」の PS。使わなかった事を残す
  assert.equal(rows.b1.psBy, 'free'); assert.equal(rows.b1.nearPs, 'c');
  const lab = drainTo({ type: 'basin', x: 10, y: 0 }, [ps1, ps2]); assert.equal(lab.by, 'label'); assert.equal(lab.near, null);
  const only = drainTo({ type: 'wc', x: 0, y: 0 }, [ps1]);   // 合う PS が無い → 一番近い PS、match: false
  assert.equal(only.to.id, 'a'); assert.equal(only.match, false); assert.equal(only.by, 'mismatch');
  // 何も書いてない PS だけの時は、今までと同じ（一番近い PS）
  const plain = pipeRuns([{ id: 'p', type: 'ps', x: 0, y: 0 }, { id: 'q', type: 'ps', x: 100, y: 0 }, { id: 'w', type: 'wc', x: 90, y: 0 }], 50).rows[0];
  assert.equal(plain.ps, 'q');
}
{ // 器具表の1部屋の数と、平面図の印の数を比べる（作った印だけ）
  const per = { wc: 2, basin: 2, hand: 1, sink: 1, tap: 6, other: 3 };
  const mk = (type, extra = {}) => ({ id: Math.random().toString(36).slice(2), type, x: 0, y: 0, ...extra });
  const c = { auto: true };
  const one = [mk('wc', c), mk('wc', c), mk('basin', c), mk('basin'), mk('hand', c), mk('sink', c), mk('bath', c), mk('other', { auto: true, unk: true }), mk('ps', c)];
  let t = tableMatch(per, one);
  assert.equal(t.times, 1); assert.deepEqual(t.extra, { bath: 1 }); assert.equal(t.unk, 1);
  assert.deepEqual(t.rows.map(r => r.k).sort(), ['basin', 'hand', 'sink', 'wc']);   // 水栓・そのほかは比べない
  assert.equal(t.fix.length, 5);                                                   // 浴槽（表に無い）・種類の分からない候補・確かめた印は入らない
  assert.ok(t.fix.every(m => m.auto && m.type !== 'bath'));
  // 3部屋分
  const three = [0, 1, 2].flatMap(() => [mk('wc'), mk('wc'), mk('basin'), mk('basin'), mk('hand'), mk('sink')]);
  t = tableMatch(per, three); assert.equal(t.times, 3); assert.equal(t.fix.length, 0);
  // 足りない・多い：数が合わない時は、よしにする候補を出さない
  t = tableMatch(per, [mk('wc', c), mk('basin', c), mk('basin', c), mk('basin', c), mk('hand', c), mk('sink', c)]);
  assert.equal(t.times, 0); assert.equal(t.near, 1); assert.equal(t.fix.length, 0);
  assert.deepEqual(t.rows.filter(r => r.have !== r.table).map(r => [r.k, r.have - r.table]), [['wc', -1], ['basin', 1]]);
  // 種類が分からない候補は数えない（手洗器か分からない物で数が合ったことにしない）
  t = tableMatch(per, [mk('wc'), mk('wc'), mk('basin'), mk('basin'), mk('sink'), mk('hand', { auto: true, unk: true })]);
  assert.equal(t.times, 0); assert.equal(t.unk, 1);
  // 器具表に比べる種類が無い時
  t = tableMatch({ tap: 2 }, one); assert.equal(t.rows.length, 0); assert.equal(t.times, 0);
}
console.log('takeoff ok');
