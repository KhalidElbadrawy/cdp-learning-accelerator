// Entry point: picks the screen view, renders it, and routes DOM events to the actions.
import { state, subscribe, active, render, allowed, say, leaveLanding, go } from './ui/store.js';
import { boot } from './ui/store.js';
import { clicks, changes, inputs, handleUpload } from './ui/actions.js';
import { createRepository } from './services/storage.js';
import { sidebar, mobileNav, topbar } from './ui/views/shell.js';
import { homeView, listView } from './ui/views/home.js';
import { needsView, personasView, proficiencyView, capabilityView, repoView } from './ui/views/define.js';
import { learningView, assessView, evidenceView } from './ui/views/modes.js';
import { wirePasteSheet } from './ui/pasteSheet.js';
import { helpView, helpTip, helpClicks, wireHelp } from './ui/views/help.js';
import { uploadView, classifyView, mapView, pathsView, pathEditView } from './ui/views/paths.js';
import { handoffView } from './ui/views/handoff.js';
import { canOpen } from './engine/initiative.js';
import { esc } from './ui/dom.js';
import { wireJourneys } from './ui/journey.js';
import { askPanel, fabMarkup, resetOffers, rafiqDock, mountDock } from './ui/views/rafiq.js';
import { rafiqAvailable } from './services/rafiq.js';
import { checkSession } from './services/session.js';
import { loginView, passwordView } from './ui/views/auth.js';
import { mountMascot, mountLanding } from './ui/loginMascot.js';
import { landingView, landingEnterLabel } from './ui/views/landing.js';
import { startTour, tourSeen } from './ui/tour.js';
import { adminView } from './ui/views/admin.js';
import { submits, authClicks, authChanges, setSignedInHandler, loadAdmin } from './ui/authActions.js';
import { gatePanel, approvalsQueueView, gateState, gateName } from './ui/views/approvals.js';
import { approvalClicks, approvalInputs, approvalSubmits, installApprovalGuard, startApprovals, loadApprovalQueue } from './ui/approvalActions.js';
import { frameworkView } from './ui/views/framework.js';
import { frameworkClicks, frameworkInputs, frameworkChanges, frameworkSubmits, loadFramework } from './ui/frameworkActions.js';
import { loadCurrentCatalog, syncCatalog, catalogOn } from './ui/catalogRuntime.js';

const VIEWS = {
  help: helpView, dash: homeView, ongoing: listView, done: listView, repo: repoView,
  needs: needsView, personas: personasView, proficiency: proficiencyView, capability: capabilityView,
  learning: learningView, assess: assessView, evidence: evidenceView,
  upload: uploadView, classify: classifyView, map: mapView, paths: pathsView, pathedit: pathEditView, handoff: handoffView,
  admin: s => {
    if (!s.auth.user || s.auth.user.role !== 'admin') return homeView(s, active());
    if (!s.admin.users && !s.admin.loading) { state.admin.loading = true; loadAdmin('users').finally(() => { state.admin.loading = false; }); }
    return adminView(s);
  },
  password: s => (s.auth.user ? passwordView(s, { required: false }) : homeView(s, active())),
  approvals: s => {
    if (!s.approvals.canApprove && !s.approvals.isReviewer) return homeView(s, active());
    if (!s.approvals.queue && !s.approvals.queueLoading) { state.approvals.queueLoading = true; loadApprovalQueue().finally(() => { state.approvals.queueLoading = false; }); }
    return approvalsQueueView(s);
  }
};
// Each gate's panel sits on the screen where that gate is submitted.
const withGate = (fn, key, top) => (s, init) => (top ? gatePanel(s, init, key) + fn(s, init) : fn(s, init) + gatePanel(s, init, key));
VIEWS.capability = withGate(capabilityView, 'define');
VIEWS.evidence = withGate(evidenceView, 'learning');
VIEWS.handoff = withGate(handoffView, 'handoff', true);
VIEWS.framework = s => {
  if (!s.auth.user || s.auth.user.role !== 'admin' || !catalogOn()) return homeView(s, active());
  if (!s.fx.st && !s.fx.loading) { state.fx.loading = true; loadFramework().finally(() => { state.fx.loading = false; }); }
  return frameworkView(s);
};
Object.assign(clicks, frameworkClicks);
Object.assign(inputs, frameworkInputs);
Object.assign(changes, frameworkChanges);
Object.assign(submits, frameworkSubmits);
Object.assign(clicks, approvalClicks);
Object.assign(inputs, approvalInputs);
Object.assign(submits, approvalSubmits);
Object.assign(clicks, authClicks);
// The guided tour runs the first time someone starts an initiative, and from "Take the tour".
const startNew = clicks['start-new'];
const tourSoon = () => setTimeout(startTour, 350);
clicks['start-new'] = (...a) => { startNew(...a); if (!tourSeen()) tourSoon(); };
clicks['tour-start'] = () => {
  if (!(FLOW_SCREENS.includes(state.screen) && active()) && allowed('create')) startNew();
  tourSoon();
};
clicks['show-landing'] = () => { state.landing = true; render(); window.scrollTo?.(0, 0); };
// Landing page: into the tool, or to the sign-in page when sign-in is on.
const enterTool = () => { leaveLanding(); render(); window.scrollTo?.(0, 0); };
Object.assign(clicks, {
  // The button says Dashboard: after a visit to the manual it opens the Dashboard, not the manual again.
  'landing-enter': () => { if (state.screen === 'help') state.screen = 'dash'; enterTool(); },
  'landing-start': () => {
    enterTool();
    const open = state.auth.mode === 'none' || (state.auth.mode === 'signed-in' && !state.auth.user.mustChange);
    if (open && state.ready && allowed('create')) clicks['start-new']();
  },
  // The manual, straight from the first screen.
  'landing-help': () => {
    enterTool();
    const open = state.auth.mode === 'none' || (state.auth.mode === 'signed-in' && !state.auth.user.mustChange);
    if (open) go('help');
  },
  'landing-more': () => document.getElementById('landing-video')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
});
Object.assign(changes, authChanges);
const FLOW_SCREENS = ['needs', 'personas', 'proficiency', 'capability', 'learning', 'assess', 'evidence', 'upload', 'classify', 'map', 'paths', 'pathedit', 'handoff'];

