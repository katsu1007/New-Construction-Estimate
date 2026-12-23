/* 衛生器具表（器具の写真・品番・数のカードが並んだ PDF）を読む。画面に触らない。
 * 1枚のカードは「題（器具名）と QTY：数」の帯の下に写真があり、その下に
 * LOCATION（場所）・ITEM（器具）・MANUFACTURE（メーカー）・ITEM #（品番）・FINISH（色・仕上げ）・NOTE（備考）の欄が並ぶ。
 * PDF の文字の位置（ポイント・y は上向き）だけで、欄の名前の右にある文字を値として拾う。
 * 同じ文字が二重に描いてある PDF があるので、同じカードは1つにまとめる。 */

const LABELS = { 'LOCATION:': 'loc', 'ITEM:': 'item', 'MANUFACTURE:': 'maker', 'ITEM #:': 'code', 'FINISH:': 'finish', 'NOTE:': 'note' };
const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const isLabel = t => Object.prototype.hasOwnProperty.call(LABELS, norm(t.t).replace(/\s*:$/, ':'));
const labelKey = t => LABELS[norm(t.t).replace(/\s*:$/, ':')];

/* 「便器 / Toilet bowl」→「便器」。日本語が無ければそのまま */
export const jaPart = s => { const p = norm(s).split(/\s+\/\s*|\s*\/\s+/); const ja = p.find(x => /[\u3040-\u30ff\u4e00-\u9fff]/.test(x)); return ja || norm(s); };

/* texts: [{t, x, y, h}]（pdfVectors の文字）→ [{loc, item, maker, code, finish, note, qty}] */
export function parseEquipList(texts) {
  const T = (texts || []).filter(t => t && norm(t.t));
  const labs = T.filter(isLabel), locs = labs.filter(t => labelKey(t) === 'loc');
  const qtys = T.filter(t => /^QTY/i.test(norm(t.t)));
  const out = [], seen = new Set();
  locs.forEach(L => {
    const card = {};
    labs.forEach(lb => {
      if (Math.abs(lb.x - L.x) > 15 || L.y - lb.y < -1 || L.y - lb.y > 110) return;      // 同じ列で、LOCATION から下に 110pt まで
      const tol = Math.max(4, (lb.h || 8) * 0.5);
      const v = T.filter(u => u !== lb && !isLabel(u) && Math.abs(u.y - lb.y) < tol && u.x - lb.x > 20 && u.x - lb.x < 230).sort((a, b) => a.x - b.x);
      const val = [...new Set(v.map(u => norm(u.t)))].join(' ');
      card[labelKey(lb)] = val;
    });
    /* 数：このカードの上の帯の右にある「QTY : 2」（数が別の文字のこともある） */
    const q = qtys.filter(u => u.y - L.y > 150 && u.y - L.y < 330 && u.x - L.x > 150 && u.x - L.x < 320).sort((a, b) => (a.y - L.y) - (b.y - L.y))[0];
    let qty = null;
    if (q) {
      const m = /(\d+)/.exec(norm(q.t));
      if (m) qty = +m[1];
      else { const n = T.find(u => Math.abs(u.y - q.y) < 4 && u.x - q.x > 0 && u.x - q.x < 60 && /^\d+$/.test(norm(u.t))); if (n) qty = +norm(n.t); }
    }
    card.qty = qty;
    if (!card.item) return;
    const key = [card.loc, card.item, card.code].map(norm).join('|');
    if (seen.has(key)) return; seen.add(key);
    out.push({ x: L.x, y: L.y, ...card });
  });
  out.sort((a, b) => b.y - a.y || a.x - b.x);
  return out.map(({ x, y, ...c }) => c);
}

/* 水道の工事に入る器具か（配管がつながる物）。取り付けるだけの物（タオル掛け・紙巻器など）は false */
const WATER = /便器|大便器|小便器|洗面器|洗面ボウル|手洗|水栓|混合栓|シャワー|吐水口|シンク|流し|浴槽|バス(タブ)?$|ユニットバス|給湯|温水器|洗浄|toilet|basin|faucet|tap|shower|spout|sink|tub/i;
const NOT_WATER = /タオル|手摺|手すり|ホルダー|ストッカー|フック|ハンドル|鏡|ミラー|リモコン|バー$|towel|hand ?bar|holder|stocker|hook|handle|mirror|remote|wall bars/i;
export function isWaterItem(c) {
  const s = String(c.item || '');
  if (NOT_WATER.test(s)) return false;
  return WATER.test(s);
}

/* 器具の種類（平面図の印と合わせる）。分からなければ 'other' */
/* 温泉に使う器具か（最初の印）。Vola の水栓は温泉に使える想定（かつ・2026-12-23。あとで器具表の画面で変えられる）。
 * ほかは、場所・器具・メモに「温泉」「ONSEN」と書いてある物だけ。決めつけないので、それ以外は外しておく */
export function onsenDefault(c) {
  const all = [c.loc, c.item, c.maker, c.code, c.note].map(x => String(x || '')).join(' ');
  return /\bvola\b/i.test(all) || /温泉|onsen/i.test(all);
}
export const isOnsen = r => (r.onsen == null ? onsenDefault(r) : !!r.onsen);

export function kindOf(name) {
  const s = norm(name);
  if (/小便器|urinal/i.test(s)) return 'urinal';
  if (/便器|toilet/i.test(s)) return 'wc';
  if (/手洗/.test(s)) return 'hand';
  if (/洗面|basin/i.test(s)) return 'basin';
  if (/シンク|流し|sink/i.test(s)) return 'sink';
  if (/浴槽|バスタブ|ユニットバス|tub/i.test(s)) return 'bath';
  if (/シャワー|吐水口|水栓|混合栓|shower|spout|faucet|tap/i.test(s)) return 'tap';
  return 'other';
}
