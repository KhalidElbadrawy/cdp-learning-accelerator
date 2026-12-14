// App frame: sidebar, top bar, the five-phase stepper and each phase's step bar.
import { esc, icon, each, when } from '../dom.js';
import { userMenu } from './auth.js';
import { PHASES } from '../../rules/framework.js';
import { FLOW, gates, canOpen, phaseStates, summary } from '../../engine/initiative.js';
import { saveLabel } from '../store.js';
import { helpButton } from './help.js';

const NAV = [
  { id: 'home', label: 'Home', icon: 'home', act: 'show-landing' },
  { id: 'dash', label: 'Dashboard', icon: 'layers' },
  { id: 'ongoing', label: 'Ongoing Initiatives', icon: 'clock' },
  { id: 'done', label: 'Completed Initiatives', icon: 'check' },
  { id: 'help', label: 'How to use', icon: 'help' }
];

// The brand arrow animates from page load. Every redraw passes the time since then as a negative
// animation delay, so re-rendering the sidebar continues the animation instead of restarting it.
const BOOT = typeof performance !== 'undefined' ? performance.now() : 0;

export const TITLES = {
  help: 'How to use', dash: 'Dashboard', ongoing: 'Ongoing Initiatives', done: 'Completed Initiatives', repo: 'Persona Profile',
  needs: 'Business Needs', personas: 'Persona Selection', proficiency: 'Proficiency Level', capability: 'Capability Architecture',
  pathedit: 'Edit Learning Path', admin: 'Admin panel', password: 'Change password', approvals: 'Approvals', framework: 'Framework content',
  learning: 'Learning Modes', assess: 'Assessment Modes', evidence: 'Readiness Evidence',
  upload: 'Upload Activities', classify: 'Content Type and Proficiency', map: 'Map Personas to Activities', paths: 'Learning Paths',
  handoff: 'Design Document Hand-off'
};

const navItems = s => [
  ...NAV,
  ...(s.approvals && (s.approvals.canApprove || s.approvals.isReviewer) ? [{ id: 'approvals', label: 'Approvals', icon: 'check', badge: s.approvals.waiting }] : []),
  ...(s.auth && s.auth.user && s.auth.user.role === 'admin' && s.features && s.features.contentEditor ? [{ id: 'framework', label: 'Framework content', icon: 'layers' }] : []),
  ...(s.auth && s.auth.user && s.auth.user.role === 'admin' ? [{ id: 'admin', label: 'Admin panel', icon: 'shield' }] : [])
];
const badge = n => (n ? `<span class="nav-badge" aria-label="${n} waiting">${n}</span>` : '');

// What needs this person's attention: submissions waiting for them, their returned gates, overdue initiatives.
export function notifications(s) {
  const out = [];
  const ap = s.approvals || {};
  if (ap.waiting) out.push({ tone: 'info', title: `${ap.waiting} ${ap.waiting === 1 ? 'submission is' : 'submissions are'} waiting for your decision`, sub: 'Open Approvals', act: 'go', screen: 'approvals' });
  (s.inits || []).forEach(i => {
    const st = (ap.byInitiative || {})[i.id] || {};
    Object.keys(st).filter(k => st[k].status === 'returned').forEach(() => out.push({ tone: 'warn', title: `Returned for changes: ${i.needs.name || 'Untitled initiative'}`, sub: 'Open it to see the comment', act: 'open', id: i.id }));
    if (summary(i).atRisk) out.push({ tone: 'warn', title: `Past its due date: ${i.needs.name || 'Untitled initiative'}`, sub: `Due ${i.due || ''}`, act: 'open', id: i.id });
  });
  return out;
}
function bell(s) {
  const list = notifications(s), open = !!s.ui.bell;
  return `<div class="user-menu">
    <button class="bell" data-act="ui-toggle" data-key="bell" aria-expanded="${open}" aria-label="Notifications: ${list.length}">${icon('bell', 18)}${list.length ? `<span class="bell-n">${list.length}</span>` : ''}</button>
    ${when(open, () => `<div class="user-pop card tight bell-pop" role="menu">
      <b style="font-weight:500">Notifications</b>
      ${list.length ? each(list.slice(0, 8), n => `<button class="menu-item note-item" role="menuitem" data-act="${n.act}" ${n.screen ? `data-screen="${n.screen}"` : ''} ${n.id ? `data-id="${esc(n.id)}"` : ''}>
        <i class="note-dot ${n.tone}"></i><span><span style="display:block">${esc(n.title)}</span><span class="tiny">${esc(n.sub)}</span></span></button>`)
        + (list.length > 8 ? `<span class="tiny">and ${list.length - 8} more</span>` : '')
      : '<p class="small" style="margin:4px 0">You are all caught up. Approvals waiting for you and overdue initiatives appear here.</p>'}
    </div>`)}
  </div>`;
}

