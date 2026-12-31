/* 配管の目安を数える。画面に触らない。
 * 平面図に置いた印（器具・PS・給水元）から、器具ごとに
 *   給水・給湯：一番近い給水元（給水・給湯のバルブなど）から
 *   排水：一番近い PS へ（かつが決めた想定・2026-12-22）
 * の縦と横の距離を足した長さ（m）を出す。図面に配管の線が無いので、通り道（天井裏・床下・立ち上がり）の分は入らない。 */

import { PT_MM } from './pdfvec.js';

/* 器具の種類：画面の名前と、つながる配管（給水・給湯・排水の種類） */
export const KINDS = {
  wc:     { name: '便器',         water: true, hot: false, drain: '汚水' },
  urinal: { name: '小便器',       water: true, hot: false, drain: '汚水' },
  basin:  { name: '洗面器',       water: true, hot: true,  drain: '雑排水' },
  hand:   { name: '手洗器',       water: true, hot: true,  drain: '雑排水' },
  sink:   { name: '流し台',       water: true, hot: true,  drain: '雑排水' },
  bath:   { name: '浴槽・浴室',   water: true, hot: true,  drain: '雑排水' },
  tap:    { name: 'シャワー・水栓', water: true, hot: true,  drain: '雑排水' },
  wm:     { name: '洗濯機',       water: true, hot: false, drain: '雑排水' },
  other:  { name: 'そのほか',     water: true, hot: false, drain: '雑排水' },
};
export const POINTS = { src: '給水元', ps: 'PS' };
/* 図面の絵から置いた器具の印で、まだ人が確かめていない物（点線の丸）。配管・見積もりに入れない */
export const isCandidate = m => !!(m && m.auto && KINDS[m.type]);
export const adopted = marks => (marks || []).filter(m => !isCandidate(m));
/* 種類が分からない候補（手洗器か便器のタンクか、など）。人が種類を選ぶまで「これでよし」にできない */
export const isUnknown = m => !!(m && m.unk);
/* 人が確かめた印にする（図面から置いた印の札を外す） */
export const adopt = m => { delete m.auto; delete m.why; delete m.unk; return m; };
export const SYSTEMS = ['給水', '給湯', '汚水', '雑排水', '温泉排水'];

/* PDF のポイントを実寸の m に（縮尺 1/N） */
export const ptToM = (pt, N) => pt * PT_MM * N / 1000;
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const nearest = (p, list) => { let best = null, bd = Infinity; list.forEach(q => { const d = manhattan(p, q); if (d < bd) { bd = d; best = q; } }); return best ? { to: best, d: bd } : null; };

/* 印の排水の種類。温泉の印が付いた器具は温泉排水 */
export const drainOf = m => (m.onsen ? '温泉排水' : (KINDS[m.type] || KINDS.other).drain);

/* marks: [{id, type, x, y, onsen?}]（x, y は PDF のポイント）, N: 縮尺の分母 → { rows, total } */
export function pipeRuns(marks, N) {
  const src = marks.filter(m => m.type === 'src'), ps = marks.filter(m => m.type === 'ps');
  const rows = [], total = Object.fromEntries(SYSTEMS.map(s => [s, 0]));
  marks.filter(m => KINDS[m.type]).forEach(m => {
    const k = KINDS[m.type], r = { id: m.id, type: m.type, name: k.name, drain: drainOf(m), supply: null, drainLen: null, src: null, ps: null };
    const s = nearest(m, src);
    if (s && k.water) { r.supply = ptToM(s.d, N); r.src = s.to.id; total['給水'] += r.supply; if (k.hot) total['給湯'] += r.supply; }
    const p = nearest(m, ps);
    if (p) { r.drainLen = ptToM(p.d, N); r.ps = p.to.id; total[r.drain] += r.drainLen; }
    rows.push({ ...r, hot: k.hot });
  });
  return { rows, total };
}

/* 縦と横に曲がる道（図に点線で出す）：先に横、次に縦 */
export const elbowPath = (a, b) => [[a.x, a.y], [b.x, a.y], [b.x, b.y]];

/* 図面の文字から、PS と給水元の候補を出す（人が見て消せる）。
 * 「PS」「P.S」「PS-1」→ PS、「給水」→ 給水元。文字の真ん中に置く */
export function autoPoints(texts) {
  const out = [];
  (texts || []).forEach(t => {
    const s = String(t.t || '').normalize('NFKC').trim();
    let type = null;
    if (/^P\.?\s?S(\s*-?\s*\d{1,2})?$/i.test(s)) type = 'ps';
    else if (/^給水(・給湯)?$/.test(s)) type = 'src';
    if (!type) return;
    const a = (t.ang || 0) * Math.PI / 180, w = (t.h || 2) * 0.6 * s.length;
    out.push({ type, x: t.x + Math.cos(a) * w / 2 - Math.sin(a) * (t.h || 2) / 2, y: t.y + Math.sin(a) * w / 2 + Math.cos(a) * (t.h || 2) / 2, auto: true });
  });
  /* 同じ所に重なった物（二重に描いた文字）は1つに */
  return out.filter((p, i) => !out.slice(0, i).some(q => q.type === p.type && Math.hypot(q.x - p.x, q.y - p.y) < 6));
}
