// Framework content: the editable wording and inventories of the CDP Learning Framework, as one
// "catalog" an admin can edit and publish in versions. The logic never changes: there are always
// three levels, three questions per domain and the "first No sets the level" rule; personas keep
// fixed keys; every level keeps at least one learning and one assessment mode in its default set.
//
// A catalog is a full snapshot:
//   { schema, personas: [{ key, title, archetype, summary, definition, quote, roles, base?, retired }],
//     levelQuestions: [3 strings], domains: [{ key, name, short, header }], levelNotes: { level: text },
//     learningModes: [{ name, level, family, inDefault, retired }],
//     assessmentModes: [{ name, level, evidence, source, inDefault, retired }],
//     document: { key: text } }
//
// applyCatalog() writes a catalog into the shared rule lists in place (so every module sees it),
// starting from the built-in framework each time; applyCatalog(null) restores the built-in one.
import { PERSONAS, PROFILES } from '../rules/personas.js';
import { LEVELS, LEVEL_QUESTIONS, DOMAINS, MODE_GROUPS, ASSESS_GROUPS, ASSESS_DEFAULT } from '../rules/framework.js';
import { DOC_TEXT } from '../rules/documentText.js';
import { MODE_FAMILIES } from './document.js';
import { refreshModes } from './modes.js';

export const SCHEMA = 1;
export const FAMILIES = MODE_FAMILIES.map(f => f.short);
export const PERSONA_TEXT = ['title', 'archetype', 'summary', 'definition', 'quote', 'roles'];
const LIMITS = { title: 80, archetype: 80, summary: 400, definition: 2000, quote: 600, roles: 400, name: 80, evidence: 200, source: 200, question: 300, doc: 1200 };

const copy = x => JSON.parse(JSON.stringify(x));
// The built-in framework, captured before anything is applied.
const BUILT_IN = {
  personas: copy(PERSONAS), profiles: copy(PROFILES), questions: copy(LEVEL_QUESTIONS), domains: copy(DOMAINS),
  modeGroups: copy(MODE_GROUPS), assessGroups: copy(ASSESS_GROUPS), assessDefault: copy(ASSESS_DEFAULT),
  families: copy(MODE_FAMILIES), doc: copy(DOC_TEXT)
};
const familyOf = mode => (BUILT_IN.families.find(f => f.modes.includes(mode)) || BUILT_IN.families[0]).short;

// The built-in framework as a catalog: the starting point of the first draft.
export function builtInCatalog() {
  return {
    schema: SCHEMA,
    personas: BUILT_IN.personas.map(key => ({ key, ...Object.fromEntries(PERSONA_TEXT.map(f => [f, BUILT_IN.profiles[key][f] || ''])), retired: false })),
    levelQuestions: copy(BUILT_IN.questions),
    domains: BUILT_IN.domains.map(d => ({ key: d.key, name: d.name, short: d.short, header: d.header })),
    levelNotes: Object.fromEntries(BUILT_IN.modeGroups.map(g => [g.level, g.note || ''])),
    learningModes: BUILT_IN.modeGroups.flatMap(g => g.modes.map(([name, inDefault]) => ({ name, level: g.level, family: familyOf(name), inDefault: !!inDefault, retired: false }))),
    assessmentModes: BUILT_IN.assessGroups.flatMap(g => g.modes.map(([name, evidence, source]) => ({ name, level: g.level, evidence, source, inDefault: (BUILT_IN.assessDefault[g.level] || []).includes(name), retired: false }))),
    document: copy(BUILT_IN.doc)
  };
}

const str = v => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim() : '');

