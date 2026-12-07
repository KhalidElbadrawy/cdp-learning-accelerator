// Initiative repository, in order of preference:
//   server  the web server's shared database (/api/initiatives), so everyone sees the same initiatives
//   shared  the claude.ai artifact's database, when the page runs as an artifact
//   local   this browser's storage
// Each initiative is one document holding its JSON, so field names never collide with storage rules.
import { capability } from './platform.js';
import { normalizeInitiative } from '../engine/initiative.js';

const COLLECTION = 'initiatives';
const LOCAL_KEY = 'cdp-learning-accelerator-v2:initiatives';
export const MAX_DOC_BYTES = 240 * 1024;

function localBackend(storage) {
  const read = () => {
    try { const v = JSON.parse(storage.getItem(LOCAL_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  };
  const write = list => { try { storage.setItem(LOCAL_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };
  return {
    kind: 'local',
    async list() { return read().map(normalizeInitiative).filter(Boolean); },
    async save(init) {
      const list = read().filter(x => x && x.id !== init.id);
      list.push(init);
      if (!write(list)) throw new Error('This browser did not allow saving. Free some space or allow site data.');
    },
    async remove(id) { write(read().filter(x => x && x.id !== id)); },
    subscribe() { return () => {}; }
  };
}

function sharedBackend(db) {
  const col = db.collection(COLLECTION);
  const decode = snap => {
    try { const d = snap.data(); return d && d.json ? normalizeInitiative(JSON.parse(d.json)) : null; } catch (e) { return null; }
  };
  return {
    kind: 'shared',
    async list() { const q = await col.get(); return q.docs.map(decode).filter(Boolean); },
    async save(init) {
      const json = JSON.stringify(init);
      if (json.length > MAX_DOC_BYTES) throw new Error('This initiative is too large to save. Remove unused activities and try again.');
      await col.doc(init.id).set({ json, name: init.needs?.name || '', updatedAt: new Date().toISOString() });
    },
    async remove(id) { await col.doc(id).delete(); },
    // Calls back with the full list whenever another viewer changes an initiative.
    subscribe(cb) {
      try { return col.onSnapshot(q => { if (!q.metadata?.hasPendingWrites) cb(q.docs.map(decode).filter(Boolean)); }, () => {}); }
      catch (e) { return () => {}; }
    }
  };
}

// The web server's shared database. Every save carries the version this browser last loaded; the
// server refuses a save made on top of an older version (code 'conflict'), so nobody silently
// overwrites a colleague. Other people's changes arrive by polling every 15 seconds.
const POLL_MS = 15000;
function err(code, message, extra) { return Object.assign(new Error(message), { code }, extra); }
async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, cache: 'no-store', credentials: 'same-origin', headers: method === 'GET' ? {} : { 'content-type': 'application/json', 'x-cdp-request': '1' }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw err('offline', 'Could not reach the shared database. Check your connection; your changes stay on this screen and save with your next change.'); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 409) throw err('conflict', 'conflict', { current: data.current || null });
  if (res.status === 401) { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('cdp:signed-out')); throw err('signed_out', 'You have been signed out. Sign in again to keep working.'); }
  if (res.status === 403) throw err(data.error === 'no_permission' ? 'no_permission' : 'forbidden', data.message || 'Your account is not allowed to do that. Ask the admin.');
  if (res.status === 413) throw err('too_large', 'This initiative is too large to save. Remove unused activities and try again.');
  if (res.status === 429) throw err('rate_limited', 'Too many saves in a short time. Wait a minute; your changes stay on this screen.');
  throw err('unavailable', 'The shared database is not available right now. Your changes stay on this screen and save with your next change.');
}

function serverBackend() {
  const base = new Map();     // id -> version the copy on this screen is based on
  const decode = item => { const i = normalizeInitiative(item.data); return i ? { init: i, version: item.version } : null; };
  return {
    kind: 'server',
    async list() {
      const { items } = await call('GET', '/api/initiatives');
      const out = (items || []).map(decode).filter(Boolean);
      base.clear(); out.forEach(x => base.set(x.init.id, x.version));
      return out.map(x => x.init);
    },
    async save(init) {
      const json = JSON.stringify(init);
      if (json.length > MAX_DOC_BYTES * 2) throw err('too_large', 'This initiative is too large to save. Remove unused activities and try again.');
      try {
        const { version } = await call('PUT', '/api/initiatives/' + encodeURIComponent(init.id), { data: init, baseVersion: base.has(init.id) ? base.get(init.id) : null });
        base.set(init.id, version);
      } catch (e) {
        if (e.code === 'conflict') {
          const cur = e.current && decode(e.current);
          if (cur) base.set(init.id, cur.version); else base.delete(init.id);
          e.current = cur ? cur.init : null;
        }
        throw e;
      }
    },
    async remove(id) { await call('DELETE', '/api/initiatives/' + encodeURIComponent(id)); base.delete(id); },
    async deleted() { return (await call('GET', '/api/initiatives/deleted')).items || []; },
    async restore(id) {
      const { item } = await call('POST', '/api/initiatives/' + encodeURIComponent(id) + '/restore', {});
      const x = item && decode(item);
      if (!x) throw err('unavailable', 'This initiative could not be restored.');
      base.set(x.init.id, x.version);
      return x.init;
    },
    // Records that the screen now shows the server's copy of an initiative.
    accept(id, version) { base.set(id, version); },
    // cb(list, versions): called when anyone else saves, deletes or restores an initiative.
    subscribe(cb) {
      let last = null, stopped = false, timer = null;
      const poll = async () => {
        if (stopped) return;
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
          try {
            const { items } = await call('GET', '/api/initiatives');
            const sig = (items || []).map(x => x.id + ':' + x.version).sort().join('|');
            if (last !== null && sig !== last) {
              const out = (items || []).map(decode).filter(Boolean);
              cb(out.map(x => x.init), new Map(out.map(x => [x.init.id, x.version])));
            }
            last = sig;
          } catch (e) { /* try again next time */ }
        }
        timer = setTimeout(poll, POLL_MS);
      };
      const onVisible = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); poll(); } };
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      timer = setTimeout(poll, POLL_MS);
      // Seed the signature with what list() returned, so the first poll only reports real changes.
      last = [...base.entries()].map(([id, v]) => id + ':' + v).sort().join('|');
      return () => { stopped = true; clearTimeout(timer); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible); };
    }
  };
}

