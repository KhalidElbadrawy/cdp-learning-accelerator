// Which framework version is in force on screen. New initiatives start on the latest published
// version; an initiative keeps the version it started on (init.catalogVersion; none means the
// built-in framework, version 0) until an admin moves it. Only with the content editor switched on.
import { state, render } from './store.js';
import { api } from '../services/session.js';
import { applyCatalog } from '../engine/catalog.js';

const cache = { 0: null };          // version -> content (null = built-in)
const loading = new Set();
let applied = 0;

export const catalogOn = () => !!(state.features && state.features.contentEditor);

// Loads the latest published version and applies it (before initiatives are read).
export async function loadCurrentCatalog() {
  if (!catalogOn()) return;
  try {
    const cur = await api('GET', '/api/framework/current');
    cache[cur.version] = cur.content;
    state.catalog = { current: cur.version };
    applyCatalog(cur.content); applied = cur.version;
  } catch (e) { state.catalog = { current: 0 }; }
}
// After publishing: the new version becomes the one new initiatives start on.
export function setCurrentCatalog(version, content) {
  cache[version] = content;
  state.catalog = { current: version };
}

// The version a screen should show: the open initiative's, otherwise the latest.
function wanted() {
  const init = state.inits.find(i => i.id === state.activeId) || (state.draft && state.draft.id === state.activeId ? state.draft : null);
  if (init) return Number(init.catalogVersion) || 0;
  return (state.catalog && state.catalog.current) || 0;
}
// Called before every paint: applies the right version, fetching it once if needed.
export function syncCatalog() {
  if (!catalogOn() || !state.catalog) return;
  const v = wanted();
  if (v === applied) return;
  if (v in cache) { applyCatalog(cache[v]); applied = v; return; }
  if (loading.has(v)) return;
  loading.add(v);
  api('GET', '/api/framework/versions/' + v)
    .then(r => { cache[v] = r.content; })
    .catch(() => { cache[v] = cache[state.catalog.current] ?? null; })
    .finally(() => { loading.delete(v); render(); });
}
export const appliedVersion = () => applied;
