/* 画面の部品をこの端末に控えて、電波が無くても開けるようにする。変更したら VERSION を上げる */
const VERSION = '2026-12-25.1';
const FILES = ['./', './index.html', './css/app.css', './manifest.webmanifest', './js/app.js', './js/store.js', './js/pdfvec.js', './js/eqlist.js', './js/takeoff.js', './js/snap.js', './js/dims.js', './js/prices.js', './js/prices-data.js', './js/export.js', './vendor/pdf-lib/pdf-lib.esm.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs', './js/rooms.js', './js/polyfaces.js', './js/samefile.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => { if (e.request.method !== 'GET') return; e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => { if (res.ok && new URL(e.request.url).origin === location.origin) { const cp = res.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); } return res; }))); });
