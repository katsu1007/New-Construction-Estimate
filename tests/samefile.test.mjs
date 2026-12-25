/* 同じ図面をもう1回入れた時のテスト（作った中身だけ） */
import assert from 'node:assert/strict';
import { sameBytes, findSame, keepChoices } from '../js/samefile.js';

const B = s => new Blob([s]), store = { a: B('一階の図面'), b: B('器具表') }, get = async id => store[id], files = [{ id: 'a', name: '1F.pdf' }, { id: 'b', name: '器具表.pdf' }];
assert.equal(await sameBytes(B('abc'), B('abc')), true); assert.equal(await sameBytes(B('abc'), B('abd')), false); assert.equal(await sameBytes(B('abc'), undefined), false);
{ // 名前が変わっていても、中身が同じなら分かる
  const r = await findSame(files, B('器具表'), '器具表(1).pdf', get); assert.equal(r.how, 'same'); assert.equal(r.file.id, 'b');
}
{ // 名前が同じで中身が違う（描き直した図面）。全角・大文字の違いは同じと見る
  const r = await findSame(files, B('一階の図面 訂正'), '１f.PDF', get); assert.equal(r.how, 'name'); assert.equal(r.file.id, 'a');
}
assert.equal(await findSame(files, B('二階'), '2F.pdf', get), null); assert.equal(await findSame([], B('二階'), '2F.pdf', get), null);
{ // 選んだ物は写す・数は新しい表の物・新しい行はそのまま
  const r = keepChoices([{ loc: '浴室', item: '水栓', code: 'A1', qty: 3, water: true, kind: 'tap', onsen: false }, { loc: '洗面', item: '洗面器', code: 'B2', qty: 1, water: true }],
    [{ loc: '浴室', item: '水栓', code: 'A1', qty: 1, water: false, kind: 'other', onsen: true, priceId: 'p9' }]);
  assert.deepEqual(r[0], { loc: '浴室', item: '水栓', code: 'A1', qty: 3, water: false, kind: 'other', onsen: true, priceId: 'p9' }); assert.equal(r[1].priceId, undefined);
}
console.log('samefile ok');
