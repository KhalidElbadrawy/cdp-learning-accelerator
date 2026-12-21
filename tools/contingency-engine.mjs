// Runs a scenario through the tool's own engine and prints the results as JSON.
// Used by tools/contingency-check.py to compare the contingency workbook with the tool.
//   node tools/contingency-engine.mjs < scenario.json
import { readFileSync } from 'node:fs';
import { parseTransactionRows, setOverride, txType, txLevel } from '../js/engine/transactions.js';
import { generatePath } from '../js/engine/paths.js';
import { TEMPLATE_COLUMNS } from '../js/rules/workbook.js';
import { defaultModes, defaultAssess } from '../js/engine/modes.js';

const sc = JSON.parse(readFileSync(0, 'utf8'));
const { transactions } = parseTransactionRows([TEMPLATE_COLUMNS, ...sc.rows]);
const txs = transactions.map(t => {
  const o = sc.overrides[[t.module, t.workflow, t.name, t.role].join('|')];
  return o ? setOverride(setOverride(t, { type: o.type }), { level: o.level }) : t;
});
const byKey = new Map(txs.map(t => [[t.module, t.workflow, t.name, t.role].join('|'), t]));
const paths = { transactions: txs, roleMap: sc.roleMap, txMap: {}, decisions: {}, durations: {} };
Object.entries(sc.txMap).forEach(([persona, m]) => {
  paths.txMap[persona] = {};
  Object.entries(m).forEach(([key, on]) => { const t = byKey.get(key); if (t) paths.txMap[persona][t.id] = on; });
});
const out = {
  transactions: txs.map(t => ({ module: t.module, workflow: t.workflow, name: t.name, role: t.role, auto: t.auto.type, confidence: t.auto.confidence, rule: t.auto.rule, type: txType(t), level: txLevel(t) })),
  paths: {}
};
sc.personas.forEach(p => {
  const edit = (base, e = {}) => [...base.filter(x => !(e.remove || []).includes(x)), ...(e.add || [])];
  const modes = edit(defaultModes(p.prof), p.modeEdits), assess = edit(defaultAssess(p.prof), p.assessEdits);
  const path = generatePath(paths, { persona: p.key, prof: p.prof, modes, assess });
  const items = {};
  let assessMin = 0, assessCount = 0;
  path.steps.forEach(s => s.items.forEach(i => {
    if (i.kind === 'assessment') { assessMin += i.minutes; assessCount++; } else items[i.label] = i.ongoing ? 0 : i.minutes;
  }));
  out.paths[p.key] = { items, assess: assessMin, assessCount, total: path.totalMinutes, activities: path.plan.length, workflows: path.workflows, above: path.deviations.length };
});
console.log(JSON.stringify(out));
