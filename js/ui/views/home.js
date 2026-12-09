// Home dashboard and the Ongoing / Completed initiative lists.
import { esc, icon, each, when, plural } from '../dom.js';
import { approvalLabel } from './approvals.js';
import { summary } from '../../engine/initiative.js';
import { phaseStepper } from './shell.js';
import { formatDate } from '../../engine/paths.js';

const sorted = list => [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
const dot = sum => (sum.atRisk ? 'var(--quantum)' : (sum.done ? 'var(--done)' : 'var(--blue)'));

function mark() {
  return `<div class="mark" aria-hidden="true">
    <span class="glow"></span><span class="pulse"></span><span class="pulse b"></span>
    <span class="orbit"><span class="sat" style="top:-4px;left:50%;width:8px;height:8px;margin-left:-4px;background:#66BEFF;box-shadow:0 0 12px rgba(0,149,255,.95)"></span><span class="sat" style="bottom:-3px;left:50%;width:6px;height:6px;margin-left:-3px;background:#E943E9;box-shadow:0 0 10px rgba(233,67,233,.85)"></span></span>
    <span class="orbit in"><span class="sat" style="top:50%;right:-3.5px;width:7px;height:7px;margin-top:-3.5px;background:#8F88FF;box-shadow:0 0 10px rgba(108,99,255,.9)"></span></span>
    <img src="assets/learning-mark.svg" alt="">
  </div>`;
}

// Shared database: initiatives still saved only in this browser can be moved into the shared space.
function browserOnlyNotice(s) {
  const n = s.repoKind === 'server' ? (s.browserOnly || []).length : 0;
  if (!n) return '';
  return `<div class="notice info row between" style="gap:12px;align-items:center" role="status">
    <span style="flex:1 1 320px">${icon('info', 18, '#66BEFF')} <b>${plural(n, 'initiative')} saved only in this browser.</b> Move ${n === 1 ? 'it' : 'them'} to the shared space so colleagues can see and continue ${n === 1 ? 'it' : 'them'}.</span>
    <button class="btn small" data-act="move-local" ${s.ui.moving ? 'disabled' : ''}>${s.ui.moving ? 'Moving…' : 'Move to the shared space'}</button>
  </div>`;
}

function deletedSection(s) {
  if (s.repoKind !== 'server') return '';
  if (!s.deleted) return `<button class="link small" data-act="show-deleted" style="align-self:flex-start">Recently deleted initiatives →</button>`;
  if (s.deleted === 'loading') return '<p class="small">Loading recently deleted initiatives…</p>';
  return `<div class="card" style="padding:16px 24px">
    <div class="row between"><h3 class="h3" style="font-size:16px">Recently deleted</h3><button class="link small" data-act="hide-deleted">Hide</button></div>
    <p class="small" style="margin:4px 0 10px">Deleted initiatives are kept for 90 days and can be restored by anyone.</p>
    ${s.deleted.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Initiative</th><th>Deleted</th><th class="num">Action</th></tr></thead><tbody>${each(s.deleted, d => `<tr>
      <td>${esc(d.name || 'Untitled initiative')}</td>
      <td class="tabular">${esc(new Date(d.deletedAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td>
      <td class="num"><button class="btn small ghost" data-act="restore-init" data-id="${esc(d.id)}">Restore</button></td></tr>`)}</tbody></table></div>`
    : '<p class="small">Nothing has been deleted.</p>'}
  </div>`;
}

// Where every initiative stands, for a team lead's quick read.
function portfolio(s, all) {
  const n = k => all.filter(x => !x.sum.done && x.sum.stage === k).length;
  const rows = [['Define', n('Define'), 'var(--blue)'], ['Design', n('Design'), '#8F88FF'], ['Assess', n('Assess'), '#66D0F7'], ['Completed', all.filter(x => x.sum.done).length, 'var(--done)']];
  const max = Math.max(1, ...rows.map(r => r[1])), late = all.filter(x => x.sum.atRisk).length, wait = (s.approvals && s.approvals.waiting) || 0;
  return `<div class="card tight">
    <h2 class="h3" style="font-size:18px;font-weight:400">Initiatives by phase</h2>
    ${each(rows, ([k, v, c]) => `<div class="pf-row"><span class="small">${k}</span><span class="bar" style="flex:1"><span style="width:${Math.round(v / max * 100)}%;background:${c}"></span></span><b class="tabular">${v}</b></div>`)}
    ${when(wait, () => `<button class="pf-alert info" data-act="go" data-screen="approvals">${icon('check', 15)} ${wait} waiting for your decision →</button>`)}
    ${when(late, `<button class="pf-alert warn" data-act="go" data-screen="ongoing">${icon('alert', 15)} ${plural(late, 'initiative')} past the due date →</button>`)}
  </div>`;
}

export function homeView(s, init) {
  const all = s.inits.map(i => ({ i, sum: summary(i) }));
  const ongoing = all.filter(x => !x.sum.done), done = all.filter(x => x.sum.done);
  const stats = [
    { k: 'Total initiatives', v: all.length, ic: 'layers', tone: '#66BEFF', bg: 'rgba(0,149,255,.16)', to: ongoing.length || !all.length ? 'ongoing' : 'done' },
    { k: 'Ongoing', v: ongoing.length, ic: 'clock', tone: '#66D0F7', bg: 'rgba(0,176,240,.14)', to: 'ongoing' },
    { k: 'Completed', v: done.length, ic: 'check', tone: '#66D0F7', bg: 'rgba(0,176,240,.16)', to: 'done' },
    { k: 'At risk', v: all.filter(x => x.sum.atRisk).length, ic: 'alert', tone: '#F19BF1', bg: 'rgba(233,67,233,.16)', to: 'ongoing' }
  ];
  const cur = init && init.created ? init : null;
  const sum = cur ? summary(cur) : null;
  return `<section class="stack" style="gap:20px">
    ${browserOnlyNotice(s)}
    <div class="hero">
      <div class="hero-text">
        <span class="eyebrow">Common Digital Platforms</span>
        <h2 class="hero-title" aria-label="Turn platform change into user adoption."><span class="hm" aria-hidden="true"><span class="hw" style="--i:0">Turn</span></span> <span class="hm" aria-hidden="true"><span class="hw" style="--i:1">platform</span></span> <span class="hm" aria-hidden="true"><span class="hw" style="--i:2">change</span></span> <span class="hm" aria-hidden="true"><span class="hw" style="--i:3">into</span></span> <span class="hm" aria-hidden="true"><span class="hw" style="--i:4">user</span></span> <span class="hm hl-wrap" aria-hidden="true"><span class="hl">adoption.<span class="hline"></span></span><span class="hbox"></span></span></h2>
        <p class="lead">Define the people, capabilities and learning support every digital platform initiative needs, then turn its system activities into a learning path for each persona.</p>
        <div class="row" style="gap:16px;margin-top:6px">
          <button class="btn" data-act="start-new">Start a new initiative ${icon('arrow', 15)}</button>
          ${when(cur, `<button class="link" data-act="continue">Resume active work →</button>`)}
        </div>
      </div>
      ${mark()}
      <div class="stats">${each(stats, x => `<button class="stat" data-act="go" data-screen="${x.to}" title="See ${esc(x.k.toLowerCase())}">
        <span class="ic" style="background:${x.bg};color:${x.tone}">${icon(x.ic, 21)}</span>
        <span><span class="v tabular">${x.v}</span><br><span class="k">${esc(x.k)}</span></span></button>`)}</div>
    </div>

    <div class="card ci" style="border-color:rgba(0,149,255,.3)">
      ${cur ? `
      <div class="ci-head">
        <div class="stack" style="gap:6px">
          <span class="eyebrow">Current Initiative</span>
          <div class="row"><h2 style="font-size:26px">${esc(cur.needs.name)}</h2><span class="chip info">New Platform</span></div>
          <span class="small">Started ${esc(cur.started || '—')} · Due ${esc(cur.due || '—')}${cur.needs.goLive ? ` · Go-live ${esc(formatDate(cur.needs.goLive))}` : ''}</span>
        </div>
        <div class="row">
          ${s.ui.confirmReset ? `<span class="small">Clear all progress on this initiative?</span>
            <button class="btn small solid-danger" data-act="reset-progress">Yes, reset</button>
            <button class="btn small ghost" data-act="ui" data-key="confirmReset" data-val="">Cancel</button>`
            : `<button class="btn ghost" data-act="ui" data-key="confirmReset" data-val="1">${icon('reset', 15)} Reset progress</button>`}
          <button class="btn" data-act="continue">Continue initiative ${icon('arrow', 15)}</button>
        </div>
      </div>
      <div class="ci-body">
        <div class="ci-status">
          <div class="donut" style="background:conic-gradient(var(--blue) ${sum.pct}%, rgba(255,255,255,.1) 0)"><span class="tabular">${sum.pct}%</span></div>
          <div class="stack" style="gap:10px">
            <div class="kv" style="border:0;padding:0"><span class="k">Current stage</span><span class="v">${esc(sum.stage)}</span></div>
            <div class="kv" style="border:0;padding:0"><span class="k">Next action</span><span class="v">${esc(sum.done ? 'Send the Design Document to the vendor' : sum.nextAction)}</span></div>
          </div>
        </div>
        <div class="ci-journey">
          <div class="row between"><b style="font-weight:500;font-size:13.5px">Enablement journey</b><button class="link" data-act="continue">View framework →</button></div>
          ${phaseStepper(cur, null, { embedded: true })}
        </div>
      </div>` : `
      <div class="empty">
        <span class="eyebrow">Current initiative</span>
        <h2>No initiative yet</h2>
        <p class="small" style="max-width:44ch">Start an initiative and save its Business Needs to track it here.</p>
        <button class="btn" data-act="start-new">Start a new initiative</button>
      </div>`}
    </div>

    <div class="two-col">
      <div class="card wide">
        <div class="row between"><h2 class="h3" style="font-size:18px;font-weight:400">Initiatives</h2><button class="link" data-act="go" data-screen="ongoing">View all initiatives →</button></div>
        ${all.length ? `<div class="table-wrap"><table class="data" style="min-width:620px">
          <thead><tr><th>Initiative</th><th>Type</th><th>Current stage</th><th>Start date</th><th>Due date</th><th>Progress</th></tr></thead>
          <tbody>${each(sorted(s.inits).slice(0, 6), i => { const sm = summary(i); return `<tr>
            <td><button class="link" style="color:#fff;text-decoration:underline;text-decoration-color:rgba(255,255,255,.3)" data-act="open" data-id="${esc(i.id)}">${esc(i.needs.name || 'Untitled initiative')}</button></td>
            <td class="small">New platform</td>
            <td><span class="row" style="gap:8px"><span style="width:9px;height:9px;border-radius:50%;background:${dot(sm)}"></span>${esc(sm.stage)} · ${esc(sm.atRisk ? 'Overdue' : sm.status)}</span></td>
            <td class="tabular">${esc(i.started || '—')}</td><td class="tabular">${esc(i.due || '—')}</td>
            <td><span class="row" style="gap:10px;flex-wrap:nowrap"><span class="bar"><span style="width:${sm.pct}%;background:${dot(sm)}"></span></span><span class="tabular small">${sm.pct}%</span></span></td></tr>`; })}</tbody></table></div>`
        : `<div class="empty"><span class="empty-ic">${icon('layers', 22)}</span><b>No initiatives yet</b><p class="small" style="max-width:46ch">Each initiative you start appears here with its phase, dates and progress.</p><button class="btn small" data-act="start-new">Start a new initiative</button></div>`}
      </div>
      <div class="narrow stack" style="gap:20px">
        ${when(all.length, () => portfolio(s, all))}
        <div class="card tight">
          <h2 class="h3" style="font-size:18px;font-weight:400">Next actions</h2>
          ${ongoing.length ? each(sorted(ongoing.map(x => x.i)).slice(0, 4), i => { const sm = summary(i); return `<button class="row" style="flex-wrap:nowrap;gap:12px;padding:10px 0;border:0;border-bottom:1px solid var(--line-soft);background:none;text-align:left;color:inherit" data-act="open" data-id="${esc(i.id)}">
            <span class="stat ic" style="width:34px;height:34px;padding:0;border-radius:10px;background:rgba(0,149,255,.14);color:var(--blue-pale);border:0">${icon('doc', 16)}</span>
            <span style="flex:1;min-width:0"><span style="display:block;font-size:13px;font-weight:500">${esc(sm.nextAction)}</span><span class="tiny">${esc(i.needs.name)} · ${esc(sm.status)}</span></span>
            <span class="tiny" style="text-align:right;white-space:nowrap">Initiative due<br><span style="color:var(--muted)">${esc(i.due || '—')}</span></span></button>`; }) : `<p class="small">No actions yet. The next step of each ongoing initiative is listed here.</p>`}
        </div>
      </div>
    </div>
  </section>`;
}

export function listView(s) {
  const doneTab = s.screen === 'done';
  const all = s.inits.map(i => ({ i, sum: summary(i) }));
  const inTab = all.filter(x => x.sum.done === doneTab);
  const q = String(s.ui.listQ || '').trim().toLowerCase(), phase = s.ui.listPhase || '', order = s.ui.listSort || 'updated';
  const hit = x => (!q || String(x.i.needs.name || '').toLowerCase().includes(q)) && (!phase || (phase === 'late' ? x.sum.atRisk : x.sum.stage === phase));
  const by = { updated: (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')), name: (a, b) => String(a.needs.name || '').localeCompare(String(b.needs.name || '')),
    due: (a, b) => (Date.parse(a.due || '') || Infinity) - (Date.parse(b.due || '') || Infinity), golive: (a, b) => String(a.needs.goLive || '9999').localeCompare(String(b.needs.goLive || '9999')) };
  const list = inTab.filter(hit).map(x => x.i).sort(by[order] || by.updated);
  const filtered = !!(q || phase);
  const counts = { ongoing: all.filter(x => !x.sum.done).length, done: all.filter(x => x.sum.done).length };
  return `<section class="stack" style="gap:18px">
    ${browserOnlyNotice(s)}
    <div class="row between" style="align-items:flex-end">
      <div class="stack" style="gap:6px">
        <h2 style="font-size:22px">${doneTab ? 'Completed initiatives' : 'Ongoing initiatives'}</h2>
        <p class="lead">${doneTab ? 'Initiatives whose learning paths are reviewed and whose Design Document is ready for the vendor. Open one to review or download its Design Document.' : 'Initiatives still moving through Define, Design and Assess. Open one to continue, or delete an initiative you no longer need.'}</p>
      </div>
      <button class="btn" data-act="start-new">Start a new initiative ${icon('arrow', 15)}</button>
    </div>
    <div class="tabs" role="tablist" aria-label="Initiatives">
      ${each([['ongoing', 'Ongoing'], ['done', 'Completed']], ([k, l]) => `<button class="tab" role="tab" aria-selected="${s.screen === k}" data-act="go" data-screen="${k}">${l} <span class="chip soft" style="padding:1px 8px">${counts[k]}</span></button>`)}
    </div>
    ${when(inTab.length, () => `<div class="list-tools">
      <label class="search">${icon('search', 16)}<input class="input" id="list-q" type="search" placeholder="Search by initiative name" aria-label="Search initiatives" value="${esc(s.ui.listQ || '')}" data-inp="list-q"></label>
      ${when(!doneTab, () => `<select class="input" aria-label="Filter by phase" data-chg="list-ui" data-key="listPhase">${each([['', 'All phases'], ['Define', 'Define'], ['Design', 'Design'], ['Assess', 'Assess'], ['late', 'Past the due date']], ([v, l]) => `<option value="${v}" ${phase === v ? 'selected' : ''}>${l}</option>`)}</select>`)}
      <select class="input" aria-label="Sort" data-chg="list-ui" data-key="listSort">${each([['updated', 'Latest change first'], ['name', 'Name (A to Z)'], ['due', 'Due date'], ['golive', 'Go-live date']], ([v, l]) => `<option value="${v}" ${order === v ? 'selected' : ''}>${l}</option>`)}</select>
      ${when(filtered, `<span class="small">${list.length} of ${inTab.length} shown</span><button class="link small" data-act="list-clear">Clear</button>`)}
    </div>`)}
    <div class="card" style="padding:8px 24px 14px">
      ${list.length ? `<div class="table-wrap"><table class="data" style="min-width:860px">
        <thead><tr><th style="padding-top:14px">Initiative</th><th style="padding-top:14px">Current stage</th><th style="padding-top:14px">Start date</th><th style="padding-top:14px">Due date</th><th style="padding-top:14px">Progress</th><th class="num" style="padding-top:14px">Actions</th></tr></thead>
        <tbody>${each(list, i => {
          const sm = summary(i), asking = s.ui.confirmDelete === i.id;
          return `<tr class="${asking ? 'hl' : ''}">
            <td><button class="link" style="color:#fff;font-size:13.5px" data-act="open" data-id="${esc(i.id)}">${esc(i.needs.name || 'Untitled initiative')}</button><br><span class="tiny">New platform${i.id === s.activeId ? ' · Current initiative' : ''}</span>${approvalLabel(s, i.id) ? `<br><span class="tiny" style="color:var(--blue-pale)">${esc(approvalLabel(s, i.id))}</span>` : ''}</td>
            <td><span class="row" style="gap:8px;flex-wrap:nowrap"><span style="width:9px;height:9px;border-radius:50%;background:${dot(sm)};flex:none"></span>${esc(sm.stage)} · ${esc(sm.atRisk ? 'Overdue' : sm.status)}</span></td>
            <td class="tabular">${esc(i.started || '—')}</td>
            <td class="tabular" style="${sm.atRisk ? 'color:#F19BF1' : ''}">${esc(i.due || '—')}</td>
            <td><span class="row" style="gap:10px;flex-wrap:nowrap"><span class="bar"><span style="width:${sm.pct}%;background:${dot(sm)}"></span></span><span class="tabular small">${sm.pct}%</span></span></td>
            <td class="num" style="white-space:nowrap">${asking ? `<span class="small">${s.repoKind === 'server' ? 'Delete for everyone?' : 'Delete for good?'}</span>
              <button class="btn small solid-danger" data-act="delete-init" data-id="${esc(i.id)}">Yes, delete</button>
              <button class="btn small ghost" data-act="ui" data-key="confirmDelete" data-val="">Cancel</button>`
              : `<button class="btn small ghost" data-act="open" data-id="${esc(i.id)}">${sm.done ? 'Open' : 'Continue'}</button>
              ${when(!doneTab, `<button class="btn small danger" data-act="ui" data-key="confirmDelete" data-val="${esc(i.id)}" aria-label="Delete ${esc(i.needs.name)}">${icon('trash', 14)} Delete</button>`)}`}</td>
          </tr>`;
        })}</tbody></table></div>`
      : filtered ? `<div class="empty"><span class="empty-ic">${icon('search', 22)}</span><b>No initiative matches</b><p class="small">Try another name or phase.</p><button class="btn small ghost" data-act="list-clear">Clear search and filters</button></div>`
      : `<div class="empty"><span class="empty-ic">${icon(doneTab ? 'check' : 'clock', 22)}</span><b>${doneTab ? 'No completed initiatives yet' : 'No ongoing initiatives'}</b><p class="small" style="max-width:46ch">${doneTab ? 'An initiative moves here once its learning paths are reviewed and its Design Document is ready for the vendor.' : 'Start a new initiative to begin with Business Needs in the Define phase.'}</p>${doneTab ? '<button class="btn small ghost" data-act="go" data-screen="ongoing">See ongoing initiatives</button>' : '<button class="btn small" data-act="start-new">Start a new initiative</button>'}</div>`}
    </div>
    <p class="tiny">${plural(all.length, 'initiative')} in total · ${s.repoKind === 'server' && s.auth && s.auth.user && s.auth.user.role !== 'admin' && (s.auth.user.role === 'vendor' || s.auth.user.scope === 'own') ? 'you see only the initiatives you created' : s.repoKind === 'server' ? 'shared with everyone who uses this site' : s.repoKind === 'shared' ? 'shared with everyone who can open this page' : 'saved in this browser only'}.</p>
    ${deletedSection(s)}
  </section>`;
}
