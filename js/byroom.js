/* 部屋ごとの集計（2026-12-31）。画面に触らない。
 * 平面図の器具の印に部屋を付けて、部屋ごとに器具の数・器具の金額・配管の長さと金額を出す。
 * 部屋：人が選んだ部屋（m.room）があればそれ、図面から置いた印は置いた時に決めた部屋（m.rm）、無ければ図面から探した部屋の中（ふちから 50cm 以内も。洗面台のカウンターなど壁の向こうに描いた器具）。
 * 器具の1個の値段：本体（器具表に同じ種類の行があれば、その行の品目。無ければ種類の最初の品目）＋接続部材＋取付の手間。
 * 見積もりの表は器具表の数で数えるので、ここ（平面図の印の数）とは合わない時がある。 */
import { KINDS } from './takeoff.js';
import { KIND_LAB, KIND_PART, SYS_PIPE, bodyFor } from './prices.js';
import { roomAt } from './autofix.js';
import { PT_MM } from './pdfvec.js';

export const NO_ROOM = '部屋が分からない印';

/* 印の部屋の名前。分からなければ null */
export function markRoom(m, rooms, N) {
  if (m.room) return m.room;
  if (typeof m.rm === 'string' && (m.rm === '' || (rooms || []).some(r => r.name === m.rm))) return m.rm || null;   // 図面から置いた時に決めた部屋（部屋の外と決めた物も）
  const r = roomAt(m, rooms, 500 / (PT_MM * (N || 50)));
  return r ? r.name : null;
}

/* plans：[{ key, name, marks, rows（pipeRuns の rows）, rooms（findRooms の rooms）, N }]、list：単価の一覧、equip：器具表の行、pipeSel：選び直した管
 * → [{ plan, room, n: {種類: 数}, count, fx, pipe: {系統: m}, pipeAmt, total }]（図面の順、部屋は見つけた順、分からない印は最後） */
export function byRoom({ plans = [], list = [], equip = [], pipeSel = {} } = {}) {
  const by = Object.fromEntries(list.map(p => [p.id, p])), price = id => (id && by[id] && by[id].price) || 0;
  const bodyOf = kind => { const r = equip.find(e => e.kind === kind); return bodyFor(r || { kind }, list); };
  const unit = kind => price(bodyOf(kind)) + price(KIND_PART[kind]) + price(KIND_LAB[kind]);
  const sysUnit = s => { const d = { ...(SYS_PIPE[s] || {}), ...(pipeSel[s] || {}) }; return ['pipe', 'ins', 'lab'].reduce((t, k) => t + price(d[k]), 0); };
  const out = [];
  plans.forEach(p => {
    const rowOf = Object.fromEntries((p.rows || []).map(r => [r.id, r])), mine = new Map();
    (p.marks || []).filter(m => KINDS[m.type]).forEach(m => {
      const room = markRoom(m, p.rooms, p.N) || NO_ROOM;
      let g = mine.get(room);
      if (!g) { g = { plan: p.name, planKey: p.key, room, n: {}, count: 0, fx: 0, pipe: {}, pipeAmt: 0, total: 0 }; mine.set(room, g); }
      g.n[m.type] = (g.n[m.type] || 0) + 1; g.count++; g.fx += unit(m.type);
      const r = rowOf[m.id], add = (s, v) => { g.pipe[s] = (g.pipe[s] || 0) + v; };
      if (r) { if (r.supply != null) { add('給水', r.supply); if (r.hot) add('給湯', r.supply); } if (r.drainLen != null) add(r.drain, r.drainLen); }
    });
    const gs = [...mine.values()].sort((a, b) => (a.room === NO_ROOM) - (b.room === NO_ROOM));
    gs.forEach(g => { g.pipeAmt = Object.entries(g.pipe).reduce((t, [s, v]) => t + Math.round(Math.round(v * 10) / 10 * sysUnit(s)), 0); g.total = g.fx + g.pipeAmt; });
    out.push(...gs);
  });
  return out;
}