export function sidebar(s) {
  return `<aside class="side" aria-label="Main navigation">
    <div class="brand">
      <button class="brand-name" data-act="show-landing" title="Go to Home"><b>CDP</b> Learning Accelerator<svg class="brand-mark" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="#66BEFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-left:8px;--bm-t:${-Math.round(performance.now() - BOOT)}ms" aria-hidden="true"><g class="bm-nudge"><path class="bm-line" d="M3 17.5 8.5 11l4 3.2L21 4.5"></path><path class="bm-head" d="M15.5 4.5H21v5.5"></path></g></svg></button>
      <p class="tagline">The learning design tool that turns every CDP initiative into a ready, capable workforce</p>
    </div>
    <nav class="nav">${each(navItems(s), n => `<button data-act="${n.act || 'go'}" data-screen="${n.id}" ${s.screen === n.id ? 'aria-current="page"' : ''}>${icon(n.icon, 18)}<span>${n.label}</span>${badge(n.badge)}</button>`)}</nav>
    ${when(s.saveError, `<p class="storage-note"><span style="color:var(--quantum-pale)">${esc(s.saveError)}</span></p>`)}
    <div class="side-foot"><button class="link small" data-act="tour-start">${icon('play', 14)} Take the tour</button></div>
  </aside>`;
}

export function mobileNav(s) {
  return `<nav class="mobile-nav" aria-label="Main navigation">${each(navItems(s), n => `<button data-act="${n.act || 'go'}" data-screen="${n.id}" ${s.screen === n.id ? 'aria-current="page"' : ''}>${n.label}</button>`)}</nav>`;
}

export function topbar(s, init) {
  const flow = FLOW.some(f => f.screen === s.screen) || s.screen === 'pathedit';
  const crumb = flow && init ? `${esc(init.needs.name || 'New initiative')} · ${esc(phaseOf(s.screen === 'pathedit' ? 'paths' : s.screen))} · ${esc(TITLES[s.screen] || '')}` : (s.screen === 'dash' ? 'CDP Learning Accelerator · Dashboard' : ['admin', 'password', 'framework'].includes(s.screen) ? 'Account' : s.screen === 'approvals' ? 'Approvals' : s.screen === 'help' ? 'CDP Learning Accelerator · Manual' : 'Initiatives');
  return `<header class="topbar">
    <div class="topbar-left">
      ${when(s.screen !== 'dash', `<button class="btn ghost small" data-act="back" aria-label="Back to the previous page">${icon('back', 15)}<span>Back</span></button>`)}
      <div><div class="crumb">${crumb}</div><h1 class="page-title">${esc(flow ? 'New Initiative' : (TITLES[s.screen] || ''))}</h1></div>
    </div>
    <div class="row">
      ${when(flow && init, () => { const l = saveLabel(init); return `<span class="save-chip" id="save-chip" data-state="${l.state}" role="status"><i></i><span>${esc(l.text)}</span></span>`; })}
      ${when(flow && init, () => `<span class="progress-chip">Framework progress <b class="tabular">${summary(init).pct}%</b></span>`)}
      ${helpButton(s)}
      ${bell(s)}
      ${userMenu(s)}
    </div>
  </header>`;
}

