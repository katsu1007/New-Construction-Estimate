/* 平面図の器具の絵から、器具の印（赤丸）の候補を置く（試し・2026-12-31）。画面に触らない。
 * PS・給水元と同じく「図面から置いた印」（auto: true）にして、人が消したり種類を直したりする。
 *
 * 手がかり（ホテルの平面図2枚を見て決めた。まだ試しの形）：
 *  1) 排水口の丸：小さい丸（実寸で半径 8〜45mm）。同じ所の二重丸・近く（15cm 以内）の丸は1つにまとめる
 *  2) 便器の形：トイレの部屋の中の、小さい円弧（実寸で半径 8〜300mm・半周まで）のかたまり（8本以上）
 *  3) どの器具かは、丸がある部屋の名前で決める（洗面→洗面器、トイレ→便器・丸は手洗器、浴室→浴槽、
 *     キッチン・バー→流し台、洗濯→洗濯機）。部屋の名前で決まらない時は、近く（1.5m 以内）の文字
 *  4) 浴室・温泉の部屋は、1つ目を浴槽、離れた2つ目からはシャワー・水栓にする（決めつけ。人が直す）
 *  5) 浴室なのに丸が無い時は、部屋の真ん中に浴槽を1つ置く
 * 決めつけない所：部屋の名前も近くの文字も無い丸は置かない（家具・照明・椅子の丸があるので）。
 * 正解（本当は何個か）はここでは決めない。むぎ・かつが確かめた物と比べてもらう。 */
import { PT_MM } from './pdfvec.js';
import { pipPt, centroidOf } from './polyfaces.js';

/* 文字から器具の種類。上から順に見る（「洗面化粧台」は洗面、「化粧室」はトイレ） */
const KIND_WORDS = [
  ['basin', /洗面|化粧台|vanity/i],
  ['wc', /便所|トイレ|ＷＣ|\bWC\b|化粧室|toilet|lavatory|restroom/i],
  ['bath', /浴室|浴槽|風呂|ユニットバス|ＵＢ|\bUB\b|\bbath|温泉|onsen|露天/i],
  ['tap', /シャワー|shower/i],
  ['sink', /キッチン|台所|厨房|流し|給湯室|パントリー|kitchen|pantry|\bbar\b/i],
  ['wm', /洗濯|ランドリー|laundry/i],
];
export const kindOfText = s => { const t = String(s || '').normalize('NFKC'); const hit = KIND_WORDS.find(([, re]) => re.test(t)); return hit ? hit[0] : null; };
const ONSEN_RE = /温泉|onsen/i;

/* 円弧を、同じ中心・同じ半径ごとにまとめる（1つの丸が4本の弧で描いてある・塗りとふちで2回描いてある）。戻り値：{x, y, r, sw}（ポイント） */
export function arcGroups(arcs) {
  const G = [], cell = new Map(), key = (x, y) => Math.round(x) * 100003 + Math.round(y);
  (arcs || []).forEach(a => {
    if (a.dash || !(a.r > 0)) return;
    const tol = Math.max(0.3, a.r * 0.05);
    let g = null;
    for (let dx = -1; dx <= 1 && !g; dx++) for (let dy = -1; dy <= 1 && !g; dy++) {
      g = (cell.get(key(a.x + dx, a.y + dy)) || []).find(o => Math.abs(o.x - a.x) < 0.5 && Math.abs(o.y - a.y) < 0.5 && Math.abs(o.r - a.r) < tol) || null;
    }
    if (!g) { g = { x: a.x, y: a.y, r: a.r, sw: 0, arcs: [] }; G.push(g); const k = key(a.x, a.y); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(g); }
    g.sw += Math.abs(a.sw); g.arcs.push(a);
  });
  return G;
}

