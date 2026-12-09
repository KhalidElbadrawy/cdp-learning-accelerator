// Approval gates and escalation, end to end through the web server. Runs only when TEST_DATABASE_URL
// points at a disposable database (all its tables are dropped); skipped otherwise.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { addWorkingDays, fingerprint } from '../server/approvals.mjs';
import { newInitiative } from '../js/engine/initiative.js';
import { newRow, baselineAnswers, deriveRow } from '../js/engine/proficiency.js';
import { parseTransactionRows } from '../js/engine/transactions.js';
import { emptyPaths, toggleRole } from '../js/engine/mapping.js';
import { gates as initiativeGates } from '../js/engine/initiative.js';
import { TEMPLATE_COLUMNS, TEMPLATE_EXAMPLES } from '../js/rules/workbook.js';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'set TEST_DATABASE_URL to run the approval tests';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const H = { 'content-type': 'application/json', 'x-cdp-request': '1' };
let srv, base, raw, admin, m1, m2, version = 0;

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
async function member(id, username) {
  const t = (await call('POST', `/api/admin/users/${id}/reset-password`, { cookie: admin })).data.temporaryPassword;
  return signIn(username, t, `my own pass phrase ${id}`);
}
// An initiative whose Define phase is complete (Capability Architecture confirmed).
function ready() {
  const i = newInitiative('ap1');
  i.created = true;
  i.needs = { name: 'Approval Hub', outcome: 'Faster publishing', processes: 'Publishing', goLive: '2027-03-01' };
  i.rows = [newRow('End users', baselineAnswers('Essential'))];
  i.capConfirmed = true;
  return i;
}
async function save(cookie, data) {
  const r = await call('PUT', '/api/initiatives/' + data.id, { cookie, body: { data, baseVersion: version || null } });
  if (r.status === 200) version = r.data.version;
  return r;
}
const gate = (st, g) => (st.byInitiative.ap1 || {})[g] || { status: 'none' };

