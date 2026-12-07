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
//                       initiatives stay in each visitor's browser.
//   PORT                port to listen on (Render sets it)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pickProvider, parseJson, SYSTEM, JSON_SYSTEM } from './server/ai/index.mjs';
import { openStore, ID_RE } from './server/db.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const RATE_LIMIT = Number(process.env.RATE_LIMIT) || 40;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY = 512 * 1024;
const MAX_INITIATIVE = 480 * 1024;
const WRITE_LIMIT = Number(process.env.WRITE_LIMIT) || 900;

const ai = pickProvider();
let store = null;

// ---- Guards ----
// Requests per visitor IP in a rolling 10-minute window, kept separately for Rafeeq and for saving.
const hits = { ai: new Map(), write: new Map() };
function rateLimited(kind, ip, limit) {
  const now = Date.now(), m = hits[kind];
  const list = (m.get(ip) || []).filter(t => now - t < WINDOW_MS);
  list.push(now); m.set(ip, list);
  return list.length > limit;
}
setInterval(() => { const now = Date.now(); for (const m of Object.values(hits)) for (const [ip, l] of m) if (!l.some(t => now - t < WINDOW_MS)) m.delete(ip); }, WINDOW_MS).unref();
const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
// Writes must come from this site's own pages: no foreign Origin, and PUT/POST bodies must be JSON
// (a cross-site form cannot send that).
function sameSite(req) {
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

const sendJson = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

// ---- Shared initiatives ----
async function handleStorage(req, res, url) {
  if (url.pathname === '/api/storage' && req.method === 'GET') return sendJson(res, 200, { shared: !!store });
  if (!store) return sendJson(res, 404, { error: 'not_found' });
  const write = req.method !== 'GET';
  if (write) {
    if (!sameSite(req)) return sendJson(res, 403, { error: 'forbidden' });
    if (rateLimited('write', clientIp(req), WRITE_LIMIT)) return sendJson(res, 429, { error: 'rate_limited' });
  }
  try {
    if (url.pathname === '/api/initiatives' && req.method === 'GET') {
      const items = await store.list();
      return sendJson(res, 200, { items: items.map(i => ({ id: i.id, version: i.version, data: i.data })) });
    }
    if (url.pathname === '/api/initiatives/deleted' && req.method === 'GET') return sendJson(res, 200, { items: await store.deleted() });
    const m = url.pathname.match(/^\/api\/initiatives\/([^/]+)(\/restore)?$/);
    if (!m || !ID_RE.test(m[1])) return sendJson(res, 404, { error: 'not_found' });
    const id = m[1];
    if (m[2] && req.method === 'POST') {
      const item = await store.restore(id);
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
      try { return sendJson(res, 200, await store.save(id, data, base)); }
      catch (e) {
        if (e.code === 'conflict') return sendJson(res, 409, { error: 'conflict', current: e.current ? { id: e.current.id, version: e.current.version, data: e.current.data } : null });
        throw e;
      }
    }
    if (req.method === 'DELETE') return sendJson(res, 200, await store.remove(id));
    return sendJson(res, 405, { error: 'method_not_allowed' });
  } catch (e) {
    console.error('storage', req.method, url.pathname, e.message);
    return sendJson(res, 503, { error: 'storage_unavailable' });
  }
}

// ---- API routes ----
async function handleApi(req, res, url) {
  if (url.pathname === '/api/storage' || url.pathname.startsWith('/api/initiatives')) return handleStorage(req, res, url);
  if (url.pathname === '/api/rafeeq/status' && req.method === 'GET') {
    return sendJson(res, 200, { available: !!ai, needsCode: !!ACCESS_CODE });
  }
  if (req.method !== 'POST' || !['/api/rafeeq/json', '/api/rafeeq/chat'].includes(url.pathname)) return sendJson(res, 404, { error: 'not_found' });
  if (!ai) return sendJson(res, 503, { error: 'not_configured' });
  if (ACCESS_CODE && !sameCode(req.headers['x-access-code'])) return sendJson(res, 401, { error: 'not_granted' });
  if (rateLimited('ai', clientIp(req), RATE_LIMIT)) return sendJson(res, 429, { error: 'rate_limited' });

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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
// Only the app itself is served: never server code, tests, package files or node_modules.
const PUBLIC = /^\/(index\.html|dev\.html|css\/[\w.-]+\.css|js\/[\w/.-]+\.js|assets\/[\w/.-]+\.(svg|woff2))$/;

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (!PUBLIC.test(p) || p.includes('..')) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  const file = path.join(ROOT, p);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': p.endsWith('.html') ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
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
      try { store = await openStore(); break; }
      catch (e) {
        console.error(`database not ready (attempt ${attempt}): ${e.message}`);
        if (attempt >= 12) { console.error('Giving up: check DATABASE_URL.'); process.exit(1); }
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  }
  server.listen(PORT, () => console.log(`CDP Learning Accelerator on port ${PORT}. Rafeeq: ${ai ? `on (${ai.name}, ${ai.model})` : 'off'}${ACCESS_CODE ? ', access code required' : ''}. Storage: ${store ? 'shared database' : 'each browser'}.`));
}
start();
