/* 新築の水道の見積もり（試し）— 起動・画面・保存のまとめ役。
 * ①図面（PDF を入れる）→ ②器具表（品番と数）→ ③平面図（器具・PS・給水元の印）→ ④集計（器具の数・配管の目安・材料） */
import { listProjects, getProject, putProject, delProject, putFile, getFile, delFile, uid } from './store.js';
import { pdfVectors, pdfScale, dimScale, PDF_SCALES, pdfLib } from './pdfvec.js';
import { parseEquipList, isWaterItem, kindOf, jaPart, onsenDefault, isOnsen } from './eqlist.js';
import { KINDS, POINTS, SYSTEMS, pipeRuns, elbowPath, autoPoints, drainOf, isCandidate, adopted, isUnknown, adopt, DRAINS, rereadSystems, tableMatch } from './takeoff.js';
import { buildLayered, snapLayered, alignOnSeg } from './snap.js';
import { dimDir, dimMM, dimShape, DIM_STYLE, mmPt } from './dims.js';
import { findRooms } from './rooms.js';
import { ringPath, tally } from './redpen.js';
import { autoFixtures, mergeAuto, sheetRole, floorOf, dupOf } from './autofix.js';
import { byRoom, markRoom, NO_ROOM } from './byroom.js';
import { findSame, keepChoices } from './samefile.js';
import { priceList, PRICE_CATS, BASE_PRICES, SYS_PIPE, bodyFor, estimate, priceCsvRows, priceCsvImport, parseCsv } from './prices.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (Math.round(v * 10 ** d) / 10 ** d).toFixed(d));
const app = $('#app');
const TABS = [['files', '図面', '①'], ['equip', '器具表', '②'], ['plan', '平面図', '③'], ['sum', '集計', '④']];

let P = null;                 // 開いている案件
let saving = Promise.resolve();
const gone = new Set();          // 消した案件（図面を読んでいる途中に消した時、後から保存して生き返らせない）
const reading = new Map();       // 図面を読んでいる途中の案件（id → { p, n }）。途中で開き直しても、同じ物を使う（別の写しにすると、後の保存が前の保存を消す）
/* 保存。1回失敗しても、次の保存は止めない。失敗は画面に出す */
const save = (p = P) => { if (!p || gone.has(p.id)) return saving; const snap = JSON.parse(JSON.stringify(p));
  saving = saving.then(() => (gone.has(snap.id) ? null : putProject(snap))).catch(e => { console.error(e); toast('保存できませんでした。端末の空きを確かめて、もう一度直してください。'); });
  return saving; };
const ui = { planFile: null, zoom: 1, mode: 'view', sel: null };

/* 会社の単価（この端末に保存）。CSV で、ほかの端末・会社の人に渡せる */
const PKEY = 'nce-prices';
const loadPrices = () => { try { return JSON.parse(localStorage.getItem(PKEY)) || {}; } catch (e) { return {}; } };
const savePrices = v => { try { localStorage.setItem(PKEY, JSON.stringify(v)); } catch (e) { console.error(e); toast('単価表を保存できませんでした。端末の空きを確かめてください。'); } };
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;   // この端末の日付（toISOString は日本の朝9時まで前の日になる）
const yen = v => (Math.round(v) || 0).toLocaleString('ja-JP');
const csvText = rows => '\ufeff' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
/* iPhone アプリの中では、ダウンロードも共有もページからはできないので、アプリに渡して共有の画面を出してもらう */
const appShare = () => window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.share;
async function shareInApp(blob, name) {
  const url = await new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ng(r.error); r.readAsDataURL(blob); });
  appShare().postMessage({ name, b64: url.slice(url.indexOf(',') + 1) });
}
const saveFile = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); };
function download(text, name, type = 'text/csv') { const b = new Blob([text], { type }); if (appShare()) shareInApp(b, name); else saveFile(b, name); }

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), Math.max(2600, msg.length * 90)); }

/* ---------- 画面の切り替え ---------- */
let turn = 0;                    // 画面を切り替えた回数（読んでいる間に別の画面へ移った時、前の画面を上に出さない）
async function route() {
  const my = ++turn; clearTimeout(pricesView.t);
  if (location.hash === '#/prices') { P = null; return pricesView(); }
  const m = /^#\/p\/([^/]+)(?:\/(\w+))?/.exec(location.hash);
  if (!m) { P = null; return home(); }
  if (!P || P.id !== m[1]) { await saving; const p = reading.has(m[1]) ? reading.get(m[1]).p : await getProject(m[1]); if (my !== turn) return; P = p; ui.planFile = null; ui.sel = null; }
  if (!P) { location.hash = '#/'; return; }
  const tab = TABS.some(t => t[0] === m[2]) ? m[2] : 'files';
  app.innerHTML = `<header class="bar"><a href="#/" class="back" aria-label="案件の一覧へ">一覧</a><input id="pname" value="${esc(P.name)}" aria-label="案件の名前"></header>
    <nav class="tabs">${TABS.map(([k, n, no]) => `<a href="#/p/${P.id}/${k}" class="${k === tab ? 'on' : ''}"><i>${no}</i>${n}</a>`).join('')}</nav><main id="main"></main>`;
  $('#pname').onchange = e => { P.name = e.target.value = e.target.value.trim() || '名前のない案件'; save(); };
  ({ files: filesView, equip: equipView, plan: planView, sum: sumView })[tab]($('#main'));
}
window.addEventListener('hashchange', route);

/* ---------- 単価表（会社ごとに変えられる） ---------- */
function pricesView() {
  const local = loadPrices(), list = priceList(local), q = (pricesView.q || '').trim();
  const show = p => !q || [p.name, p.spec, p.code].some(v => String(v || '').includes(q));
  const row = p => `<tr data-id="${esc(p.id)}" class="${p.changed ? 'chg' : ''}${p.price > 0 ? '' : ' zero'}">
      <td>${p.added ? `<input data-k="name" value="${esc(p.name)}" aria-label="品名"><input data-k="spec" value="${esc(p.spec || '')}" placeholder="規格" aria-label="規格">` : `${esc(p.name)}${p.spec ? `<small>${esc(p.spec)}</small>` : ''}`}</td>
      <td><input data-k="code" value="${esc(p.code || '')}" placeholder="品番" class="code" aria-label="品番"></td>
      <td>${p.added ? `<input data-k="unit" value="${esc(p.unit)}" class="unit" aria-label="単位">` : esc(p.unit)}</td>
      <td><input data-k="price" type="number" min="0" step="1" value="${p.price || 0}" class="yen" aria-label="単価"></td>
      <td class="src">${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.src || '')}</a>` : esc(p.src || '')}${p.asOf ? `<small>${esc(p.asOf)}</small>` : ''}</td>
      <td>${p.added ? '<button class="ghost" data-act="del" aria-label="この品目を消す">×</button>' : `<button class="ghost" data-act="reset"${p.changed ? '' : ' hidden'}>戻す</button>`}</td></tr>`;
  app.innerHTML = `<header class="bar"><a href="#/" class="back" aria-label="案件の一覧へ">一覧</a><h1>単価表</h1></header><main class="pad">
    <p class="note">値段は税抜の目安です。会社の値段に変えてください。変えた値段はこの端末に保存し、すべての案件の見積もりに使います。ほかの端末や会社の人には「CSV に書き出す」で渡し、受け取った側は「CSV を読み込む」で入れてください。</p>
    <p class="note">主な器具・取付・管は、Web の通販や工事店の料金表の値段を集めた平均です（税抜にしています。出どころに件数と幅）。配管の手間（1m）など Web で見つからなかった物は、前の水道概算の目安（出どころ「カクジェネの単価」）のままです。値段が 0 の品目は、会社の値段を入れてください。</p>
    <div class="hrow"><button id="pcsv">CSV に書き出す</button><label class="btn">CSV を読み込む<input type="file" id="pin" accept=".csv,text/csv" hidden></label><button id="preset" class="ghost">全部最初に戻す</button></div>
    <input id="pq" type="search" placeholder="品名・品番で探す" value="${esc(q)}" class="search">
    ${PRICE_CATS.map(([c, n]) => { const rs = list.filter(p => p.cat === c && show(p)); return `<details class="pcat" ${c === 'pipe' && !q ? '' : 'open'}><summary>${n}<small>${rs.length} 品目</small></summary>
      <div class="tw"><table class="eq prices"><thead><tr><th>品名</th><th>品番</th><th>単位</th><th>単価</th><th>出どころ</th><th></th></tr></thead><tbody>${rs.map(row).join('')}</tbody></table></div>
      <button class="ghost add" data-add="${c}">＋ 品目を足す</button></details>`; }).join('')}
  </main>`;
  const commit = () => { savePrices(local); };
  app.querySelectorAll('tr[data-id]').forEach(tr => {
    const id = tr.dataset.id, a = (local.added || []).find(x => x.id === id), b = BASE_PRICES.find(x => x.id === id);
    tr.querySelectorAll('[data-k]').forEach(inp => inp.onchange = () => {
      const k = inp.dataset.k, v = k === 'price' ? Math.max(0, Math.round(+inp.value || 0)) : inp.value.trim();
      if (a) a[k] = v;
      else if (b) { const o = (local.over || (local.over = {}))[id] || {}; if (String(v) === String(b[k] ?? '')) delete o[k]; else o[k] = v; if (Object.keys(o).length) local.over[id] = o; else delete local.over[id]; tr.classList.toggle('chg', !!local.over[id]); tr.querySelector('[data-act=reset]').hidden = !local.over[id]; }
      if (k === 'price') inp.value = v;
      if (k === 'price') tr.classList.toggle('zero', !(v > 0));
      commit();
    });
    tr.querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => {
      if (btn.dataset.act === 'del') local.added = local.added.filter(x => x.id !== id); else if (local.over) delete local.over[id];
      commit(); pricesView();
    });
  });
  app.querySelectorAll('[data-add]').forEach(btn => btn.onclick = () => { (local.added || (local.added = [])).push({ id: 'co-' + uid(), cat: btn.dataset.add, name: '新しい品目', spec: '', code: '', unit: btn.dataset.add === 'pipe' || btn.dataset.add === 'sup' ? 'm' : '個', price: 0, src: '会社で足した品目', asOf: ymd() }); commit(); pricesView(); });
  /* 日本語の変換の途中で画面を作り直すと、変換が切れる。決まってから絞り込む */
  const find = e => { pricesView.q = e.target.value; clearTimeout(pricesView.t); if (e.isComposing) return; pricesView.t = setTimeout(() => { if (location.hash !== '#/prices') return; pricesView(); const i = $('#pq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
  $('#pq').oninput = find; $('#pq').addEventListener('compositionend', e => find({ target: e.target }));
  $('#pcsv').onclick = () => download(csvText(priceCsvRows(priceList(local))), '新築水道_単価表.csv');
  $('#pin').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try { const r = priceCsvImport(parseCsv(await file.text()), local); savePrices(r.local); toast(`${r.n} 品目を読み込みました`); pricesView(); }
    catch (err) { toast(err.message || 'CSV を読めませんでした'); }
  };
  $('#preset').onclick = () => { if (!confirm('変えた値段と、足した品目をすべて消して、最初の値段に戻しますか？')) return; savePrices({}); pricesView(); };
}

/* ---------- 案件の一覧 ---------- */
/* 案件に置いた器具の印を、種類ごとに数える */
const countMarks = p => { const c = {}; (p.files || []).filter(f => f.kind === 'plan').forEach(f => adopted((p.marks || {})[f.id]).forEach(m => { if (KINDS[m.type]) c[m.type] = (c[m.type] || 0) + 1; })); return c; };
/* 平面図の1枚目に、置いた印の赤丸を重ねて出す */
async function paintSheet(box, p, big) {
  const f = (p.files || []).find(x => x.kind === 'plan'); if (!f) return;
  try {
    const page = await pdfPage(f.id), vp = page.getViewport({ scale: 1 });
    if (!box.isConnected) return;
    const w = box.clientWidth, s = big ? w / vp.width : Math.min(w / vp.width, box.clientHeight / vp.height), dpr = Math.min(3, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width * s * dpr); cv.height = Math.round(vp.height * s * dpr); cv.style.width = vp.width * s + 'px';
    await page.render({ canvasContext: cv.getContext('2d'), viewport: page.getViewport({ scale: s * dpr }) }).promise;
    if (!box.isConnected) return;
    const R = (big ? 11 : 4.5) / s, ms = adopted((p.marks || {})[f.id]).filter(m => KINDS[m.type]);   // 確かめていない候補は数えない
    const rings = ms.map((m, i) => { const [x, y] = vp.convertToViewportPoint(m.x, m.y); return `<path transform="translate(${x.toFixed(1)},${y.toFixed(1)})" d="${ringPath(R, i)}"/>`; }).join('');
    box.innerHTML = ''; box.append(cv); box.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${vp.width} ${vp.height}" class="rings" aria-hidden="true">${rings}</svg>`);
  } catch (e) { console.warn('図面の絵を出せませんでした', e); }
}

