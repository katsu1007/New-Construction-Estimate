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
 *  5) 2回目（むぎの測定の後に足した）：名前が2つ以上の部屋の中と、輪が見つからない部屋名のまわりだけ、0.2mm の細い線も使って探し直す。
 *     合体した部屋は、名前ごとに別の輪が取れて、足して元の広さの85%以上ある時だけ分ける（リビング・ダイニングのように1つの部屋は分けない）
 *  6) 3回目（2026-12-24、かつ「分けていいよ」）：仕上表で別の行になる洗面化粧台が部屋の中にあれば、洗面化粧台も名前として分ける。
 *     細い線だけで分かれない時は、仕切りが壁に届いていない所（1.3m 以内）を伸ばして閉じる（器具の名前の区画の時だけ）。PS・EPS・DS の輪は部屋に入れない（かつ「PS は拾わない」）
 *  7) それでも輪が見つからない部屋名は「区画が見つからない部屋名」に出す
 * 正解（本当は何室か）はここでは決めない。むぎ・かつが確かめた正解と比べてもらう。 */
import { polygonizeFaces, shoe, pipPt, centroidOf } from './polyfaces.js';
import { PT_MM } from './pdfvec.js';

/* 部屋の名前らしい文字（カクジェネの ROOMISH_RE に、新築の住まい・宿の言葉を足した） */
export const ROOM_RE = /室|便所|トイレ|WC|ＷＣ|廊下|ホール|ロビー|玄関|エントランス|階段|倉庫|物入|納戸|厨房|食堂|事務|受付|更衣|浴|洗面所|脱衣|機械|スペース|居間|台所|和室|洋室|LDK|ＬＤＫ|キッチン|リビング|ダイニング|テラス|バルコニー|温泉|収納|クローゼット|ポーチ|ルーム$|UB$/;
/* 器具・設備の名前（部屋の名前にしない） */
export const NOT_ROOM_RE = /化粧台|便器|水栓|器$|給水|給湯|排水|排$|離隔|盤$|機$|PS|ＰＳ|^\d/;
/* 部屋の中を分ける時だけ、部屋の名前として使う文字（仕上表で1つの行になっている所。器具の名前と同じ字なので、1回目では使わない） */
export const AREA_RE = /^(洗面化粧台|洗面|パウダー(コーナー|ルーム)?)$/;
/* 部屋に入れない所（PS・EPS・DS。拾わない：かつ 2026-12-24） */
export const SHAFT_RE = /^(PS|ＰＳ|EPS|ＥＰＳ|DS|ＤＳ|MB|ＭＢ)\d*$/;
/* トイレ・化粧室と並んだ WC は同じ部屋の別の書き方（名前2つの注意を出さない） */
const SAME_WC = /^(WC|ＷＣ)$/, TOILET_RE = /^(WC|ＷＣ)$|トイレ|便所|化粧室/;
export const isRoomName = t => { const s = String(t || '').trim(); return s.length > 0 && s.length <= 12 && ROOM_RE.test(s) && !NOT_ROOM_RE.test(s); };

const widthOf = s => { const m = /_W(\d+)/.exec(String(s[4] || '')); return m ? +m[1] : null; };
/* 壁に使う線：0.3mm 以上の実線。太さの分からない線は使う */
/* 細い線：0.2mm 以上の実線（2回目の探し直しだけで使う） */
export const isThinLine = s => s[4] !== 'PDF_FILL' && !s[5] && !/_DASH/.test(String(s[4] || '')) && (widthOf(s) == null || widthOf(s) >= 2);
export const isWallLine = s => s[4] !== 'PDF_FILL' && !s[5] && !/_DASH/.test(String(s[4] || '')) && (widthOf(s) == null || widthOf(s) >= 3);

/* 線の端で、ほかの線につながっていない端から、線の向きにまっすぐ伸ばして maxGap（m）以内で別の線に当たれば、そこまでの線を足す。
 * 図面全体には使わない（敷物・家具の線まで閉じて部屋が割れるため）。合体した部屋の中で、仕切りが壁に届いていない所を閉じるだけに使う。
 * 短い線（minLen 未満。ドアの弧のかけらなど）は向きが当てにならないので伸ばさない。2本線・細長い箱で描いた仕切りの端も、離れた端として扱う。足した線にもう一度当てるため rounds 回くり返す */
