// SPEC section 6 (permissions) and 7 (icons) as checks on extension/manifest.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const extDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));

test('manifest v3 with a module service worker', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, { service_worker: 'background.js', type: 'module' });
  assert.ok(existsSync(join(extDir, manifest.background.service_worker)));
});

test('permissions match SPEC 6 exactly', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['http://*/*', 'https://*/*']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined, 'content scripts are registered dynamically');
  assert.equal(manifest.incognito, undefined, 'incognito stays default (spanning)');
});

test('minimum Chrome version is 102', () => {
  assert.equal(manifest.minimum_chrome_version, '102');
});

test('options page (SPEC 4.1) is embedded and exists', () => {
  assert.deepEqual(manifest.options_ui, { page: 'options/options.html', open_in_tab: false });
  assert.ok(existsSync(join(extDir, manifest.options_ui.page)));
});

test('action has no popup (onClicked must fire)', () => {
  assert.equal(manifest.action.default_popup, undefined);
});

test('icons 16, 32, 48, 128 exist as PNG', () => {
  assert.deepEqual(Object.keys(manifest.icons).sort((a, b) => a - b), ['16', '32', '48', '128']);
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const buf = readFileSync(join(extDir, rel));
    assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG', rel);
    assert.equal(buf.readUInt32BE(16), Number(size), `${rel} width`);
    assert.equal(buf.readUInt32BE(20), Number(size), `${rel} height`);
  }
  for (const rel of Object.values(manifest.action.default_icon)) assert.ok(existsSync(join(extDir, rel)), rel);
});

test('version is a Chrome Web Store compatible dotted number', () => {
  assert.match(manifest.version, /^\d+(\.\d+){0,3}$/);
});
