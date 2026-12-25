/* 同じ図面をもう1回入れた時に気づく。画面に触らない。
 * 黙って2枚にすると、器具も配管も2回数えてしまう。 */
const norm = s => String(s || '').normalize('NFKC').trim().toLowerCase();

/* 中身が1バイトも違わないか（名前が違っても、同じ物なら分かる） */
export async function sameBytes(a, b) {
  if (!a || !b || a.size !== b.size) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map(v => new Uint8Array(v));
  return x.every((v, i) => v === y[i]);
}

/* files：入っている図面 [{id, name}]、getFile(id)：その中身 →
 * 中身が同じ物があれば { how: 'same', file }、名前だけ同じなら { how: 'name', file }、どちらも無ければ null */
export async function findSame(files, blob, name, getFile) {
  for (const f of files || []) if (await sameBytes(blob, await getFile(f.id))) return { how: 'same', file: f };
  const file = (files || []).find(f => norm(f.name) === norm(name));
  return file ? { how: 'name', file } : null;
}

/* 器具表を新しい物に入れ替える時、前の表で選んだ物（水道に入るか・種類・温泉・本体の品目）を、場所・器具・品番が同じ行に写す。数は新しい表の物 */
export function keepChoices(rows, before) {
  const key = r => [r.loc, r.item, r.code].map(norm).join('|'), old = new Map((before || []).map(r => [key(r), r]));
  return rows.map(r => { const o = old.get(key(r)); if (!o) return r; const n = { ...r }; ['water', 'kind', 'onsen', 'priceId'].forEach(k => { if (o[k] !== undefined) n[k] = o[k]; }); return n; });
}
