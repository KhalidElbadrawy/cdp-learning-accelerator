// Shared initiatives in PostgreSQL: saving, version conflicts, delete and restore, history, and the
// web server's /api/initiatives routes. Runs only when TEST_DATABASE_URL points at a disposable
// database (its tables are emptied); skipped otherwise, e.g. during the Render build.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { openStore } from '../server/db.mjs';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'set TEST_DATABASE_URL to run the database tests';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let store, raw;
const init = (id, name, extra = {}) => ({ id, created: true, needs: { name }, rows: [], ...extra });

before(async () => {
  if (skip) return;
  raw = new pg.Client({ connectionString: URL_ }); await raw.connect();
  await raw.query('DROP TABLE IF EXISTS initiatives, initiative_history, sessions, rafeeq_usage, audit_log, users CASCADE');
  store = await openStore({ DATABASE_URL: URL_ });
});
after(async () => { if (store) await store.close(); if (raw) await raw.end(); });

test('save: new initiative, then versioned updates', { skip }, async () => {
  assert.deepEqual(await store.save('a1', init('a1', 'Website Hub'), null), { version: 1 });
  assert.deepEqual(await store.save('a1', init('a1', 'Website Hub 2'), 1), { version: 2 });
  const list = await store.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].version, 2);
  assert.equal(list[0].data.needs.name, 'Website Hub 2');
  const { rows } = await raw.query(`SELECT name FROM initiatives WHERE id = 'a1'`);
  assert.equal(rows[0].name, 'Website Hub 2');
});

test('save: a stale or blind save is refused with the current version', { skip }, async () => {
  await assert.rejects(store.save('a1', init('a1', 'Old copy'), 1), e => e.code === 'conflict' && e.current.version === 2 && e.current.data.needs.name === 'Website Hub 2');
  await assert.rejects(store.save('a1', init('a1', 'Thinks it is new'), null), e => e.code === 'conflict');
  assert.equal((await store.list())[0].data.needs.name, 'Website Hub 2');
});

test('delete is soft: hidden from the list, listed as deleted, restorable', { skip }, async () => {
  await store.save('b1', init('b1', 'HR Portal'), null);
  assert.deepEqual(await store.remove('b1'), { removed: true });
  assert.deepEqual(await store.remove('b1'), { removed: false });
  assert.deepEqual((await store.list()).map(i => i.id), ['a1']);
  assert.deepEqual((await store.deleted()).map(d => d.name), ['HR Portal']);
  await assert.rejects(store.save('b1', init('b1', 'Edit after delete'), 1), e => e.code === 'conflict' && e.current === null);
  const back = await store.restore('b1');
  assert.equal(back.data.needs.name, 'HR Portal');
  assert.equal(await store.restore('b1'), null);
  assert.deepEqual((await store.list()).map(i => i.id).sort(), ['a1', 'b1']);
});

test('history records every save, delete and restore', { skip }, async () => {
  const { rows } = await raw.query(`SELECT initiative_id, version, action FROM initiative_history ORDER BY seq`);
  assert.deepEqual(rows.map(r => `${r.initiative_id}:${r.version}:${r.action}`), ['a1:1:save', 'a1:2:save', 'b1:1:save', 'b1:2:delete', 'b1:3:restore']);
});

test('two people saving at the same moment: exactly one wins', { skip }, async () => {
  await store.save('c1', init('c1', 'Race'), null);
  const results = await Promise.allSettled([store.save('c1', init('c1', 'Person A'), 1), store.save('c1', init('c1', 'Person B'), 1)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected' && r.reason.code === 'conflict').length, 1);
});

test('web server: /api/initiatives end to end, with write protection', { skip }, async () => {
  const port = 39500 + Math.floor(Math.random() * 400);
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: URL_, RAFEEQ_PROVIDER: 'off', FEATURE_SIGN_IN: 'on', ADMIN_INITIAL_PASSWORD: 'Lead first pass 2026' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => { srv.stdout.on('data', d => /port/.test(d) && res()); srv.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server did not start')), 10000); });
    const base = `http://127.0.0.1:${port}`;
    assert.deepEqual(await (await fetch(base + '/api/storage')).json(), { shared: true, signIn: true, approvals: false, contentEditor: false });
    assert.equal((await fetch(base + '/api/initiatives')).status, 401);
    // Sign in as the admin and replace the first password.
    const H = { 'content-type': 'application/json', 'x-cdp-request': '1' };
    let r0 = await fetch(base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'admin', password: 'Lead first pass 2026' }) });
    assert.equal(r0.status, 200);
    const cookie = r0.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base + '/api/initiatives', { headers: { cookie } })).status, 403);
    r0 = await fetch(base + '/api/auth/password', { method: 'POST', headers: { ...H, cookie }, body: JSON.stringify({ current: 'Lead first pass 2026', next: 'a much better lead pass' }) });
    assert.equal(r0.status, 200);
    const J = { ...H, cookie };
    const get = u => fetch(base + u, { headers: { cookie } });
    const put = (id, data, baseVersion, headers = J) => fetch(base + '/api/initiatives/' + id, { method: 'PUT', headers, body: JSON.stringify({ data, baseVersion }) });

    let r = await put('d1', init('d1', 'Finance Hub'), null);
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), { version: 1 });
    r = await put('d1', init('d1', 'Stale'), null);
    assert.equal(r.status, 409); assert.equal((await r.json()).current.data.needs.name, 'Finance Hub');
    assert.equal((await put('d1', init('d2', 'Mismatched id'), 1)).status, 400);
    assert.equal((await put('bad id!', init('bad id!', 'x'), null)).status, 404);
    assert.equal((await put('d1', init('d1', 'Form post'), 1, { ...J, 'content-type': 'text/plain' })).status, 403);
    assert.equal((await put('d1', init('d1', 'No header'), 1, { 'content-type': 'application/json', cookie })).status, 403);
    assert.equal((await put('d1', init('d1', 'Other site'), 1, { ...J, origin: 'https://evil.example' })).status, 403);
    assert.equal((await put('d1', init('d1', 'Huge', { blob: 'x'.repeat(600 * 1024) }), 1)).status, 413);

    const items = (await (await get('/api/initiatives')).json()).items;
    assert.ok(items.some(i => i.id === 'd1' && i.version === 1));
    assert.equal((await fetch(base + '/api/initiatives/d1', { method: 'DELETE', headers: { ...J, origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(base + '/api/initiatives/d1', { method: 'DELETE', headers: J })).status, 200);
    assert.ok((await (await get('/api/initiatives/deleted')).json()).items.some(d => d.id === 'd1'));
    r = await fetch(base + '/api/initiatives/d1/restore', { method: 'POST', headers: J, body: '{}' });
    assert.equal(r.status, 200); assert.equal((await r.json()).item.data.needs.name, 'Finance Hub');
    assert.equal((await fetch(base + '/server.mjs')).status, 404);
  } finally { srv.kill(); }
});