before(async () => {
  if (skip) return;
  raw = new pg.Client({ connectionString: URL_ }); await raw.connect();
  await raw.query('DROP TABLE IF EXISTS initiatives, initiative_history, sessions, rafeeq_usage, audit_log, approval_requests, approval_delegations, app_settings, users CASCADE');
  const port = 41000 + Math.floor(Math.random() * 400);
  srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: URL_, RAFEEQ_PROVIDER: 'off', FEATURE_SIGN_IN: 'on', ADMIN_INITIAL_PASSWORD: 'Lead first pass 2026', LOGIN_LIMIT: '1000', FEATURE_APPROVALS: 'on' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { srv.stdout.on('data', d => /port/.test(d) && res()); srv.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server did not start')), 10000); });
  base = `http://127.0.0.1:${port}`;
  admin = await signIn('admin', 'Lead first pass 2026', 'team lead pass phrase 9');
  m1 = await member('TM-001', 'member1');
  m2 = await member('TM-002', 'member2');
});
after(async () => { if (srv) srv.kill(); if (raw) await raw.end(); });

test('working days skip weekends; fingerprints follow only what a gate covers', () => {
  const fri = new Date('2026-12-04T10:00:00Z'), thu = new Date('2026-12-03T10:00:00Z');
  assert.equal(addWorkingDays(thu, 1).toISOString(), '2026-12-04T10:00:00.000Z');
  assert.equal(addWorkingDays(fri, 1).toISOString(), '2026-12-07T10:00:00.000Z');
  assert.equal(addWorkingDays(fri, 2).toISOString(), '2026-12-08T10:00:00.000Z');
  const a = ready(), b = { ...ready(), modes: { 'End users': ['Coaching'] } };
  assert.equal(fingerprint('define', a), fingerprint('define', b));
  assert.notEqual(fingerprint('learning', a), fingerprint('learning', b));
  assert.notEqual(fingerprint('define', a), fingerprint('define', { ...a, needs: { ...a.needs, name: 'Other' } }));
});

test('submit: needs a ready phase and gates in order', { skip }, async () => {
  const i = ready(); i.capConfirmed = false;
  assert.equal((await save(m1, i)).status, 200);
  assert.equal((await call('POST', '/api/approvals/ap1/define/submit', { cookie: m1 })).data.error, 'not_ready');
  assert.equal((await call('POST', '/api/approvals/ap1/learning/submit', { cookie: m1 })).data.error, 'order');
  assert.equal((await save(m1, ready())).status, 200);
  const r = await call('POST', '/api/approvals/ap1/define/submit', { cookie: m1, body: { note: 'Please check the personas.' } });
  assert.equal(r.status, 200);
  assert.equal(gate(r.data, 'define').status, 'pending');
  assert.equal(gate(r.data, 'define').note, 'Please check the personas.');
});

test('while pending the initiative is read-only for everyone', { skip }, async () => {
  const i = ready(); i.needs.name = 'Changed while pending';
  assert.equal((await save(m1, i)).status, 423);
  assert.equal((await save(admin, i)).status, 423);
});

test('no self-approval; members cannot approve; returning needs a comment', { skip }, async () => {
  assert.equal((await call('POST', '/api/approvals/ap1/define/approve', { cookie: m1 })).data.error, 'self');
  assert.equal((await call('POST', '/api/approvals/ap1/define/approve', { cookie: m2 })).data.error, 'forbidden');
  assert.equal((await call('POST', '/api/approvals/ap1/define/return', { cookie: admin, body: { comment: '' } })).data.error, 'invalid');
  const q = (await call('GET', '/api/approvals/queue', { cookie: admin })).data.items;
  assert.equal(q.length, 1); assert.equal(q[0].canDecide, true); assert.equal(q[0].initiativeName, 'Approval Hub');
  assert.equal((await call('GET', '/api/approvals/status', { cookie: admin })).data.waiting, 1);
});

test('return, edit, resubmit, approve; then changing covered content needs re-approval', { skip }, async () => {
  let r = await call('POST', '/api/approvals/ap1/define/return', { cookie: admin, body: { comment: 'Add People managers.' } });
  assert.equal(gate(r.data, 'define').status, 'returned');
  assert.equal(gate(r.data, 'define').comment, 'Add People managers.');
  const i = ready(); i.rows.push(newRow('People managers', baselineAnswers('Proficient')));
  assert.equal((await save(m1, i)).status, 200);
  await call('POST', '/api/approvals/ap1/define/submit', { cookie: m1 });
  r = await call('POST', '/api/approvals/ap1/define/approve', { cookie: admin, body: { comment: 'Looks right.' } });
  assert.equal(gate(r.data, 'define').status, 'approved');
  assert.equal(gate(r.data, 'define').decidedAs, 'admin');
  // A change the gate does not cover keeps the approval.
  i.modes = { 'End users': ['In-app guidance'] };
  assert.equal((await save(m1, i)).status, 200);
  assert.equal(gate((await call('GET', '/api/approvals/status', { cookie: m1 })).data, 'define').status, 'approved');
  // A change it covers does not.
  i.needs = { ...i.needs, outcome: 'Faster publishing\nFewer tickets' };
  assert.equal((await save(m1, i)).status, 200);
  assert.equal(gate((await call('GET', '/api/approvals/status', { cookie: m1 })).data, 'define').status, 'changed');
  assert.equal((await call('POST', '/api/approvals/ap1/learning/submit', { cookie: m1 })).data.error, 'order');
  await call('POST', '/api/approvals/ap1/define/submit', { cookie: m1 });
  r = await call('POST', '/api/approvals/ap1/define/approve', { cookie: admin });
  assert.equal(gate(r.data, 'define').status, 'approved');
});

test('withdraw unlocks; only the submitter or an admin can withdraw', { skip }, async () => {
  const i = (await call('GET', '/api/initiatives', { cookie: m1 })).data.items.find(x => x.id === 'ap1').data;
  i.assessConfirmed = true;
  assert.equal((await save(m1, i)).status, 200);
  assert.equal((await call('POST', '/api/approvals/ap1/learning/submit', { cookie: m1 })).status, 200);
  assert.equal((await call('POST', '/api/approvals/ap1/learning/withdraw', { cookie: m2 })).data.error, 'forbidden');
  const r = await call('POST', '/api/approvals/ap1/learning/withdraw', { cookie: m1 });
  assert.equal(gate(r.data, 'learning').status, 'none');
  assert.equal((await save(m1, i)).status, 200);
});

test('delegation: a team member can approve only between the dates the admin set', { skip }, async () => {
  await call('POST', '/api/approvals/ap1/learning/submit', { cookie: m1 });
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  assert.equal((await call('POST', '/api/admin/approvals/delegations', { cookie: admin, body: { userId: 'AD-001', from: today, to: later } })).status, 400);
  let s = await call('POST', '/api/admin/approvals/delegations', { cookie: admin, body: { userId: 'TM-002', from: tomorrow, to: later } });
  assert.equal(s.data.delegations[0].state, 'scheduled');
  assert.equal((await call('POST', '/api/approvals/ap1/learning/approve', { cookie: m2 })).data.error, 'forbidden');
  await call('POST', `/api/admin/approvals/delegations/${s.data.delegations[0].id}/revoke`, { cookie: admin });
  s = await call('POST', '/api/admin/approvals/delegations', { cookie: admin, body: { userId: 'TM-002', from: today, to: later } });
  assert.ok(s.data.delegations.some(d => d.state === 'active' && d.userId === 'TM-002'));
  const st = (await call('GET', '/api/approvals/status', { cookie: m2 })).data;
  assert.equal(st.canApprove, true); assert.equal(st.delegation.to.slice(0, 10), later);
  const r = await call('POST', '/api/approvals/ap1/learning/approve', { cookie: m2, body: { comment: 'Approved while the lead is away.' } });
  assert.equal(gate(r.data, 'learning').status, 'approved');
  assert.equal(gate(r.data, 'learning').decidedAs, 'delegate');
  await call('POST', `/api/admin/approvals/delegations/${s.data.delegations.find(d => d.state === 'active').id}/revoke`, { cookie: admin });
  assert.equal((await call('GET', '/api/approvals/status', { cookie: m2 })).data.canApprove, false);
});

test('escalation: overdue after 1 working day, then the backup approver may decide', { skip }, async () => {
  // A fresh initiative from member2, submitted by member2.
  version = 0;
  const i = ready(); i.id = 'ap2'; i.needs = { ...i.needs, name: 'Escalation Hub' };
  assert.equal((await save(m2, i)).status, 200);
  assert.equal((await call('POST', '/api/approvals/ap2/define/submit', { cookie: m2 })).status, 200);
  assert.equal((await call('PUT', '/api/admin/approvals', { cookie: admin, body: { backupApprover: 'TM-001', overdueDays: 1, escalateDays: 1 } })).status, 200);
  // Not escalated yet: member1 (backup) cannot decide.
  assert.equal((await call('POST', '/api/approvals/ap2/define/approve', { cookie: m1 })).data.error, 'forbidden');
  let q = (await call('GET', '/api/approvals/queue', { cookie: m1 })).data.items;
  assert.equal(q[0].overdue, false); assert.equal(q[0].canDecide, false);
  // Move the submission back 2 weeks: overdue and escalated.
  await raw.query(`UPDATE approval_requests SET submitted_at = now() - interval '14 days', queued_at = now() - interval '14 days' WHERE initiative_id = 'ap2' AND status = 'pending'`);
  q = (await call('GET', '/api/approvals/queue', { cookie: m1 })).data.items;
  assert.equal(q[0].overdue, true); assert.equal(q[0].escalated, true); assert.equal(q[0].canDecide, true);
  const r = await call('POST', '/api/approvals/ap2/define/approve', { cookie: m1 });
  assert.equal(r.status, 200);
  assert.equal(((r.data.byInitiative.ap2 || {}).define || {}).decidedAs, 'backup');
});

test('the activity log records submissions, decisions, delegations and invalidations', { skip }, async () => {
  const actions = (await call('GET', '/api/admin/audit?limit=300', { cookie: admin })).data.items.map(e => e.action);
  for (const a of ['approval.submitted', 'approval.returned', 'approval.approved', 'approval.invalidated', 'approval.withdrawn', 'approval.delegated', 'approval.delegation_revoked', 'approval.settings_changed']) assert.ok(actions.includes(a), a);
});

// ---- Review stage ----
const st3 = (d, id, g = 'define') => ((d.byInitiative || {})[id] || {})[g] || { status: 'none' };
async function freshInitiative(cookie, id, name) {
  version = 0;
  const i = ready(); i.id = id; i.needs = { ...i.needs, name };
  assert.equal((await save(cookie, i)).status, 200);
  return i;
}

test('reviewers: assigned per account; not yourself, not someone you review', { skip }, async () => {
  assert.equal((await call('PATCH', '/api/admin/users/TM-002', { cookie: admin, body: { reviewerId: 'TM-002' } })).status, 400);
  assert.equal((await call('PATCH', '/api/admin/users/TM-002', { cookie: admin, body: { reviewerId: 'TM-001' } })).status, 200);
  assert.equal((await call('PATCH', '/api/admin/users/TM-001', { cookie: admin, body: { reviewerId: 'TM-002' } })).status, 400);
  const users = (await call('GET', '/api/admin/users', { cookie: admin })).data.users;
  assert.equal(users.find(u => u.id === 'TM-002').reviewerId, 'TM-001');
});

test('a junior submission goes to the reviewer first; the approver cannot act yet', { skip }, async () => {
  await freshInitiative(m2, 'ap3', 'Review Hub');
  const r = await call('POST', '/api/approvals/ap3/define/submit', { cookie: m2, body: { note: 'My first gate.' } });
  assert.equal(st3(r.data, 'ap3').status, 'in_review');
  assert.equal(st3(r.data, 'ap3').reviewerName, 'Team member 1');
  assert.equal((await call('POST', '/api/approvals/ap3/define/approve', { cookie: admin })).data.message, 'This submission is still with its reviewer.');
  const rv = (await call('GET', '/api/approvals/status', { cookie: m1 })).data;
  assert.equal(rv.isReviewer, true); assert.ok(rv.waiting >= 1);
  const q = (await call('GET', '/api/approvals/queue', { cookie: m1 })).data.items.find(x => x.initiativeId === 'ap3');
  assert.equal(q.stage, 'review'); assert.equal(q.canDecide, true);
  const i = ready(); i.id = 'ap3'; i.needs.name = 'Edited in review';
  assert.equal((await call('PUT', '/api/initiatives/ap3', { cookie: m2, body: { data: i, baseVersion: version } })).status, 423);
  assert.equal((await call('POST', '/api/approvals/ap3/define/pass', { cookie: m2 })).data.error, 'self');
});

test('the reviewer sends back with a comment, then passes the resubmission to the approver', { skip }, async () => {
  assert.equal((await call('POST', '/api/approvals/ap3/define/send-back', { cookie: m1, body: { comment: '' } })).status, 400);
  let r = await call('POST', '/api/approvals/ap3/define/send-back', { cookie: m1, body: { comment: 'Check the persona levels.' } });
  assert.equal(st3(r.data, 'ap3').status, 'returned');
  assert.equal(st3(r.data, 'ap3').decidedAs, 'reviewer');
  assert.equal(st3(r.data, 'ap3').comment, 'Check the persona levels.');
  await call('POST', '/api/approvals/ap3/define/submit', { cookie: m2 });
  r = await call('POST', '/api/approvals/ap3/define/pass', { cookie: m1, body: { comment: 'Good now.' } });
  assert.equal(st3(r.data, 'ap3').status, 'pending');
  assert.equal(st3(r.data, 'ap3').reviewedByName, 'Team member 1');
  assert.equal(st3(r.data, 'ap3').overdue, false);
  r = await call('POST', '/api/approvals/ap3/define/approve', { cookie: admin });
  assert.equal(st3(r.data, 'ap3').status, 'approved');
});

test('whoever reviewed a submission cannot also approve it; admins can step in to review', { skip }, async () => {
  await call('PATCH', '/api/admin/users/TM-002', { cookie: admin, body: { reviewerId: 'AD-001' } });
  await freshInitiative(m2, 'ap4', 'Four Eyes Hub');
  let r = await call('POST', '/api/approvals/ap4/define/submit', { cookie: m2 });
  assert.equal(st3(r.data, 'ap4').reviewerName, 'Team Lead (Admin)');
  await call('POST', '/api/approvals/ap4/define/pass', { cookie: admin });
  assert.equal((await call('POST', '/api/approvals/ap4/define/approve', { cookie: admin })).data.message, 'You reviewed this submission, so another approver must decide.');
  // Members without a reviewer go straight to the approver.
  await call('PATCH', '/api/admin/users/TM-002', { cookie: admin, body: { reviewerId: null } });
  await freshInitiative(m2, 'ap5', 'Direct Hub');
  r = await call('POST', '/api/approvals/ap5/define/submit', { cookie: m2 });
  assert.equal(st3(r.data, 'ap5').status, 'pending');
  const actions = (await call('GET', '/api/admin/audit?limit=300', { cookie: admin })).data.items.map(e => e.action);
  assert.ok(actions.includes('approval.review_passed')); assert.ok(actions.includes('approval.review_returned'));
});

// ---- vendors ----
// An initiative with every learning path confirmed, ready for the Design Document gate.
function handoffReady(id, name) {
  const i = newInitiative(id);
  Object.assign(i, { created: true, needs: { name, outcome: 'Faster publishing.', processes: 'Content approval', goLive: '2027-02-01' } });
  i.rows = [deriveRow({ persona: 'End users', answers: baselineAnswers('Essential') }), deriveRow({ persona: 'Super users', answers: baselineAnswers('Advanced') })];
  i.capConfirmed = true; i.assessConfirmed = true;
  i.paths = { ...emptyPaths(), transactions: parseTransactionRows([TEMPLATE_COLUMNS, ...TEMPLATE_EXAMPLES]).transactions };
  i.paths = toggleRole(toggleRole(i.paths, 'End users', 'Requester', true), 'Super users', 'Budget Approver', true);
  i.paths.generatedAt = 1; i.reviewed = { 'End users': true, 'Super users': true }; i.pathsConfirmed = true;
  return i;
}
let vendor;
test('vendor accounts: need a senior reviewer, always own initiatives only, never review', { skip }, async () => {
  let r = await call('POST', '/api/admin/users', { cookie: admin, body: { displayName: 'Acme Learning', username: 'acme', role: 'vendor', scope: 'all' } });
  assert.equal(r.status, 400); assert.match(r.data.message, /needs a reviewer/);
  r = await call('POST', '/api/admin/users', { cookie: admin, body: { displayName: 'Acme Learning', username: 'acme', role: 'vendor', scope: 'all', reviewerId: 'TM-001' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.id, 'VN-001'); assert.equal(r.data.user.role, 'vendor'); assert.equal(r.data.user.scope, 'own');
  vendor = await signIn('acme', r.data.temporaryPassword, 'vendor own pass phrase 7');
  // Cannot be a reviewer, backup approver or delegate; cannot drop the reviewer; no admin panel.
  assert.equal((await call('PATCH', '/api/admin/users/TM-003', { cookie: admin, body: { reviewerId: 'VN-001' } })).status, 400);
  assert.equal((await call('PATCH', '/api/admin/users/VN-001', { cookie: admin, body: { reviewerId: null } })).status, 400);
  assert.equal((await call('PATCH', '/api/admin/users/VN-001', { cookie: admin, body: { scope: 'all' } })).data.user.scope, 'own');
  assert.equal((await call('PUT', '/api/admin/approvals', { cookie: admin, body: { backupApprover: 'VN-001' } })).status, 400);
  assert.equal((await call('POST', '/api/admin/approvals/delegations', { cookie: admin, body: { userId: 'VN-001', from: '2026-01-01', to: '2099-01-10' } })).status, 400);
  assert.equal((await call('GET', '/api/admin/users', { cookie: vendor })).status, 403);
  // Someone who reviews others cannot become a vendor.
  assert.equal((await call('PATCH', '/api/admin/users/TM-001', { cookie: admin, body: { role: 'vendor' } })).status, 400);
});

test('a vendor sees only the initiatives they created', { skip }, async () => {
  version = 0;
  const own = handoffReady('vn1', 'Vendor Hub');
  assert.equal(initiativeGates(own).handoff, true);
  assert.equal((await save(vendor, own)).status, 200);
  const ids = (await call('GET', '/api/initiatives', { cookie: vendor })).data.items.map(x => x.id);
  assert.deepEqual(ids, ['vn1']);
  const other = ready(); other.id = 'ap1';
  assert.equal((await call('PUT', '/api/initiatives/ap1', { cookie: vendor, body: { data: other, baseVersion: 1 } })).status, 403);
  assert.equal((await call('GET', '/api/approvals/ap1/history', { cookie: vendor })).status, 403);
  assert.equal((await call('POST', '/api/approvals/ap1/handoff/submit', { cookie: vendor })).status, 403);
  // Team members and the admin still see it.
  assert.ok((await call('GET', '/api/initiatives', { cookie: admin })).data.items.some(x => x.id === 'vn1'));
});

test('vendor gates: the senior reviewer OKs Define and Learning; the Design Document also needs the team lead', { skip }, async () => {
  const st = (d, g) => (d.byInitiative.vn1 || {})[g] || { status: 'none' };
  assert.equal((await call('POST', '/api/approvals/vn1/handoff/submit', { cookie: vendor })).data.error, 'order');
  for (const g of ['define', 'learning']) {
    let r = await call('POST', `/api/approvals/vn1/${g}/submit`, { cookie: vendor });
    assert.equal(st(r.data, g).status, 'in_review'); assert.equal(st(r.data, g).reviewerName, 'Team member 1');
    assert.equal((await call('POST', `/api/approvals/vn1/${g}/approve`, { cookie: admin })).data.message, 'This submission is still with its reviewer.');
    r = await call('POST', `/api/approvals/vn1/${g}/pass`, { cookie: m1, body: { comment: 'OK to go.' } });
    assert.equal(st(r.data, g).status, 'approved'); assert.equal(st(r.data, g).decidedAs, 'reviewer'); assert.equal(st(r.data, g).decidedByName, 'Team member 1');
  }
  let r = await call('POST', '/api/approvals/vn1/handoff/submit', { cookie: vendor, body: { note: 'Ready for review.' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.vendorInitiatives, ['vn1']);
  assert.equal(st(r.data, 'handoff').status, 'in_review');
  assert.equal(r.data.canApprove, false);
  assert.equal((await call('POST', '/api/approvals/vn1/handoff/pass', { cookie: vendor })).data.error, 'self');
  const q = (await call('GET', '/api/approvals/queue', { cookie: m1 })).data.items.find(x => x.initiativeId === 'vn1');
  assert.equal(q.gateLabel, 'Design Document'); assert.equal(q.stage, 'review'); assert.equal(q.canDecide, true);
  r = await call('POST', '/api/approvals/vn1/handoff/pass', { cookie: m1, body: { comment: 'Document reads well.' } });
  assert.equal(st(r.data, 'handoff').status, 'pending');
  assert.equal((await call('POST', '/api/approvals/vn1/handoff/approve', { cookie: m1 })).data.error, 'self');
  assert.equal((await call('POST', '/api/approvals/vn1/handoff/approve', { cookie: vendor })).data.error, 'self');
  r = await call('POST', '/api/approvals/vn1/handoff/approve', { cookie: admin, body: { comment: 'Approved.' } });
  assert.equal(st(r.data, 'handoff').status, 'approved'); assert.equal(st(r.data, 'handoff').decidedAs, 'admin');
  const v = (await call('GET', '/api/approvals/status', { cookie: vendor })).data;
  assert.equal(st(v, 'handoff').status, 'approved'); assert.equal(st(v, 'handoff').reviewedByName, 'Team member 1');
});

test('a vendor without an active reviewer cannot submit any gate', { skip }, async () => {
  await raw.query(`UPDATE users SET reviewer_id = NULL WHERE id = 'VN-001'`);
  version = 0;
  assert.equal((await save(vendor, handoffReady('vn2', 'Second Vendor Hub'))).status, 200);
  const r = await call('POST', '/api/approvals/vn2/define/submit', { cookie: vendor });
  assert.equal(r.data.error, 'no_reviewer');
  await raw.query(`UPDATE users SET reviewer_id = 'TM-001' WHERE id = 'VN-001'`);
});