async function home() {
  const my = turn; await saving;
  const list = await listProjects(); if (my !== turn) return;
  const top = list[0], rest = list.slice(1);
  const day = p => new Date(p.updated || 0).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }), n = p => (p.files || []).length;
  const hasPlan = p => (p.files || []).some(f => f.kind === 'plan');
  const cnt = top ? Object.entries(countMarks(top)) : [];
  const pl = top ? (top.files || []).filter(f => f.kind === 'plan') : [], other = pl.slice(1).some(f => ((top.marks || {})[f.id] || []).some(m => KINDS[m.type]));   // 絵に出ない平面図にも印がある
  app.innerHTML = `<header class="bar"><h1>新築の水道</h1><a href="#/prices">単価表</a></header><main class="home">
    ${top ? `<section class="now"><a class="paper${hasPlan(top) ? '' : ' none'}" href="#/p/${top.id}/${hasPlan(top) ? 'plan' : 'files'}" id="hero">${hasPlan(top) ? '' : '平面図はまだ入っていません'}</a>
      <div class="nowt"><small>前回の続き</small><h2><a href="#/p/${top.id}/files">${esc(top.name)}</a></h2>
      ${cnt.length ? `<dl class="picks">${cnt.map(([k, c]) => `<div><dt>${KINDS[k].name}</dt><dd>${tally(c)}<b>${c}</b></dd></div>`).join('')}</dl>` : `<p class="note">${hasPlan(top) ? '③平面図 で器具をタップすると、赤丸を付けて数えます。' : '①図面 で平面図と衛生器具表の PDF を入れてください。'}</p>`}
      ${other ? `<p class="note">図の赤丸は1枚目の平面図の分です。数は、平面図${pl.length}枚の合計です。</p>` : ''}
      <div class="acts"><a class="go" href="#/p/${top.id}/files">続きを開く</a><button data-del="${top.id}" class="ghost">消す</button></div></div></section>` : `<section class="first"><svg viewBox="-60 -34 120 68" aria-hidden="true"><path class="k" d="M-30 -14h16v8h-16zM-22 -6c-9 0 -9 20 0 20s9 -20 0 -20M12 -12h30v22h-30zM27 -6c-8 0 -10 11 0 11s8 -11 0 -11"/><path class="p" d="${ringPath(20, 3)}" transform="translate(-22,1)"/><path class="p" d="${ringPath(21, 8)}" transform="translate(27,0)"/></svg><h2>図面の器具に赤丸を付けて、数えます</h2><p class="note">平面図と衛生器具表の PDF を入れてください。</p></section>`}
    <button id="newp" class="new">新しい案件</button>
    ${rest.length ? `<h2 class="lh">ほかの案件</h2><ul class="plist">${rest.map(p => { const c = Object.values(countMarks(p)).reduce((a, b) => a + b, 0); return `<li><a class="mini" href="#/p/${p.id}/files" data-mini="${p.id}" tabindex="-1" aria-hidden="true"></a><div><a href="#/p/${p.id}/files">${esc(p.name)}</a><small>${day(p)}・図面${n(p)}枚${c ? `・器具${c}` : ''}</small></div><button data-del="${p.id}" class="ghost">消す</button></li>`; }).join('')}</ul>` : ''}
    <p class="note">図面は、この端末の中だけに保存します。</p></main>`;
  (async () => { if (top && hasPlan(top)) await paintSheet($('#hero'), top, true); for (const el of app.querySelectorAll('[data-mini]')) { if (!el.isConnected) return; const p = rest.find(x => x.id === el.dataset.mini); if (p && rest.indexOf(p) < 8) await paintSheet(el, p, false); } })();
  $('#newp').onclick = async () => { $('#newp').disabled = true; const p = { id: uid(), name: '新しい案件', files: [], equip: [], marks: {}, dims: {}, materials: {}, created: Date.now() }; try { await putProject(p); location.hash = `#/p/${p.id}/files`; } catch (e) { console.error(e); toast('案件を作れませんでした。端末の空きを確かめてください。'); if ($('#newp')) $('#newp').disabled = false; } };
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { const p = list.find(x => x.id === b.dataset.del); if (p && confirm(`「${p.name}」を消しますか？元に戻せません。`)) { gone.add(p.id); await saving; await delProject(reading.has(p.id) ? reading.get(p.id).p : p); home(); } });
}

/* ---------- ①図面 ---------- */
async function analyze(p, rec, blob) {
  const v = await pdfVectors(blob);
  rec.pages = v.pages;
  const eq = parseEquipList(v.texts), byText = pdfScale(v.texts), byDim = dimScale(v);
  /* 器具表のカードがあれば器具表、縮尺が分かる線の図面なら平面図。どちらでもない物（仕上表など）は使わない（選び直せる） */
  if (!rec.kind) rec.kind = eq.length >= 2 ? 'eq' : (v.segs.length >= 50 && (byDim || byText) ? 'plan' : 'other');
  if (rec.kind === 'eq') {
    p.equip = (p.equip || []).filter(r => r.fileId !== rec.id);
    eq.forEach(c => p.equip.push({ id: uid(), fileId: rec.id, ...c, qty: c.qty ?? 1, water: isWaterItem(c), kind: kindOf(c.item), onsen: onsenDefault(c) }));
    rec.rooms = rec.rooms || 1;
  }
  if (rec.kind === 'plan') {
    rec.N = (byDim && byDim.N) || byText || 50;
    rec.nFrom = byDim ? '寸法の数字から' : byText ? '図面の縮尺の文字から' : '決められなかったので 1/50 にしました';
    if (byDim && byText && byDim.N !== byText) rec.nFrom = `寸法の数字から（図面には 1/${byText} と書いてあります）`;
    if (!(p.marks[rec.id] || []).length) {
      p.marks[rec.id] = autoPoints(v.texts, byDim || byText ? rec.N : null).map(p => ({ id: uid(), ...p }));   // 縮尺が仮の時は PS の書き込みを読まない
      /* 器具の絵から器具の印の候補も置く（部屋の名前で種類を決める。人が「これでよし」にするまで金額に入れない）。
       * 床伏図・天井図・展開図などと、同じ階の別の図面と同じ所に同じ器具がある図面では拾わない（同じ器具を何度も拾わない。Codex の測定） */
      rec.floor = floorOf(v.texts); delete rec.fxNote;
      try {
        if (sheetRole(v.texts) === 'ref') rec.fxNote = '床伏図・天井図などと見て、器具は拾っていません。拾う時は ③平面図 の「器具を拾う」を押してください';
        else {
          const rr = findRooms(v, rec.N); roomsCache.set(rec.id + '|' + rec.N, Promise.resolve(rr));
          const found = autoFixtures(v, rr && rr.rooms, rec.N);
          const dup = dupOf(found, p.files.filter(o => o.kind === 'plan' && o.id !== rec.id && o.floor && o.floor === rec.floor).map(o => ({ name: o.name, floor: o.floor, marks: p.marks[o.id] || [] })), rec.N);
          if (dup) rec.fxNote = `「${dup.name}」と同じ階の同じ所に同じ器具があるので、拾っていません。拾う時は ③平面図 の「器具を拾う」を押してください`;
          else p.marks[rec.id].push(...found.map(m => ({ id: uid(), ...m })));
        }
      } catch (e) { console.error(e); }
    }
  }
}

