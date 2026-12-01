// Any OpenAI-style chat completions endpoint: an organisation's own LLM gateway, vLLM, Ollama,
// Azure OpenAI and similar. Plain HTTP, no extra packages.
//   RAFEEQ_BASE_URL     required; the API root, e.g. https://llm.internal.example/v1
//                       (requests go to RAFEEQ_BASE_URL + /chat/completions)
//   RAFEEQ_MODEL        required; the model or deployment name the gateway expects
//   RAFEEQ_API_KEY      optional; sent as "Authorization: Bearer <key>"
//   RAFEEQ_AUTH_HEADER  optional; send the key in this header instead (e.g. api-key for Azure OpenAI)
//   RAFEEQ_JSON_MODE    optional; "1" adds response_format {type:"json_object"} to JSON requests,
//                       for servers that support it
//   RAFEEQ_TIMEOUT_MS   optional; per request, default 120000
//   RAFEEQ_MAX_TOKENS   optional; default 4000 for chat, 8000 for JSON answers

const codeForStatus = s => (s === 429 ? 'rate_limited' : s === 401 || s === 403 ? 'server_key' : 'unavailable');
const fail = (code, message, status) => Object.assign(new Error(message || code), { code, status });

export function openaiProvider(env) {
  const base = env.RAFEEQ_BASE_URL.replace(/\/+$/, '');
  const url = base + '/chat/completions';
  const model = env.RAFEEQ_MODEL;
  const timeout = Number(env.RAFEEQ_TIMEOUT_MS) || 120000;
  const maxChat = Number(env.RAFEEQ_MAX_TOKENS) || 4000;
  const maxJson = Number(env.RAFEEQ_MAX_TOKENS) || 8000;
  const headers = { 'content-type': 'application/json' };
  if (env.RAFEEQ_API_KEY) {
    if (env.RAFEEQ_AUTH_HEADER) headers[env.RAFEEQ_AUTH_HEADER] = env.RAFEEQ_API_KEY;
    else headers.authorization = 'Bearer ' + env.RAFEEQ_API_KEY;
  }

  async function post(body, signal) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeout);
    const onAbort = () => ctrl.abort(signal.reason);
    if (signal) { if (signal.aborted) ctrl.abort(signal.reason); else signal.addEventListener('abort', onAbort, { once: true }); }
    try {
      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 300);
        throw fail(codeForStatus(res.status), `LLM endpoint returned ${res.status}: ${detail}`, res.status);
      }
      return { res, done: () => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); } };
    } catch (e) {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (e.code) throw e;
      if (signal && signal.aborted) throw e;
      throw fail('unavailable', `LLM endpoint not reachable: ${e.message}`);
    }
  }

  return {
    name: 'openai', model,
    async json({ system, prompt, signal }) {
      const body = { model, max_tokens: maxJson, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] };
      if (env.RAFEEQ_JSON_MODE === '1') body.response_format = { type: 'json_object' };
      const { res, done } = await post(body, signal);
      try {
        const data = await res.json().catch(() => { throw fail('unavailable', 'LLM endpoint returned a reply that is not JSON'); });
        const choice = data.choices && data.choices[0];
        if (choice && choice.finish_reason === 'content_filter') throw fail('refused');
        const text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
        if (!text) throw fail('unavailable', 'LLM endpoint returned no text');
        return text;
      } finally { done(); }
    },
    async chat({ system, messages, signal, onText }) {
      const body = { model, max_tokens: maxChat, stream: true, messages: [{ role: 'system', content: system }, ...messages] };
      const { res, done } = await post(body, signal);
      try {
        // Server-sent events: lines of "data: {json}", ending with "data: [DONE]".
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = '', text = '', filtered = false;
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            let evt; try { evt = JSON.parse(payload); } catch (e) { continue; }
            const c = evt.choices && evt.choices[0];
            if (!c) continue;
            if (c.finish_reason === 'content_filter') filtered = true;
            const piece = c.delta && typeof c.delta.content === 'string' ? c.delta.content : '';
            if (piece) { text += piece; onText(piece); }
          }
        }
        if (!text && filtered) throw fail('refused');
        return text;
      } finally { done(); }
    }
  };
}
