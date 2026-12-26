/* 保存（IndexedDB）。案件は JSON、図面の PDF はそのままのファイルで別に持つ */
const DB = 'shinchiku-suido', VER = 1;
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, VER);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' }); if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); };
  /* iPhone は、裏に回した後などに保存場所とのつながりを切ることがある。切れたら開き直す（切れたまま使うと、それからの保存が全部できない） */
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; res(r.result); };
  r.onerror = () => { dbp = null; rej(r.error); };
}));
const tx = async (store, mode, fn) => { try { return await run(await open(), store, mode, fn); } catch (e) { if (!e || !['InvalidStateError', 'UnknownError'].includes(e.name)) throw e; dbp = null; return run(await open(), store, mode, fn); } };
const run = (d, store, mode, fn) => new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('保存を途中でやめました')); });

export const listProjects = () => tx('projects', 'readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => (y.updated || 0) - (x.updated || 0)));
export const getProject = id => tx('projects', 'readonly', s => s.get(id));
export const putProject = p => tx('projects', 'readwrite', s => s.put({ ...p, updated: Date.now() }));
export const delProject = async p => { for (const f of p.files || []) await delFile(f.id); return tx('projects', 'readwrite', s => s.delete(p.id)); };
/* PDF は中身（ArrayBuffer）で持つ。ファイルのままだと、iPhone のプライベートブラウズで保存できない。前にファイルのまま入れた物も、そのまま読める */
export const putFile = async (id, blob) => { const buf = await blob.arrayBuffer(); return tx('files', 'readwrite', s => s.put({ buf, type: blob.type || 'application/pdf' }, id)); };
export const getFile = async id => { const v = await tx('files', 'readonly', s => s.get(id)); return v && v.buf ? new Blob([v.buf], { type: v.type }) : v; };
export const delFile = id => tx('files', 'readwrite', s => s.delete(id));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
