// Rafeeq's AI connector. Every Rafeeq request goes through one of these providers, picked by
// settings, so the model behind Rafeeq can change without touching the rest of the app.
//
//   RAFEEQ_PROVIDER = anthropic | openai | off
//     anthropic  Claude through the Anthropic API (needs ANTHROPIC_API_KEY)
//     openai     any OpenAI-style chat completions endpoint, e.g. an in-house LLM gateway,
//                vLLM or Azure OpenAI (needs RAFEEQ_BASE_URL and RAFEEQ_MODEL)
//     off        Rafeeq is hidden; the rest of the tool works as normal
//   Left unset: anthropic when ANTHROPIC_API_KEY is set, openai when RAFEEQ_BASE_URL is set, else off.
//
// A provider is an object with:
//   name, model
//   json({ system, prompt, signal })            -> Promise<string>   the model's raw reply
//   chat({ system, messages, signal, onText })  -> Promise<string>   streams text to onText(chunk)
// Either may throw an error with .code: 'refused' | 'rate_limited' | 'server_key' | 'unavailable'.
// The app builds the prompts and checks every answer itself (js/engine/rafiq.js), so a provider
// only carries text to and from a model.
import { anthropicProvider } from './anthropic.mjs';
import { openaiProvider } from './openai.mjs';

// Instructions sent with every Rafeeq request, whichever model answers.
export const SYSTEM = 'You are Rafeeq, the learning design assistant in the CDP Learning Accelerator. Follow the instructions in each request exactly.';
export const JSON_SYSTEM = SYSTEM + ' When a request asks for JSON, reply with that JSON only: no prose and no code fences.';

export function pickProvider(env = process.env) {
  const choice = (env.RAFEEQ_PROVIDER || (env.ANTHROPIC_API_KEY ? 'anthropic' : env.RAFEEQ_BASE_URL ? 'openai' : 'off')).toLowerCase();
  if (choice === 'off') return null;
  if (choice === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) { console.warn('RAFEEQ_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set; Rafeeq is off.'); return null; }
    return anthropicProvider(env);
  }
  if (choice === 'openai') {
    if (!env.RAFEEQ_BASE_URL || !env.RAFEEQ_MODEL) { console.warn('RAFEEQ_PROVIDER=openai needs RAFEEQ_BASE_URL and RAFEEQ_MODEL; Rafeeq is off.'); return null; }
    return openaiProvider(env);
  }
  console.warn(`Unknown RAFEEQ_PROVIDER "${choice}"; Rafeeq is off.`);
  return null;
}

export function aiError(code, message) {
  const e = new Error(message || code);
  e.code = code;
  return e;
}

// Reads a JSON answer, tolerating code fences or a sentence around it; throws code 'invalid_json'.
export function parseJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch (e) { /* fall through */ }
  const start = t.search(/[{[]/), end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (start >= 0 && end > start) { try { return JSON.parse(t.slice(start, end + 1)); } catch (e) { /* fall through */ } }
  throw aiError('invalid_json');
}