// Problems that would break the framework's logic or the screens; empty when the catalog is usable.
export function catalogProblems(c) {
  const p = [];
  if (!c || typeof c !== 'object') return ['The content is missing.'];
  const builtKeys = new Set(BUILT_IN.personas);
  // Personas
  const personas = Array.isArray(c.personas) ? c.personas : [];
  const keys = new Set();
  personas.forEach((x, i) => {
    const where = `Persona ${i + 1}`;
    if (!x || !/^[A-Za-z][A-Za-z0-9 &'-]{1,40}$/.test(x.key || '')) p.push(`${where}: the internal key is not valid.`);
    else if (keys.has(x.key)) p.push(`${where}: the key "${x.key}" is used twice.`);
    else keys.add(x.key);
    if (!str(x && x.title)) p.push(`${where}: enter a name.`);
    if (x && !builtKeys.has(x.key) && !builtKeys.has(x.base)) p.push(`${where} (${str(x.title) || x.key}): choose an existing persona to start from.`);
    PERSONA_TEXT.forEach(f => { if (x && typeof x[f] === 'string' && x[f].length > LIMITS[f]) p.push(`${where}: "${f}" is longer than ${LIMITS[f]} characters.`); });
  });
  BUILT_IN.personas.forEach(k => { if (!keys.has(k)) p.push(`The built-in persona "${BUILT_IN.profiles[k].title}" cannot be deleted; retire it instead.`); });
  if (!personas.some(x => x && !x.retired)) p.push('Keep at least one persona that is not retired.');
  // Proficiency wording
  if (!Array.isArray(c.levelQuestions) || c.levelQuestions.length !== 3 || c.levelQuestions.some(q => !str(q) || q.length > LIMITS.question)) p.push('The three proficiency questions must each have wording (up to 300 characters).');
  const doms = Array.isArray(c.domains) ? c.domains : [];
  if (doms.length !== BUILT_IN.domains.length || BUILT_IN.domains.some((d, i) => !doms[i] || doms[i].key !== d.key)) p.push('The four capability domains cannot be added, removed or reordered.');
  doms.forEach(d => { if (!str(d && d.name) || !str(d && d.header) || !str(d && d.short)) p.push(`Capability domain "${(d && d.key) || '?'}": every name must be filled in.`); });
  // Modes
  const checkModes = (list, label, extra) => {
    const names = new Set();
    (Array.isArray(list) ? list : []).forEach((m, i) => {
      const where = `${label} ${i + 1}`;
      if (!m || !str(m.name)) { p.push(`${where}: enter a name.`); return; }
      if (m.name.length > LIMITS.name) p.push(`${where}: the name is longer than ${LIMITS.name} characters.`);
      const id = m.level + '|' + m.name.toLowerCase();
      if (names.has(id)) p.push(`${label} "${m.name}" appears twice at ${m.level}.`);
      names.add(id);
      if (!LEVELS.includes(m.level)) p.push(`${label} "${m.name}": choose a level.`);
      extra(m);
    });
    LEVELS.forEach(l => {
      if (!(list || []).some(m => m && m.level === l && !m.retired)) p.push(`Keep at least one ${label.toLowerCase()} at ${l}.`);
      if (!(list || []).some(m => m && m.level === l && !m.retired && m.inDefault)) p.push(`Keep at least one ${label.toLowerCase()} at ${l} in the default set.`);
    });
  };
  checkModes(c.learningModes, 'Learning mode', m => { if (!FAMILIES.includes(m.family)) p.push(`Learning mode "${m.name}": choose a type (${FAMILIES.join(', ')}).`); });
  // A mode may sit at more than one level (the built-in framework does this), but keeps one type.
  const fam = {};
  (c.learningModes || []).forEach(m => { if (m && m.name) { const k = m.name.toLowerCase(); if (fam[k] && fam[k] !== m.family) p.push(`Learning mode "${m.name}" has a different type at different levels.`); fam[k] = m.family; } });
  checkModes(c.assessmentModes, 'Assessment mode', m => { if ((m.evidence || '').length > LIMITS.evidence || (m.source || '').length > LIMITS.source) p.push(`Assessment mode "${m.name}": evidence and source are limited to 200 characters.`); });
  // Document
  const doc = c.document || {};
  Object.keys(BUILT_IN.doc).forEach(k => {
    if (typeof doc[k] !== 'string') return;
    if (doc[k].length > LIMITS.doc) p.push(`Design Document text "${k}" is longer than ${LIMITS.doc} characters.`);
    if (!str(doc[k]) && /Title$|^org$|^docTitle$/.test(k)) p.push(`Design Document text "${k}" cannot be empty.`);
  });
  return p;
}

// Writes a catalog into the shared rule lists (or restores the built-in framework for null).
export function applyCatalog(c) {
  const b = copy(BUILT_IN);
  // Reset to built-in
  PERSONAS.splice(0, PERSONAS.length, ...b.personas);
  Object.keys(PROFILES).forEach(k => delete PROFILES[k]); Object.assign(PROFILES, b.profiles);
  LEVEL_QUESTIONS.splice(0, LEVEL_QUESTIONS.length, ...b.questions);
  DOMAINS.splice(0, DOMAINS.length, ...b.domains);
  MODE_GROUPS.splice(0, MODE_GROUPS.length, ...b.modeGroups);
  ASSESS_GROUPS.splice(0, ASSESS_GROUPS.length, ...b.assessGroups);
  Object.keys(ASSESS_DEFAULT).forEach(k => delete ASSESS_DEFAULT[k]); Object.assign(ASSESS_DEFAULT, b.assessDefault);
  MODE_FAMILIES.forEach((f, i) => { f.modes = b.families[i].modes; });
  Object.keys(DOC_TEXT).forEach(k => delete DOC_TEXT[k]); Object.assign(DOC_TEXT, b.doc);
  if (c) {
    // Personas: retired ones stay known (old initiatives) but leave the selection list.
    let n = Object.keys(PROFILES).length;
    c.personas.forEach(x => {
      if (!PROFILES[x.key]) { n++; PROFILES[x.key] = { ...copy(b.profiles[x.base]), code: 'PR-' + String(n).padStart(2, '0') }; }
      PERSONA_TEXT.forEach(f => { if (typeof x[f] === 'string' && x[f].trim()) PROFILES[x.key][f] = x[f].trim(); });
    });
    PERSONAS.splice(0, PERSONAS.length, ...c.personas.filter(x => !x.retired).map(x => x.key));
    LEVEL_QUESTIONS.splice(0, 3, ...c.levelQuestions.map(str));
    c.domains.forEach((d, i) => Object.assign(DOMAINS[i], { name: str(d.name), short: str(d.short), header: str(d.header) }));
    // Modes: retired ones leave the framework in this version.
    MODE_GROUPS.splice(0, MODE_GROUPS.length, ...LEVELS.map(level => ({ level, note: str((c.levelNotes || {})[level]), modes: c.learningModes.filter(m => m.level === level && !m.retired).map(m => [str(m.name), !!m.inDefault]) })));
    ASSESS_GROUPS.splice(0, ASSESS_GROUPS.length, ...LEVELS.map(level => ({ level, modes: c.assessmentModes.filter(m => m.level === level && !m.retired).map(m => [str(m.name), str(m.evidence), str(m.source)]) })));
    Object.keys(ASSESS_DEFAULT).forEach(k => delete ASSESS_DEFAULT[k]);
    LEVELS.forEach(level => { ASSESS_DEFAULT[level] = c.assessmentModes.filter(m => m.level === level && !m.retired && m.inDefault).map(m => str(m.name)); });
    MODE_FAMILIES.forEach(f => { f.modes = [...new Set(c.learningModes.filter(m => !m.retired && m.family === f.short).map(m => str(m.name)))]; });
    Object.entries(c.document || {}).forEach(([k, v]) => { if (k in DOC_TEXT && typeof v === 'string' && v.trim()) DOC_TEXT[k] = v.trim(); });
  }
  refreshModes();
}

// Compares values regardless of key order (the database may store object keys in another order).
const same = (x, y) => stable(x) === stable(y);
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}

// What changed between two catalogs, as short lines for the editor and the activity log.
export function catalogChanges(from, to) {
  const out = [];
  const a = from || builtInCatalog(), b = to;
  const byKey = list => Object.fromEntries((list || []).map(x => [x.key, x]));
  const pa = byKey(a.personas), pb = byKey(b.personas);
  b.personas.forEach(x => {
    if (!pa[x.key]) out.push(`Persona added: ${x.title}`);
    else {
      if (!pa[x.key].retired && x.retired) out.push(`Persona retired: ${x.title}`);
      if (pa[x.key].retired && !x.retired) out.push(`Persona restored: ${x.title}`);
      const f = PERSONA_TEXT.filter(k => (pa[x.key][k] || '') !== (x[k] || ''));
      if (f.length) out.push(`Persona "${x.title}": ${f.join(', ')} changed`);
    }
  });
  if (!same(a.levelQuestions, b.levelQuestions)) out.push('Proficiency question wording changed');
  if (!same(a.domains, b.domains)) out.push('Capability domain names changed');
  if (!same(a.levelNotes, b.levelNotes)) out.push('Level descriptions changed');
  const modeDiff = (la, lb, label) => {
    const id = m => m.level + '|' + m.name;
    const ma = Object.fromEntries((la || []).map(m => [id(m), m])), mb = Object.fromEntries((lb || []).map(m => [id(m), m]));
    (lb || []).forEach(m => {
      const o = ma[id(m)];
      if (!o) out.push(`${label} added: ${m.name} (${m.level})`);
      else if (!o.retired && m.retired) out.push(`${label} retired: ${m.name}`);
      else if (o.retired && !m.retired) out.push(`${label} restored: ${m.name}`);
      else if (!same(o, m)) out.push(`${label} changed: ${m.name}`);
    });
    (la || []).forEach(m => { if (!mb[id(m)]) out.push(`${label} removed: ${m.name}`); });
  };
  modeDiff(a.learningModes, b.learningModes, 'Learning mode');
  modeDiff(a.assessmentModes, b.assessmentModes, 'Assessment mode');
  const da = a.document || {}, db = b.document || {};
  const docChanged = Object.keys(db).filter(k => (da[k] || '') !== (db[k] || ''));
  if (docChanged.length) out.push(`Design Document text changed (${docChanged.length} field${docChanged.length === 1 ? '' : 's'})`);
  return out;
}
