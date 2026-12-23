/* 配管の目安のテスト（作った点だけ） */
import assert from 'node:assert/strict';
import { pipeRuns, ptToM, autoPoints, elbowPath } from '../js/takeoff.js';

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
console.log('takeoff ok');