const root = document.getElementById('app');
let shownScreen = null;

function view(s) {
  const init = active();
  let screen = s.screen;
  // A flow screen needs an open initiative whose earlier steps are done.
  if (FLOW_SCREENS.includes(screen) && (!init || !canOpen(init, screen))) screen = 'dash';
  const fn = VIEWS[screen] || homeView;
  try { return fn({ ...s, screen }, init); }
  catch (e) {
    console.error(e);
    return `<div class="notice warn" role="alert">This page could not be shown (${esc(e.message)}). Go back to the Dashboard and try again.</div>`;
  }
}

function paint(s) {
  syncCatalog();
  if (s.landing) {
    // Drawn once: later redraws (session check, toasts) only refresh the button label, so the animations keep running.
    const label = root.querySelector('#landing-enter-label');
    if (label) { label.textContent = landingEnterLabel(s); return; }
    root.innerHTML = landingView(s); mountLanding(); return;
  }
  if (s.auth.mode === 'signed-out') { root.innerHTML = loginView(s) + (s.toast ? `<div class="toast" role="status">${esc(s.toast)}</div>` : ''); focusFirst('#login-user'); mountMascot(); return; }
  if (s.auth.mode === 'signed-in' && s.auth.user.mustChange) { root.innerHTML = passwordView(s, { required: true }); focusFirst('#pw-current'); return; }
  if (!s.ready) { root.innerHTML = `<div class="empty" style="min-height:60vh;justify-content:center"><span class="spinner"></span><span class="small">Loading your initiatives…</span></div>`; return; }
  // Keep focus and caret position across re-renders.
  const entering = s.screen !== shownScreen;
  shownScreen = s.screen;
  const a = document.activeElement, focusId = a && a.id, sel = focusId && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  resetOffers();
  const scrollers = [...root.querySelectorAll('.table-wrap, .paper-wrap, .journey, .rq-bubble-body, .help-tip-body')].map(x => x.scrollTop + ':' + x.scrollLeft);
  root.innerHTML = `<div class="app">${sidebar(s)}<div class="main-col">${mobileNav(s)}${topbar(s, active())}<main id="main" class="${entering ? 'enter' : ''}">${view(s)}</main></div></div>
    ${rafiqDock(s)}
    ${askPanel(s)}
    ${helpTip(s)}
    ${s.toast ? `<div class="toast" role="status">${esc(s.toast)}</div>` : ''}`;
  [...root.querySelectorAll('.table-wrap, .paper-wrap, .journey, .rq-bubble-body, .help-tip-body')].forEach((x, i) => { const v = scrollers[i]; if (v) { const [t, l] = v.split(':'); x.scrollTop = +t; x.scrollLeft = +l; } });
  applyPermissions(root);
  wireJourneys(root);
  syncFab(s);
  mountDock(root);
  const log = document.getElementById('rafiq-log');
  if (log) log.scrollTop = log.scrollHeight;
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* number and date inputs */ } } }
  }
}

// The "Ask Rafeeq" chat is switched off for now: Rafeeq only helps polish work through the
// suggestion cards on each screen. Set to true to bring the chat back.
const RAFEEQ_CHAT = false;

function focusFirst(sel) {
  const el = root.querySelector(sel);
  if (el && !root.contains(document.activeElement)) el.focus();
}

