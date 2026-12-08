// Sign-in, accounts and permissions, end to end through the web server. Runs only when
// TEST_DATABASE_URL points at a disposable database (all its tables are dropped); skipped otherwise.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { hashPassword, verifyPassword, passwordProblem, temporaryPassword } from '../server/auth.mjs';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'set TEST_DATABASE_URL to run the sign-in tests';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIRST = 'Lead first pass 2026', LEAD = 'team lead pass phrase 9';
let srv, base, raw;
const H = { 'content-type': 'application/json', 'x-cdp-request': '1' };

async function call(method, url, { cookie, body, headers = {} } = {}) {
  const r = await fetch(base + url, { method, headers: { ...(method === 'GET' ? {} : H), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data, setCookie: r.headers.get('set-cookie') };
}
async function login(username, password) {
  const r = await call('POST', '/api/auth/login', { body: { username, password } });
  return { ...r, cookie: r.setCookie ? r.setCookie.split(';')[0] : null };
}
const init = (id, name) => ({ id, created: true, needs: { name }, rows: [] });

before(async () => {
  if (skip) return;
  raw = new pg.Client({ connectionString: URL_ }); await raw.connect();
  await raw.query('DROP TABLE IF EXISTS initiatives, initiative_history, sessions, rafeeq_usage, audit_log, users CASCADE');
  const port = 40000 + Math.floor(Math.random() * 400);
  srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: URL_, RAFEEQ_PROVIDER: 'off', FEATURE_SIGN_IN: 'on', ADMIN_INITIAL_PASSWORD: FIRST, LOGIN_LIMIT: '1000' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { srv.stdout.on('data', d => /port/.test(d) && res()); srv.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server did not start')), 10000); });
  base = `http://127.0.0.1:${port}`;
});
after(async () => { if (srv) srv.kill(); if (raw) await raw.end(); });

test('passwords: scrypt hashes verify, rules reject weak ones, temporary passwords are strong', async () => {
  const h = await hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$16384\$8\$5\$/);
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('wrong horse battery', h), false);
  assert.ok(passwordProblem('short'));
  assert.ok(passwordProblem('password123'));
  assert.ok(passwordProblem('my name is member1 ok', 'member1'));
  assert.equal(passwordProblem('a long enough phrase'), null);
  const t = temporaryPassword();
  assert.match(t, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
});

test('starting accounts exist; data needs sign-in; members are not set up yet', { skip }, async () => {
  const { rows } = await raw.query(`SELECT id, username, role, status FROM users ORDER BY id`);
  assert.deepEqual(rows.map(r => `${r.id}:${r.username}:${r.role}:${r.status}`), ['AD-001:admin:admin:active', 'TM-001:member1:member:pending', 'TM-002:member2:member:pending', 'TM-003:member3:member:pending']);
  assert.equal((await call('GET', '/api/initiatives')).status, 401);
  assert.equal((await call('GET', '/api/admin/users')).status, 401);
  assert.equal((await login('member1', 'anything at all')).status, 401);
});

test('sign-in: generic errors, secure cookie, must change the first password before anything else', { skip }, async () => {
  const wrong = await login('admin', 'not the password');
  const unknown = await login('nobody', 'not the password');
  assert.equal(wrong.status, 401); assert.equal(unknown.status, 401);
  assert.equal(wrong.data.message, unknown.data.message);
  const ok = await login('admin', FIRST);
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly/); assert.match(ok.setCookie, /SameSite=Lax/);
  assert.equal(ok.data.user.mustChange, true);
  assert.equal(ok.data.user.id, 'AD-001');
  assert.equal((await call('GET', '/api/initiatives', { cookie: ok.cookie })).data.error, 'password_change_required');
  assert.equal((await call('POST', '/api/auth/password', { cookie: ok.cookie, body: { current: FIRST, next: 'short' } })).status, 400);
  const changed = await call('POST', '/api/auth/password', { cookie: ok.cookie, body: { current: FIRST, next: LEAD } });
  assert.equal(changed.status, 200); assert.equal(changed.data.user.mustChange, false);
  assert.equal((await call('GET', '/api/initiatives', { cookie: ok.cookie })).status, 200);
  assert.equal((await login('admin', FIRST)).status, 401);
});

test('lockout after 5 wrong passwords, cleared by an admin reset', { skip }, async () => {
  const admin = await login('admin', LEAD);
  const made = await call('POST', '/api/admin/users', { cookie: admin.cookie, body: { displayName: 'Lock Test', username: 'locktest', role: 'member' } });
  assert.equal(made.status, 200);
  for (let i = 0; i < 5; i++) await login('locktest', 'wrong password ' + i);
  const locked = await login('locktest', made.data.temporaryPassword);
  assert.equal(locked.data.error, 'locked');
  const reset = await call('POST', `/api/admin/users/${made.data.user.id}/reset-password`, { cookie: admin.cookie });
  assert.equal((await login('locktest', reset.data.temporaryPassword)).status, 200);
});

test('admin: issue temporary passwords, new IDs, and members default to full use with no Rafeeq limit', { skip }, async () => {
  const admin = await login('admin', LEAD);
  const users = (await call('GET', '/api/admin/users', { cookie: admin.cookie })).data.users;
  const m1 = users.find(u => u.id === 'TM-001');
  assert.deepEqual(m1.permissions, { create: true, edit: true, delete: true, rafeeq: true });
  assert.equal(m1.rafeeqDailyLimit, null);
  assert.equal(m1.hasPassword, false);
  const issued = await call('POST', '/api/admin/users/TM-001/reset-password', { cookie: admin.cookie });
  assert.equal(issued.data.user.status, 'active');
  const member = await login('member1', issued.data.temporaryPassword);
  assert.equal(member.data.user.mustChange, true);
  const created = await call('POST', '/api/admin/users', { cookie: admin.cookie, body: { displayName: 'Sara Ahmed', username: 'sara.ahmed', role: 'member' } });
  assert.match(created.data.user.id, /^TM-\d{3}$/);
  assert.notEqual(created.data.user.id, 'TM-001');
  assert.equal((await call('POST', '/api/admin/users', { cookie: admin.cookie, body: { displayName: 'Dup', username: 'sara.ahmed', role: 'member' } })).status, 409);
  assert.equal((await call('POST', '/api/admin/users', { cookie: admin.cookie, body: { displayName: 'Bad', username: 'Bad Name!', role: 'member' } })).status, 400);
});

test('permissions are enforced by the server: edit, delete, create and own-only scope', { skip }, async () => {
  const admin = await login('admin', LEAD);
  // Two members with their own passwords.
  const setUp = async id => {
    const t = (await call('POST', `/api/admin/users/${id}/reset-password`, { cookie: admin.cookie })).data.temporaryPassword;
    const u = (await raw.query(`SELECT username FROM users WHERE id = $1`, [id])).rows[0].username;
    const s = await login(u, t);
    await call('POST', '/api/auth/password', { cookie: s.cookie, body: { current: t, next: 'member own pass phrase' } });
    return s.cookie;
  };
  const a = await setUp('TM-002'), b = await setUp('TM-003');
  const put = (cookie, id, name, baseVersion) => call('PUT', '/api/initiatives/' + id, { cookie, body: { data: init(id, name), baseVersion } });
  assert.equal((await put(a, 'p1', 'Made by TM-002', null)).status, 200);
  assert.equal((await put(admin.cookie, 'p2', 'Made by admin', null)).status, 200);
  // B: no delete, no create, own-only.
  assert.equal((await call('PATCH', '/api/admin/users/TM-003', { cookie: admin.cookie, body: { permissions: { create: false, edit: true, delete: false, rafeeq: true }, scope: 'own' } })).status, 200);
  assert.equal((await put(b, 'p3', 'B tries to create', null)).data.error, 'no_permission');
  assert.equal((await call('DELETE', '/api/initiatives/p1', { cookie: b })).data.error, 'no_permission');
  assert.deepEqual((await call('GET', '/api/initiatives', { cookie: b })).data.items, []);
  assert.equal((await put(b, 'p1', 'B edits A', 1)).data.error, 'no_permission');
  // B may see everything again, but still not edit when edit is off.
  await call('PATCH', '/api/admin/users/TM-003', { cookie: admin.cookie, body: { scope: 'all', permissions: { create: true, edit: false, delete: false, rafeeq: false } } });
  assert.equal((await call('GET', '/api/initiatives', { cookie: b })).data.items.length, 2);
  assert.equal((await put(b, 'p1', 'B edits A', 1)).data.error, 'no_permission');
  assert.equal((await put(b, 'p4', 'B creates', null)).status, 200);
  // Who did what is recorded.
  const { rows } = await raw.query(`SELECT id, created_by FROM initiatives ORDER BY id`);
  assert.deepEqual(rows.map(r => `${r.id}:${r.created_by}`), ['p1:TM-002', 'p2:AD-001', 'p4:TM-003']);
  // Members cannot reach the admin panel.
  assert.equal((await call('GET', '/api/admin/users', { cookie: a })).status, 403);
});

test('admin safety: cannot remove own admin access or the last admin; disabling signs a person out', { skip }, async () => {
  const admin = await login('admin', LEAD);
  assert.equal((await call('PATCH', '/api/admin/users/AD-001', { cookie: admin.cookie, body: { status: 'disabled' } })).status, 409);
  assert.equal((await call('PATCH', '/api/admin/users/AD-001', { cookie: admin.cookie, body: { role: 'member' } })).status, 409);
  const t = (await call('POST', '/api/admin/users/TM-001/reset-password', { cookie: admin.cookie })).data.temporaryPassword;
  const m = await login('member1', t);
  await call('POST', '/api/auth/password', { cookie: m.cookie, body: { current: t, next: 'member one pass phrase' } });
  assert.equal((await call('GET', '/api/initiatives', { cookie: m.cookie })).status, 200);
  await call('PATCH', '/api/admin/users/TM-001', { cookie: admin.cookie, body: { status: 'disabled' } });
  assert.equal((await call('GET', '/api/initiatives', { cookie: m.cookie })).status, 401);
  assert.equal((await login('member1', 'member one pass phrase')).data.error, 'inactive');
  // An access end date in the past stops sign-in too.
  await call('PATCH', '/api/admin/users/TM-001', { cookie: admin.cookie, body: { status: 'active', expiresAt: '2020-01-01' } });
  assert.equal((await login('member1', 'member one pass phrase')).data.error, 'inactive');
});

test('the per-IP sign-in limit applies (default 20 per 10 minutes)', { skip }, async () => {
  const port = 40500 + Math.floor(Math.random() * 400);
  const s2 = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: URL_, RAFEEQ_PROVIDER: 'off', FEATURE_SIGN_IN: 'on' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => { s2.stdout.on('data', d => /port/.test(d) && res()); setTimeout(() => rej(new Error('server did not start')), 10000); });
    let last;
    for (let i = 0; i < 21; i++) last = await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'nobody', password: 'x' }) });
    assert.equal(last.status, 429);
  } finally { s2.kill(); }
});

test('sign-out ends the session; cross-site writes are refused; the activity log records it all', { skip }, async () => {
  const admin = await login('admin', LEAD);
  assert.equal((await call('POST', '/api/auth/login', { body: { username: 'admin', password: LEAD }, headers: { 'x-cdp-request': '' } })).status, 403);
  const log = (await call('GET', '/api/admin/audit', { cookie: admin.cookie })).data.items.map(e => e.action);
  for (const a of ['login', 'login.failed', 'login.lockout', 'password.changed', 'user.created', 'user.updated', 'user.password_reset']) assert.ok(log.includes(a), a);
  assert.equal((await call('POST', '/api/auth/logout', { cookie: admin.cookie })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { cookie: admin.cookie })).status, 401);
  const { rows } = await raw.query(`SELECT token_hash FROM sessions LIMIT 1`);
  if (rows[0]) assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
});
