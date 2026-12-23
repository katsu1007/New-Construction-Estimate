/* 単価表（会社ごとに変えられる）と、見積もりの金額の計算。画面に触らない。
 * 会社の変更は { over: { id: {price, name, spec, code, unit} }, added: [品目] } の形で持つ（この端末に保存・CSV で受け渡し）。 */
import { BASE_PRICES, PRICE_CATS } from './prices-data.js';
export { BASE_PRICES, PRICE_CATS };

/* 最初の品目に会社の変更を重ねた一覧 */
export function priceList(local = {}) {
  const over = local.over || {};
  const base = BASE_PRICES.map(b => over[b.id] ? { ...b, ...over[b.id], changed: true } : { ...b });
  return [...base, ...(local.added || []).map(a => ({ ...a, added: true }))];
}

/* 器具の種類ごとの品目（最初の当て方。器具表の行ごとに選び直せる） */
export const KIND_BODY = { wc: 's-b-wc1', urinal: 's-b-ur', basin: 'n-b-basin', hand: 's-b-hw', sink: 'n-b-sink', bath: 'n-b-bath', wm: 's-b-wf' };
export const KIND_LAB = { wc: 's-l-wc-on', urinal: 's-l-ur-on', basin: 's-l-hw-on', hand: 's-l-hw-on', sink: 's-l-sk-on', tap: 's-l-f-on', bath: 's-l-ub-on', wm: 's-l-f-on' };
export const KIND_PART = { wc: 's-pt-wc', urinal: 's-pt-wc', basin: 's-pt-wb', hand: 's-pt-wb', sink: 's-pt-wb', tap: 's-pt-f', bath: 's-pt-ub', wm: 's-pt-f' };
/* 配管の系統ごとの管・保温材・手間（最初の当て方。集計の画面で選び直せる） */
export const SYS_PIPE = {
  給水: { pipe: 's-p-px16', ins: 's-h-16', lab: 's-l-pw' },
  給湯: { pipe: 's-p-px16', ins: 's-h-16', lab: 's-l-ph' },
  汚水: { pipe: 's-p-vp75', ins: '', lab: 's-l-pd' },
  雑排水: { pipe: 's-p-vp50', ins: '', lab: 's-l-pd' },
  温泉排水: { pipe: 's-p-htvp40', ins: '', lab: 's-l-pd' },
};