export function closeGaps(segs, { maxGap = 1.3, eps = 0.02, minLen = 0.3, rounds = 2, capLen = 0.05 } = {}) {
  const added = [];
  const distSeg = (px, py, s) => { const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy || 1e-12; const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / L2)); return Math.hypot(px - s[0] - dx * t, py - s[1] - dy * t); };
  for (let round = 0; round < rounds; round++) {
    const all = segs.concat(added), fresh = [];
    all.forEach((s, i) => {
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (L < minLen) return;
      [[s[0], s[1], s[2], s[3]], [s[2], s[3], s[0], s[1]]].forEach(([px, py, qx, qy]) => {
        const dx = (px - qx) / L, dy = (py - qy) / L;
        /* つながっている端：近くに向きの違う線があるか、同じ向きでこの先へ続く線がある。2本線の壁・仕切りのもう1本（平行で同じ所で終わる線）はつながりと見ない */
        if (all.some((o, j) => {
          if (j === i || distSeg(px, py, o) > eps) return false;
          const ox = o[2] - o[0], oy = o[3] - o[1], oL = Math.hypot(ox, oy) || 1e-9;
          if (oL < capLen) return false;                                                  // 細長い箱で描いた仕切りの小口（短い線）はつながりと見ない
          if (Math.abs(dx * oy - dy * ox) / oL > 0.34) return true;
          return Math.max((o[0] - px) * dx + (o[1] - py) * dy, (o[2] - px) * dx + (o[3] - py) * dy) > eps;
        })) return;
        let best = null;
        all.forEach((o, j) => {
          if (j === i) return; const sx = o[2] - o[0], sy = o[3] - o[1], den = dx * sy - dy * sx; if (Math.abs(den) < 1e-9) return;
          const rx = o[0] - px, ry = o[1] - py, t = (rx * sy - ry * sx) / den, u = (rx * dy - ry * dx) / den;
          if (t > eps && t <= maxGap && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best)) best = t;
        });
        if (best) fresh.push([px, py, px + dx * best, py + dy * best]);
      });
    });
    if (!fresh.length) break;
    added.push(...fresh);
  }
  return added;
}

