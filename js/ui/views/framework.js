// Framework content editor (admins, content editor switched on). Edits a shared draft of the
// framework's wording and inventories; publishing makes a new version for new initiatives.
import { esc, icon, each, when } from '../dom.js';
import { LEVELS } from '../../rules/framework.js';
import { DOC_TEXT_LABELS } from '../../rules/documentText.js';
import { builtInCatalog, FAMILIES } from '../../engine/catalog.js';

const TABS = [['personas', 'Personas'], ['proficiency', 'Proficiency'], ['learning', 'Learning modes'], ['assessment', 'Assessment modes'], ['document', 'Design Document'], ['versions', 'Versions']];
const BUILT = builtInCatalog();
const fmt = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const inp = (path, value, { label, id, max = 200, ph = '' } = {}) => `<div class="field">${label ? `<label for="${id}">${label}</label>` : ''}<input class="input" id="${id}" value="${esc(value || '')}" maxlength="${max}" placeholder="${esc(ph)}" data-inp="fx" data-path="${path}"></div>`;
const area = (path, value, { label, id, max = 1200, rows = 3, ph = '' } = {}) => `<div class="field">${label ? `<label for="${id}">${label}</label>` : ''}<textarea class="textarea" id="${id}" rows="${rows}" maxlength="${max}" placeholder="${esc(ph)}" data-inp="fx" data-path="${path}">${esc(value || '')}</textarea></div>`;
const box = (path, checked, label, extra = '') => `<label class="perm-check"><input class="check" type="checkbox" ${checked ? 'checked' : ''} data-chg="fx" data-path="${path}" ${extra}> ${label}</label>`;

function personasTab(d, pub) {
  const builtKeys = new Set(BUILT.personas.map(p => p.key));
  return `<p class="small">Edit how each persona is described. Personas keep a fixed internal key, so initiatives that use them are not affected. Retire a persona to remove it from new selections; it stays on initiatives that already use it.</p>
    ${each(d.personas, (p, i) => `<details class="card fx-item" ${i === 0 ? 'open' : ''}><summary class="row between"><span><b style="font-weight:500">${esc(p.title || p.key)}</b> <span class="tiny">${p.key !== p.title ? `Key: ${esc(p.key)}` : ''}${builtKeys.has(p.key) ? '' : `${p.key !== p.title ? ' · ' : ''}added`}</span></span>${p.retired ? '<span class="chip soft">Retired</span>' : ''}</summary>
      <div class="grid2">${inp(`personas.${i}.title`, p.title, { label: 'Name', id: `fp-t-${i}`, max: 80 })}${inp(`personas.${i}.archetype`, p.archetype, { label: 'Archetype', id: `fp-a-${i}`, max: 80 })}</div>
      ${area(`personas.${i}.summary`, p.summary, { label: 'Summary (shown on cards)', id: `fp-s-${i}`, max: 400, rows: 2 })}
      ${area(`personas.${i}.definition`, p.definition, { label: 'Definition', id: `fp-d-${i}`, max: 2000, rows: 4 })}
      <div class="grid2">${area(`personas.${i}.quote`, p.quote, { label: 'Quote', id: `fp-q-${i}`, max: 600, rows: 2 })}${area(`personas.${i}.roles`, p.roles, { label: 'Typical roles', id: `fp-r-${i}`, max: 400, rows: 2 })}</div>
      ${box(`personas.${i}.retired`, p.retired, 'Retired (not offered for new selections)')}
    </details>`)}
    <form class="card fx-add" data-submit="fx-add-persona" novalidate><h3 class="h3">Add a persona</h3>
      <p class="small">A new persona starts as a copy of an existing one, including its capability statements and baseline level, then takes the name and summary you give it.</p>
      <div class="grid2"><div class="field"><label for="fx-np-title">Name</label><input class="input" id="fx-np-title" name="title" maxlength="80" required placeholder="For example, Field Inspector"></div>
        <div class="field"><label for="fx-np-base">Start from</label><select class="select" id="fx-np-base" name="base">${each(BUILT.personas, p => `<option value="${esc(p.key)}">${esc((pub.personas.find(x => x.key === p.key) || p).title)}</option>`)}</select></div></div>
      ${'<div class="field"><label for="fx-np-sum">Summary</label><textarea class="textarea" id="fx-np-sum" name="summary" rows="2" maxlength="400"></textarea></div>'}
      <div><button class="btn small" type="submit">Add persona</button></div></form>`;
}

