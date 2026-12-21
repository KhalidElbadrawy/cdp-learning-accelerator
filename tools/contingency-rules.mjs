// Prints the framework rules as JSON for tools/contingency-workbook.py, so the contingency workbook
// is always built from the same rules as the tool.
import { LEVELS, LEVEL_QUESTIONS, DOMAINS, MODE_GROUPS, ASSESS_GROUPS, ASSESS_DEFAULT } from '../js/rules/framework.js';
import { MODE_RULES, ASSESS_MINUTES } from '../js/rules/durations.js';
import * as W from '../js/rules/workbook.js';
import { PERSONAS, PROFILES } from '../js/rules/personas.js';
import * as R from '../js/engine/rafiq.js';

const uniq = a => [...new Set(a)];
console.log(JSON.stringify({
  LEVELS, LEVEL_QUESTIONS, DOMAINS, MODE_GROUPS, ASSESS_GROUPS, ASSESS_DEFAULT, MODE_RULES, ASSESS_MINUTES,
  CONTENT_TYPES: W.CONTENT_TYPES, MANUAL_REVIEW: W.MANUAL_REVIEW, PHRASES: W.PHRASES,
  approval: uniq([...W.SIGNALS.approval, ...W.EXTRA_SIGNALS.approval]),
  signals: Object.fromEntries(Object.keys(W.CONTENT_TYPES).map(t => [t, uniq([...W.SIGNALS[t], ...(W.EXTRA_SIGNALS[t] || [])])])),
  roleHints: W.ROLE_HINTS, genericVerbs: uniq(W.GENERIC_VERBS),
  TEMPLATE_COLUMNS: W.TEMPLATE_COLUMNS, TEMPLATE_EXAMPLES: W.TEMPLATE_EXAMPLES,
  JOURNEY: W.JOURNEY, TIMELINE: W.TIMELINE, PERSONA_PLAN: W.PERSONA_PLAN, PERSONA_ROLE_WORDS: W.PERSONA_ROLE_WORDS,
  PERSONAS, PROFILES, LESSON_TYPES: R.LESSON_TYPES || []
}));
