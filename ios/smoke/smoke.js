/* 模擬の iPhone（シミュレーター）での動作確認。build-ipa.yml だけが使い、配るアプリには入れない */
const o = { 開き方: location.protocol }, wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, n = 60) => { for (let i = 0; i < n; i++) { const v = f(); if (v) return v; await wait(250); } return null; };
try {
  location.hash = ''; await wait(500);
  const s = await import('./js/store.js'), before = await s.listProjects();
  o.前からある案件 = before.map(p => p.name);
  if (before.length) { const b = await s.getFile(before[0].files[0].id); o.前からある図面の大きさ = b && b.size; }
  const L = await import('./vendor/pdf-lib/pdf-lib.esm.min.js'), d = await L.PDFDocument.create(), g = d.addPage([842, 595]);
  for (const [a, b, c, e] of [[100, 100, 700, 100], [700, 100, 700, 500], [700, 500, 100, 500], [100, 500, 100, 100], [400, 100, 400, 500]]) g.drawLine({ start: { x: a, y: b }, end: { x: c, y: e }, thickness: 2 });
  const file = new File([await d.save()], '動作確認.pdf', { type: 'application/pdf' });
  (await until(() => document.querySelector('#newp'))).click();
  const inp = await until(() => document.querySelector('#fin')), t = new DataTransfer(); t.items.add(file);
  Object.defineProperty(inp, 'files', { value: t.files, configurable: true }); inp.dispatchEvent(new Event('change'));
  o.図面が入った = !!await until(() => document.querySelector('.flist li'));
  const k = document.querySelector('.flist select'); if (k && k.value !== 'plan') { k.value = 'plan'; k.dispatchEvent(new Event('change')); await wait(500); }
  location.hash = location.hash.replace(/files$/, 'plan');
  const cv = await until(() => document.querySelector('#cv')); await wait(2500);
  const q = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < q.length; i += 4) if (q[i] < 120 && q[i + 3] > 200) n++;
  o.平面図に描けた点 = n; const w = document.querySelector('#pwrap').getBoundingClientRect(); o.枠の下と画面の下 = [Math.round(w.bottom), innerHeight];
  document.querySelector('#xp').click(); (await until(() => document.querySelector('#xgo'))).click();
  o.PDFの書き出し = !!await until(() => { const e = document.querySelector('#sheet'); return e && e.hidden; });
} catch (e) { o.失敗 = String(e && e.stack || e); }
await wait(4000);
webkit.messageHandlers.share.postMessage({ name: 'smoke.json', text: JSON.stringify(o) });
