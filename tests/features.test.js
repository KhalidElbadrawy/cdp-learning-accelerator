// Feature switches: features.json defaults, environment overrides, and the dependency on sign-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadFeatures } from '../server/features.mjs';

const file = obj => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'feat-')), 'features.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };

test('the repository features.json is valid and lists all three switches', () => {
  const f = JSON.parse(fs.readFileSync(new URL('../features.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(f).sort(), ['approvals', 'contentEditor', 'signIn']);
  for (const v of Object.values(f)) assert.equal(typeof v, 'boolean');
});

test('file values apply; environment variables override them', () => {
  const f = file({ signIn: true, approvals: true, contentEditor: false });
  assert.deepEqual(loadFeatures({}, f), { signIn: true, approvals: true, contentEditor: false });
  assert.deepEqual(loadFeatures({ FEATURE_APPROVALS: 'off', FEATURE_CONTENT_EDITOR: 'on' }, f), { signIn: true, approvals: false, contentEditor: true });
});

test('switching sign-in off also switches off approvals and the content editor', () => {
  const f = file({ signIn: false, approvals: true, contentEditor: true });
  assert.deepEqual(loadFeatures({}, f), { signIn: false, approvals: false, contentEditor: false });
  assert.deepEqual(loadFeatures({ FEATURE_SIGN_IN: 'on' }, f), { signIn: true, approvals: true, contentEditor: true });
});

test('a missing file falls back to the safe defaults', () => {
  assert.deepEqual(loadFeatures({}, '/nonexistent/features.json'), { signIn: true, approvals: false, contentEditor: false });
});