async function serverAvailable() {
  if (typeof fetch !== 'function' || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return false;
  try { const r = await fetch('/api/storage', { cache: 'no-store' }); return r.ok && !!(await r.json()).shared; } catch (e) { return false; }
}

// Initiatives saved only in this browser (from before shared storage), not yet in the shared list.
export function browserOnlyInitiatives(sharedList, storage) {
  const st = storage || browserStorage();
  let raw = [];
  try { raw = JSON.parse(st.getItem(LOCAL_KEY) || '[]'); } catch (e) { raw = []; }
  const have = new Set(sharedList.map(i => i.id));
  return (Array.isArray(raw) ? raw : []).map(normalizeInitiative).filter(i => i && i.created && !have.has(i.id));
}
export function forgetBrowserCopies(ids, storage) {
  const st = storage || browserStorage();
  try {
    const raw = JSON.parse(st.getItem(LOCAL_KEY) || '[]');
    st.setItem(LOCAL_KEY, JSON.stringify((Array.isArray(raw) ? raw : []).filter(x => x && !ids.includes(x.id))));
  } catch (e) { /* nothing to forget */ }
}

let storageRef = null;
function browserStorage() {
  if (storageRef) return storageRef;
  try { storageRef = window.localStorage; storageRef.getItem('x'); } catch (e) { storageRef = memoryStorage(); }
  return storageRef;
}
function memoryStorage() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; }

export async function createRepository({ storage, timeoutMs } = {}) {
  if (await serverAvailable()) return serverBackend();
  const db = await capability('db', timeoutMs);
  if (db) {
    const shared = sharedBackend(db);
    try { await shared.list(); return shared; } catch (e) { /* not granted or unavailable: fall back */ }
  }
  return localBackend(storage || browserStorage());
}

export const _test = { localBackend, sharedBackend, serverBackend, memoryStorage };
