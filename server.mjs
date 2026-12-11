// Web server: serves the built app and gives Rafeeq access to an AI model through the connector
// in server/ai (Claude on the Render demo; an organisation's own OpenAI-style LLM on premises).
// API keys stay on the server; the browser never sees them.
//
// Environment:
//   Rafeeq's model is chosen by RAFEEQ_PROVIDER (anthropic | openai | off) and its settings;
//   see server/ai/index.mjs and docs/rafeeq-integration.md. Without one, Rafeeq stays hidden.
//   ACCESS_CODE         optional; when set, visitors must enter it before Rafeeq answers
//   RATE_LIMIT          optional; Rafeeq requests per visitor IP per 10 minutes (default 40)
//   DATABASE_URL        optional; Postgres for shared initiatives (see server/db.mjs). Without it,
//                       initiatives stay in each visitor's browser and there is no sign-in.
//                       With it, everyone signs in (see server/auth.mjs).
//   ADMIN_INITIAL_PASSWORD  the first password of the admin account AD-001 (changed at first sign-in)
//   LOGIN_LIMIT         optional; sign-in attempts per IP per 10 minutes (default 20)
//   PORT                port to listen on (Render sets it)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pickProvider, parseJson, SYSTEM, JSON_SYSTEM } from './server/ai/index.mjs';
import { openStore, ID_RE } from './server/db.mjs';
import { openAuth, publicUser, can } from './server/auth.mjs';
import { openApprovals } from './server/approvals.mjs';
import { loadFeatures } from './server/features.mjs';
import { openFramework } from './server/framework.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const RATE_LIMIT = Number(process.env.RATE_LIMIT) || 40;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY = 512 * 1024;
const MAX_INITIATIVE = 480 * 1024;
const WRITE_LIMIT = Number(process.env.WRITE_LIMIT) || 900;
const LOGIN_LIMIT = Number(process.env.LOGIN_LIMIT) || 20;   // sign-in attempts per IP per 10 minutes

const ai = pickProvider();
let store = null, auth = null, approvals = null, framework = null;
const FEATURES = loadFeatures();   // switches in features.json, see server/features.mjs

// ---- Guards ----
// Requests per visitor IP in a rolling 10-minute window, kept separately for Rafeeq and for saving.
const hits = { ai: new Map(), write: new Map(), login: new Map() };
function rateLimited(kind, ip, limit) {
  const now = Date.now(), m = hits[kind];
  const list = (m.get(ip) || []).filter(t => now - t < WINDOW_MS);
  list.push(now); m.set(ip, list);
  return list.length > limit;
}
setInterval(() => { const now = Date.now(); for (const m of Object.values(hits)) for (const [ip, l] of m) if (!l.some(t => now - t < WINDOW_MS)) m.delete(ip); }, WINDOW_MS).unref();
const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
// Writes must come from this site's own pages: they carry the X-CDP-Request header (another site
// cannot add it without permission, which this server never gives), no foreign Origin, and PUT/POST
// bodies must be JSON.
function sameSite(req) {
  if (req.headers['x-cdp-request'] !== '1') return false;
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return false; } catch (e) { return false; } }
  if (req.method === 'PUT' || req.method === 'POST') return /^application\/json\b/.test(req.headers['content-type'] || '');
  return true;
}

const sameCode = given => {
  const a = Buffer.from(String(given || '')), b = Buffer.from(ACCESS_CODE);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function validMessages(m) {
  return Array.isArray(m) && m.length > 0 && m.length <= 30 && m[0].role === 'user' &&
    m.every(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string' && x.content.length <= 60000);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    // Past the limit the rest of the upload is read and thrown away, so the sender still gets a reply.
    req.on('data', c => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
    req.on('end', () => {
      if (size > MAX_BODY) return reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(Object.assign(new Error('bad_request'), { code: 'bad_request' })); }
    });
    req.on('error', reject);
  });
}

const sendJson = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };

