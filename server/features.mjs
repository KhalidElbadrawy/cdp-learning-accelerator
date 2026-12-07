// Feature switches. features.json in the project root holds the defaults; an environment variable
// overrides each one (FEATURE_SIGN_IN, FEATURE_APPROVALS, FEATURE_CONTENT_EDITOR = on | off).
//   signIn         accounts, sign-in and the admin panel (needs a database)
//   approvals      approval gates and escalation (needs signIn)
//   contentEditor  the framework content editor (needs signIn)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV = { signIn: 'FEATURE_SIGN_IN', approvals: 'FEATURE_APPROVALS', contentEditor: 'FEATURE_CONTENT_EDITOR' };
const DEFAULTS = { signIn: true, approvals: false, contentEditor: false };

export function loadFeatures(env = process.env, file = path.join(ROOT, 'features.json')) {
  let fromFile = {};
  try { fromFile = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn('features.json could not be read:', e.message); }
  const out = {};
  for (const k of Object.keys(DEFAULTS)) {
    const v = String(env[ENV[k]] || '').toLowerCase();
    out[k] = v === 'on' || v === 'true' || v === '1' ? true : v === 'off' || v === 'false' || v === '0' ? false : (typeof fromFile[k] === 'boolean' ? fromFile[k] : DEFAULTS[k]);
  }
  // Approvals and the content editor need to know who is acting.
  if (!out.signIn) { out.approvals = false; out.contentEditor = false; }
  return out;
}
