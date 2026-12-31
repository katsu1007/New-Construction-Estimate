/* 配管の目安を数える。画面に触らない。
 * 平面図に置いた印（器具・PS・給水元）から、器具ごとに
 *   給水・給湯：一番近い給水元（給水・給湯のバルブなど）から
 *   排水：一番近い PS へ（かつが決めた想定・2026-12-22）。PS の横に「雑排水」「温泉排水」「汚水」などと書いてあれば、
 *         その管が通る PS だけを使う（書いてない PS はどの管でも使う。合う PS が無い時は一番近い PS）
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

/* 器具表の1部屋の数と、1枚の平面図の印の数を種類ごとに比べる（水栓・そのほかは比べない）。
   perRoom：{ 種類: 1部屋の数 }。印は、確かめた物と種類の分かる候補を数える（種類が分からない候補は数えない）。
   times：全部の種類がそろって「器具表の n 部屋分」になる時の n（合わない時は 0）。
   near：合わない時に比べる部屋の数（印の合計 ÷ 表の合計 を丸めた物、1 以上）。
   fix：数が合う時に、よしにしてよい候補（器具表にある種類だけ） */
const NOCMP = ['tap', 'other'];
export function tableMatch(perRoom, marks) {
  const ms = (marks || []).filter(m => KINDS[m.type] && !NOCMP.includes(m.type) && !isUnknown(m));
  const rows = Object.entries(perRoom || {}).filter(([k, q]) => KINDS[k] && !NOCMP.includes(k) && q > 0)
    .map(([k, table]) => { const of = ms.filter(m => m.type === k); return { k, table, have: of.length, cand: of.filter(isCandidate).length }; });
  const extra = {}; ms.forEach(m => { if (!rows.some(r => r.k === m.type)) extra[m.type] = (extra[m.type] || 0) + 1; });
  const unk = (marks || []).filter(m => isCandidate(m) && isUnknown(m)).length;
  if (!rows.length) return { rows, times: 0, near: 0, extra, unk, fix: [] };
  const t = rows[0].have / rows[0].table;
  const times = Number.isInteger(t) && t >= 1 && rows.every(r => r.have === t * r.table) ? t : 0;
  const near = times || Math.max(1, Math.round(rows.reduce((a, r) => a + r.have, 0) / rows.reduce((a, r) => a + r.table, 0)));
  const fix = times ? ms.filter(m => isCandidate(m) && rows.some(r => r.k === m.type)) : [];
  return { rows, times, near, extra, unk, fix };
}

/* PDF のポイントを実寸の m に（縮尺 1/N） */
export const ptToM = (pt, N) => pt * PT_MM * N / 1000;
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const nearest = (p, list) => { let best = null, bd = Infinity; list.forEach(q => { const d = manhattan(p, q); if (d < bd) { bd = d; best = q; } }); return best ? { to: best, d: bd } : null; };

/* 印の排水の種類。温泉の印が付いた器具は温泉排水 */
export const drainOf = m => (m.onsen ? '温泉排水' : (KINDS[m.type] || KINDS.other).drain);

/* PS に通る排水の管（PS の印の sys。無い・空なら「分からない」＝どの管でも使う） */
export const DRAINS = ['汚水', '雑排水', '温泉排水'];
export const psCarries = (q, drain) => !(q.sys && q.sys.length) || q.sys.includes(drain);
/* 排水を流す PS：その管が通る PS（書いてない PS も含む）の中で一番近い物。合う PS が無ければ一番近い PS。
 * by：'label' その管が通ると書いてある PS／'free' 何も書いていない PS（仮のつなぎ先）／'mismatch' 合う PS が無いので一番近い PS。
 * near：一番近い PS が別の管だけの PS で、つなぎ先と違う時の、その PS と長さ（Codex の測定：変わった時は見せる） */
export function drainTo(m, ps) {
  const drain = drainOf(m), ok = ps.filter(q => psCarries(q, drain));
  const p = nearest(m, ok.length ? ok : ps);
  if (!p) return null;
  const by = !ok.length ? 'mismatch' : (p.to.sys && p.to.sys.length ? 'label' : 'free');
  const n = nearest(m, ps);
  return { ...p, match: by !== 'mismatch', by, near: n && n.to !== p.to ? n : null };
}

