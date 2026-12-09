// App state and persistence. Initiatives live in the repository; the open initiative is edited
// through update(), which saves it (debounced) and re-renders. UI-only state (open panels, tabs,
// filters) lives in `ui` and is never saved.
import { newInitiative, normalizeInitiative } from '../engine/initiative.js';
import { browserOnlyInitiatives } from '../services/storage.js';

const listeners = new Set();
export const state = {
  ready: false, repo: null, repoKind: 'local',
  inits: [], activeId: null, draft: null,
  screen: 'dash', hist: [], ui: {}, toast: null, saving: false, saveError: null,
  // Shared database only: initiatives still saved only in this browser, and recently deleted ones.
  browserOnly: [], deleted: null,
  // Sign-in (only when the server has it): mode 'none' | 'checking' | 'signed-out' | 'signed-in'.
  auth: { mode: 'checking' }, admin: {},
  // The landing page shows first on every visit; once someone enters, reloads in the same tab skip it.
  landing: !seenLanding(),
  // Feature switches reported by the server (features.json).
  features: {},
  // Framework content (content editor on): the latest published version; the editor's working state.
  catalog: null, fx: {},
  // Approval gates (only with sign-in): each initiative's gate states, what waits for this user.
  approvals: { enabled: false, gates: [], byInitiative: {}, waiting: 0, canApprove: false, settings: { overdueDays: 1, escalateDays: 1 } },
  // Rafeeq (AI assistant): on only when Claude is reachable here; results and chat are never saved.
  rafiq: { on: false, results: {}, chat: [], open: false, busy: false, draft: '', partial: '', chatError: null }
};

function seenLanding() { try { return sessionStorage.getItem('cdp-entered') === '1'; } catch (e) { return false; } }
export function leaveLanding() { state.landing = false; try { sessionStorage.setItem('cdp-entered', '1'); } catch (e) { /* private window */ } }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function render() { listeners.forEach(fn => fn(state)); }

// The open initiative: a saved one, or an unsaved draft until Business Needs are saved.
export function active() {
  if (state.draft && state.draft.id === state.activeId) return state.draft;
  return state.inits.find(i => i.id === state.activeId) || null;
}

let toastTimer = null;
export function say(msg) {
  state.toast = msg; render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { state.toast = null; render(); }, 3400);
}

export function setUi(patch) { state.ui = { ...state.ui, ...patch }; render(); }

export function go(screen, { push = true } = {}) {
  if (push && state.screen !== screen) state.hist = [...state.hist.slice(-30), state.screen];
  state.screen = screen;
  state.ui = { ...state.ui, confirmDelete: null, confirmReset: false, userMenu: false, bell: false };
  render();
  if (typeof window !== 'undefined') window.scrollTo?.(0, 0);
}
export function back() {
  const prev = state.hist[state.hist.length - 1];
  state.hist = state.hist.slice(0, -1);
  go(prev || 'dash', { push: false });
}

// Applies fn to the open initiative. Drafts stay unsaved until they are registered (created: true).
// What the signed-in account may do. Without sign-in everything is allowed. The server enforces the
// same rules; this only keeps the screens honest.
export function allowed(perm) {
  const u = state.auth && state.auth.user;
  return !u || u.role === 'admin' || !!(u.permissions && u.permissions[perm]);
}

// Vendor initiatives: every gate goes to the senior reviewer; they approve every gate except the
// Design Document, which the team lead approves.
export const isVendorInit = (s, id) => (s.auth && s.auth.user && s.auth.user.role === 'vendor') || (s.approvals.vendorInitiatives || []).includes(id);
export const reviewerFinal = (s, id, key) => isVendorInit(s, id) && !(s.approvals.leadGates || ['handoff']).includes(key);
export const isVendorUser = s => !!(s.auth && s.auth.user && s.auth.user.role === 'vendor');

// The gate of this initiative that is waiting for approval, if any.
export function pendingGate(id) {
  const st = (state.approvals.byInitiative || {})[id] || {};
  return Object.keys(st).find(k => st[k].status === 'pending' || st[k].status === 'in_review') || null;
}

export function update(fn, { silent = false } = {}) {
  const cur = active();
  if (!cur) return;
  if (cur.created && !allowed('edit')) { say('Your account can view initiatives but not change them. Ask the admin.'); return; }
  if (cur.created && pendingGate(cur.id)) { say('This initiative is waiting for review or approval, so it is read-only until a decision is made or the submission is withdrawn.'); return; }
  const next = { ...fn(cur), updatedAt: new Date().toISOString() };
  if (state.draft && state.draft.id === next.id && !next.created) state.draft = next;
  else {
    state.draft = null;
    const i = state.inits.findIndex(x => x.id === next.id);
    state.inits = i > -1 ? state.inits.map(x => (x.id === next.id ? next : x)) : [...state.inits, next];
    scheduleSave(next.id);
  }
  if (!silent) render();
}

