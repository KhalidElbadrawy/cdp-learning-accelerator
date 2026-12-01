// Claude through the Anthropic API (used on the Render demo).
//   ANTHROPIC_API_KEY  required
//   RAFEEQ_MODEL       optional; defaults to claude-opus-5-5
import Anthropic from '@anthropic-ai/sdk';

function codeOf(e) {
  if (e && e.code) return e.code;
  if (e instanceof Anthropic.RateLimitError) return 'rate_limited';
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return 'server_key';
  if (e instanceof Anthropic.APIError && e.status === 529) return 'rate_limited';
  return 'unavailable';
}
const fail = e => { const err = new Error(e.message); err.code = codeOf(e); err.status = e.status; return err; };

export function anthropicProvider(env) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined });
  const model = env.RAFEEQ_MODEL || 'claude-opus-5-5';
  const stream = (system, messages, maxTokens, signal) => client.beta.messages.stream({
    model, max_tokens: maxTokens, system, messages,
    output_config: { effort: 'medium' },
    // If Claude declines on a safety-classifier false positive, the API retries on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default'
  }, { signal });
  const textOf = msg => msg.content.filter(b => b.type === 'text').map(b => b.text).join('');

  return {
    name: 'anthropic', model,
    async json({ system, prompt, signal }) {
      try {
        const msg = await stream(system, [{ role: 'user', content: prompt }], 16000, signal).finalMessage();
        if (msg.stop_reason === 'refusal') throw Object.assign(new Error('refused'), { code: 'refused' });
        return textOf(msg);
      } catch (e) { throw fail(e); }
    },
    async chat({ system, messages, signal, onText }) {
      try {
        const s = stream(system, messages, 4000, signal);
        let sent = false;
        s.on('text', t => { sent = true; onText(t); });
        const msg = await s.finalMessage();
        if (msg.stop_reason === 'refusal' && !sent) throw Object.assign(new Error('refused'), { code: 'refused' });
        return textOf(msg);
      } catch (e) { throw fail(e); }
    }
  };
}