// Removes buttons for actions the signed-in account may not use. Cosmetic only: the server refuses
// them anyway.
function applyPermissions(el) {
  if (!state.auth.user) return;
  const drop = sel => el.querySelectorAll(sel).forEach(x => x.remove());
  if (!allowed('create')) drop('[data-act="start-new"]');
  // Nothing goes to the vendor before the Hand-off gate is approved.
  const init = active();
  if (state.approvals.enabled && state.screen === 'handoff' && init && gateState(state, init.id, 'handoff').status !== 'approved') {
    el.querySelectorAll('[data-act="download-doc"], [data-act="mail-opened"], [data-act="copy-email"]').forEach(x => {
      const note = document.createElement('span');
      note.className = 'small locked-note';
      const gname = gateName(state, init.id, 'handoff');
      note.textContent = x.dataset.act === 'download-doc' ? `The final document can be downloaded once the ${gname} gate is approved.` : (x.dataset.act === 'mail-opened' ? `Sending opens once the ${gname} gate is approved.` : '');
      x.replaceWith(note);
    });
  }
  if (!allowed('delete')) drop('[data-key="confirmDelete"]:not([data-val=""]), [data-act="delete-init"], [data-act="show-deleted"], [data-act="restore-init"]');
}

// "Ask Rafeeq" lives outside #app so redraws never restart its entrance animation.
let fab = null, fabShown = false;
function syncFab(s) {
  const show = RAFEEQ_CHAT && !!(s.rafiq && s.rafiq.on && !s.rafiq.open);
  if (!fab && show) {
    fab = document.createElement('button');
    fab.className = 'rafiq-fab';
    fab.dataset.act = 'rafiq-open';
    fab.setAttribute('aria-label', 'Ask Rafeeq');
    fab.innerHTML = fabMarkup();
    fab.addEventListener('click', () => clicks['rafiq-open']());
    document.body.appendChild(fab);
  }
  if (!fab) return;
  if (show && !fabShown) { fab.hidden = false; fab.classList.remove('play'); void fab.offsetWidth; fab.classList.add('play'); }
  if (!show) fab.hidden = true;
  fabShown = show;
}

subscribe(paint);

root.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = clicks[el.dataset.act];
  if (!fn) return;
  if (el.tagName === 'BUTTON') e.preventDefault();
  fn(el, e);
});
root.addEventListener('change', e => {
  const el = e.target.closest('[data-chg]');
  if (el && changes[el.dataset.chg]) changes[el.dataset.chg](el, e);
});
root.addEventListener('input', e => {
  const el = e.target.closest('[data-inp]');
  if (el && inputs[el.dataset.inp]) inputs[el.dataset.inp](el, e);
});
// Drag and drop onto the upload zone.
root.addEventListener('dragover', e => { const d = e.target.closest('#drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
root.addEventListener('dragleave', e => { const d = e.target.closest('#drop'); if (d) d.classList.remove('over'); });
root.addEventListener('drop', e => {
  const d = e.target.closest('#drop');
  if (!d) return;
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) handleUpload(f);
});

wirePasteSheet(root);
wireHelp(root);
Object.assign(clicks, helpClicks);

// Forms (sign-in, passwords, admin panel) are handled in script.
root.addEventListener('submit', e => {
  const f = e.target.closest('form[data-submit]');
  if (!f) return;
  e.preventDefault();
  if (submits[f.dataset.submit]) submits[f.dataset.submit](f);
});
// Any request that finds the session gone brings back the sign-in page.
window.addEventListener('cdp:signed-out', () => {
  if (state.auth.mode !== 'signed-in') return;
  state.auth = { mode: 'signed-out', error: 'You were signed out (inactive for a while, or the admin changed your account). Sign in again.' };
  render();
});

// Enter sends a message to Rafeeq (Shift+Enter adds a line).
root.addEventListener('keydown', e => {
  if (e.target.id === 'rafiq-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); clicks['rafiq-send'](); }
});

// Start: with sign-in on, nothing loads until someone has signed in and set their own password.
let started = false;
function startApp() {
  if (started) return;
  started = true;
  // Rafeeq appears only where a model can be reached (not in a downloaded copy) and the account may use it.
  rafiqAvailable().then(on => { if (on && allowed('rafeeq')) { state.rafiq = { ...state.rafiq, on: true }; render(); } });
  if (state.auth.mode === 'signed-in' && state.features.approvals) { installApprovalGuard(); startApprovals(); }
  // The published framework is applied before initiatives are read (they may use its personas).
  const catalog = state.auth.mode === 'signed-in' ? loadCurrentCatalog() : Promise.resolve();
  catalog.then(() => createRepository()).then(boot).catch(() => { state.ready = true; render(); });
}
setSignedInHandler(user => {
  if (user.mustChange) { render(); return; }
  state.screen = 'dash';
  render();
  startApp();
  say(`Signed in as ${user.displayName} (${user.id}).`);
});
render();
checkSession().then(sess => {
  state.features = sess.features || {};
  if (sess.mode === 'none') { state.auth = { mode: 'none' }; startApp(); return; }
  if (sess.mode === 'signed-out') { state.auth = { mode: 'signed-out', adminReady: sess.adminReady }; render(); return; }
  state.auth = { mode: 'signed-in', user: sess.user, rafeeqUsedToday: sess.rafeeqUsedToday };
  render();
  if (!sess.user.mustChange) startApp();
}).catch(() => { state.auth = { mode: 'none' }; startApp(); });