// Changes an initiative that is not the open one (used by the admin's "move to latest version").
export function updateById(id, fn) {
  const cur = state.inits.find(x => x.id === id);
  if (!cur) return false;
  if (pendingGate(id)) { say('That initiative is waiting for approval, so it cannot be changed now.'); return false; }
  const next = { ...fn(cur), updatedAt: new Date().toISOString() };
  state.inits = state.inits.map(x => (x.id === id ? next : x));
  scheduleSave(id);
  render();
  return true;
}

// The "Saved" indicator in the top bar. It is updated in place, because typing saves without a redraw.
const saveInfo = { state: 'idle' };
export function saveLabel(init) {
  if (!init) return null;
  if (!init.created) return { state: 'draft', text: 'Draft: not saved yet' };
  if (saveInfo.state === 'saving') return { state: 'saving', text: 'Saving…' };
  if (saveInfo.state === 'error') return { state: 'error', text: 'Not saved' };
  return { state: 'saved', text: saveInfo.state === 'saved' ? 'Saved' : 'All changes saved' };
}
function setSave(st) {
  saveInfo.state = st;
  if (typeof document === 'undefined') return;
  const el = document.getElementById('save-chip'), l = saveLabel(active());
  if (!el || !l) return;
  el.dataset.state = l.state;
  el.lastElementChild.textContent = l.text;
}

const timers = new Map();
function scheduleSave(id) {
  setSave('saving');
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => saveNow(id), 600));
}
// Saves anything still waiting when the page is closed or reloaded.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { [...timers.keys()].forEach(id => saveNow(id)); });
// Leaving with work that cannot be saved (a new initiative before its Business Needs are saved, or a failed save) asks first.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', e => {
  const d = state.draft;
  const typedDraft = d && d.id === state.activeId && !d.created && String((d.needs && d.needs.name) || '').trim();
  if (typedDraft || saveInfo.state === 'error') { e.preventDefault(); e.returnValue = ''; }
});

export async function saveNow(id) {
  timers.delete(id);
  const init = state.inits.find(x => x.id === id);
  if (!init || !state.repo) return;
  try { await state.repo.save(init); if (!timers.size) setSave('saved'); if (state.saveError) { state.saveError = null; render(); } }
  catch (e) {
    if (e.code === 'conflict') {
      // Someone else saved (or deleted) this initiative first: show their version, never overwrite it.
      if (e.current) {
        state.inits = state.inits.map(x => (x.id === id ? e.current : x));
        state.saveError = 'Someone else saved this initiative while you were working on it. Their version is shown now, so please redo your last change.';
      } else {
        state.inits = state.inits.filter(x => x.id !== id);
        if (state.activeId === id) { state.activeId = null; state.screen = 'dash'; }
        state.saveError = 'Someone else deleted this initiative. You can bring it back from Recently deleted on the Ongoing Initiatives page.';
      }
    } else state.saveError = e.message || 'Saving failed.';
    setSave('error');
    render();
  }
}

export function startDraft() {
  const d = newInitiative();
  // With the content editor on, a new initiative starts on the latest published framework version.
  if (state.catalog) d.catalogVersion = state.catalog.current;
  state.draft = d; state.activeId = d.id;
  state.ui = {};
  return d;
}

export async function removeInitiative(id) {
  const gone = state.inits.find(x => x.id === id);
  state.inits = state.inits.filter(x => x.id !== id);
  clearTimeout(timers.get(id));
  if (state.activeId === id) {
    const latest = [...state.inits].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
    state.activeId = latest ? latest.id : null;
  }
  try { await state.repo?.remove(id); } catch (e) { state.saveError = 'The initiative was removed here but could not be removed from storage.'; }
  return gone;
}

export async function boot(repo) {
  state.repo = repo; state.repoKind = repo.kind;
  try { state.inits = (await repo.list()).filter(i => i.created); } catch (e) { state.inits = []; }
  const latest = [...state.inits].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
  state.activeId = latest ? latest.id : null;
  state.ready = true;
  if (repo.kind === 'server') state.browserOnly = browserOnlyInitiatives(state.inits);
  // Other viewers' changes arrive here. The open initiative keeps this viewer's copy while a save of
  // theirs is pending; otherwise everyone's latest version is shown.
  repo.subscribe((list, versions) => {
    const mine = active();
    const keepMine = id => mine && id === mine.id && timers.has(id);
    state.inits = list.filter(i => i.created).map(i => {
      if (keepMine(i.id)) return mine;
      if (versions && repo.accept) repo.accept(i.id, versions.get(i.id));
      return i;
    });
    if (mine && mine.created && !state.inits.some(i => i.id === mine.id)) state.activeId = null;
    if (repo.kind === 'server') state.browserOnly = browserOnlyInitiatives(state.inits);
    render();
  });
  render();
}

export const _normalize = normalizeInitiative;
