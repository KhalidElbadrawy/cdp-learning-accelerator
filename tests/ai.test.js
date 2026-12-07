// Rafeeq's AI connector: provider choice, the OpenAI-style connector against a stand-in LLM server,
// and the web server's Rafeeq endpoints running on that connector. No network needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pickProvider } from '../server/ai/index.mjs';
import { openaiProvider } from '../server/ai/openai.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seen = [];
let llm, llmUrl;

// A stand-in for an OpenAI-style gateway. The model name picks the behaviour.
before(async () => {
  llm = http.createServer((req, res) => {
    let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
      const body = JSON.parse(b || '{}');
      seen.push({ path: req.url, auth: req.headers.authorization, apiKey: req.headers['api-key'], body });
      if (body.model === 'busy') { res.writeHead(429); return res.end('{"error":"slow down"}'); }
      if (body.model === 'badkey') { res.writeHead(401); return res.end('{"error":"bad key"}'); }
      if (body.model === 'filtered') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ finish_reason: 'content_filter', message: { content: null } }] })); }
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const piece of ['Hello ', 'from ', 'the gateway.']) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        res.write('data: [DONE]\n\n'); return res.end();
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '```json\n{"ok":true,"word":"growth"}\n```' } }] }));
    });
  });
  await new Promise(r => llm.listen(0, r));
  llmUrl = `http://127.0.0.1:${llm.address().port}/v1`;
});
after(() => llm.close());

test('pickProvider: explicit choice, sensible default, off when settings are missing', () => {
  assert.equal(pickProvider({}), null);
  assert.equal(pickProvider({ RAFEEQ_PROVIDER: 'off', ANTHROPIC_API_KEY: 'x' }), null);
  assert.equal(pickProvider({ ANTHROPIC_API_KEY: 'x' }).name, 'anthropic');
  assert.equal(pickProvider({ ANTHROPIC_API_KEY: 'x' }).model, 'claude-opus-5-5');
  assert.equal(pickProvider({ RAFEEQ_BASE_URL: llmUrl, RAFEEQ_MODEL: 'm' }).name, 'openai');
  assert.equal(pickProvider({ RAFEEQ_PROVIDER: 'openai', RAFEEQ_BASE_URL: llmUrl }), null);
  assert.equal(pickProvider({ RAFEEQ_PROVIDER: 'openai', RAFEEQ_BASE_URL: llmUrl, RAFEEQ_MODEL: 'm', ANTHROPIC_API_KEY: 'x' }).name, 'openai');
});

test('openai connector: JSON answer, system prompt, bearer key, optional json mode', async () => {
  const p = openaiProvider({ RAFEEQ_BASE_URL: llmUrl + '/', RAFEEQ_MODEL: 'org-llm', RAFEEQ_API_KEY: 'k1', RAFEEQ_JSON_MODE: '1' });
  const text = await p.json({ system: 'SYS', prompt: 'Answer with JSON' });
  assert.match(text, /"word":"growth"/);
  const last = seen.at(-1);
  assert.equal(last.path, '/v1/chat/completions');
  assert.equal(last.auth, 'Bearer k1');
  assert.deepEqual(last.body.messages.map(m => m.role), ['system', 'user']);
  assert.deepEqual(last.body.response_format, { type: 'json_object' });
});

test('openai connector: streams chat text and supports a custom key header', async () => {
  const p = openaiProvider({ RAFEEQ_BASE_URL: llmUrl, RAFEEQ_MODEL: 'org-llm', RAFEEQ_API_KEY: 'k2', RAFEEQ_AUTH_HEADER: 'api-key' });
  const chunks = [];
  const text = await p.chat({ system: 'SYS', messages: [{ role: 'user', content: 'hi' }], onText: t => chunks.push(t) });
  assert.equal(text, 'Hello from the gateway.');
  assert.equal(chunks.length, 3);
  assert.equal(seen.at(-1).apiKey, 'k2');
  assert.equal(seen.at(-1).auth, undefined);
});

test('openai connector: errors map to the codes the app understands', async () => {
  const run = model => openaiProvider({ RAFEEQ_BASE_URL: llmUrl, RAFEEQ_MODEL: model }).json({ system: 's', prompt: 'p' }).catch(e => e.code);
  assert.equal(await run('busy'), 'rate_limited');
  assert.equal(await run('badkey'), 'server_key');
  assert.equal(await run('filtered'), 'refused');
  const down = await openaiProvider({ RAFEEQ_BASE_URL: 'http://127.0.0.1:9/v1', RAFEEQ_MODEL: 'm' }).json({ system: 's', prompt: 'p' }).catch(e => e.code);
  assert.equal(down, 'unavailable');
});

test('web server: Rafeeq endpoints work on the OpenAI-style connector', async () => {
  const port = 39000 + Math.floor(Math.random() * 500);
  const env = { PATH: process.env.PATH, PORT: String(port), RAFEEQ_PROVIDER: 'openai', RAFEEQ_BASE_URL: llmUrl, RAFEEQ_MODEL: 'org-llm' };
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => { srv.stdout.on('data', d => /port/.test(d) && res()); srv.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server did not start')), 8000); });
    const base = `http://127.0.0.1:${port}`;
    assert.deepEqual(await (await fetch(base + '/api/rafeeq/status')).json(), { available: true, needsCode: false });
    const j = await (await fetch(base + '/api/rafeeq/json', { method: 'POST', headers: { 'content-type': 'application/json', 'x-cdp-request': '1' }, body: JSON.stringify({ prompt: 'Answer with JSON' }) })).json();
    assert.deepEqual(j, { data: { ok: true, word: 'growth' } });
    const chat = await (await fetch(base + '/api/rafeeq/chat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-cdp-request': '1' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) })).text();
    assert.equal(chat, 'Hello from the gateway.');
    const noHeader = await fetch(base + '/api/rafeeq/json', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'x' }) });
    assert.equal(noHeader.status, 403);
  } finally { srv.kill(); }
});