/* marks: [{id, type, x, y, onsen?}]（x, y は PDF のポイント）, N: 縮尺の分母 → { rows, total } */
export function pipeRuns(marks, N) {
  const src = marks.filter(m => m.type === 'src'), ps = marks.filter(m => m.type === 'ps');
  const rows = [], total = Object.fromEntries(SYSTEMS.map(s => [s, 0]));
  marks.filter(m => KINDS[m.type]).forEach(m => {
    const k = KINDS[m.type], r = { id: m.id, type: m.type, name: k.name, drain: drainOf(m), supply: null, drainLen: null, src: null, ps: null };
    const s = nearest(m, src);
    if (s && k.water) { r.supply = ptToM(s.d, N); r.src = s.to.id; total['給水'] += r.supply; if (k.hot) total['給湯'] += r.supply; }
    const p = drainTo(m, ps);
    if (p) { r.drainLen = ptToM(p.d, N); r.ps = p.to.id; r.psMatch = p.match; r.psBy = p.by; if (p.near) { r.nearPs = p.near.to.id; r.nearLen = ptToM(p.near.d, N); } total[r.drain] += r.drainLen; }
    rows.push({ ...r, hot: k.hot });
  });
  return { rows, total };
}

/* 縮尺が変わった時などに、図面の文字から読み直す。人が選んだ PS（sysBy: 'hand'。全部外した物も）はそのまま */
export function rereadSystems(marks, texts, N) {
  /* 文字をどの PS に付けるかは全部の PS で決めて、書き戻す時だけ人が選んだ PS を飛ばす（人が選んだ PS の文字が隣の PS に移らない。Codex の測定） */
  const ps = (marks || []).filter(m => m.type === 'ps'), sy = psSystems(texts, ps, N);
  ps.forEach((q, i) => { if (q.sysBy === 'hand') return; if (sy[i].length) { q.sys = sy[i]; q.sysBy = 'text'; } else { delete q.sys; delete q.sysBy; } });
}

/* 縦と横に曲がる道（図に点線で出す）：先に横、次に縦 */
export const elbowPath = (a, b) => [[a.x, a.y], [b.x, a.y], [b.x, b.y]];

/* PS の横の書き込みの言葉 → 排水の管。縦書きで「雑排」「水」に分かれている物、間に空白がある物も拾う。
 * 撤去・既存・桝・マス・槽・排気・換気・通気・なし・無・不要・ませんの書き込みは、PS に通る管と見ない（Codex の測定） */
export function sysOfText(t) {
  const s = String(t || '').normalize('NFKC').replace(/\s+/g, '');
  if (/撤去|既存|既設|桝|枡|水ます|マス|槽|排気|換気|通気|なし|無|不要|ません/.test(s)) return [];   // 「ます」は「汚水ます」の時だけ（「通します」は使う）
  const out = [];
  if (/汚水|汚排|汚[・･,、/]?雑/.test(s)) out.push('汚水');
  if (/雑排/.test(s)) out.push('雑排水');
  if (/温泉排/.test(s)) out.push('温泉排水');
  return out;
}
/* PS の印ごとに、1.5m 以内の書き込みから通る管を読む（文字は一番近い PS に付ける）。縮尺が分からない時は読まない */
export function psSystems(texts, ps, N) {
  const res = ps.map(() => []);
  if (!N || !ps.length) return res;
  const R = 1500 / (PT_MM * N);
  (texts || []).forEach(t => {
    const sys = sysOfText(t.t); if (!sys.length) return;
    let bi = -1, bd = R;
    ps.forEach((q, i) => { const d = Math.hypot(q.x - t.x, q.y - t.y); if (d <= bd) { bd = d; bi = i; } });
    if (bi >= 0) res[bi].push(...sys);
  });
  return res.map(a => DRAINS.filter(v => a.includes(v)));
}

/* 図面の文字から、PS と給水元の候補を出す（人が見て消せる）。
 * 「PS」「P.S」「PS-1」→ PS、「給水」→ 給水元。文字の真ん中に置く。
 * N（縮尺）があれば、PS から 1.5m 以内の「雑排水」「温泉排水」「汚水」の文字を、一番近い PS に通る管として sys に入れる（sysBy: 'text'）。
 * 縮尺が仮（決められなかった）の時は N を渡さない */
export function autoPoints(texts, N) {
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
  const pts = out.filter((p, i) => !out.slice(0, i).some(q => q.type === p.type && Math.hypot(q.x - p.x, q.y - p.y) < 6));
  const ps = pts.filter(p => p.type === 'ps'), sy = psSystems(texts, ps, N);
  ps.forEach((q, i) => { if (sy[i].length) { q.sys = sy[i]; q.sysBy = 'text'; } });
  return pts;
}
