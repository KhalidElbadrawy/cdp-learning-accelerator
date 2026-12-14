// How to use: the full manual (sidebar → How to use) and the help tip that opens on each screen.
import { esc, icon, each, when } from '../dom.js';
import { state, setUi, go } from '../store.js';
import { HELP, HELP_GROUPS, helpFor } from '../../rules/help.js';

const shot = (key, title) => `<figure class="help-shot"><img src="assets/help/${key}.webp" alt="The ${esc(title)} screen" loading="lazy" width="1000"></figure>`;
const steps = h => `<ol class="help-steps">${each(h.steps, t => `<li>${esc(t)}</li>`)}</ol>`;
const tips = h => when(h.tips && h.tips.length, () => `<div class="help-tips"><b>Good to know</b><ul>${each(h.tips, t => `<li>${esc(t)}</li>`)}</ul></div>`);

export function helpView() {
  let n = 0;
  return `<section class="card help-page">
    <div class="stack" style="gap:6px"><span class="eyebrow">How to use</span><h2 class="h2">How to use the CDP Learning Accelerator</h2>
      <p class="lead">A step-by-step guide to every screen. On any screen, the <b>Help</b> button at the top right opens the tips for that step.</p></div>
    <div class="help-layout">
      <nav class="help-toc" aria-label="Manual contents">${each(HELP_GROUPS, g => `<span class="tiny help-toc-group">${esc(g)}</span>${each(HELP.filter(h => h.group === g), h => `<button class="link" data-act="help-jump" data-key="${h.key}">${esc(h.title)}</button>`)}`)}</nav>
      <div class="help-body">${each(HELP, h => `<article class="help-section" id="help-${h.key}">
        <div class="row" style="gap:12px;flex-wrap:nowrap;align-items:flex-start"><span class="help-n">${++n}</span><div class="stack" style="gap:4px"><span class="tiny">${esc(h.group)}</span><h3 class="h3">${esc(h.title)}</h3></div></div>
        <p>${esc(h.what)}</p>
        ${shot(h.key, h.title)}
        <b class="help-sub">What to do</b>${steps(h)}
        ${when(h.extraShot, () => shot(h.extraShot, h.title + ' paste sheet'))}
        ${tips(h)}
      </article>`)}</div>
    </div>
  </section>`;
}

// The Help button in the top bar: shown on every screen that has a section in the manual.
export function helpButton(s) {
  if (!helpFor(s.screen)) return '';
  return `<button class="help-btn" data-act="help-toggle" aria-expanded="${!!s.ui.helpTip}" aria-controls="help-tip" title="Help for this step">${icon('help', 17)}<span>Help</span></button>`;
}

// The help tip: a side panel with the current screen's section. It stays open from step to step.
export function helpTip(s) {
  const h = s.ui.helpTip && helpFor(s.screen);
  if (!h) return '';
  return `<aside class="help-tip" id="help-tip" aria-label="Help for ${esc(h.title)}">
    <div class="help-tip-head">${icon('help', 18, '#66BEFF')}<div class="stack" style="gap:0;flex:1;min-width:0"><span class="tiny">Help for this step</span><b>${esc(h.title)}</b></div>
      <button class="btn small ghost" data-act="help-toggle" aria-label="Close help">Close</button></div>
    <div class="help-tip-body">
      <p>${esc(h.what)}</p>
      <b class="help-sub">What to do</b>${steps(h)}
      ${tips(h)}
      <button class="btn small ghost" data-act="help-open" data-key="${h.key}">${icon('doc', 14)} Open the full manual with screens</button>
    </div>
  </aside>`;
}

const jump = key => setTimeout(() => document.getElementById('help-' + key)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);

export const helpClicks = {
  'help-toggle': () => setUi({ helpTip: !state.ui.helpTip }),
  'help-jump': el => jump(el.dataset.key),
  'help-open': el => { state.ui = { ...state.ui, helpTip: false }; go('help'); jump(el.dataset.key); }
};

export function wireHelp(root) {
  // A screen that cannot load (for example in a copy opened without the server) is left out.
  root.addEventListener('error', e => { const f = e.target.closest && e.target.closest('.help-shot'); if (f) f.hidden = true; }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.ui.helpTip) setUi({ helpTip: false }); });
}