const phaseOf = screen => {
  const f = FLOW.find(x => x.screen === screen);
  if (!f) return '';
  return PHASES.find(p => p.key === f.phase).label;
};

// The phases that have content, connected; done phases are green.
export function phaseStepper(init, current, { embedded = false } = {}) {
  const st = init ? phaseStates(init) : { define: 'active', design: 'locked', assess: 'locked', deploy: 'locked', measure: 'locked' };
  const shown = PHASES.filter(p => !p.locked);
  const statusText = { done: 'Complete', active: 'In progress', locked: 'Not started' };
  const outputs = { define: 'Capability Architecture', design: 'Learning Modes, then Learning Paths and Design Document', assess: 'Assessment Modes', deploy: 'Deployment Plan', measure: 'Effectiveness Tracking Plan' };
  return `<div class="phases ${embedded ? 'embedded' : ''}" role="list" style="--phase-count:${shown.length}" aria-label="CDP Learning Framework phases">${each(shown, (p, i) => {
    const state = st[p.key];
    const prev = i > 0 ? st[shown[i - 1].key] : null;
    const line = x => (x === 'done' ? 'var(--done)' : 'rgba(255,255,255,.16)');
    const cur = current === p.key;
    const label = `${p.label}: ${p.locked ? 'locked until its content is supplied' : statusText[state]}. Go to this phase.`;
    return `<button type="button" class="phase ${state} ${cur ? 'current' : ''}" role="listitem" data-act="go-phase" data-phase="${p.key}" title="${esc(label)}" aria-label="${esc(label)}" ${cur ? 'aria-current="step"' : ''}>
      ${when(i > 0, `<span class="track l" style="background:${line(prev)}"></span>`)}
      ${when(i < shown.length - 1, `<span class="track r" style="background:${line(state)}"></span>`)}
      <span class="dot">${state === 'done' ? '✓' : p.n}</span>
      <span class="pl">${p.label}</span>
      <span class="po">${esc(outputs[p.key])}</span>
      <span class="ps" style="color:${state === 'done' ? 'var(--done)' : (cur || state === 'active' ? 'var(--blue-pale)' : 'var(--faint)')}">${p.locked ? 'Not Started' : statusText[state]}</span>
    </button>`;
  })}</div>`;
}

const PHASE_STEPS = {
  define: ['needs', 'personas', 'proficiency', 'capability'],
  design: ['learning', 'upload', 'classify', 'map', 'paths', 'handoff'],
  assess: ['assess', 'evidence']
};
const STEP_GATE = { needs: 'needs', personas: 'personas', proficiency: 'proficiency', capability: 'capability', learning: 'learning', assess: 'assess', evidence: 'assessConfirmed', upload: 'upload', classify: 'classified', map: 'mapped', paths: 'reviewed', handoff: 'handoff' };
const SHORT = { needs: 'Business Needs', personas: 'Persona Selection', proficiency: 'Proficiency Level', capability: 'Capability Architecture', learning: 'Learning Modes', upload: 'Upload Activities', classify: 'Classify', map: 'Map Personas', paths: 'Generate and Review Paths', handoff: 'Design Document Hand-off', assess: 'Assessment Modes', evidence: 'Readiness Evidence', handoff: 'Design Document Hand-off' };

export function stepBar(init, screen) {
  const f = FLOW.find(x => x.screen === screen);
  if (!f) return '';
  const phase = f.phase;
  const g = gates(init);
  return `<div class="steps" aria-label="Steps in this phase">${each(PHASE_STEPS[phase], (k, i) => {
    const done = g[STEP_GATE[k]];
    const open = canOpen(init, k);
    return `<button class="step ${done ? 'done' : ''}" data-act="go" data-screen="${k}" ${k === screen ? 'aria-current="step"' : ''} ${open ? '' : 'disabled'}>
      <span class="n">${done ? '✓' : '•'}</span>${esc(SHORT[k])}</button>`;
  })}</div>`;
}

export function flowHeader(init, screen) {
  const f = FLOW.find(x => x.screen === screen);
  return `${phaseStepper(init, f && f.phase)}${stepBar(init, screen)}`;
}
