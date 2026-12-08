// Framework content: the built-in catalog, the rules that protect the logic, and applying a version.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { builtInCatalog, catalogProblems, applyCatalog, catalogChanges } from '../js/engine/catalog.js';
import { PERSONAS, PROFILES } from '../js/rules/personas.js';
import { LEVEL_QUESTIONS, DOMAINS, MODE_GROUPS, ASSESS_GROUPS, ASSESS_DEFAULT } from '../js/rules/framework.js';
import { DOC_TEXT } from '../js/rules/documentText.js';
import { MODES, ASSESS_INFO, defaultModes, defaultAssess, modeDeviations } from '../js/engine/modes.js';
import { MODE_FAMILIES } from '../js/engine/document.js';

const snapshot = () => JSON.stringify([PERSONAS, PROFILES, LEVEL_QUESTIONS, DOMAINS, MODE_GROUPS, ASSESS_GROUPS, ASSESS_DEFAULT, DOC_TEXT, MODES, MODE_FAMILIES.map(f => f.modes)]);
const ORIGINAL = snapshot();
afterEach(() => applyCatalog(null));

test('the built-in catalog is valid, and applying it changes nothing', () => {
  const c = builtInCatalog();
  assert.deepEqual(catalogProblems(c), []);
  assert.equal(c.personas.length, 8);
  assert.equal(c.learningModes.length, 15);
  applyCatalog(c);
  assert.equal(snapshot(), ORIGINAL);
  assert.deepEqual(catalogChanges(null, c), []);
});

test('wording changes apply everywhere; null restores the built-in framework', () => {
  const c = builtInCatalog();
  c.personas[0].title = 'Senior Leader';
  c.levelQuestions[0] = 'Does the persona need guided routine use?';
  c.domains[0].header = 'Platform skills';
  c.document.docTitle = 'Learning Design Document';
  applyCatalog(c);
  assert.equal(PROFILES[PERSONAS[0]].title, 'Senior Leader');
  assert.equal(LEVEL_QUESTIONS[0], 'Does the persona need guided routine use?');
  assert.equal(DOMAINS[0].header, 'Platform skills');
  assert.equal(DOMAINS[0].key, 'platform');
  assert.equal(DOC_TEXT.docTitle, 'Learning Design Document');
  assert.ok(catalogChanges(null, c).includes('Proficiency question wording changed'));
  applyCatalog(null);
  assert.equal(snapshot(), ORIGINAL);
});

test('new personas start from an existing one; retired ones leave the selection list but stay known', () => {
  const c = builtInCatalog();
  c.personas.push({ key: 'Field inspectors', title: 'Field Inspector', summary: 'Inspects sites using the mobile app.', base: 'End users', retired: false });
  c.personas.find(p => p.key === 'Executive Leader').retired = true;
  assert.deepEqual(catalogProblems(c), []);
  applyCatalog(c);
  assert.ok(PERSONAS.includes('Field inspectors'));
  assert.ok(!PERSONAS.includes('Executive Leader'));
  assert.ok(PROFILES['Executive Leader']);
  assert.equal(PROFILES['Field inspectors'].title, 'Field Inspector');
  assert.equal(PROFILES['Field inspectors'].prof, PROFILES['End users'].prof);
  assert.ok(PROFILES['Field inspectors'].domains.platform.length > 0);
});

test('learning and assessment modes can be added and retired; derived lists follow', () => {
  const c = builtInCatalog();
  c.learningModes.push({ name: 'Video walkthrough', level: 'Essential', family: 'Self-paced', inDefault: true, retired: false });
  c.learningModes.find(m => m.name === 'Support agent').retired = true;
  c.assessmentModes.push({ name: 'Supervisor sign-off', level: 'Proficient', evidence: 'Signed checklist', source: 'Line manager', inDefault: false, retired: false });
  assert.deepEqual(catalogProblems(c), []);
  applyCatalog(c);
  assert.ok(MODES.includes('Video walkthrough'));
  assert.ok(!MODES.includes('Support agent'));
  assert.ok(defaultModes('Essential').includes('Video walkthrough'));
  assert.ok(MODE_FAMILIES.find(f => f.short === 'Self-paced').modes.includes('Video walkthrough'));
  assert.ok(ASSESS_INFO['Proficient|Supervisor sign-off']);
  assert.ok(!defaultAssess('Proficient').includes('Proficient|Supervisor sign-off'));
  // An initiative that still has the retired mode sees it as outside the framework.
  assert.equal(modeDeviations('Advanced', ['Support agent']).length, 1);
});

test('the logic is protected: problems are reported instead of applied', () => {
  const has = (c, re) => catalogProblems(c).some(x => re.test(x));
  let c = builtInCatalog(); c.levelQuestions.pop(); assert.ok(has(c, /three proficiency questions/));
  c = builtInCatalog(); c.domains.pop(); assert.ok(has(c, /four capability domains/));
  c = builtInCatalog(); c.personas = c.personas.filter(p => p.key !== 'End users'); assert.ok(has(c, /cannot be deleted; retire it/));
  c = builtInCatalog(); c.personas.forEach(p => { p.retired = true; }); assert.ok(has(c, /at least one persona/));
  c = builtInCatalog(); c.learningModes.filter(m => m.level === 'Essential').forEach(m => { m.retired = true; }); assert.ok(has(c, /learning mode at Essential/));
  c = builtInCatalog(); c.assessmentModes.filter(m => m.level === 'Advanced').forEach(m => { m.inDefault = false; }); assert.ok(has(c, /assessment mode at Advanced in the default set/));
  c = builtInCatalog(); c.learningModes.push({ name: 'Virtual training', level: 'Advanced', family: 'Live', inDefault: false }); assert.ok(has(c, /appears twice/));
  c = builtInCatalog(); c.learningModes[0].family = 'Telepathy'; assert.ok(has(c, /choose a type/));
  c = builtInCatalog(); c.personas.push({ key: 'New one', title: 'New', retired: false }); assert.ok(has(c, /existing persona to start from/));
  c = builtInCatalog(); c.document.docTitle = ''; assert.ok(has(c, /cannot be empty/));
});