/* 近い点をまとめる（つながり。d 以内なら同じかたまり） */
function clusters(pts, d) {
  const out = [], seen = new Array(pts.length).fill(false);
  for (let i = 0; i < pts.length; i++) {
    if (seen[i]) continue;
    const c = [pts[i]]; seen[i] = true;
    for (let q = 0; q < c.length; q++) for (let j = 0; j < pts.length; j++) {
      if (!seen[j] && Math.hypot(pts[j].x - c[q].x, pts[j].y - c[q].y) <= d) { seen[j] = true; c.push(pts[j]); }
    }
    out.push(c);
  }
  return out;
}
const mid = c => ({ x: c.reduce((a, p) => a + p.x, 0) / c.length, y: c.reduce((a, p) => a + p.y, 0) / c.length });
const median = a => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };

/* 点がどの部屋か（rooms は findRooms の rooms：{name, poly}、点はポイント）。中に無ければ、ふちから near（ポイント）以内の一番近い部屋。無ければ null。
 * 洗面台のカウンターのように、部屋の壁の線の向こう（壁に付けた台の上）に描いてある器具がある */
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-12, t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / L2)); return Math.hypot(p.x - a[0] - t * dx, p.y - a[1] - t * dy); };
export function roomAt(p, rooms, near = 0) {
  const R = (rooms || []).filter(r => r.poly && r.poly.length > 2);
  const inside = R.find(r => pipPt([p.x, p.y], r.poly)); if (inside || !(near > 0)) return inside || null;
  let best = null, bd = near;
  R.forEach(r => r.poly.forEach((a, i) => { const d = segDist(p, a, r.poly[(i + 1) % r.poly.length]); if (d < bd) { bd = d; best = r; } }));
  return best;
}