// ---- Sign-in sessions ----
const COOKIE = 'cdp_session';
const isHttps = req => req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
function cookieToken(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)cdp_session=([A-Za-z0-9_-]{20,100})/);
  return m ? m[1] : null;
}
const sessionCookie = (req, token) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${isHttps(req) ? '; Secure' : ''}`;
const clearCookie = req => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
async function currentUser(req) {
  if (!auth) return null;
  if (req._user === undefined) req._user = await auth.session(cookieToken(req));
  return req._user;
}
const meBody = async u => ({ user: publicUser(u), rafeeqUsedToday: await auth.rafeeqUsedToday(u.id) });

async function handleAuth(req, res, url) {
  if (!auth) return sendJson(res, 404, { error: 'not_found' });
  const ip = clientIp(req);
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    const u = await currentUser(req);
    return u ? sendJson(res, 200, await meBody(u)) : sendJson(res, 401, { error: 'signed_out', adminReady: await auth.adminReady() });
  }
  if (!sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
  let body;
  try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.code || 'bad_request' }); }
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    if (rateLimited('login', ip, LOGIN_LIMIT)) return sendJson(res, 429, { error: 'rate_limited', message: 'Too many sign-in attempts from here. Wait 10 minutes and try again.' });
    try {
      const { user, token } = await auth.login(body.username, body.password, ip, req.headers['user-agent']);
      return sendJson(res, 200, await meBody(user), { 'set-cookie': sessionCookie(req, token) });
    } catch (e) {
      if (!e.code || e.code === 'unavailable') throw e;
      return sendJson(res, 401, { error: e.code, message: e.message });
    }
  }
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    await auth.logout(cookieToken(req), await currentUser(req), ip);
    return sendJson(res, 200, { ok: true }, { 'set-cookie': clearCookie(req) });
  }
  if (url.pathname === '/api/auth/password' && req.method === 'POST') {
    const u = await currentUser(req);
    if (!u) return sendJson(res, 401, { error: 'signed_out' });
    try { await auth.changePassword(u, body.current, body.next, cookieToken(req), ip); }
    catch (e) { if (e.code === 'invalid' || e.code === 'weak') return sendJson(res, 400, { error: e.code, message: e.message }); throw e; }
    return sendJson(res, 200, await meBody(await auth.getUser(u.id)));
  }
  return sendJson(res, 404, { error: 'not_found' });
}

// ---- Admin panel ----
async function handleAdmin(req, res, url, user) {
  if (user.role !== 'admin') return sendJson(res, 403, { error: 'forbidden' });
  const ip = clientIp(req);
  if (req.method !== 'GET' && !sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
  const fail = e => {
    const status = { not_found: 404, taken: 409, last_admin: 409, self: 409, invalid: 400, too_large: 413 }[e.code];
    if (status) return sendJson(res, status, { error: e.code, message: e.message, problems: e.problems });
    throw e;
  };
  try {
    if (url.pathname === '/api/admin/users' && req.method === 'GET') return sendJson(res, 200, { users: await auth.listUsers() });
    if (url.pathname === '/api/admin/audit' && req.method === 'GET') return sendJson(res, 200, { items: await auth.auditLog(Number(url.searchParams.get('limit')) || 100) });
    if (url.pathname === '/api/admin/users' && req.method === 'POST') return sendJson(res, 200, await auth.createUser(user, await readBody(req), ip));
    if (url.pathname.startsWith('/api/admin/framework')) {
      if (!framework) return sendJson(res, 404, { error: 'not_found' });
      if (url.pathname === '/api/admin/framework' && req.method === 'GET') return sendJson(res, 200, await framework.editorState());
      if (url.pathname === '/api/admin/framework/draft' && req.method === 'PUT') { await framework.saveDraft(user, (await readBody(req)).content); return sendJson(res, 200, await framework.editorState()); }
      if (url.pathname === '/api/admin/framework/draft' && req.method === 'DELETE') { await framework.discardDraft(user); return sendJson(res, 200, await framework.editorState()); }
      if (url.pathname === '/api/admin/framework/publish' && req.method === 'POST') { await framework.publish(user, (await readBody(req)).note); return sendJson(res, 200, await framework.editorState()); }
      const rv = url.pathname.match(/^\/api\/admin\/framework\/versions\/(\d{1,6})\/restore$/);
      if (rv && req.method === 'POST') { await framework.restore(user, rv[1]); return sendJson(res, 200, await framework.editorState()); }
      return sendJson(res, 404, { error: 'not_found' });
    }
    if (url.pathname.startsWith('/api/admin/approvals') && !approvals) return sendJson(res, 404, { error: 'not_found' });
    if (url.pathname === '/api/admin/approvals' && req.method === 'GET') return sendJson(res, 200, await approvals.getSettings());
    if (url.pathname === '/api/admin/approvals' && req.method === 'PUT') return sendJson(res, 200, await approvals.saveSettings(user, await readBody(req)));
    if (url.pathname === '/api/admin/approvals/delegations' && req.method === 'POST') return sendJson(res, 200, await approvals.addDelegation(user, await readBody(req)));
    const dm = url.pathname.match(/^\/api\/admin\/approvals\/delegations\/(\d{1,12})\/revoke$/);
    if (dm && req.method === 'POST') return sendJson(res, 200, await approvals.revokeDelegation(user, dm[1]));
    const m = url.pathname.match(/^\/api\/admin\/users\/([A-Z]{2}-\d{3,6})(\/reset-password|\/sign-out)?$/);
    if (!m) return sendJson(res, 404, { error: 'not_found' });
    if (!m[2] && req.method === 'PATCH') return sendJson(res, 200, { user: await auth.updateUser(user, m[1], await readBody(req), ip) });
    if (m[2] === '/reset-password' && req.method === 'POST') return sendJson(res, 200, await auth.resetPassword(user, m[1], ip));
    if (m[2] === '/sign-out' && req.method === 'POST') { await auth.signOutUser(user, m[1], ip); return sendJson(res, 200, { ok: true }); }
    return sendJson(res, 405, { error: 'method_not_allowed' });
  } catch (e) { return fail(e); }
}

// ---- Shared initiatives ----
async function handleStorage(req, res, url, user) {
  if (url.pathname === '/api/storage' && req.method === 'GET') return sendJson(res, 200, { shared: !!store, signIn: !!auth, approvals: !!approvals, contentEditor: !!framework });
  if (!store) return sendJson(res, 404, { error: 'not_found' });
  const denied = perm => user && !can(user, perm);
  const noPermission = what => sendJson(res, 403, { error: 'no_permission', message: `Your account is not allowed to ${what}. Ask the admin.` });
  const write = req.method !== 'GET';
  if (write) {
    if (!sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
    if (rateLimited('write', clientIp(req), WRITE_LIMIT)) return sendJson(res, 429, { error: 'rate_limited' });
  }
  try {
    if (url.pathname === '/api/initiatives' && req.method === 'GET') {
      const items = await store.list(user);
      return sendJson(res, 200, { items: items.map(i => ({ id: i.id, version: i.version, data: i.data })) });
    }
    if (url.pathname === '/api/initiatives/deleted' && req.method === 'GET') return sendJson(res, 200, { items: await store.deleted(user) });
    const m = url.pathname.match(/^\/api\/initiatives\/([^/]+)(\/restore)?$/);
    if (!m || !ID_RE.test(m[1])) return sendJson(res, 404, { error: 'not_found' });
    const id = m[1];
    if (m[2] && req.method === 'POST') {
      if (denied('delete')) return noPermission('restore initiatives');
      const item = await store.restore(id, user);
      return item ? sendJson(res, 200, { item: { id: item.id, version: item.version, data: item.data } }) : sendJson(res, 404, { error: 'not_found' });
    }
    if (m[2]) return sendJson(res, 405, { error: 'method_not_allowed' });
    if (req.method === 'PUT') {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, e.code === 'too_large' ? 413 : 400, { error: e.code || 'bad_request' }); }
      const data = body.data, base = body.baseVersion;
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.id !== id) return sendJson(res, 400, { error: 'bad_request' });
      if (!(base === null || (Number.isInteger(base) && base > 0))) return sendJson(res, 400, { error: 'bad_request' });
      if (JSON.stringify(data).length > MAX_INITIATIVE) return sendJson(res, 413, { error: 'too_large' });
      if (user) {
        const creating = await store.isNew(id);
        if (creating && denied('create')) return noPermission('create initiatives');
        if (!creating && denied('edit')) return noPermission('edit initiatives');
      }
      if (approvals && await approvals.isLocked(id)) return sendJson(res, 423, { error: 'awaiting_approval', message: 'This initiative is waiting for approval, so it cannot be changed until the approver decides or the submission is withdrawn.' });
      try {
        const saved = await store.save(id, data, base, user);
        if (approvals) await approvals.afterSave(id, data, user ? user.id : null);
        return sendJson(res, 200, saved);
      }
      catch (e) {
        if (e.code === 'forbidden') return noPermission('change initiatives created by others');
        if (e.code === 'conflict') return sendJson(res, 409, { error: 'conflict', current: e.current ? { id: e.current.id, version: e.current.version, data: e.current.data } : null });
        throw e;
      }
    }
    if (req.method === 'DELETE') {
      if (denied('delete')) return noPermission('delete initiatives');
      return sendJson(res, 200, await store.remove(id, user));
    }
    return sendJson(res, 405, { error: 'method_not_allowed' });
  } catch (e) {
    console.error('storage', req.method, url.pathname, e.message);
    return sendJson(res, 503, { error: 'storage_unavailable' });
  }
}

// ---- Approvals ----
async function handleApprovals(req, res, url, user) {
  if (!approvals) return sendJson(res, 404, { error: 'not_found' });
  if (req.method !== 'GET' && !sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
  const fail = e => {
    const status = { not_found: 404, forbidden: 403, self: 403, conflict: 409, order: 409, not_ready: 409, not_used: 409, no_reviewer: 409, invalid: 400 }[e.code];
    if (status) return sendJson(res, status, { error: e.code, message: e.message });
    throw e;
  };
  try {
    if (url.pathname === '/api/approvals/status' && req.method === 'GET') {
      const ids = (await store.list(user)).map(i => i.id);
      return sendJson(res, 200, await approvals.status(user, ids));
    }
    if (url.pathname === '/api/approvals/queue' && req.method === 'GET') return sendJson(res, 200, { items: await approvals.queue(user) });
    const h = url.pathname.match(/^\/api\/approvals\/([A-Za-z0-9_-]{1,80})\/history$/);
    if (h && req.method === 'GET') return sendJson(res, 200, { items: await approvals.history(user, h[1]) });
    const m = url.pathname.match(/^\/api\/approvals\/([A-Za-z0-9_-]{1,80})\/([a-z]+)\/(submit|withdraw|approve|return|pass|send-back)$/);
    if (!m || req.method !== 'POST') return sendJson(res, 404, { error: 'not_found' });
    const body = await readBody(req);
    const [, id, gate, action] = m;
    if (action === 'submit') await approvals.submit(user, id, gate, body.note);
    else if (action === 'withdraw') await approvals.withdraw(user, id, gate);
    else if (action === 'pass' || action === 'send-back') await approvals.review(user, id, gate, action === 'pass' ? 'passed' : 'returned', body.comment);
    else await approvals.decide(user, id, gate, action === 'approve' ? 'approved' : 'returned', body.comment);
    const ids = (await store.list(user)).map(i => i.id);
    return sendJson(res, 200, await approvals.status(user, ids));
  } catch (e) { return fail(e); }
}

// ---- API routes ----
async function handleApi(req, res, url) {
  if (url.pathname.startsWith('/api/auth/')) return handleAuth(req, res, url);
  if (url.pathname === '/api/storage' && req.method === 'GET') return handleStorage(req, res, url, null);
  if (url.pathname === '/api/rafeeq/status' && req.method === 'GET') return sendJson(res, 200, { available: !!ai, needsCode: !!ACCESS_CODE });

  // With sign-in on, everything below needs a signed-in user who has set their own password.
  let user = null;
  if (auth) {
    user = await currentUser(req);
    if (!user) return sendJson(res, 401, { error: 'signed_out' });
    if (user.must_change) return sendJson(res, 403, { error: 'password_change_required' });
  }
  if (url.pathname.startsWith('/api/admin/')) return auth ? handleAdmin(req, res, url, user) : sendJson(res, 404, { error: 'not_found' });
  if (url.pathname.startsWith('/api/approvals/')) return handleApprovals(req, res, url, user);
  if (url.pathname.startsWith('/api/framework/')) {
    if (!framework) return sendJson(res, 404, { error: 'not_found' });
    if (url.pathname === '/api/framework/current' && req.method === 'GET') return sendJson(res, 200, await framework.current());
    const fv = url.pathname.match(/^\/api\/framework\/versions\/(\d{1,6})$/);
    if (fv && req.method === 'GET') { try { return sendJson(res, 200, await framework.version(fv[1])); } catch (e) { return sendJson(res, 404, { error: 'not_found' }); } }
    return sendJson(res, 404, { error: 'not_found' });
  }
  if (url.pathname.startsWith('/api/initiatives')) return handleStorage(req, res, url, user);

  if (req.method !== 'POST' || !['/api/rafeeq/json', '/api/rafeeq/chat'].includes(url.pathname)) return sendJson(res, 404, { error: 'not_found' });
  if (!ai) return sendJson(res, 503, { error: 'not_configured' });
  if (!sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
  if (ACCESS_CODE && !sameCode(req.headers['x-access-code'])) return sendJson(res, 401, { error: 'not_granted' });
  if (user && !can(user, 'rafeeq')) return sendJson(res, 403, { error: 'no_permission' });
  if (rateLimited('ai', clientIp(req), RATE_LIMIT)) return sendJson(res, 429, { error: 'rate_limited' });
  if (user && !(await auth.useRafeeq(user))) return sendJson(res, 429, { error: 'limit_reached' });

  let body;
  try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.code || 'bad_request' }); }

  if (url.pathname === '/api/rafeeq/json') {
    const prompt = body.prompt;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 60000) return sendJson(res, 400, { error: 'bad_request' });
    const ctrl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
    try {
      const text = await ai.json({ system: JSON_SYSTEM, prompt, signal: ctrl.signal });
      return sendJson(res, 200, { data: parseJson(text) });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      console.error('rafeeq/json', ai.name, e.status || '', e.message);
      const code = e.code || 'unavailable';
      return sendJson(res, code === 'rate_limited' ? 429 : code === 'refused' ? 422 : 502, { error: code });
    }
  }

  // Chat: streams plain text; the client appends chunks as they arrive.
  if (!validMessages(body.messages)) return sendJson(res, 400, { error: 'bad_request' });
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
  let started = false;
  const start = () => { if (!started) { started = true; res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); } };
  try {
    await ai.chat({ system: SYSTEM, messages: body.messages, signal: ctrl.signal, onText: t => { start(); res.write(t); } });
    start(); res.end();
  } catch (e) {
    if (ctrl.signal.aborted || req.destroyed) return;
    console.error('rafeeq/chat', ai.name, e.status || '', e.message);
    if (!started) { const code = e.code || 'unavailable'; return sendJson(res, code === 'rate_limited' ? 429 : code === 'refused' ? 422 : 502, { error: code }); }
    res.end();
  }
}

// ---- Static files ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.vtt': 'text/vtt; charset=utf-8', '.json': 'application/json' };
// Only the app itself is served: never server code, tests, package files or node_modules.
const PUBLIC = /^\/(index\.html|dev\.html|css\/[\w.-]+\.css|js\/[\w/.-]+\.js|assets\/[\w/.-]+\.(svg|woff2|webp|mp4|vtt))$/;

function serveMedia(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    const head = { 'content-type': TYPES[path.extname(file)], 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = st.size - 1, code = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); } else start = Math.max(0, st.size - Number(m[2]));
      if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      code = 206; head['content-range'] = `bytes ${start}-${end}/${st.size}`;
    }
    head['content-length'] = end - start + 1;
    res.writeHead(code, head);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (!PUBLIC.test(p) || p.includes('..')) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  const file = path.join(ROOT, p);
  // Video is streamed with byte ranges so browsers can seek (Safari will not play it otherwise).
  if (p.endsWith('.mp4')) return serveMedia(req, res, file);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': p.endsWith('.html') ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' });
    res.end(data);
  });
}

// Security headers on every response. The page itself has inline scripts and styles (one built
// file), so those are allowed; nothing else may load except the spreadsheet reader from cdnjs.
const CSP = ["default-src 'self'", "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'",
  "frame-ancestors 'self'", "form-action 'self'"].join('; ');
const server = http.createServer((req, res) => {
  res.setHeader('content-security-policy', CSP);
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  if (isHttps(req)) res.setHeader('strict-transport-security', 'max-age=31536000');
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) handleApi(req, res, url).catch(e => { console.error(e); if (!res.headersSent) sendJson(res, 500, { error: 'unavailable' }); });
  else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
  else { res.writeHead(405); res.end(); }
});

// With DATABASE_URL set, the server starts only once the database answers, so it never silently
// falls back to browser storage. It retries for about a minute, then exits so the host keeps the
// previous version running.
async function start() {
  if (process.env.DATABASE_URL) {
    for (let attempt = 1; ; attempt++) {
      try {
        store = await openStore();
        if (FEATURES.signIn) auth = await openAuth(store.pool);
        if (FEATURES.approvals && auth) approvals = await openApprovals(store.pool, auth);
        if (FEATURES.contentEditor && auth) framework = await openFramework(store.pool, auth);
        break;
      }
      catch (e) {
        console.error(`database not ready (attempt ${attempt}): ${e.message}`);
        if (attempt >= 12) { console.error('Giving up: check DATABASE_URL.'); process.exit(1); }
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  }
  server.listen(PORT, () => console.log(`CDP Learning Accelerator on port ${PORT}. Rafeeq: ${ai ? `on (${ai.name}, ${ai.model})` : 'off'}${ACCESS_CODE ? ', access code required' : ''}. Storage: ${store ? 'shared database' : 'each browser'}. Sign-in: ${auth ? 'on' : 'off'}. Approvals: ${approvals ? 'on' : 'off'}. Content editor: ${framework ? 'on' : 'off'}.`));
}
start();