const normCode = s => String(s || '').toUpperCase().replace(/[\s\-‐ー－#＃]/g, '');
/* 水栓は器具の名前で分ける */
export function tapBody(name) {
  const s = String(name || '');
  if (/サーモ|thermo/i.test(s)) return 's-b-bf';
  if (/シャワー|shower/i.test(s)) return 'n-b-shower';
  if (/キッチン|台所|kitchen|sink|シンク/i.test(s)) return 's-b-kf';
  return 's-b-lf';
}
/* 器具表の行に当てる本体の品目：選んだ物 → 品番が合う物 → 種類の最初の品目 */
export function bodyFor(row, list) {
  if (row.priceId && list.some(p => p.id === row.priceId)) return row.priceId;
  const c = normCode(row.code);
  if (c) { const hit = list.filter(p => p.code && c.includes(normCode(p.code))).sort((a, b) => normCode(b.code).length - normCode(a.code).length)[0]; if (hit) return hit.id; }
  if (row.kind === 'tap') return tapBody(row.item);
  return KIND_BODY[row.kind] || '';
}

/* 見積もりの行。equip：数（total）の入った器具の行、pipe：系統ごとの長さ（m）、pipeSel：系統ごとに選び直した品目 */
export function estimate({ equip = [], pipe = {}, list = BASE_PRICES, pipeSel = {}, extra = [] } = {}) {
  const by = Object.fromEntries(list.map(p => [p.id, p])), lines = [];
  const add = (group, id, qty, note = '', rowId = null) => { const p = by[id]; if (!p || !(qty > 0)) return; lines.push({ group, id, rowId, name: p.name, spec: p.spec || '', code: p.code || '', unit: p.unit, qty, price: p.price || 0, amount: Math.round((p.price || 0) * qty), note, zero: !(p.price > 0) }); };
  /* 器具の本体（行ごと） */
  equip.forEach(r => { const id = bodyFor(r, list); if (id) add('器具', id, r.total, [r.item, r.code].filter(Boolean).join(' '), r.id || null); });
  /* 取付の手間・接続部材（種類ごとにまとめる） */
  const n = {}; equip.forEach(r => { if (r.kind && r.kind !== 'other') n[r.kind] = (n[r.kind] || 0) + (r.total || 0); });
  const labQ = {}, partQ = {};
  Object.entries(n).forEach(([k, q]) => { if (KIND_LAB[k]) labQ[KIND_LAB[k]] = (labQ[KIND_LAB[k]] || 0) + q; if (KIND_PART[k]) partQ[KIND_PART[k]] = (partQ[KIND_PART[k]] || 0) + q; });
  Object.entries(partQ).forEach(([id, q]) => add('接続部材', id, q));
  Object.entries(labQ).forEach(([id, q]) => add('取付の手間', id, q));
  /* 配管（m） */
  Object.entries(pipe).forEach(([s, m]) => {
    const d = { ...(SYS_PIPE[s] || {}), ...(pipeSel[s] || {}) }, len = Math.round((m || 0) * 10) / 10;
    if (!(len > 0)) return;
    ['pipe', 'ins', 'lab'].forEach(k => d[k] && add('配管', d[k], len, s));
  });
  extra.forEach(x => add(x.group || 'そのほか', x.id, x.qty, x.note || ''));
  const total = lines.reduce((t, l) => t + l.amount, 0);
  return { lines, total, tax: Math.round(total * 0.1), zero: lines.filter(l => l.zero).length };
}

/* CSV（単価表の受け渡し）。列：番号・分類・品名・規格・品番・単位・単価・出どころ・調べた日 */
export const PRICE_CSV_HEAD = ['番号', '分類', '品名', '規格', '品番', '単位', '単価（税抜）', '出どころ', '調べた日'];
export function priceCsvRows(list) {
  const catName = Object.fromEntries(PRICE_CATS);
  return [PRICE_CSV_HEAD, ...list.map(p => [p.id, catName[p.cat] || p.cat, p.name, p.spec || '', p.code || '', p.unit, p.price, p.src || '', p.asOf || ''])];
}
/* CSV を読んで会社の変更にする。最初の品目と違う所だけ over に、知らない番号は added に */
export function priceCsvImport(rows, local = {}) {
  const head = rows[0] || [], ix = k => head.indexOf(k);
  if (ix('番号') < 0 || ix('単価（税抜）') < 0) throw new Error('単価表の CSV ではありません');
  const catId = Object.fromEntries(PRICE_CATS.map(([a, b]) => [b, a])), base = Object.fromEntries(BASE_PRICES.map(b => [b.id, b]));
  const over = { ...(local.over || {}) }, added = [...(local.added || [])];
  let n = 0;
  rows.slice(1).forEach(r => {
    const id = String(r[ix('番号')] || '').trim(); if (!id) return;
    const v = { name: r[ix('品名')] || '', spec: r[ix('規格')] || '', code: r[ix('品番')] || '', unit: r[ix('単位')] || '', price: Math.max(0, Math.round(+String(r[ix('単価（税抜）')]).replace(/[,円]/g, '') || 0)) };
    const b = base[id];
    if (b) { const d = {}; ['name', 'spec', 'code', 'unit', 'price'].forEach(k => { if (String(v[k]) !== String(b[k] ?? '')) d[k] = v[k]; }); if (Object.keys(d).length) over[id] = d; else delete over[id]; }
    else { const i = added.findIndex(a => a.id === id), item = { id, cat: catId[r[ix('分類')]] || 'body', ...v, src: r[ix('出どころ')] || '会社で足した品目', asOf: r[ix('調べた日')] || '' }; if (i >= 0) added[i] = item; else added.push(item); }
    n++;
  });
  return { local: { over, added }, n };
}
/* CSV の文字を表にする（" で囲んだ欄・改行も読む） */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}