/* v：pdfVectors の結果、rooms：findRooms の rooms（無くてもよい）、N：縮尺 → [{type, x, y, auto, why, rm, onsen?}] */
export function autoFixtures(v, rooms, N) {
  const k = PT_MM * N, pt = mm => mm / k;                       // ポイント → mm は ×k
  const R = rooms || [], texts = (v.texts || []).map(t => ({ ...t, kind: kindOfText(t.t) })).filter(t => t.kind);
  const roomKind = r => (r ? kindOfText(r.name) : null);
  const nearText = (p, room) => {                               // 同じ部屋（または部屋の外）の、1.5m 以内の一番近い文字
    let best = null, bd = pt(1500);
    texts.forEach(t => { const d = Math.hypot(t.x - p.x, t.y - p.y); if (d < bd && roomAt(t, R) === room) { bd = d; best = t; } });
    return best;
  };
  const out = [];
  /* 1) 排水口の丸 */
  const G = arcGroups(v.arcs);
  /* 同じ中心（実寸 20mm 以内）の、半径 8〜45mm の弧を合わせて1周以上あれば排水口と見る（何重もの弧で描いた排水口がある） */
  const small = G.filter(g => g.r * k >= 8 && g.r * k <= 45);
  let circ = clusters(small, pt(20)).filter(c => c.reduce((a, g) => a + g.sw, 0) >= 2 * Math.PI * 0.9).map(c => ({ ...mid(c), r: Math.max(...c.map(g => g.r)) }));
  /* 同じ大きさの丸が図面に 12 個以上あるのは、寸法線の端の点・断熱材などの模様と見て使わない */
  circ = circ.filter(a => circ.filter(b => Math.abs(b.r - a.r) <= a.r * 0.04).length < 12);
  clusters(circ, pt(150)).forEach(c => {
    /* 部屋の中なら部屋の名前。部屋の外なら近くの文字、無ければ 50cm 以内の部屋（壁に付けた台の上の器具） */
    const p = mid(c), inRoom = roomAt(p, R);
    let room = inRoom, kind = roomKind(room), why = room ? `部屋「${room.name}」の中の丸` : '';
    if (!kind) { const t = nearText(p, inRoom); if (t) { kind = t.kind; why = `近くの文字「${t.t}」と丸`; } }
    if (!kind && !inRoom) { room = roomAt(p, R, pt(500)); kind = roomKind(room); if (kind) why = `部屋「${room.name}」のすぐ外の丸`; }
    if (!kind) return;
    if (kind === 'wc') kind = 'hand';                             // トイレの中の丸は手洗器
    const onsen = ONSEN_RE.test(String(room ? room.name : '')) || !!room && texts.some(t => ONSEN_RE.test(t.t) && roomAt(t, R, pt(500)) === room);
    out.push({ type: kind, x: p.x, y: p.y, room, why, onsen, n: c.length });
  });
  /* 2) 便器：トイレの部屋の中の小さい円弧のかたまり */
  R.filter(r => roomKind(r) === 'wc').forEach(room => {
    const mids = [];
    G.forEach(g => {
      if (g.sw >= 2 * Math.PI * 0.9) return;                    // 丸は排水口の方で見る
      const rm = g.r * k; if (rm < 8 || rm > 300) return;
      g.arcs.forEach(a => { if (Math.abs(a.sw) > Math.PI * 1.1) return; const am = a.a0 + a.sw / 2, p = { x: a.x + a.r * Math.cos(am), y: a.y + a.r * Math.sin(am) }; if (pipPt([p.x, p.y], room.poly)) mids.push(p); });
    });
    const cs = clusters(mids, pt(400)).filter(c => c.length >= 8);
    const top = Math.max(0, ...cs.map(c => c.length));
    cs.filter(c => c.length >= top * 0.3).forEach(c => out.push({ type: 'wc', x: median(c.map(p => p.x)), y: median(c.map(p => p.y)), room, why: `部屋「${room.name}」の中の便器の形（円弧 ${c.length} 本）`, onsen: false, n: c.length }));
  });
  /* 3) 便器の 40cm 以内の丸は便器の一部と見て外す。同じ部屋の同じ種類で 60cm 以内は1つに。浴室は1つ目を浴槽、離れた物はシャワー・水栓 */
  const keep = [];
  out.filter(m => !(m.type === 'hand' && out.some(w => w.type === 'wc' && w.room === m.room && Math.hypot(w.x - m.x, w.y - m.y) < pt(400)))).forEach(m => { if (!keep.some(o => o.room === m.room && o.type === m.type && Math.hypot(o.x - m.x, o.y - m.y) < pt(600))) keep.push(m); });
  const bathSeen = new Set();
  keep.filter(m => m.type === 'bath').sort((a, b) => b.n - a.n).forEach(m => {
    const key = m.room || m;
    if (bathSeen.has(key)) { m.type = 'tap'; m.why += '（浴室の2つ目なのでシャワー・水栓にしました）'; } else bathSeen.add(key);
  });
  /* 4) 浴室なのに何も無い時は、部屋の真ん中に浴槽 */
  R.filter(r => roomKind(r) === 'bath' && !keep.some(m => m.room === r)).forEach(r => {
    const [x, y] = centroidOf(r.poly);
    keep.push({ type: 'bath', x, y, room: r, why: `部屋「${r.name}」の名前（絵が見つからないので部屋の真ん中）`, onsen: ONSEN_RE.test(r.name) });
  });
  return keep.map(({ type, x, y, why, onsen, room }) => ({ type, x, y, auto: true, why, rm: room ? room.name : '', ...(onsen ? { onsen: true } : {}) }));   // rm：図面から決めた部屋（無ければ ''）
}

/* 前に図面から置いた器具の印を、新しい候補に入れ替える。人が置いた印・直した印（auto が無い物）は残し、その近く（30cm）には置かない */
export function mergeAuto(marks, found, N, uid) {
  const k = PT_MM * N, keep = (marks || []).filter(m => !(m.auto && m.type in KIND_NAMES)), mine = keep.filter(m => m.type in KIND_NAMES);
  const add = found.filter(c => !mine.some(m => Math.hypot(m.x - c.x, m.y - c.y) * k < 300)).map(c => ({ id: uid(), ...c }));
  return { marks: [...keep, ...add], added: add.length, removed: (marks || []).length - keep.length };
}
const KIND_NAMES = { wc: 1, urinal: 1, basin: 1, hand: 1, sink: 1, bath: 1, tap: 1, wm: 1, other: 1 };