/* v：pdfVectors の結果、N：縮尺。戻り値の形・点は PDF のポイント（y は上向き）、広さは㎡ */
export function findRooms(v, N, { minArea = 0.3, maxNames = 4, near = 5, minRoom = 1, maxRoom = 40, cover = 0.85 } = {}) {
  const t0 = Date.now(), k = PT_MM * N / 1000;
  const segs = (v.segs || []).filter(isWallLine).map(s => [s[0] * k, s[1] * k, s[2] * k, s[3] * k]);
  const F = polygonizeFaces(segs).filter(f => f.area >= minArea).map((f, i) => ({ i, poly: f.poly, outer: Math.abs(shoe(f.poly)) }));
  const at = t => {          // 文字の真ん中あたり（文字の置き場所は左下なので、高さの半分・字数の半分ずらす）
    const h = (t.h || 2.5 / PT_MM) * k, a = (t.ang || 0) * Math.PI / 180, w = String(t.t).length * h * 0.5;
    return { t: String(t.t).trim(), x: t.x * k + Math.cos(a) * w - Math.sin(a) * h * 0.4, y: t.y * k + Math.sin(a) * w + Math.cos(a) * h * 0.4 };
  };
  const T = (v.texts || []).filter(t => isRoomName(t.t)).map(at);
  const namesIn = f => T.filter(u => pipPt([u.x, u.y], f.poly));
  const pick = new Map(), missing = [];
  T.forEach(t => {
    const rings = F.filter(f => pipPt([t.x, t.y], f.poly)).filter(f => namesIn(f).length < maxNames).sort((a, b) => b.outer - a.outer);
    if (!rings.length) { missing.push(t.t); return; }
    pick.set(rings[0].i, rings[0]);
  });
  /* 選んだ輪の中にある、もっと小さい選んだ輪は外す（家具の輪に名前が入っていた時の重なり） */
  const chosen = [...pick.values()].sort((a, b) => b.outer - a.outer);
  let rooms = [];
  chosen.forEach(f => {
    if (rooms.some(r => pipPt(centroidOf(f.poly), r.f.poly) && r.f.outer > f.outer)) return;
    const names = [...new Set(namesIn(f).map(u => u.t))];
    rooms.push({ f, names });
  });
  /* 2回目：細い線（0.2mm 以上の実線）も使って、その周りだけ探し直す（2026-12-23、むぎの測定で分かった漏れ・合体の直し）。
   * 仕切り・玄関の框・小さい部屋の壁が細い線で描いてある図面があるため。全体に細い線を使うと床の目地・家具で細かく割れるので、
   * 合体した部屋の中と、取れなかった部屋名のまわり（near m 四方）だけにする */
  const thinSegs = (v.segs || []).filter(isThinLine).map(s => [s[0] * k, s[1] * k, s[2] * k, s[3] * k]);
  const local = (x0, y0, x1, y1, gap = 0) => {
    const ss = thinSegs.filter(s => Math.max(s[0], s[2]) > x0 && Math.min(s[0], s[2]) < x1 && Math.max(s[1], s[3]) > y0 && Math.min(s[1], s[3]) < y1);
    return polygonizeFaces(gap ? ss.concat(closeGaps(ss, { maxGap: gap })) : ss).map(f => ({ poly: f.poly, outer: Math.abs(shoe(f.poly)), thin: true }));
  };
  /* 合体した部屋：名前ごとに、ほかの名前を含まない輪が見つかり、足して元の広さの cover 以上なら分ける。
   * 名前には、仕上表で1つの行になる器具の名前（洗面化粧台）も使う。PS の輪は部屋に入れない（広さの割合には足す）。
   * まず細い線だけで試し、だめなら、仕切りが壁に届いていない所を伸ばして閉じてもう一度試す（2026-12-24、洗面化粧台とトイレ） */
  const AR = (v.texts || []).filter(t => AREA_RE.test(String(t.t).trim())).map(at), SH = (v.texts || []).filter(t => SHAFT_RE.test(String(t.t).trim())).map(at);
  const splitRoom = r => {
    const inR = namesIn(r.f).concat(AR.filter(u => pipPt([u.x, u.y], r.f.poly)));
    const grp = n => (TOILET_RE.test(n) ? 'トイレ' : n), names = [...new Set(inR.map(u => grp(u.t)))];          // トイレと WC は同じ部屋の書き方
    if (names.length < 2) return [r];
    const xs = r.f.poly.map(p => p[0]), ys = r.f.poly.map(p => p[1]), box = [Math.min(...xs) - 0.2, Math.min(...ys) - 0.2, Math.max(...xs) + 0.2, Math.max(...ys) + 0.2];
    const sh = SH.filter(u => pipPt([u.x, u.y], r.f.poly));
    for (const gap of inR.some(u => AREA_RE.test(u.t)) ? [0, 1.3] : [0]) {          // 伸ばして閉じるのは、器具の名前の区画（洗面化粧台）を分ける時だけ
      const G = local(...box, gap).filter(f => pipPt(centroidOf(f.poly), r.f.poly));
      const parts = []; let ok = true;
      for (const n of names) {
        const us = inR.filter(u => grp(u.t) === n);
        const g = G.filter(f => f.outer >= minRoom && us.some(u => pipPt([u.x, u.y], f.poly)) && !inR.some(w => grp(w.t) !== n && pipPt([w.x, w.y], f.poly)) && !sh.some(u => pipPt([u.x, u.y], f.poly))).sort((a, b) => b.outer - a.outer)[0];
        if (!g || parts.some(p => p.f === g)) { ok = false; break; }
        parts.push({ f: g, closed: gap > 0, names: [...new Set(us.map(u => u.t))], split: r.names.concat(inR.filter(u => AREA_RE.test(u.t)).map(u => u.t)).filter((x, i, a) => a.indexOf(x) === i).join('・') });
      }
      if (!ok) continue;
      const shaft = G.filter(f => sh.some(u => pipPt([u.x, u.y], f.poly)) && !parts.some(p => p.f === f)).reduce((t, f) => t + f.outer, 0);
      if (parts.reduce((t, p) => t + p.f.outer, 0) + Math.min(shaft, r.f.outer * 0.2) >= r.f.outer * cover) return parts;
    }
    return [r];
  };
  rooms = rooms.flatMap(splitRoom);
  /* 取れなかった部屋名：まわりの輪で、部屋の広さ（minRoom〜maxRoom）の物。取れた部屋の中にある文字を含む輪・取れた部屋と重なる輪は使わない。
   * 同じ名前が2か所にある図面（WC が2つ）もあるので、名前ではなく文字1つずつで見る */
  const inRoom = u => rooms.some(r => pipPt([u.x, u.y], r.f.poly));
  T.forEach(t => {
    if (inRoom(t)) return;
    const G = local(t.x - near, t.y - near, t.x + near, t.y + near).filter(f => f.outer >= minRoom && f.outer <= maxRoom && pipPt([t.x, t.y], f.poly)
      && !T.some(u => inRoom(u) && pipPt([u.x, u.y], f.poly)) && !rooms.some(r => pipPt(centroidOf(f.poly), r.f.poly) || pipPt(centroidOf(r.f.poly), f.poly)))
      .sort((a, b) => b.outer - a.outer)[0];
    if (!G) return;
    rooms.push(...splitRoom({ f: G, names: [...new Set(T.filter(u => pipPt([u.x, u.y], G.poly)).map(u => u.t))] }));
  });
  /* 名前の無い区画（部屋に入っていない、2㎡以上の輪）。部屋かどうか分からないので数えるだけ */
  const unnamed = F.filter(f => f.outer >= 2 && !rooms.some(r => r.f === f || pipPt(centroidOf(f.poly), r.f.poly)) && !namesIn(f).length).length;
  /* 部屋の中に残った洗面化粧台・PS の文字（分けられなかった合体。むぎの提案・かつ「ええで」2026-12-24）。注意を出すだけで、広さは変えない */
  const mixedIn = r => [...new Set(AR.concat(SH).filter(u => !r.names.includes(u.t) && pipPt([u.x, u.y], r.f.poly)).map(u => u.t))];
  return {
    rooms: rooms.map((r, j) => ({ mixed: mixedIn(r), no: j + 1, name: r.names.join('・'), names: r.names, area: Math.round(r.f.outer * 100) / 100, poly: r.f.poly.map(p => [p[0] / k, p[1] / k]), multi: r.names.filter(n => !(SAME_WC.test(n) && r.names.some(m => m !== n && /トイレ|便所|化粧室/.test(m)))).length > 1, thin: !!r.f.thin, split: r.split || '', closed: !!r.closed })),
    missing: [...new Set(T.filter(u => !rooms.some(r => pipPt([u.x, u.y], r.f.poly))).map(u => u.t))],
    unnamed, wallLines: segs.length, faces: F.length, ms: Date.now() - t0,
  };
}
