/* 部屋（区画）を探す・試し（新築用 担当表1番、2026-12-23）。画面に触らない。
 *
 * やり方（1階平面図1枚で試して決めた、まだ試しの形）：
 *  1) 壁の線だけを使う：用紙の上で 0.3mm 以上の太さの実線（点線・塗りは使わない）。
 *     PDF にはレイヤーが無いので、線の太さで壁を分ける。細い線（床の目地・寸法・家具の細部）は使わない
 *  2) 線で囲まれた所を抜く（カクジェネの polygonizeFaces を写した polyfaces.js）
 *  3) 部屋名の文字（玄関・寝室・浴室…）が入っている輪の中で、一番大きい輪をその部屋にする。
 *     家具（ベッド・テーブル）の輪が部屋の中にあっても、外側の輪を取る。広さは外側の輪の広さ（家具は引かない）
 *     同じ輪に名前が2つ以上あれば、1つの部屋にまとめて名前を並べる（仕切りが細い線で、分かれていない時がある）
 *  4) 部屋名が4つ以上入る輪は、建物の外まわりなどと見て使わない（決め打ち。図面で確かめていない）
 *  5) 部屋名があるのに輪が見つからない物（壁が切れている所など）は「区画が見つからない部屋名」に出す
 * 正解（本当は何室か）はここでは決めない。むぎ・かつが確かめた正解と比べてもらう。 */
import { polygonizeFaces, shoe, pipPt, centroidOf } from './polyfaces.js';
import { PT_MM } from './pdfvec.js';

/* 部屋の名前らしい文字（カクジェネの ROOMISH_RE に、新築の住まい・宿の言葉を足した） */
export const ROOM_RE = /室|便所|トイレ|WC|ＷＣ|廊下|ホール|ロビー|玄関|エントランス|階段|倉庫|物入|納戸|厨房|食堂|事務|受付|更衣|浴|洗面所|脱衣|機械|スペース|居間|台所|和室|洋室|LDK|ＬＤＫ|キッチン|リビング|ダイニング|テラス|バルコニー|温泉|収納|クローゼット|ポーチ|ルーム$|UB$/;
/* 器具・設備の名前（部屋の名前にしない） */
export const NOT_ROOM_RE = /化粧台|便器|水栓|器$|給水|給湯|排水|離隔|盤$|機$|PS|ＰＳ|^\d/;
export const isRoomName = t => { const s = String(t || '').trim(); return s.length > 0 && s.length <= 12 && ROOM_RE.test(s) && !NOT_ROOM_RE.test(s); };

const widthOf = s => { const m = /_W(\d+)/.exec(String(s[4] || '')); return m ? +m[1] : null; };
/* 壁に使う線：0.3mm 以上の実線。太さの分からない線は使う */
export const isWallLine = s => s[4] !== 'PDF_FILL' && !s[5] && !/_DASH/.test(String(s[4] || '')) && (widthOf(s) == null || widthOf(s) >= 3);

/* v：pdfVectors の結果、N：縮尺。戻り値の形・点は PDF のポイント（y は上向き）、広さは㎡ */
export function findRooms(v, N, { minArea = 0.3, maxNames = 4 } = {}) {
  const t0 = Date.now(), k = PT_MM * N / 1000;
  const segs = (v.segs || []).filter(isWallLine).map(s => [s[0] * k, s[1] * k, s[2] * k, s[3] * k]);
  const F = polygonizeFaces(segs).filter(f => f.area >= minArea).map((f, i) => ({ i, poly: f.poly, outer: Math.abs(shoe(f.poly)) }));
  const T = (v.texts || []).filter(t => isRoomName(t.t)).map(t => {          // 文字の真ん中あたり（文字の置き場所は左下なので、高さの半分・字数の半分ずらす）
    const h = (t.h || 2.5 / PT_MM) * k, a = (t.ang || 0) * Math.PI / 180, w = String(t.t).length * h * 0.5;
    return { t: String(t.t).trim(), x: t.x * k + Math.cos(a) * w - Math.sin(a) * h * 0.4, y: t.y * k + Math.sin(a) * w + Math.cos(a) * h * 0.4 };
  });
  const namesIn = f => T.filter(u => pipPt([u.x, u.y], f.poly));
  const pick = new Map(), missing = [];
  T.forEach(t => {
    const rings = F.filter(f => pipPt([t.x, t.y], f.poly)).filter(f => namesIn(f).length < maxNames).sort((a, b) => b.outer - a.outer);
    if (!rings.length) { missing.push(t.t); return; }
    pick.set(rings[0].i, rings[0]);
  });
  /* 選んだ輪の中にある、もっと小さい選んだ輪は外す（家具の輪に名前が入っていた時の重なり） */
  const chosen = [...pick.values()].sort((a, b) => b.outer - a.outer);
  const rooms = [];
  chosen.forEach(f => {
    if (rooms.some(r => pipPt(centroidOf(f.poly), r.f.poly) && r.f.outer > f.outer)) return;
    const names = [...new Set(namesIn(f).map(u => u.t))];
    rooms.push({ f, names });
  });
  /* 名前の無い区画（部屋に入っていない、2㎡以上の輪）。部屋かどうか分からないので数えるだけ */
  const unnamed = F.filter(f => f.outer >= 2 && !rooms.some(r => r.f === f || pipPt(centroidOf(f.poly), r.f.poly)) && !namesIn(f).length).length;
  return {
    rooms: rooms.map((r, j) => ({ no: j + 1, name: r.names.join('・'), names: r.names, area: Math.round(r.f.outer * 100) / 100, poly: r.f.poly.map(p => [p[0] / k, p[1] / k]), multi: r.names.length > 1 })),
    missing: [...new Set(missing)].filter(n => !rooms.some(r => r.names.includes(n))),
    unnamed, wallLines: segs.length, faces: F.length, ms: Date.now() - t0,
  };
}
