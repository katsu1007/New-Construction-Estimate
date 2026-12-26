/* Safari（iPhone）に無い「流れてくるデータを for await で読む」機能を足す所。無い時だけ足し、順番・途中でやめる・失敗が、元からある物と同じか */
import assert from 'node:assert';
import { streamLoop } from '../js/pdfvec.js';

const make = (log, bad) => new ReadableStream({ start(c) { [1, 2, 3].forEach(v => c.enqueue(v)); if (!bad) c.close(); }, pull(c) { if (bad) c.error(new Error('途中で失敗')); }, cancel() { log.push('やめた'); } }, { highWaterMark: 0 });
const run = async () => {
  const log = [], out = [];
  for await (const v of make(log)) out.push(v);
  for await (const v of make(log, true)) { out.push(v); break; }
  try { for await (const v of make(log, true)) out.push(v); } catch (e) { out.push(e.message); }
  const s = make(log); for await (const v of s) out.push(v); out.push(s.locked);
  return JSON.stringify([out, log]);
};
const P = ReadableStream.prototype, own = P[Symbol.asyncIterator], want = await run();
streamLoop(); assert.equal(P[Symbol.asyncIterator], own, '元からある時は触らない');
delete P[Symbol.asyncIterator]; await assert.rejects(run(), TypeError);
streamLoop(); assert.notEqual(P[Symbol.asyncIterator], own); assert.equal(await run(), want);
streamLoop(undefined); streamLoop(null);
console.log('streamloop: OK');