function proficiencyTab(d) {
  return `<p class="small">The wording people see when setting proficiency. The logic stays fixed: three levels (Essential, Proficient, Advanced), three yes/no questions per capability domain, and the first "No" sets the domain's level.</p>
    <div class="card"><h3 class="h3">The three questions</h3>${each(d.levelQuestions, (q, i) => area(`levelQuestions.${i}`, q, { label: `Question ${i + 1}${['', ' (a No sets Essential)', ' (a No sets Proficient; Yes to all sets Advanced)'][i]}`, id: `fq-${i}`, max: 300, rows: 2 }))}</div>
    <div class="card"><h3 class="h3">Capability domains</h3><div class="table-wrap"><table class="data"><thead><tr><th>Domain</th><th>Name</th><th>Short name</th><th>Column heading</th></tr></thead><tbody>
      ${each(d.domains, (x, i) => `<tr><td class="small">${esc(BUILT.domains[i].name)}</td><td>${inp(`domains.${i}.name`, x.name, { id: `fd-n-${i}`, max: 60 })}</td><td>${inp(`domains.${i}.short`, x.short, { id: `fd-s-${i}`, max: 40 })}</td><td>${inp(`domains.${i}.header`, x.header, { id: `fd-h-${i}`, max: 60 })}</td></tr>`)}</tbody></table></div></div>
    <div class="card"><h3 class="h3">Level descriptions</h3><p class="small">Shown above each level's learning modes.</p>${each(LEVELS, l => area(`levelNotes.${l}`, d.levelNotes[l], { label: l, id: `fl-${l}`, max: 300, rows: 2 }))}</div>`;
}

function modesTab(d, kind, pub) {
  const list = kind === 'learning' ? d.learningModes : d.assessmentModes, key = kind === 'learning' ? 'learningModes' : 'assessmentModes';
  const inPub = new Set((kind === 'learning' ? pub.learningModes : pub.assessmentModes).map(m => m.level + '|' + m.name));
  return `<p class="small">${kind === 'learning' ? 'Each level includes the modes of the levels below it. "Default set" modes are pre-selected for personas at that level.' : 'Each level needs at least one assessment mode in the default set, because every level up to a persona\'s must be assessed.'} Retiring a mode removes it from new selections; an initiative moved onto this version that still uses it sees it marked as outside the framework. Renaming a mode counts as a new mode for initiatives moved onto this version.</p>
    ${each(LEVELS, level => {
      const rows = list.map((m, i) => [m, i]).filter(([m]) => m.level === level);
      return `<div class="card"><div class="row between"><h3 class="h3">${level}</h3><button class="btn small ghost" data-act="fx-add-mode" data-kind="${kind}" data-level="${level}">+ Add ${kind === 'learning' ? 'learning' : 'assessment'} mode</button></div>
        <div class="table-wrap"><table class="data"><thead><tr><th style="min-width:200px">Name</th>${kind === 'learning' ? '<th>Type</th>' : '<th style="min-width:180px">Evidence</th><th style="min-width:160px">Source</th>'}<th>Default set</th><th>Retired</th><th></th></tr></thead><tbody>
        ${each(rows, ([m, i]) => `<tr class="${m.retired ? 'fx-retired' : ''}"><td>${inp(`${key}.${i}.name`, m.name, { id: `fm-${kind}-${i}`, max: 80 })}</td>
          ${kind === 'learning' ? `<td><select class="select" data-chg="fx" data-path="${key}.${i}.family" aria-label="Type">${each(FAMILIES, f => `<option ${m.family === f ? 'selected' : ''}>${f}</option>`)}</select></td>`
            : `<td>${inp(`${key}.${i}.evidence`, m.evidence, { id: `fe-${i}`, max: 200 })}</td><td>${inp(`${key}.${i}.source`, m.source, { id: `fs-${i}`, max: 200 })}</td>`}
          <td>${box(`${key}.${i}.inDefault`, m.inDefault, '<span class="sr">Default set</span>')}</td><td>${box(`${key}.${i}.retired`, m.retired, '<span class="sr">Retired</span>')}</td>
          <td>${inPub.has(m.level + '|' + m.name) ? '' : `<button class="link small" data-act="fx-remove-mode" data-key="${key}" data-i="${i}">Remove</button>`}</td></tr>`)}</tbody></table></div></div>`;
    })}`;
}

function documentTab(d) {
  return `<p class="small">The fixed wording of the Design Document. Its calculated content (personas, paths, timings, deviations) always comes from the initiative. Leave a field empty to use the built-in wording shown in grey.</p>
    <div class="card">${each(Object.keys(DOC_TEXT_LABELS), k => area(`document.${k}`, d.document[k] === BUILT.document[k] ? '' : d.document[k], { label: esc(DOC_TEXT_LABELS[k]), id: `fdoc-${k}`, max: 1200, rows: (BUILT.document[k] || '').length > 90 ? 3 : 1, ph: BUILT.document[k] }))}</div>`;
}

