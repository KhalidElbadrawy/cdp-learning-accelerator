// Actions for the framework content editor.
import { state, render, say, updateById } from './store.js';
import { frameworkApi } from '../services/framework.js';
import { builtInCatalog, catalogProblems, FAMILIES, PERSONA_TEXT } from '../engine/catalog.js';
import { setCurrentCatalog } from './catalogRuntime.js';

const BUILT = builtInCatalog();
const copy = x => JSON.parse(JSON.stringify(x));
const setFx = patch => { state.fx = { ...state.fx, ...patch }; render(); };

function fromServer(st, extra = {}) {
  state.fx = { ...state.fx, st, draft: copy(st.draft || st.published), dirty: false, problems: null, confirmDiscard: false, busy: false, ...extra };
}
export async function loadFramework() {
  try { fromServer(await frameworkApi.state()); } catch (e) { say(e.message); }
  render();
}

function setPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) { o = o[/^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i]]; if (o == null) return; }
  o[parts[parts.length - 1]] = value;
}
// Marks the draft as changed; true when the screen needs redrawing (first change, or the list of
// problems changed), so typing does not redraw on every key.
function edited() {
  const first = !state.fx.dirty, before = JSON.stringify(state.fx.problems || []);
  state.fx.dirty = true; state.fx.confirmDiscard = false;
  state.fx.problems = catalogProblems(state.fx.draft);
  return first || before !== JSON.stringify(state.fx.problems);
}
function published() {
  setCurrentCatalog(state.fx.st.currentVersion, state.fx.st.currentVersion === 0 ? null : state.fx.st.published);
}

export const frameworkInputs = {
  fx: el => {
    let value = el.value;
    // An emptied document field falls back to the built-in wording.
    if (el.dataset.path.startsWith('document.') && !value.trim()) value = BUILT.document[el.dataset.path.slice(9)] || '';
    setPath(state.fx.draft, el.dataset.path, value);
    if (edited()) render();
  }
};
export const frameworkChanges = {
  fx: el => { setPath(state.fx.draft, el.dataset.path, el.type === 'checkbox' ? el.checked : el.value); edited(); render(); }
};

export const frameworkClicks = {
  'fx-tab': el => setFx({ tab: el.dataset.tab }),
  'fx-save': async () => {
    setFx({ busy: true });
    try { fromServer(await frameworkApi.saveDraft(state.fx.draft)); say(state.fx.st.draftProblems.length ? 'Draft saved. Fix the problems listed before publishing.' : 'Draft saved.'); }
    catch (e) { setFx({ busy: false }); say(e.message); return; }
    render();
  },
  'fx-discard': async () => {
    if (!state.fx.confirmDiscard) { setFx({ confirmDiscard: true }); say('Click "Discard draft" again to throw away the draft.'); return; }
    try { fromServer(await frameworkApi.discardDraft()); say('Draft discarded.'); } catch (e) { say(e.message); }
    render();
  },
  'fx-restore': async el => {
    try { fromServer(await frameworkApi.restore(el.dataset.v)); published(); say(`Version ${el.dataset.v} published again as version ${state.fx.st.currentVersion}.`); } catch (e) { say(e.message); }
    render();
  },
  'fx-add-mode': el => {
    const learning = el.dataset.kind === 'learning';
    const row = learning ? { name: '', level: el.dataset.level, family: FAMILIES[0], inDefault: false, retired: false } : { name: '', level: el.dataset.level, evidence: '', source: '', inDefault: false, retired: false };
    state.fx.draft[learning ? 'learningModes' : 'assessmentModes'].push(row);
    edited(); render();
    const n = state.fx.draft[learning ? 'learningModes' : 'assessmentModes'].length - 1;
    document.getElementById(`fm-${el.dataset.kind}-${n}`)?.focus();
  },
  'fx-remove-mode': el => { state.fx.draft[el.dataset.key].splice(Number(el.dataset.i), 1); edited(); render(); },
  'fx-move': el => {
    const v = state.fx.st.currentVersion;
    if (updateById(el.dataset.id, i => ({ ...i, catalogVersion: v }))) say(`Moved to version ${v}. Open it to review its personas and modes.`);
  }
};

export const frameworkSubmits = {
  'fx-publish': async f => {
    setFx({ busy: true });
    try {
      fromServer(await frameworkApi.publish(f.elements.note.value));
      published();
      say(`Published version ${state.fx.st.currentVersion}. New initiatives start on it.`);
    } catch (e) { setFx({ busy: false }); say(e.message); return; }
    render();
  },
  'fx-add-persona': f => {
    const title = f.elements.title.value.trim(), base = f.elements.base.value;
    if (!title) { say('Enter a name for the new persona.'); return; }
    let key = title.replace(/[^A-Za-z0-9 &'-]/g, '').trim().slice(0, 36);
    if (!/^[A-Za-z]/.test(key)) key = 'P ' + key;
    const taken = new Set(state.fx.draft.personas.map(p => p.key.toLowerCase()));
    let k = key, n = 2;
    while (taken.has(k.toLowerCase())) k = `${key} ${n++}`;
    const from = state.fx.draft.personas.find(p => p.key === base) || {};
    state.fx.draft.personas.push({ key: k, ...Object.fromEntries(PERSONA_TEXT.map(x => [x, from[x] || ''])), title, summary: f.elements.summary.value.trim() || from.summary || '', base, retired: false });
    edited(); render();
    say(`"${title}" added to the draft. Review its description, then save and publish.`);
  }
};
