// Web server: serves the built app and gives Rafeeq access to an AI model through the connector
// in server/ai (Claude on the Render demo; an organisation's own OpenAI-style LLM on premises).
// API keys stay on the server; the browser never sees them.
//
// Environment:
//   Rafeeq's model is chosen by RAFEEQ_PROVIDER (anthropic | openai | off) and its settings;
//   see server/ai/index.mjs and docs/rafeeq-integration.md. Without one, Rafeeq stays hidden.
//   ACCESS_CODE         optional; when set, visitors must enter it before Rafeeq answers
//   RATE_LIMIT          optional; Rafeeq requests per visitor IP per 10 minutes (default 40)
//   PORT                port to listen on (Render sets it)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pickProvider, parseJson, SYSTEM, JSON_SYSTEM } from './server/ai/index.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const RATE_LIMIT = Number(process.env.RATE_LIMIT) || 40;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY = 256 * 1024;

const ai = pickProvider();



// ---- Guards ----
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  list.push(now); hits.set(ip, list);
  return list.length > RATE_LIMIT;
}
setInterval(() => { const now = Date.now(); for (const [ip, l] of hits) if (!l.some(t => now - t < WINDOW_MS)) hits.delete(ip); }, WINDOW_MS).unref();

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
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too_large'), { code: 'too_large' })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(Object.assign(new Error('bad_request'), { code: 'bad_request' })); } });
    req.on('error', reject);
  });
}

const sendJson = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

// ---- API routes ----
async function handleApi(req, res, url) {
  if (url.pathname === '/api/rafeeq/status' && req.method === 'GET') {
    return sendJson(res, 200, { available: !!ai, needsCode: !!ACCESS_CODE });
  }
  if (req.method !== 'POST' || !['/api/rafeeq/json', '/api/rafeeq/chat'].includes(url.pathname)) return sendJson(res, 404, { error: 'not_found' });
  if (!ai) return sendJson(res, 503, { error: 'not_configured' });
  if (ACCESS_CODE && !sameCode(req.headers['x-access-code'])) return sendJson(res, 401, { error: 'not_granted' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (rateLimited(ip)) return sendJson(res, 429, { error: 'rate_limited' });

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

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) handleApi(req, res, url).catch(e => { console.error(e); if (!res.headersSent) sendJson(res, 500, { error: 'unavailable' }); });
  else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
  else { res.writeHead(405); res.end(); }
}).listen(PORT, () => console.log(`CDP Learning Accelerator on port ${PORT}. Rafeeq: ${ai ? `on (${ai.name}, ${ai.model})` : 'off'}${ACCESS_CODE ? ', access code required' : ''}`));
