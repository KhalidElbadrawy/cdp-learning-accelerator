// Every browser module must parse: the unit tests do not load the screens, so a syntax slip in a view
// would otherwise reach the live site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = dir => readdirSync(dir).flatMap(n => { const p = path.join(dir, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });

test('every browser module parses', () => {
  const list = files(path.join(ROOT, 'js'));
  assert.ok(list.length > 30);
  for (const f of list) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
    catch (e) { assert.fail(`${path.relative(ROOT, f)}: ${String(e.stderr).split('\n').slice(0, 5).join('\n')}`); }
  }
});
