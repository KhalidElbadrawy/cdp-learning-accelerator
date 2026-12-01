// Rafeeq connection check: sends the tool's real Rafeeq prompts to the configured model and checks
// every answer the same way the app does. Use it to prove an LLM works before switching Rafeeq on.
//
//   RAFEEQ_PROVIDER=openai RAFEEQ_BASE_URL=https://llm.internal/v1 RAFEEQ_MODEL=org-model \
//   RAFEEQ_API_KEY=... node tools/rafeeq-check.mjs
//
// Exit code 0 when every check passes, 1 otherwise.
import { pickProvider, parseJson, SYSTEM, JSON_SYSTEM } from '../server/ai/index.mjs';
import * as R from '../js/engine/rafiq.js';
import { newInitiative } from '../js/engine/initiative.js';
import { newRow, baselineAnswers } from '../js/engine/proficiency.js';
import { makeTransaction } from '../js/engine/transactions.js';
import { personaTitle } from '../js/engine/initiative.js';
import { TEMPLATE_EXAMPLES } from '../js/rules/workbook.js';

const ai = pickProvider();
if (!ai) { console.error('No Rafeeq provider is configured. Set RAFEEQ_PROVIDER and its settings (see docs/rafeeq-integration.md).'); process.exit(1); }
console.log(`Checking ${ai.name} (${ai.model})\n`);

// A small sample initiative, the same kind the tool builds.
const init = newInitiative('check');
init.needs = { name: 'Website Hub', outcome: 'Faster web publishing\nFewer support tickets', processes: 'Content request and approval\nPublishing', goLive: '2027-03-01' };
init.rows = [newRow('End users', baselineAnswers('Essential')), newRow('Super users', baselineAnswers('Advanced'))];
const txs = [...TEMPLATE_EXAMPLES.map(([module, workflow, name, role]) => makeTransaction({ module, workflow, name, role })), makeTransaction({ module: 'CMS', workflow: 'Publishing', name: 'Handle content', role: 'Editor' })];
init.paths.transactions = txs;
const people = init.rows.map(r => ({ persona: r.persona, title: personaTitle(r.persona), prof: r.prof }));

const cards = [
  ['Sharpen the business needs', () => R.needsPrompt(init), a => R.checkNeeds(a, init), d => d.outcomes.length + d.processes.length],
  ['Which personas does this platform affect?', () => R.personasPrompt(init), a => R.checkPersonas(a, init), d => d.personas.length],
  ['Recommended proficiency levels', () => R.proficiencyPrompt(init, 'End users'), a => R.checkProficiency(a), d => Object.keys(d.domains).length],
  ['Second opinion on unsure rows', () => R.classifyPrompt(txs.filter(R.needsSecondOpinion).length ? txs.filter(R.needsSecondOpinion) : txs.slice(0, 3)), a => R.checkClassify(a, txs), d => d.items.length],
  ['Match roles to personas', () => R.mappingPrompt(init.paths, people), a => R.checkMapping(a, init.paths, people), d => d.roles.length + (d.transactions || []).length]
];

let failed = 0;
for (const [name, prompt, check, count] of cards) {
  const t0 = Date.now();
  try {
    const raw = await ai.json({ system: JSON_SYSTEM, prompt: prompt() });
    const data = check(parseJson(raw));
    console.log(`PASS  ${name}  (${((Date.now() - t0) / 1000).toFixed(1)}s, ${count(data)} usable suggestion(s))`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  ${e.code || ''} ${e.message}`);
  }
}

{
  const t0 = Date.now();
  try {
    let streamed = 0;
    const text = await ai.chat({ system: SYSTEM, messages: R.askMessages(init, 'dash', [], 'In two sentences, what is a learning persona?'), onText: () => streamed++ });
    if (!text.trim()) throw new Error('empty answer');
    console.log(`PASS  Streaming chat  (${((Date.now() - t0) / 1000).toFixed(1)}s, ${streamed} chunk(s))`);
  } catch (e) {
    failed++;
    console.log(`FAIL  Streaming chat  ${e.code || ''} ${e.message}`);
  }
}

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll checks passed. Rafeeq can run on this model.');
process.exit(failed ? 1 : 0);
