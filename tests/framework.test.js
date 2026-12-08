// Framework content editor on the server: draft, publish, versions, restore and access. Runs only when
// TEST_DATABASE_URL points at a disposable database (all its tables are dropped); skipped otherwise.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { builtInCatalog } from '../js/engine/catalog.js';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'set TEST_DATABASE_URL to run the content editor tests';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const H = { 'content-type': 'application/json', 'x-cdp-request': '1' };
let srv, base, raw, admin, member;

async function call(method, url, { cookie, body } = {}) {
  const r = await fetch(base + url, { method, headers: { ...(method === 'GET' ? {} : H), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
async function signIn(username, password, next) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username, password }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  if (next) await call('POST', '/api/auth/password', { cookie, body: { current: password, next } });
  return cookie;
}
async function start(extraEnv) {
  const port = 41500 + Math.floor(Math.random() * 400);
  const s = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: URL_, RAFEEQ_PROVIDER: 'off', FEATURE_SIGN_IN: 'on', ADMIN_INITIAL_PASSWORD: 'Lead first pass 2026', LOGIN_LIMIT: '1000', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { s.stdout.on('data', d => /port/.test(d) && res()); s.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server did not start')), 10000); });
  return { s, base: `http://127.0.0.1:${port}` };
}

before(async () => {
  if (skip) return;
  raw = new pg.Client({ connectionString: URL_ }); await raw.connect();
  await raw.query('DROP TABLE IF EXISTS initiatives, initiative_history, sessions, rafeeq_usage, audit_log, approval_requests, approval_delegations, app_settings, framework_versions, framework_draft, users CASCADE');
  ({ s: srv, base } = await start({ FEATURE_CONTENT_EDITOR: 'on' }));
  admin = await signIn('admin', 'Lead first pass 2026', 'team lead pass phrase 9');
  const t = (await call('POST', '/api/admin/users/TM-001/reset-password', { cookie: admin })).data.temporaryPassword;
  member = await signIn('member1', t, 'my own pass phrase TM1');
});
after(async () => { if (srv) srv.kill(); if (raw) await raw.end(); });

test('before anything is published, the built-in framework is version 0', { skip }, async () => {
  assert.deepEqual((await call('GET', '/api/framework/current', { cookie: member })).data, { version: 0, content: null });
  const st = (await call('GET', '/api/admin/framework', { cookie: admin })).data;
  assert.equal(st.currentVersion, 0); assert.equal(st.draft, null);
  assert.equal(st.published.personas.length, 8);
});

test('only admins reach the editor; everyone signed in can read published versions', { skip }, async () => {
  assert.equal((await call('GET', '/api/admin/framework', { cookie: member })).status, 403);
  assert.equal((await call('PUT', '/api/admin/framework/draft', { cookie: member, body: { content: builtInCatalog() } })).status, 403);
  assert.equal((await call('GET', '/api/framework/current')).status, 401);
});

test('a draft with problems can be saved but not published', { skip }, async () => {
  const c = builtInCatalog(); c.levelQuestions = ['Only one'];
  let r = await call('PUT', '/api/admin/framework/draft', { cookie: admin, body: { content: c } });
  assert.equal(r.status, 200); assert.ok(r.data.draftProblems.length > 0);
  r = await call('POST', '/api/admin/framework/publish', { cookie: admin, body: { note: 'x' } });
  assert.equal(r.status, 400); assert.match(r.data.message, /three proficiency questions/);
  assert.equal((await call('GET', '/api/framework/current', { cookie: member })).data.version, 0);
});

test('publishing creates version 1 with a list of changes; the draft is cleared', { skip }, async () => {
  const c = builtInCatalog();
  c.personas[0].title = 'Senior Leader';
  c.learningModes.push({ name: 'Video walkthrough', level: 'Essential', family: 'Self-paced', inDefault: true, retired: false });
  await call('PUT', '/api/admin/framework/draft', { cookie: admin, body: { content: c } });
  const st = (await call('GET', '/api/admin/framework', { cookie: admin })).data;
  assert.ok(st.draftChanges.includes('Learning mode added: Video walkthrough (Essential)'));
  const r = await call('POST', '/api/admin/framework/publish', { cookie: admin, body: { note: 'Adds video walkthroughs' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.currentVersion, 1); assert.equal(r.data.draft, null);
  assert.equal(r.data.versions[0].note, 'Adds video walkthroughs');
  const cur = (await call('GET', '/api/framework/current', { cookie: member })).data;
  assert.equal(cur.version, 1); assert.equal(cur.content.personas[0].title, 'Senior Leader');
  assert.equal((await call('GET', '/api/framework/versions/0', { cookie: member })).data.content, null);
  assert.equal((await call('POST', '/api/admin/framework/publish', { cookie: admin })).status, 400);
});

test('restoring an earlier version publishes it again as a new version', { skip }, async () => {
  const r = await call('POST', '/api/admin/framework/versions/0/restore', { cookie: admin });
  assert.equal(r.data.currentVersion, 2);
  assert.equal(r.data.versions[0].note, 'Restored version 0');
  assert.equal((await call('GET', '/api/framework/current', { cookie: member })).data.content.personas[0].title, 'Executive Leader');
});

test('the editor counts initiatives per version; the activity log records publishing', { skip }, async () => {
  await call('PUT', '/api/initiatives/f1', { cookie: member, body: { data: { id: 'f1', created: true, needs: { name: 'Pinned' }, rows: [], catalogVersion: 1 }, baseVersion: null } });
  const st = (await call('GET', '/api/admin/framework', { cookie: admin })).data;
  assert.equal(st.usage['1'], 1);
  const actions = (await call('GET', '/api/admin/audit', { cookie: admin })).data.items.map(e => e.action);
  assert.ok(actions.includes('framework.published')); assert.ok(actions.includes('framework.restored'));
});

test('with the switch off, the editor and versions are not available', { skip }, async () => {
  const off = await start({});
  try {
    const st = await (await fetch(off.base + '/api/storage')).json();
    assert.equal(st.contentEditor, false);
    const r = await fetch(off.base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'admin', password: 'team lead pass phrase 9' }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(off.base + '/api/admin/framework', { headers: { cookie } })).status, 404);
    assert.equal((await fetch(off.base + '/api/framework/current', { headers: { cookie } })).status, 404);
  } finally { off.s.kill(); }
});