const readStart = p => { const r = reading.get(p.id) || { p, n: 0 }; r.n++; reading.set(p.id, r); };
/* 読み終わった：その案件に保存して、まだその案件の画面にいる時だけ描き直す */
async function readEnd(p, el, msgs = []) {
  const r = reading.get(p.id); if (r && --r.n <= 0) reading.delete(p.id);
  if (gone.has(p.id)) { for (const f of p.files) await delFile(f.id).catch(() => {}); return; }
  await save(p);
  if (P === p) { if (el.isConnected) filesView(el); else if (/^#\/p\/[^/]+(\/(files|plan))?$/.test(location.hash) && !$('#pwrap')) route(); }
  else msgs = [`「${p.name}」に図面を入れました`, ...msgs];
  if (msgs.length) toast(msgs.join('。'));
}

function filesView(el) {
  const files = P.files || [];
  el.innerHTML = `<section class="pad">
    <label class="drop"><input type="file" id="fin" accept="application/pdf,.pdf" multiple hidden><b>図面の PDF を入れる</b><span>平面図と衛生器具表を入れてください（何枚でも）</span></label>
    <div id="busy" class="note"${reading.has(P.id) ? '' : ' hidden'}>読み込んでいます…</div>
    <ul class="flist">${files.map(f => `<li data-id="${f.id}">
      <div class="fname">${esc(f.name)}${f.pages > 1 ? `<small>（${f.pages}ページ。1ページ目だけ使います）</small>` : ''}</div>
      <div class="frow"><select data-k="kind"><option value="plan"${f.kind === 'plan' ? ' selected' : ''}>平面図</option><option value="eq"${f.kind === 'eq' ? ' selected' : ''}>衛生器具表</option><option value="other"${f.kind === 'other' ? ' selected' : ''}>使わない</option></select>
      ${f.kind === 'plan' ? `<label>縮尺 1/<select data-k="N">${PDF_SCALES.map(n => `<option${n === f.N ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      ${f.kind === 'eq' ? `<label>部屋の数 <input type="number" min="1" step="1" data-k="rooms" value="${f.rooms || 1}"></label>` : ''}
      <button class="ghost" data-k="del">消す</button></div>
      ${f.kind === 'plan' ? `<small class="note">縮尺：${esc(f.nFrom || '')}</small>${f.fxNote ? `<small class="note">${esc(f.fxNote)}</small>` : ''}` : ''}
      ${f.kind === 'other' ? '<small class="note">平面図でも衛生器具表でもないと見て、使わないにしました。平面図なら選び直してください。</small>' : ''}
      ${f.kind === 'eq' ? `<small class="note">器具 ${(P.equip || []).filter(r => r.fileId === f.id).length} 件を読みました。表の数は1部屋あたりとして、部屋の数をかけます。</small>` : ''}
    </li>`).join('')}</ul>
    ${files.length ? '' : '<p class="note">お客さんの図面は、この端末の中だけに保存します。どこにも送りません。</p>'}</section>`;
  $('#fin').onchange = async e => {
    const list = [...e.target.files]; if (!list.length) return;
    const p = P, msgs = [];                            // 読んでいる間に別の案件を開いても、この案件に入れる
    readStart(p); $('#busy').hidden = false;
    for (const file of list) {
      const same = await findSame(p.files, file, file.name, getFile).catch(() => null);
      if (same && same.how === 'same') { msgs.push(`「${file.name}」は、同じ図面がもう入っているので入れませんでした`); continue; }
      if (same && confirm(`「${same.file.name}」は、もう入っています。新しい図面に入れ替えますか？\n\nOK：入れ替えます。平面図の印と寸法は残ります。器具表は読み直すので、手で直した数と足した行は消えます。\nキャンセル：両方入れます（器具と配管は2枚分を数えます）。`)) {
        /* 新しい図面を読めてから入れ替える（読めなければ、前の図面をそのまま残す） */
        const old = same.file, rec = { ...old, name: file.name }, before = p.equip.filter(r => r.fileId === old.id);
        try {
          await analyze(p, rec, file); await putFile(old.id, file);
          if (rec.kind === 'eq') p.equip = [...p.equip.filter(r => r.fileId !== old.id), ...keepChoices(p.equip.filter(r => r.fileId === old.id), before)];
          if (rec.kind === 'plan' && /^手で/.test(old.nFrom || '')) { rec.N = old.N; rec.nFrom = old.nFrom; }
          const at = p.files.indexOf(old); if (at < 0) p.files.push(rec); else p.files[at] = rec; [docs, vecs, idxs, roomsCache].forEach(m => m.clear());     // 前の図面の絵と線を忘れる
          msgs.push(rec.kind === 'plan' ? `「${file.name}」に入れ替えました。③平面図で印の場所を確かめてください` : `「${file.name}」に入れ替えました`);
        } catch (err) { console.error(err); p.equip = [...p.equip.filter(r => r.fileId !== old.id), ...before]; msgs.push(`${file.name} を読めませんでした。前の図面のままです`); }
        continue;
      }
      const rec = { id: uid(), name: file.name };
      try { await putFile(rec.id, file); await analyze(p, rec, file); p.files.push(rec); }
      catch (err) { console.error(err); await delFile(rec.id).catch(() => {}); msgs.push(err && err.name === 'QuotaExceededError' ? `端末の空きが足りないので、${file.name} を入れられませんでした` : `${file.name} を読めませんでした`); }
    }
    await readEnd(p, el, msgs);
  };
  el.querySelectorAll('.flist li').forEach(li => {
    const f = P.files.find(x => x.id === li.dataset.id);
    li.querySelectorAll('[data-k]').forEach(c => {
      const k = c.dataset.k;
      if (k === 'del') c.onclick = async () => { if (!confirm(`「${f.name}」を消しますか？この図面の印と器具も消えます。`)) return; P.files = P.files.filter(x => x !== f); P.equip = P.equip.filter(r => r.fileId !== f.id); delete P.marks[f.id]; if (P.dims) delete P.dims[f.id]; await delFile(f.id); await save(); filesView(el); };
      else c.onchange = async () => {
        if (k === 'kind') { const p = P, was = f.kind, msgs = []; f.kind = c.value; readStart(p); $('#busy').hidden = false;
          try { if (f.kind !== 'other') await analyze(p, f, await getFile(f.id)); if (f.kind !== 'eq') p.equip = p.equip.filter(r => r.fileId !== f.id); }
          catch (err) { console.error(err); f.kind = was; msgs.push(`${f.name} を読めませんでした`); }
          await readEnd(p, el, msgs); return; }
        const p = P;   // 読み直している間に画面や案件を変えても、この案件に入れる
        if (k === 'N') { f.N = +c.value; f.nFrom = '手で選びました'; const v = await vecOf(f.id); if (v && p.marks[f.id]) rereadSystems(p.marks[f.id], v.texts, f.N); }   // PS の書き込みを新しい縮尺で読み直す
        else if (k === 'rooms') f.rooms = Math.max(1, Math.round(+c.value || 1));
        await save(p); if (P === p && el.isConnected && $('#fin')) filesView(el);   // ①を出している時だけ描き直す（Codex の測定：すぐ③に移ると止まっていた）
      };
    });
  });
}

/* ---------- ②器具表 ---------- */
function equipView(el) {
  const eqFiles = P.files.filter(f => f.kind === 'eq');
  const rows = P.equip || [];
  const kindSel = (r) => `<select data-k="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${r.kind === k ? ' selected' : ''}>${v.name}</option>`).join('')}</select>`;
  const group = (fid, title, rooms) => {
    const rs = rows.filter(r => (r.fileId || '') === fid);
    return `<h2>${esc(title)}${rooms ? `<small>部屋の数 ${rooms}</small>` : ''}</h2>
    <div class="tw"><table class="eq"><thead><tr><th>水道</th><th>場所</th><th>器具</th><th>メーカー・品番</th><th>数</th><th>種類</th><th>温泉</th><th></th></tr></thead><tbody>
    ${rs.map(r => `<tr data-id="${r.id}" class="${r.water ? '' : 'dim'}"><td><input type="checkbox" data-k="water"${r.water ? ' checked' : ''} aria-label="水道の工事に入れる"></td>
      <td><input data-k="loc" value="${esc(jaPart(r.loc))}"></td><td><input data-k="item" value="${esc(jaPart(r.item))}"></td>
      <td><input data-k="maker" value="${esc(jaPart(r.maker))}"><input data-k="code" value="${esc(r.code)}" class="code"></td>
      <td><input type="number" min="0" step="1" data-k="qty" value="${r.qty ?? 1}" class="num"></td><td>${kindSel(r)}</td><td><input type="checkbox" data-k="onsen"${isOnsen(r) ? ' checked' : ''} aria-label="温泉に使う"></td><td><button class="ghost" data-k="del" aria-label="この行を消す">×</button></td></tr>`).join('')}
    </tbody></table></div><button class="ghost add" data-add="${fid}">＋ 行を足す</button>`;
  };
  el.innerHTML = `<section class="pad">
    <p class="note">「水道」に印がある物を、水道の工事として数えます。タオル掛け・紙巻器などの取り付けるだけの物は、最初から外してあります。</p>
    <p class="note">「温泉」は温泉に使う器具です。Vola の水栓と、「温泉」と書いてある物に最初から印を付けています。違う時は外してください。</p>
    ${eqFiles.map(f => group(f.id, f.name, f.rooms || 1)).join('')}
    ${group('', eqFiles.length ? '手で足した器具' : '器具（衛生器具表の PDF を ①図面 で入れると、ここに並びます）', 0)}</section>`;
  el.querySelectorAll('tr[data-id]').forEach(tr => {
    const r = rows.find(x => x.id === tr.dataset.id);
    tr.querySelectorAll('[data-k]').forEach(c => {
      const k = c.dataset.k;
      if (k === 'del') c.onclick = () => { P.equip = P.equip.filter(x => x !== r); save(); equipView(el); };
      else c.onchange = () => { r[k] = k === 'water' || k === 'onsen' ? c.checked : k === 'qty' ? Math.max(0, +c.value || 0) : c.value; if (k === 'item' && r.kind === 'other') { r.kind = kindOf(c.value); tr.querySelector('[data-k=kind]').value = r.kind; } save(); if (k === 'water') tr.classList.toggle('dim', !c.checked); };
    });
  });
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { P.equip.push({ id: uid(), fileId: b.dataset.add, loc: '', item: '', maker: '', code: '', qty: 1, water: true, kind: 'other' }); save(); equipView(el); });
}

/* ---------- ③平面図 ---------- */
const docs = new Map(), vecs = new Map();
async function pdfPage(fid) {
  if (!docs.has(fid)) {
    const blob = await getFile(fid);
    const { lib, base } = await pdfLib();
    const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, cMapUrl: base + 'cmaps/', cMapPacked: true }).promise;
    docs.set(fid, await doc.getPage(1));
  }
  return docs.get(fid);
}
/* 吸着に使う図面の線（開いた時に1回だけ読む） */
const vecOf = fid => { if (!vecs.has(fid)) vecs.set(fid, getFile(fid).then(b => pdfVectors(b)).catch(e => { console.error(e); [vecs, idxs].forEach(m => m.delete(fid)); [...roomsCache.keys()].forEach(k => { if (k.startsWith(fid + '|')) roomsCache.delete(k); }); return null; })); return vecs.get(fid); };   // 読めなかった時は覚えない（次に開いた時にもう一度読む）
const idxs = new Map(), roomsCache = new Map();
function snapIndex(fid) {
  if (!idxs.has(fid)) idxs.set(fid, vecOf(fid).then(v => v && buildLayered(v.segs)));
  return idxs.get(fid);
}
/* 部屋を探す（試し）。縮尺が変わったら探し直す */
function roomsOf(f) {
  const key = f.id + '|' + f.N;
  if (!roomsCache.has(key)) roomsCache.set(key, vecOf(f.id).then(v => v && findRooms(v, f.N)).catch(e => { console.error(e); return null; }));
  return roomsCache.get(key);
}
const MODES = [['view', '選ぶ'], ['measure', '測る'], ...Object.entries(KINDS).filter(([k]) => k !== 'other').map(([k, v]) => [k, v.name]), ['ps', 'PS'], ['src', '給水元']];
const markName = m => (KINDS[m.type] ? KINDS[m.type].name : POINTS[m.type] || m.type);
const SNAP_PX = 36;                                   // 吸着の強さ（画面の px。指で押しても合うように強め・かつの希望）
const SNAP_NAME = { end: '線の端', cross: '線の交わる所', on: '線の上（壁の途中）', free: '吸着なし' };

let planTurn = 0;                // 平面図を開いた回数（素早く切り替えた時、前の図面の続きを新しい画面に付けない）
async function planView(el) {
  const my = ++planTurn, old = () => my !== planTurn || !el.isConnected;
  const plans = P.files.filter(f => f.kind === 'plan');
  if (!plans.length) { el.innerHTML = '<p class="pad note">平面図がありません。①図面 で平面図の PDF を入れてください。</p>'; return; }
  if (!plans.some(f => f.id === ui.planFile)) ui.planFile = (plans.find(f => !f.fxNote) || plans[0]).id;   // 最初は、床伏図・天井図などでない平面図
  const f = plans.find(x => x.id === ui.planFile);
  P.dims = P.dims || {};
  el.innerHTML = `<div class="ptools">
      ${plans.length > 1 ? `<select id="pf">${plans.map(x => `<option value="${x.id}"${x.id === f.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}
      <div class="modes">${MODES.map(([k, n]) => `<button data-mode="${k}" class="${ui.mode === k ? 'on' : ''} m-${KINDS[k] ? 'fx' : k}">${n}</button>`).join('')}</div>
      <div class="zoom"><button id="zo" aria-label="小さく">－</button><button id="zi" aria-label="大きく">＋</button><button id="af" class="xp">器具を拾う</button><button id="rm" class="xp${ui.rooms ? ' on' : ''}">部屋</button><button id="xp" class="xp">PDF</button></div></div>
    <p class="hint" id="hint"></p><div class="tmatch" id="tm" hidden></div>
    <div class="pwrap" id="pwrap"><div class="pin" id="pin"><canvas id="cv"></canvas><svg id="ov"></svg></div></div>
    <div class="sheet" id="sheet" hidden></div><canvas class="loupe" id="loupe" hidden></canvas>`;
  let pend = null;                                    // 測る：1点目
  let rooms = null;                                   // 部屋を探した結果（試し）
  const hint = (msg) => {
    $('#hint').textContent = msg || (ui.mode === 'view' ? '印や寸法をタップすると、直したり消したりできます。'
      : ui.mode === 'measure' ? (pend ? `2点目をタップしてください（1点目：${SNAP_NAME[pend.kind]}）。` : '測る所の1点目をタップしてください。押したままにすると虫めがねが出ます。角（線の端・交わる所）にも、壁の途中（線の上）にも吸い付きます。')
      : `図面をタップすると「${MODES.find(m => m[0] === ui.mode)[1]}」の印を置きます。`);
  };
  hint('図面を開いています…');
  if ($('#pf')) $('#pf').onchange = e => { ui.planFile = e.target.value; ui.sel = null; planView(el); };
  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { ui.mode = b.dataset.mode; pend = null; el.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b)); if (!ready) return; hint(); overlay(); });
  let ready = false;                                  // 図面が開くまでは、押しても描かない
  $('#zi').onclick = () => { if (!ready) return; ui.zoom = Math.min(10, ui.zoom * 1.5); draw(true); };
  $('#zo').onclick = () => { if (!ready) return; ui.zoom = Math.max(1, ui.zoom / 1.5); draw(true); };
  $('#xp').onclick = () => { if (ready) exportSheet(); };
  /* 器具の絵から器具の印を置き直す（前に図面から置いた器具の印だけ入れ替える。人が置いた印・直した印は残す） */
  $('#af').onclick = async () => {
    if (!ready) return; const b = $('#af'); b.disabled = true; hint('図面の器具の絵を探しています…');
    try {
      const v = await vecOf(f.id), rr = v ? await roomsOf(f) : null; if (old()) return;
      if (!v) { hint('図面の線を読めませんでした。'); return; }
      const r = mergeAuto(marks(), autoFixtures(v, rr && rr.rooms, f.N), f.N, uid);
      P.marks[f.id] = r.marks; ui.sel = null; $('#sheet').hidden = true; save(); overlay();
      hint(r.added ? `図面の絵から器具の印を ${r.added} 個置きました${r.removed ? `（前に図面から置いた ${r.removed} 個は置き直しました）` : ''}。違う印はタップして、消すか種類を直してください。` : '図面の絵から器具を見つけられませんでした。図面をタップして置いてください。');
    } catch (e) { console.error(e); if (!old()) hint('器具を探せませんでした。'); }
    finally { if (!old()) b.disabled = false; }
  };
  $('#rm').onclick = async () => { ui.rooms = !ui.rooms; $('#rm').classList.toggle('on', ui.rooms); if (!ready) return; if (ui.rooms) { rooms = await roomsOf(f); if (old() || !ui.rooms) return; roomSheet(); } else { $('#sheet').hidden = true; } overlay(); };

  let page;
  try { page = await pdfPage(f.id); }
  catch (e) { console.error(e); if (!old()) hint('この図面を開けませんでした。①図面 で入れ直してください。'); return; }
  if (old()) return;
  const vp1 = page.getViewport({ scale: 1 }), W = vp1.width, H = vp1.height, T = vp1.transform;
  const idxP = snapIndex(f.id);
  if (ui.rooms) { rooms = await roomsOf(f); if (old()) return; }
  ready = true; hint();
  const marks = () => (P.marks[f.id] || (P.marks[f.id] = []));
  const dims = () => (P.dims[f.id] || (P.dims[f.id] = []));
  let task = null;
  async function draw(keepCenter) {
    const wrap = $('#pwrap'); if (!wrap) return;
    const cx = keepCenter ? (wrap.scrollLeft + wrap.clientWidth / 2) / Math.max(1, wrap.scrollWidth) : 0, cy = keepCenter ? (wrap.scrollTop + wrap.clientHeight / 2) / Math.max(1, $('#pin').offsetHeight) : 0;
    wrap.style.height = Math.max(240, window.innerHeight - (wrap.getBoundingClientRect().top + window.scrollY)) + 'px';   // 図面の枠の下の端を、画面の下の端に合わせる
    const cssW = wrap.clientWidth * ui.zoom, s = cssW / W, cssH = H * s;
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(14e6 / (cssW * cssH)));   // iPhone の大きさの上限の手前まで
    const cv = $('#cv'); cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px'; cv.width = Math.floor(cssW * dpr); cv.height = Math.floor(cssH * dpr);
    const pin = $('#pin'); pin.style.width = cssW + 'px'; pin.style.height = cssH + 'px';
    const ov = $('#ov'); ov.setAttribute('viewBox', `0 0 ${W} ${H}`); ov.style.width = cssW + 'px'; ov.style.height = cssH + 'px';
    if (keepCenter) { wrap.scrollLeft = cx * cssW - wrap.clientWidth / 2; wrap.scrollTop = cy * cssH - wrap.clientHeight / 2; }
    overlay();
    if (task) task.cancel();
    task = page.render({ canvasContext: cv.getContext('2d'), viewport: page.getViewport({ scale: s * dpr }) });
    try { await task.promise; } catch (e) { /* 描き直しで取り消した */ }
  }
  const pxPt = () => W / (parseFloat($('#ov').style.width) || 1);   // 画面の 1px が何ポイントか
  /* 印・寸法・点線は、PDF の座標（y は上向き）のまま描く。全体を PDF の向きに合わせる */
  function overlay() {
    const ov = $('#ov'); if (!ov) return;
    matchBox();   // 先に比べる欄を作る（欄や札が消えた種類の光りは、ここで消す）
    const u = pxPt(), up = (x, y) => `translate(${x.toFixed(2)},${y.toFixed(2)}) scale(1,-1)`;
    const { rows } = pipeRuns(adopted(marks()), f.N);      // 確かめていない候補は、配管の点線も出さない
    const byId = Object.fromEntries(marks().map(m => [m.id, m]));
    const path = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    let lines = '';
    rows.forEach(r => { const m = byId[r.id];
      if (r.src) lines += `<path d="${path(elbowPath(m, byId[r.src]))}" class="ln-w"/>`;
      if (r.ps) lines += `<path d="${path(elbowPath(m, byId[r.ps]))}" class="ln-d${drainOf(m) === '温泉排水' ? ' onsen' : ''}"/>`; });
    const sw = Math.max(mmPt(DIM_STYLE.line), 1.3 * u), fs = Math.max(mmPt(DIM_STYLE.text), 10 * u);
    const dimSvg = dims().map(d => { const sh = dimShape(d, f.N);
      return `<g class="dim${ui.sel === d.id ? ' sel' : ''}" data-id="${d.id}">${sh.lines.map(l => `<line x1="${l[0]}" y1="${l[1]}" x2="${l[2]}" y2="${l[3]}" stroke-width="${sw}"/>`).join('')}
        <line class="hit" x1="${sh.lines[0][0]}" y1="${sh.lines[0][1]}" x2="${sh.lines[0][2]}" y2="${sh.lines[0][3]}" stroke-width="${14 * u}"/>
        <text transform="translate(${sh.text.x.toFixed(2)},${sh.text.y.toFixed(2)}) rotate(${sh.text.ang.toFixed(2)}) scale(1,-1)" font-size="${fs}">${sh.text.s}</text></g>`; }).join('');
    let n = 0;
    const dots = marks().map(m => {
      const fx = !!KINDS[m.type], R = (fx ? 11 : 10) * u, cls = fx ? 'mk-fx' : `mk-${m.type}`, sel = ui.sel === m.id ? ' sel' : '';
      const label = fx ? String(++n) + (m.auto && m.unk ? '?' : '') : m.type === 'ps' ? 'PS' : '水';   // 種類が分からない候補は「？」
      return `<g class="mk ${cls}${sel}${fx && m.auto ? ' auto' : ''}${ui.hl && ui.hl === m.type && !m.unk ? ' hl' : ''}" data-id="${m.id}" transform="${up(m.x, m.y)}">${fx ? `<circle class="hit" r="${R * 1.3}"/><path class="ring" d="${ringPath(R, n)}"/>` : `<rect x="${-R}" y="${-R}" width="${2 * R}" height="${2 * R}" rx="${2 * u}"/>`}<text font-size="${(fx ? 13 : 9) * u}" ${fx ? `dx="${R * 1.25}" dy="${-R * 0.7}"` : `dy="${3.5 * u}"`}>${label}</text>${m.onsen ? `<text class="ons" font-size="${9 * u}" dy="${-R - 3 * u}">温泉</text>` : ''}</g>`;
    }).join('');
    const pin = pend ? `<g class="snap" transform="${up(pend.x, pend.y)}">${snapGlyph(pend.kind, u)}</g>` : '';
    let roomSvg = '';
    if (ui.rooms && rooms) roomSvg = rooms.rooms.map(r => { const c = r.poly.reduce((a, p) => [a[0] + p[0] / r.poly.length, a[1] + p[1] / r.poly.length], [0, 0]);
      return `<g class="room${r.multi || (r.mixed && r.mixed.length) ? ' multi' : ''}"><path d="${path(r.poly)}Z" style="fill:hsla(${(r.no * 67) % 360},70%,55%,.28)"/>
        <text transform="${up(c[0], c[1])}" font-size="${12 * u}">${r.no}. ${esc(r.name)}</text><text transform="${up(c[0], c[1])}" font-size="${11 * u}" dy="${14 * u}">${fmt(r.area)}㎡</text></g>`; }).join('');
    ov.innerHTML = `<g transform="matrix(${T.join(',')})">${roomSvg}<g class="lines">${lines}</g>${dimSvg}${dots}${pin}</g>`;
  }
  /* 器具表の数と、この平面図の印の数を比べて見せるだけ（数が合っても、場所・種類の取り違えは分からないので、まとめてよしにはしない。Codex の測定）。
     種類をタップすると、その種類の印を図面で光らせる */
  function matchBox() {
    const box = $('#tm'); if (!box) return;
    const isEq = r => P.files.some(x => x.id === r.fileId && x.kind === 'eq');
    const per = {}; (P.equip || []).filter(r => r.water && isEq(r)).forEach(r => { per[r.kind] = (per[r.kind] || 0) + (r.qty || 0); });
    const t = tableMatch(per, marks());
    if (!t.rows.length || f.fxNote) { box.hidden = true; ui.hl = null; return; }   // 床伏図・天井図などには出さない。光りも消す（消す札が無くなるので。Codex の再測定）
    if (ui.hl && !t.rows.some(r => r.k === ui.hl) && !t.extra[ui.hl]) ui.hl = null;
    const nm = k => KINDS[k].name, kb = (k, s) => `<button class="tk${ui.hl === k ? ' on' : ''}" data-hl="${k}">${s}</button>`;
    const times = n => (n === 1 ? '' : `の${n}倍`);
    const extra = Object.entries(t.extra).map(([k, n]) => kb(k, `${nm(k)}${n}`)).join('');
    const hand = {}; (P.equip || []).filter(r => r.water && !isEq(r) && KINDS[r.kind] && !['tap', 'other'].includes(r.kind)).forEach(r => { hand[r.kind] = (hand[r.kind] || 0) + (r.qty || 0); });
    const handS = Object.entries(hand).filter(([, n]) => n).map(([k, n]) => `${nm(k)}${n}`).join('・');
    let msg;
    if (t.rows.every(r => !r.have)) msg = `器具表の数は ${t.rows.map(r => `${nm(r.k)}${r.table}`).join('・')} です。器具表にある種類の印は、まだありません。`;
    else if (t.times) msg = `<b>器具表の数${times(t.times)}と同じです</b>：${t.rows.map(r => kb(r.k, `${nm(r.k)}${r.have}`)).join('')}`;
    else msg = `<b class="warn">器具表の数${times(t.near)}と違います</b>：${t.rows.map(r => { const d = r.have - r.table * t.near;
      return kb(r.k, `${nm(r.k)}${r.have}${d ? `<small class="warn">（${Math.abs(d)}つ${d < 0 ? '足りない' : '多い'}）</small>` : ''}`); }).join('')}`;
    const notes = [];
    if (extra) notes.push(`器具表に無い種類：${extra}`);
    if (t.unk) notes.push(`種類が分からない候補 ${t.unk} 個は数えていません。`);
    if (handS) notes.push(`②器具表で手で足した器具（${handS}）は比べていません。`);
    if (t.rows.length === 1) notes.push('器具表で比べられる種類が1つだけなので、数が合っても確かめにはなりません。');
    notes.push('器具表の数は、入れた表の「1部屋の数」を全部足した物です。数が合っても、場所や種類の取り違えは分かりません。種類をタップすると、その印が図面で光ります。');
    box.innerHTML = `<p>${msg}</p>${notes.map(x => `<p class="note">${x}</p>`).join('')}`;
    box.hidden = false;
    box.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => { ui.hl = ui.hl === b.dataset.hl ? null : b.dataset.hl; overlay(); });
  }
  const snapGlyph = (k, u) => { const r = 7 * u;
    return k === 'end' ? `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}"/>` : k === 'cross' ? `<path d="M${-r},${-r}L${r},${r}M${-r},${r}L${r},${-r}"/>`
      : k === 'on' ? `<path d="M0,${-r}L${r},0L0,${r}L${-r},0Z"/>` : `<circle r="${r}"/>`; };
  const toPdf = e => { const r = $('#ov').getBoundingClientRect(); const [x, y] = vp1.convertToPdfPoint((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H); return { x, y }; };
  /* 測る：点を決める（q は吸い付いた点、p は指の点） */
  function measureAt(p, q) {
    if (!pend) { pend = { ...q, raw: p }; hint(); overlay(); return; }
    q = alignOnSeg(q, pend);                            // 壁の途中なら、1点目からまっすぐの所へ
    if (Math.hypot(q.x - pend.x, q.y - pend.y) < 1e-3) return;
    const d = { id: uid(), a: { x: pend.x, y: pend.y }, b: { x: q.x, y: q.y } };
    const rawDir = dimDir(pend.raw, p);                 // 指でほぼ横・縦に押したら、吸い付いた所が少しずれても横・縦の寸法にする
    d.dir = rawDir !== 'a' ? rawDir : dimDir(d.a, d.b); d.off = 0;
    dims().push(d); pend = null; save(); overlay();
    hint(`${dimMM(d, f.N)}mm を書き足しました（2点目：${SNAP_NAME[q.kind]}）。続けて測れます。`);
  }
  $('#ov').addEventListener('click', async e => {
    const g = e.target.closest('.mk, .dim');
    if (g && ui.mode !== 'measure') { ui.sel = g.dataset.id; sheet(); overlay(); return; }
    if (ui.mode === 'view') { ui.sel = null; $('#sheet').hidden = true; overlay(); return; }
    const p = toPdf(e);
    if (ui.mode === 'measure') { const ix = await idxP; if (old() || ui.mode !== 'measure') return; measureAt(p, ix ? snapLayered(ix, p, SNAP_PX * pxPt()) : { ...p, kind: 'free' }); return; }
    marks().push({ id: uid(), type: ui.mode, x: p.x, y: p.y }); save(); overlay();
  });

  /* 虫めがね（測る時）：押したままにすると、指の下を大きくして見せる。指をずらして合わせ、離すとそこに決まる */
  const LOUPE = 150, LZ = 3, LONG_MS = 250;
  let IDX = null; idxP.then(x => { IDX = x; });
  let lp = null;
  const lcv = $('#loupe'), lg = lcv.getContext('2d');
  function loupeAt(cx, cy) {
    const cv = $('#cv'), r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const fx = cx - r.left, fy = cy - r.top;                                       // 指の点（キャンバスの上の画面 px）
    const p = toPdf({ clientX: cx, clientY: cy });
    let q = IDX ? snapLayered(IDX, p, SNAP_PX * pxPt()) : { ...p, kind: 'free' };
    if (pend) q = alignOnSeg(q, pend);
    lp.p = p; lp.q = q;
    /* 置き場所：指の上。上に入らない時は下 */
    let top = cy - LOUPE - 48; if (top < 8) top = cy + 48;
    lcv.style.left = Math.max(6, Math.min(window.innerWidth - LOUPE - 6, cx - LOUPE / 2)) + 'px'; lcv.style.top = top + 'px';
    if (lcv.width !== LOUPE * dpr || lcv.height !== LOUPE * dpr) { lcv.width = LOUPE * dpr; lcv.height = LOUPE * dpr; }
    /* 真ん中に見せる所：吸い付いた点（離すと決まる所）。吸い付かない時は指の点 */
    const sx = r.width / W, toCss = pt => { const [vx, vy] = vp1.convertToViewportPoint(pt.x, pt.y); return [vx * sx, vy * sx]; };
    const [ox, oy] = q.kind !== 'free' ? toCss(q) : [fx, fy];
    const k = cv.width / r.width, src = LOUPE / LZ;                                 // キャンバスの画素 / 画面 px
    lg.setTransform(1, 0, 0, 1, 0, 0); lg.fillStyle = '#fff'; lg.fillRect(0, 0, lcv.width, lcv.height);
    lg.drawImage(cv, (ox - src / 2) * k, (oy - src / 2) * k, src * k, src * k, 0, 0, lcv.width, lcv.height);
    lg.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toL = pt => { const [x, y] = toCss(pt); return [(x - ox) * LZ + LOUPE / 2, (y - oy) * LZ + LOUPE / 2]; };
    if (pend) { const a = toL(pend), b = toL(q); lg.strokeStyle = '#d4002a'; lg.lineWidth = 1.5; lg.setLineDash([4, 3]); lg.beginPath(); lg.moveTo(a[0], a[1]); lg.lineTo(b[0], b[1]); lg.stroke(); lg.setLineDash([]); }
    lg.strokeStyle = 'rgba(0,0,0,.45)'; lg.lineWidth = 1; lg.beginPath(); lg.moveTo(LOUPE / 2, 0); lg.lineTo(LOUPE / 2, LOUPE); lg.moveTo(0, LOUPE / 2); lg.lineTo(LOUPE, LOUPE / 2); lg.stroke();   // 決まる所の十字
    if (q.kind !== 'free') { const gx = (fx - ox) * LZ + LOUPE / 2, gy = (fy - oy) * LZ + LOUPE / 2;   // 指の点（薄い丸）。外に出る時は描かない
      if (gx > 0 && gx < LOUPE && gy > 0 && gy < LOUPE) { lg.strokeStyle = 'rgba(29,95,140,.7)'; lg.lineWidth = 1.5; lg.beginPath(); lg.arc(gx, gy, 5, 0, Math.PI * 2); lg.stroke(); } }
    if (q.kind !== 'free') {                                                       // 吸い付く所の印
      const [x, y] = toL(q), m = 7; lg.strokeStyle = '#ff8a00'; lg.lineWidth = 2.5; lg.beginPath();
      if (q.kind === 'end') lg.rect(x - m, y - m, 2 * m, 2 * m); else if (q.kind === 'cross') { lg.moveTo(x - m, y - m); lg.lineTo(x + m, y + m); lg.moveTo(x - m, y + m); lg.lineTo(x + m, y - m); } else { lg.moveTo(x, y - m); lg.lineTo(x + m, y); lg.lineTo(x, y + m); lg.lineTo(x - m, y); lg.closePath(); }
      lg.stroke();
    }
    const len = pend ? `　${dimMM({ a: pend, b: q, dir: dimDir(pend.raw || pend, p) !== 'a' ? dimDir(pend.raw || pend, p) : dimDir(pend, q) }, f.N)}mm` : '';
    hint(`${pend ? '2点目' : '1点目'}：${SNAP_NAME[q.kind]}${len}。指を離すと決まります。`);
  }
  const ov = $('#ov');
  ov.addEventListener('touchstart', e => {
    if (ui.mode !== 'measure' || e.touches.length !== 1) { if (lp) { clearTimeout(lp.timer); lp = null; lcv.hidden = true; } return; }
    const t = e.touches[0]; lp = { x0: t.clientX, y0: t.clientY, cx: t.clientX, cy: t.clientY, on: false };
    lp.timer = setTimeout(() => { if (!lp) return; lp.on = true; lcv.hidden = false; loupeAt(lp.cx, lp.cy); }, LONG_MS);
  }, { passive: true });
  ov.addEventListener('touchmove', e => {
    if (!lp) return; const t = e.touches[0]; lp.cx = t.clientX; lp.cy = t.clientY;
    if (!lp.on) { if (Math.hypot(lp.cx - lp.x0, lp.cy - lp.y0) > 10) { clearTimeout(lp.timer); lp = null; } return; }   // 動かした＝図面を動かしている
    e.preventDefault(); loupeAt(lp.cx, lp.cy);
  }, { passive: false });
  const endLoupe = (e, place) => {
    if (!lp) return; clearTimeout(lp.timer);
    if (lp.on) { e.preventDefault(); lcv.hidden = true; if (place && lp.q) measureAt(lp.p, lp.q); else hint(); }
    lp = null;
  };
  ov.addEventListener('touchend', e => endLoupe(e, true), { passive: false });
  ov.addEventListener('touchcancel', e => endLoupe(e, false), { passive: false });
  function sheet() {
    const sh = $('#sheet'), m = marks().find(x => x.id === ui.sel), d = dims().find(x => x.id === ui.sel);
    if (d) {
      sh.hidden = false;
      sh.innerHTML = `<b>寸法 ${dimMM(d, f.N)}mm</b><small>${{ h: '横', v: '縦', a: '斜め' }[d.dir]}の寸法</small>
        <div class="row"><button id="dup">線を${d.dir === 'v' ? '右' : '上'}へ</button><button id="ddn">線を${d.dir === 'v' ? '左' : '下'}へ</button><button id="ddir">縦・横・斜めを変える</button>
        <button id="ddel" class="danger">消す</button><button id="dclose" class="ghost">閉じる</button></div>`;
      const step = mmPt(DIM_STYLE.step);
      $('#dup').onclick = () => { d.off = (d.off || 0) + step; save(); overlay(); };
      $('#ddn').onclick = () => { d.off = (d.off || 0) - step; save(); overlay(); };
      $('#ddir').onclick = () => { d.dir = { h: 'v', v: 'a', a: 'h' }[d.dir]; d.off = 0; save(); sheet(); overlay(); };
      $('#ddel').onclick = () => { P.dims[f.id] = dims().filter(x => x !== d); ui.sel = null; save(); sh.hidden = true; overlay(); };
      $('#dclose').onclick = () => { ui.sel = null; sh.hidden = true; overlay(); };
      return;
    }
    if (!m) { sh.hidden = true; return; }
    const anyLabel = marks().some(q => q.type === 'ps' && (q.sys || []).length);
    const psNote = r => r.psBy === 'mismatch' ? `<br>${r.drain}が通ると書いてある PS が無いので、一番近い PS にしています`
      : (r.psBy === 'label' ? `<br>「${r.drain}」が通ると書いてある PS につないでいます` : r.psBy === 'free' && anyLabel ? '<br>通る管が書いていない PS につないでいます（仮のつなぎ先）' : '')
        + (r.nearPs ? `（一番近い PS は ${fmt(r.nearLen)}m ですが、${r.drain}が通らないので使っていません）` : '');
    const cand = isCandidate(m), unk = cand && isUnknown(m), okable = marks().filter(x => isCandidate(x) && !isUnknown(x)), nUnk = marks().filter(x => isCandidate(x) && isUnknown(x)).length;
    const r = unk ? null : pipeRuns(cand ? [...adopted(marks()), m] : adopted(marks()), f.N).rows.find(x => x.id === m.id);
    sh.hidden = false;
    const fxm = !!KINDS[m.type], rname = fxm && rooms ? markRoom({ ...m, room: null }, rooms.rooms, f.N) : null;
    if (fxm && !rooms) roomsOf(f).then(r => { if (old() || !r) return; rooms = r; if (ui.sel === m.id && !$('#sheet').hidden) sheet(); });
    sh.innerHTML = `<b>${esc(markName(m))}</b>${m.auto ? `<small>（図面の${fxm ? '絵' : '文字'}から置いた印${m.why ? '：' + esc(m.why) : ''}）</small>` : ''}
      ${unk ? '<div class="note warn">種類が分からない候補です。配管・見積もりには入っていません。下で種類を選ぶと入ります。器具でなければ消してください。</div>'
        : cand ? '<div class="note warn">まだ確かめていない候補です。配管・見積もりには入っていません。合っていれば「これでよし」、違えば種類を直すか消してください。</div>' : ''}
      ${r ? `<div class="note">${cand ? 'よしにすると：' : ''}${r.hot ? '給水・給湯' : '給水'} ${r.supply == null ? '給水元がありません' : fmt(r.supply) + 'm'}／排水（${r.drain}） ${r.drainLen == null ? 'PS がありません' : fmt(r.drainLen) + 'm'}${psNote(r)}</div>` : ''}
      ${m.type === 'ps' ? `<div class="rpick psrow">この PS に通る排水 ${DRAINS.map(d => `<label><input type="checkbox" class="psys" value="${d}"${(m.sys || []).includes(d) ? ' checked' : ''}> ${d}</label>`).join(' ')}</div>
        <div class="note">${m.sysBy === 'hand' ? '手で選びました。' : (m.sys || []).length ? '図面の PS の横の文字から読みました。' : ''}${(m.sys || []).length ? '器具の排水は、その管が通る PS（何も選んでいない PS も）の中で一番近い所に流します。' : '何も選んでいない時は、どの排水もこの PS に流せる物として数えます。'}</div>` : ''}
      ${fxm ? `<label class="rpick">部屋 <select id="mroom"><option value="">${rooms ? (rname ? `図面から：${esc(rname)}` : '図面から：分かりません') : '図面から（探しています…）'}</option>${[...new Set([...(rooms ? rooms.rooms.map(r => r.name) : []), ...(m.room ? [m.room] : [])])].map(n => `<option${n === m.room ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
      ${cand && (!unk || okable.length) ? `<div class="row">${unk ? '' : '<button id="mok" class="on">これでよし</button>'}${okable.length > (unk ? 0 : 1) ? `<button id="mokall">種類の分かる候補を全部よしにする（${okable.length}個）</button>` : ''}</div>` : ''}
      <div class="row">${KINDS[m.type] ? `<button id="ons" class="${m.onsen ? 'on' : ''}">温泉の排水にする</button><select id="ty">${unk ? '<option value="" selected>種類を選んでください</option>' : ''}${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${!unk && k === m.type ? ' selected' : ''}>${v.name}</option>`).join('')}</select>` : ''}
      <button id="mdel" class="danger">消す</button><button id="mclose" class="ghost">閉じる</button></div>`;
    /* 人が確かめた印になるのは「これでよし」と、種類を選んだ時だけ（人が置き直しても消さない）。部屋・温泉を直しただけでは候補のまま（Codex の再測定） */
    if ($('#mok')) $('#mok').onclick = () => { adopt(m); save(); sheet(); overlay(); };
    if ($('#mokall')) $('#mokall').onclick = () => { if (!confirm(`この図面の、種類の分かる候補 ${okable.length} 個を、全部よしにしますか？配管・見積もりに入ります。${nUnk ? `\n種類が分からない候補 ${nUnk} 個は、そのまま残します。` : ''}`)) return; okable.forEach(adopt); save(); sheet(); overlay(); };
    if ($('#ons')) $('#ons').onclick = () => { m.onsen = !m.onsen; save(); sheet(); overlay(); };
    if ($('#ty')) $('#ty').onchange = e => { if (!e.target.value) return; m.type = e.target.value; adopt(m); save(); sheet(); overlay(); };
    document.querySelectorAll('#sheet .psys').forEach(c => c.onchange = () => { m.sys = [...document.querySelectorAll('#sheet .psys:checked')].map(x => x.value); m.sysBy = 'hand'; save(); sheet(); overlay(); });   // 全部外した時も「手で決めた」として残す
    if ($('#mroom')) $('#mroom').onchange = e => { if (e.target.value) m.room = e.target.value; else delete m.room; save(); sheet(); overlay(); };
    $('#mdel').onclick = () => { P.marks[f.id] = marks().filter(x => x !== m); ui.sel = null; save(); sh.hidden = true; overlay(); };
    $('#mclose').onclick = () => { ui.sel = null; sh.hidden = true; overlay(); };
  }
  /* 見つけた部屋の一覧（試し） */
  function roomSheet() {
    const sh = $('#sheet'); ui.sel = null; sh.hidden = false;
    if (!rooms) { sh.innerHTML = '<b>部屋を探せませんでした</b><div class="row"><button id="rclose" class="ghost">閉じる</button></div>'; $('#rclose').onclick = () => { sh.hidden = true; }; return; }
    const sum = rooms.rooms.reduce((a, r) => a + r.area, 0);
    sh.innerHTML = `<b>部屋 ${rooms.rooms.length} 室（試し）</b><small>壁の太い線で囲まれた所に、部屋名の文字を合わせました。見つからない部屋は、そのまわりだけ細い線も使って探しました。家具は広さから引いていません。</small>
      <ol class="rlist">${rooms.rooms.map(r => `<li>${esc(r.name)}　${fmt(r.area)}㎡${r.multi ? '<span class="warn">（名前が2つ以上：仕切りが読めていないかもしれません）</span>' : ''}${r.split ? `<span class="warn">（「${esc(r.split)}」を${r.closed ? '、壁に届いていない仕切りを伸ばして分けました。PS は入れていません' : '細い線で分けました'}）</span>` : r.thin ? '<span class="warn">（細い線で囲まれた所です。確かめてください）</span>' : ''}${r.mixed && r.mixed.length ? `<span class="warn">（部屋の中に「${esc(r.mixed.join('・'))}」の文字があります。分けられていないかもしれません。確かめてください）</span>` : ''}</li>`).join('')}</ol>
      <div class="note">合計 ${fmt(sum)}㎡${rooms.missing.length ? `／区画が見つからない部屋名：${rooms.missing.map(esc).join('・')}` : ''}${rooms.unnamed ? `／名前の無い区画 ${rooms.unnamed} 個（部屋かどうか分かりません）` : ''}</div>
      <div class="row"><button id="rclose" class="ghost">閉じる</button></div>`;
    $('#rclose').onclick = () => { sh.hidden = true; };
  }
  /* PDF に書き出す（印刷・共有） */
  function exportSheet() {
    const sh = $('#sheet'); ui.sel = null; overlay(); sh.hidden = false;
    sh.innerHTML = `<b>PDF に書き出す</b><small>寸法 ${dims().length} か所</small>
      <label class="chk"><input type="checkbox" id="xm" checked> 器具・PS・給水元の印も入れる</label>
      <label class="chk"><input type="checkbox" id="xl"> 配管の点線も入れる</label>
      <div class="row"><button id="xgo" class="on">書き出す</button><button id="xclose" class="ghost">閉じる</button></div>`;
    $('#xclose').onclick = () => { sh.hidden = true; };
    $('#xgo').onclick = async () => {
      const go = $('#xgo'), opt = { marks: $('#xm').checked, pipes: $('#xl').checked }, pname = P.name;
      go.disabled = true; go.textContent = '作っています…';
      try {
        const { planPdf } = await import('./export.js');
        const bytes = new Uint8Array(await (await getFile(f.id)).arrayBuffer());
        const out = await planPdf(bytes, { dims: dims(), marks: adopted(marks()), rows: pipeRuns(adopted(marks()), f.N).rows, N: f.N, opt });   // 確かめていない候補は書き出さない
        if (old()) return;                               // 別の画面へ移った
        const name = `${pname}_${f.name.replace(/\.pdf$/i, '')}_寸法入り.pdf`, file = new File([out], name, { type: 'application/pdf' });
        if (appShare()) await shareInApp(file, name);
        else if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: name }); }
          catch (e) {
            if (e && e.name !== 'AbortError') {          // 作るのに時間がかかると、iPhone は共有の画面を出してくれない。もう一度押してもらう
              sh.innerHTML = '<b>PDF ができました</b><small>下のボタンを押すと、共有・保存の画面が出ます。</small><div class="row"><button id="xsh" class="on">共有・保存</button><button id="xclose" class="ghost">閉じる</button></div>';
              $('#xclose').onclick = () => { sh.hidden = true; };
              $('#xsh').onclick = async () => { try { await navigator.share({ files: [file], title: name }); } catch (e2) { if (e2 && e2.name !== 'AbortError') saveFile(file, name); } sh.hidden = true; };
              return;
            }
          }
        } else saveFile(file, name);
        sh.hidden = true;
      } catch (err) { console.error(err); toast('PDF を作れませんでした'); go.disabled = false; go.textContent = '書き出す'; }
    };
  }
  if (ui.sel) sheet(); else if (ui.rooms) roomSheet();
  await draw(false); if (old()) return;
  window.onresize = () => { if ($('#pwrap')) draw(true); };
}

/* ---------- ④集計 ---------- */
function totals() {
  const eqFiles = Object.fromEntries(P.files.filter(f => f.kind === 'eq').map(f => [f.id, f]));
  const equip = (P.equip || []).filter(r => r.water).map(r => { const rooms = eqFiles[r.fileId] ? (eqFiles[r.fileId].rooms || 1) : 1; return { ...r, rooms, total: (r.qty || 0) * rooms }; });
  /* 確かめていない候補（点線の丸）は、配管・見積もり・部屋ごとに入れない */
  const plans = P.files.filter(f => f.kind === 'plan').map(f => { const ms = adopted(P.marks[f.id]); return { f, ...pipeRuns(ms, f.N), marks: ms, cand: (P.marks[f.id] || []).filter(isCandidate).length, unk: (P.marks[f.id] || []).filter(m => isCandidate(m) && isUnknown(m)).length }; });
  const pipe = Object.fromEntries(SYSTEMS.map(s => [s, plans.reduce((t, p) => t + p.total[s], 0)]));
  return { equip, plans, pipe };
}

function sumView(el) {
  const { equip, plans, pipe } = totals();
  const mat = P.materials || {};
  const sel = P.pipeSel || (P.pipeSel = {});
  const list = priceList(loadPrices()), est = estimate({ equip, pipe, list, pipeSel: sel });
  const groups = [...new Set(est.lines.map(l => l.group))];
  const opts = (cat, cur, blank) => `${blank ? `<option value=""${cur ? '' : ' selected'}>使わない</option>` : ''}${list.filter(p => p.cat === cat).map(p => `<option value="${esc(p.id)}"${p.id === cur ? ' selected' : ''}>${esc(p.name)}${p.spec ? ' ' + esc(p.spec) : ''}${p.code ? ' ' + esc(p.code) : ''}（${yen(p.price)}円/${esc(p.unit)}）</option>`).join('')}`;
  const pick = (s, k, cur, cat, blank) => `<select data-pipe="${esc(s)}|${k}">${opts(cat, cur, blank)}</select>`;
  /* 器具の行：本体の品目を選び直す（器具表の行の priceId に覚える） */
  const bodySel = l => (l.rowId ? `<select data-body="${esc(l.rowId)}" class="bsel">${opts('body', l.id, false)}</select>` : esc(l.name));
  /* 器具表の数と、平面図に置いた印の数を種類ごとに比べる（入れ忘れ・置き忘れの確かめ） */
  const cmp = {};
  equip.forEach(r => { if (['tap', 'other'].includes(r.kind)) return; (cmp[r.kind] || (cmp[r.kind] = { eq: 0, plan: 0 })).eq += r.total; });
  plans.forEach(p => p.marks.forEach(m => { if (!KINDS[m.type] || ['tap', 'other'].includes(m.type)) return; (cmp[m.type] || (cmp[m.type] = { eq: 0, plan: 0 })).plan++; }));
  const anyEq = P.files.some(f => f.kind === 'eq');
  el.innerHTML = `<section class="pad">
    <h2>器具（衛生器具表から）</h2>
    ${equip.length ? `<div class="tw"><table class="sum"><thead><tr><th>場所</th><th>器具</th><th>メーカー・品番</th><th>温泉</th><th>1部屋</th><th>部屋</th><th>合計</th></tr></thead><tbody>
      ${equip.map(r => `<tr><td>${esc(jaPart(r.loc))}</td><td>${esc(jaPart(r.item))}</td><td>${esc(jaPart(r.maker))} ${esc(r.code)}</td><td>${isOnsen(r) ? '温泉' : ''}</td><td class="n">${r.qty}</td><td class="n">${r.rooms}</td><td class="n"><b>${r.total}</b></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="note">まだありません。①図面 で衛生器具表の PDF を入れるか、②器具表 で手で足してください。</p>'}
    ${plans.some(p => p.cand) ? `<p class="note warn">③平面図 に、まだ確かめていない器具の候補（点線の丸）が ${plans.reduce((t, p) => t + p.cand, 0)} 個あります${plans.some(p => p.unk) ? `（そのうち種類が分からない物 ${plans.reduce((t, p) => t + p.unk, 0)} 個）` : ''}。下の数・配管・見積もり・部屋ごとの表には入っていません。${(() => { const c = plans.reduce((t, p) => t + p.cand, 0), u = plans.reduce((t, p) => t + p.unk, 0); return u >= c ? '③平面図 で「？」の付いた印をタップして、種類を選んでください。' : u ? '③平面図 で印をタップして「これでよし」にしてください。「？」の付いた印は、種類を選んでください。' : '③平面図 で印をタップして「これでよし」にしてください。'; })()}</p>` : ''}
    ${Object.keys(cmp).length ? `<h2>器具表と平面図の数の比べ</h2><div class="tw"><table class="sum"><thead><tr><th>種類</th><th>器具表</th><th>平面図の印</th><th></th></tr></thead><tbody>
      ${Object.entries(cmp).map(([k, c]) => `<tr><td>${KINDS[k].name}</td><td class="n">${anyEq ? c.eq : '—'}</td><td class="n">${tally(c.plan, 3)}${c.plan}</td><td>${anyEq && c.eq !== c.plan ? '<span class="warn">合っていません</span>' : ''}</td></tr>`).join('')}
    </tbody></table></div><p class="note">器具表の数は「1部屋の数 × 部屋の数」、平面図は入れた平面図すべての印の数です。平面図が全部の部屋の分そろっていない時は合いません。</p>` : ''}

    <h2>部屋ごと（平面図の印から）</h2><div id="byroom"><p class="note">部屋を探しています…</p></div>

    <h2>配管の目安（平面図から）</h2>
    <p class="note">給水・給湯は一番近い給水元から、排水は一番近い PS まで、縦と横の距離を足した長さです。天井裏・床下・立ち上がりの分は入っていません。</p>
    ${plans.map(p => `<h3>${esc(p.f.name)}<small>1/${p.f.N}</small></h3>${p.rows.length ? `<div class="tw"><table class="sum"><thead><tr><th>#</th><th>器具</th><th>給水・給湯</th><th>排水</th></tr></thead><tbody>
      ${p.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${r.name}</td><td class="n">${r.supply == null ? '<span class="warn">給水元なし</span>' : fmt(r.supply) + 'm' + (r.hot ? '' : '（水だけ）')}</td><td class="n">${r.drainLen == null ? '<span class="warn">PSなし</span>' : `${r.drain} ${fmt(r.drainLen)}m`}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="note">器具の印がまだありません。③平面図 で置いてください。</p>'}`).join('') || '<p class="note">平面図がありません。</p>'}

    <h2>配管の材料（単価表から）</h2>
    <div class="tw"><table class="sum"><thead><tr><th>配管</th><th>長さの目安</th><th>管</th><th>保温材</th></tr></thead><tbody>
      ${SYSTEMS.map(s => { const d = { ...SYS_PIPE[s], ...(sel[s] || {}) };
        return `<tr><td>${s}</td><td class="n">${fmt(pipe[s])}m</td><td>${pick(s, 'pipe', d.pipe, 'pipe', false)}</td><td>${pick(s, 'ins', d.ins, 'sup', true)}</td></tr>`; }).join('')}
    </tbody></table></div>
    ${mat && Object.values(mat).some(Boolean) ? `<p class="note">前に書いた材料のメモ：${SYSTEMS.filter(s => mat[s]).map(s => `${s}＝${esc(mat[s])}`).join('／')}</p>` : ''}

    <h2>見積もり（税抜・目安）<small><a href="#/prices">単価表</a>の値段で計算</small></h2>
    ${est.lines.length ? `<div class="tw"><table class="sum est"><thead><tr><th>品目</th><th>数</th><th>単価</th><th>金額</th></tr></thead><tbody>
      ${groups.map(g => `<tr class="grp"><td colspan="4">${g}</td></tr>${est.lines.filter(l => l.group === g).map(l => `<tr class="${l.zero ? 'zero' : ''}"><td>${l.group === '器具' ? bodySel(l) : esc(l.name)}${l.spec ? `<small>${esc(l.spec)}</small>` : ''}${l.note ? `<small>${esc(l.note)}</small>` : ''}</td>
        <td class="n">${fmt(l.qty, l.unit === 'm' ? 1 : 0)}${esc(l.unit)}</td><td class="n">${l.zero ? '<span class="warn">値段なし</span>' : yen(l.price)}</td><td class="n">${yen(l.amount)}</td></tr>`).join('')}`).join('')}
      <tr class="tot"><td colspan="3">合計（税抜）</td><td class="n">${yen(est.total)}</td></tr>
      <tr><td colspan="3">消費税（10%）</td><td class="n">${yen(est.tax)}</td></tr>
      <tr class="tot"><td colspan="3">合計（税込）</td><td class="n">${yen(est.total + est.tax)}</td></tr>
    </tbody></table></div>
    <p class="note">器具の本体は、品番が単価表と合えばその品目、合わなければ器具の種類で当てています。違う時は品目を選び直してください。取付の手間・接続部材は器具の種類ごとにまとめています。配管の長さは目安なので、金額も目安です。継手・支持金具は入っていません。${est.zero ? `<span class="warn">値段の無い品目が ${est.zero} 行あります。単価表で値段を入れてください。</span>` : ''}</p>` : '<p class="note">器具か配管の長さが入ると、ここに金額が出ます。</p>'}
    <button id="csv" class="primary">表計算の形（CSV）で書き出す</button></section>`;
  /* 部屋ごと：図面から部屋を探してから出す（図面を読むのに少しかかる） */
  let roomRows = null;
  (async () => {
    const rs = await Promise.all(plans.map(p => roomsOf(p.f).catch(() => null)));
    const box = el.querySelector('#byroom'); if (!box || !box.isConnected) return;
    roomRows = byRoom({ plans: plans.map((p, i) => ({ key: p.f.id, name: p.f.name, marks: p.marks, rows: p.rows, rooms: rs[i] && rs[i].rooms, N: p.f.N })), list, equip, pipeSel: sel });
    if (!roomRows.length) { box.innerHTML = `<p class="note">${plans.some(p => p.cand) ? '確かめた器具の印がまだありません。③平面図 で候補をタップして「これでよし」にするか、図面をタップして置いてください。' : '器具の印がまだありません。③平面図 で置いてください。'}</p>`; return; }
    const many = plans.length > 1, sum = k => roomRows.reduce((t, g) => t + g[k], 0);
    box.innerHTML = `<div class="tw"><table class="sum"><thead><tr>${many ? '<th>図面</th>' : ''}<th>部屋</th><th>器具</th><th>器具の金額</th><th>配管</th><th>配管の金額</th><th>合計</th></tr></thead><tbody>
      ${roomRows.map(g => `<tr>${many ? `<td>${esc(g.plan)}</td>` : ''}<td>${g.room === NO_ROOM ? `<span class="warn">${NO_ROOM}</span>` : esc(g.room)}</td>
        <td>${Object.entries(g.n).map(([k, c]) => `${KINDS[k].name} ${c}`).join('・')}</td><td class="n">${yen(g.fx)}</td>
        <td>${Object.entries(g.pipe).filter(([, v]) => v > 0).map(([s2, v]) => `${s2} ${fmt(v)}m`).join('・') || '—'}</td><td class="n">${yen(g.pipeAmt)}</td><td class="n"><b>${yen(g.total)}</b></td></tr>`).join('')}
      <tr class="tot"><td colspan="${many ? 3 : 2}">合計（${sum('count')} 個）</td><td class="n">${yen(sum('fx'))}</td><td></td><td class="n">${yen(sum('pipeAmt'))}</td><td class="n">${yen(sum('total'))}</td></tr>
    </tbody></table></div>
    <p class="note">③平面図 の器具の印を、図面から探した部屋に分けました。部屋が違う時は、③平面図 で印をタップして部屋を選び直してください。器具の金額は、1個あたり「本体＋接続部材＋取付の手間」（本体は、器具表に同じ種類の器具があればその品目）です。下の見積もりは器具表の数で計算するので、合わない時があります。継手・支持金具は入っていません。</p>`;
  })();
  el.querySelectorAll('[data-pipe]').forEach(i => i.onchange = () => { const [s, k] = i.dataset.pipe.split('|'); (P.pipeSel[s] || (P.pipeSel[s] = {}))[k] = i.value; save(); sumView(el); });
  el.querySelectorAll('[data-body]').forEach(i => i.onchange = () => { const r = P.equip.find(x => x.id === i.dataset.body); if (r) { r.priceId = i.value; save(); sumView(el); } });
  $('#csv').onclick = () => {
    const L = [];
    L.push(['器具（衛生器具表から）'], ['場所', '器具', 'メーカー', '品番', '温泉に使う', '1部屋の数', '部屋の数', '合計']);
    equip.forEach(r => L.push([jaPart(r.loc), jaPart(r.item), jaPart(r.maker), r.code, isOnsen(r) ? '○' : '', r.qty, r.rooms, r.total]));
    if (roomRows && roomRows.length) {
      L.push([], ['部屋ごと（平面図の印から）'], ['図面', '部屋', '器具', '器具の数', '器具の金額', '配管の長さ（m）', '配管の金額', '合計']);
      roomRows.forEach(g => L.push([g.plan, g.room, Object.entries(g.n).map(([k, c]) => `${KINDS[k].name} ${c}`).join('・'), g.count, g.fx, Object.entries(g.pipe).filter(([, v]) => v > 0).map(([s2, v]) => `${s2} ${fmt(v)}`).join('・'), g.pipeAmt, g.total]));
    }
    L.push([], ['配管の目安（m）'], ['図面', '#', '器具', '給水・給湯', '排水の種類', '排水']);
    plans.forEach(p => p.rows.forEach((r, i) => L.push([p.f.name, i + 1, r.name, fmt(r.supply), r.drain, fmt(r.drainLen)])));
    L.push([], ['見積もり（税抜・目安）'], ['分け', '品名', '規格', '品番', 'メモ', '数', '単位', '単価', '金額']);
    est.lines.forEach(l => L.push([l.group, l.name, l.spec, l.code, l.note, l.qty, l.unit, l.price, l.amount]));
    L.push(['', '合計（税抜）', '', '', '', '', '', '', est.total], ['', '消費税（10%）', '', '', '', '', '', '', est.tax], ['', '合計（税込）', '', '', '', '', '', '', est.total + est.tax]);
    download(csvText(L), `${P.name}_水道.csv`);
  };
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js');
route();
