// Nothing test-only ships: extension/ holds no test files, source maps or references to tests/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const extDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
const files = readdirSync(extDir, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => relative(extDir, join(d.parentPath, d.name)).replaceAll('\\', '/'));

test('no test files or source maps in extension/', () => {
  const bad = files.filter(
    (f) => /\.(test|spec)\.[cm]?js$/.test(f) || f.endsWith('.map') || /(^|\/)(tests?|__tests__)\//.test(f),
  );
  assert.deepEqual(bad, []);
});

test('only expected file types in extension/', () => {
  assert.deepEqual(files.filter((f) => !['.js', '.json', '.png', '.html'].includes(extname(f))), []);
});

test('no source file references tests/, playwright or test-only hooks', () => {
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    const text = readFileSync(join(extDir, f), 'utf8');
    assert.doesNotMatch(text, /tests\/|playwright|sourceMappingURL|__TEST|testMode/i, f);
  }
});