function versionsTab(s, st) {
  const older = s.inits.filter(i => (Number(i.catalogVersion) || 0) !== st.currentVersion);
  return `<div class="card"><h3 class="h3">Published versions</h3><p class="small">New initiatives start on the current version (${st.currentVersion}). Initiatives keep the version they started on until you move them. Restoring publishes an earlier version again as a new version.</p>
    <div class="table-wrap"><table class="data" style="min-width:760px"><thead><tr><th>Version</th><th>Published</th><th>What changed</th><th>Initiatives</th><th class="num"></th></tr></thead><tbody>
    ${each(st.versions, v => `<tr><td><b>${v.version}</b>${v.version === st.currentVersion ? ' <span class="chip info">Current</span>' : ''}</td>
      <td class="small">${v.publishedBy ? `${esc(v.publishedBy)}<br><span class="tiny">${esc(fmt(v.publishedAt))}</span>` : 'Built in'}</td>
      <td class="tiny" style="max-width:380px">${esc(v.note || '')}${v.changes.length ? `<br>${each(v.changes.slice(0, 6), c => `${esc(c)}<br>`)}${v.changes.length > 6 ? `and ${v.changes.length - 6} more` : ''}` : ''}</td>
      <td class="small">${st.usage[v.version] || 0}</td>
      <td class="num">${v.version !== st.currentVersion ? `<button class="btn small ghost" data-act="fx-restore" data-v="${v.version}">Restore</button>` : ''}</td></tr>`)}</tbody></table></div></div>
    <div class="card"><h3 class="h3">Initiatives on earlier versions</h3>
    ${older.length ? `<p class="small">Moving an initiative onto version ${st.currentVersion} changes the personas, modes and wording it uses. Review it afterwards: choices that are no longer in the framework show as deviations.</p>
      <div class="table-wrap"><table class="data"><thead><tr><th>Initiative</th><th>Version</th><th class="num"></th></tr></thead><tbody>
      ${each(older, i => `<tr><td>${esc(i.needs.name || 'Untitled initiative')}</td><td class="small">${Number(i.catalogVersion) || 0}</td><td class="num"><button class="btn small ghost" data-act="fx-move" data-id="${esc(i.id)}">Move to version ${st.currentVersion}</button></td></tr>`)}</tbody></table></div>`
      : '<p class="small">Every initiative is on the current version.</p>'}</div>`;
}

export function frameworkView(s) {
  const fx = s.fx || {};
  if (!fx.st) return '<div class="empty"><span class="spinner"></span><span class="small">Loading framework content…</span></div>';
  const st = fx.st, d = fx.draft, tab = fx.tab || 'personas';
  const hasDraft = !!st.draft || fx.dirty;
  const problems = fx.problems || st.draftProblems || [];
  return `<section class="stack" style="gap:18px">
    <div class="stack" style="gap:6px"><h2 style="font-size:22px">Framework content</h2>
      <p class="lead">Edit the wording and inventories of the CDP Learning Framework. Changes go into a shared draft; publishing makes a new version that new initiatives start on. The framework's logic never changes.</p></div>
    <div class="card fx-bar ${hasDraft ? 'has-draft' : ''}">
      <div class="row between" style="gap:12px;flex-wrap:wrap">
        <div class="stack" style="gap:2px"><b style="font-weight:500">Current version: ${st.currentVersion}${st.currentVersion === 0 ? ' (built in)' : ''}</b>
          <span class="small">${fx.dirty ? 'Unsaved changes in your draft.' : st.draft ? `Draft saved by ${esc(st.draftBy || '')} on ${esc(fmt(st.draftAt))}.` : 'No draft. Edit anything below to start one.'}</span></div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <button class="btn small ghost" data-act="fx-save" ${fx.dirty && !fx.busy ? '' : 'disabled'}>Save draft</button>
          ${when(hasDraft, `<button class="btn small ghost" data-act="fx-discard" ${fx.busy ? 'disabled' : ''}>Discard draft</button>`)}
        </div>
      </div>
      ${when(st.draftChanges.length && !fx.dirty, () => `<div class="small"><b style="font-weight:500">In the draft:</b> ${each(st.draftChanges.slice(0, 8), c => `${esc(c)}; `)}${st.draftChanges.length > 8 ? `and ${st.draftChanges.length - 8} more.` : ''}</div>`)}
      ${when(problems.length, () => `<div class="notice warn" role="alert">${icon('alert', 16, '#F5A3F5')}<span><b>Fix before publishing:</b><br>${each(problems.slice(0, 8), x => `${esc(x)}<br>`)}</span></div>`)}
      ${when(st.draft && !fx.dirty && !problems.length && st.draftChanges.length, `<form class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end" data-submit="fx-publish" novalidate>
        <div class="field" style="flex:1 1 280px"><label for="fx-note">What changed and why <span class="tiny">(shown in the version history)</span></label><input class="input" id="fx-note" name="note" maxlength="500" placeholder="For example, Adds video walkthroughs for Essential users"></div>
        <button class="btn small" type="submit" ${fx.busy ? 'disabled' : ''}>${icon('check', 14)} Publish as version ${st.currentVersion + 1}</button></form>`)}
    </div>
    <div class="tabs" role="tablist" aria-label="Framework content">${each(TABS, ([k, l]) => `<button class="tab" role="tab" aria-selected="${tab === k}" data-act="fx-tab" data-tab="${k}">${l}</button>`)}</div>
    <div class="stack" style="gap:14px">${
      tab === 'personas' ? personasTab(d, st.published) : tab === 'proficiency' ? proficiencyTab(d) : tab === 'learning' ? modesTab(d, 'learning', st.published)
      : tab === 'assessment' ? modesTab(d, 'assessment', st.published) : tab === 'document' ? documentTab(d) : versionsTab(s, st)}</div>
  </section>`;
}
