/* 模擬の iPhone（シミュレーター）での動作確認。build-ipa.yml だけが使い、配るアプリには入れない */
const o = { 開き方: location.protocol }, wait = ms => new Promise(r => setTimeout(r, ms));
const errs = o.エラー = [], ce = console.error; console.error = (...a) => { errs.push(a.map(x => x && x.message || String(x)).join(' ').slice(0, 300)); ce(...a); };
addEventListener('error', e => errs.push(String(e.message))); addEventListener('unhandledrejection', e => errs.push(String(e.reason && e.reason.message || e.reason)));
const until = async (f, n = 240) => { for (let i = 0; i < n; i++) { const v = f(); if (v) return v; await wait(250); } return null; };
try {
  location.hash = ''; await wait(500);
  const s = await import('./js/store.js'), before = await s.listProjects();
  o.前からある案件 = before.map(p => p.name);
  if (before.length && before[0].files.length) { const b = await s.getFile(before[0].files[0].id); o.前からある図面の大きさ = b && b.size; }
  const L = await import('./vendor/pdf-lib/pdf-lib.esm.min.js'), d = await L.PDFDocument.create(), g = d.addPage([842, 595]);
  for (const [a, b, c, e] of [[100, 100, 700, 100], [700, 100, 700, 500], [700, 500, 100, 500], [100, 500, 100, 100], [400, 100, 400, 500]]) g.drawLine({ start: { x: a, y: b }, end: { x: c, y: e }, thickness: 2 });
  const file = new File([await d.save()], '動作確認.pdf', { type: 'application/pdf' });
  /* 日本語の字（中に字の形を持たない PDF）が読めるか。対応表（cmaps）をアプリの中から読めているかも、これで分かる */
  const body = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>', '<</Length 45>>stream\nBT /F 20 Tf 20 40 Td <95BD96CA907D> Tj ET     \nendstream', '<</Type/Font/Subtype/Type0/BaseFont/MS-Gothic/Encoding/90ms-RKSJ-H/DescendantFonts[6 0 R]>>', '<</Type/Font/Subtype/CIDFontType2/BaseFont/MS-Gothic/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/DW 1000>>'];
  const raw = '%PDF-1.4\n' + body.map((b, i) => `${i + 1} 0 obj\n${b}\nendobj\n`).join('') + 'trailer<</Root 1 0 R/Size 7>>\n%%EOF';
  const base = new URL('./vendor/pdfjs/', location.href).href, lib = window.pdfjsLib || (window.pdfjsLib = await import(base + 'pdf.min.mjs')), V = await import('./js/pdfvec.js');
  const words = async () => { const doc = await lib.getDocument({ data: new TextEncoder().encode(raw), cMapUrl: base + 'cmaps/', cMapPacked: true }).promise; return (await (await doc.getPage(1)).getTextContent()).items.map(x => x.str).join(''); };
  const race = p => Promise.race([p.catch(e => '失敗：' + e.message), wait(40000).then(() => '40秒待っても返ってこない')]);
  lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  if (!before.length) o.裏のスレッドで読む = await race(words());
  await V.pdfWorker(lib, base); o.アプリの読み方で読む = await race(words());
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
