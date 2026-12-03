// SPEC 6: one dynamic registration and the reconcile decision table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT_FILES, SCRIPT_ID, reconcileAction, registrationFor } from '../../extension/lib/registration.js';

const extDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');

test('registration fields per SPEC 6', () => {
  assert.equal(SCRIPT_ID, 'image-hider');
  assert.deepEqual(registrationFor(['http://a.test/*']), {
    id: 'image-hider',
    matches: ['http://a.test/*'],
    js: CONTENT_FILES,
    runAt: 'document_start',
    allFrames: false,
    persistAcrossSessions: true,
  });
});

test('content files exist, classic lib scripts and CSS text first, hider.js last', () => {
  for (const f of CONTENT_FILES) assert.ok(existsSync(join(extDir, f)), f);
  assert.deepEqual(CONTENT_FILES, [
    'lib/media-hosts.js',
    'lib/css-image.js',
    'lib/size-threshold.js',
    'lib/gray.js',
    'content/hider-css.js',
    'content/hider.js',
  ]);
});

test('reconcileAction decision table', () => {
  assert.equal(reconcileAction(false, []), 'none');
  assert.equal(reconcileAction(true, []), 'unregister');
  assert.equal(reconcileAction(false, ['http://a.test/*']), 'register');
  assert.equal(reconcileAction(true, ['http://a.test/*']), 'update');
});
