/* 保存（IndexedDB）。案件は JSON、図面の PDF はそのままのファイルで別に持つ */
const DB = 'shinchiku-suido', VER = 1;
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, VER);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' }); if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };

export const listProjects = () => tx('projects', 'readonly', s => s.getAll()).then(a => (a || []).sort((x, y) => (y.updated || 0) - (x.updated || 0)));
export const getProject = id => tx('projects', 'readonly', s => s.get(id));
export const putProject = p => tx('projects', 'readwrite', s => s.put({ ...p, updated: Date.now() }));
export const delProject = async p => { for (const f of p.files || []) await delFile(f.id); return tx('projects', 'readwrite', s => s.delete(p.id)); };
export const putFile = (id, blob) => tx('files', 'readwrite', s => s.put(blob, id));
export const getFile = id => tx('files', 'readonly', s => s.get(id));
export const delFile = id => tx('files', 'readwrite', s => s.delete(id));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
