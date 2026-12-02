// Acceptance criterion 9: scripts/package.mjs zips extension/ contents only, with a valid manifest,
// no host_permissions, no source maps or test files, and refuses a version whose git tag exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXTENSION_DIR,
  buildPackage,
  checkFiles,
  checkManifest,
  checkVersion,
  compareVersions,
  createZip,
  listFiles,
  readZip,
} from '../../scripts/package.mjs';

const manifest = JSON.parse(readFileSync(join(EXTENSION_DIR, 'manifest.json'), 'utf8'));

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'image-hider-pkg-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Copy of extension/ that a test may break, plus an output dir. */
function withExtensionCopy(fn) {
  return withTemp((dir) => {
    const ext = join(dir, 'extension');
    cpSync(EXTENSION_DIR, ext, { recursive: true });
    return fn(ext, join(dir, 'dist'));
  });
}

test('zip holds exactly the files of extension/, byte for byte, at the archive root', () => {
  withTemp((out) => {
    const { zipPath, names } = buildPackage({ outDir: out, tags: [] });
    assert.equal(zipPath, join(out, `image-hider-${manifest.version}.zip`));
    const entries = readZip(readFileSync(zipPath));
    const expected = listFiles(EXTENSION_DIR);
    assert.deepEqual(entries.map((e) => e.name), expected);
    assert.deepEqual(names, expected);
    for (const e of entries) assert.ok(e.data.equals(readFileSync(join(EXTENSION_DIR, e.name))), e.name);
    assert.ok(expected.includes('manifest.json'), 'manifest at the root, not under extension/');
  });
});

test('zipped manifest is valid and has no host_permissions; no source maps or test files', () => {
  withTemp((out) => {
    const entries = readZip(readFileSync(buildPackage({ outDir: out, tags: [] }).zipPath));
    const zipped = JSON.parse(entries.find((e) => e.name === 'manifest.json').data.toString('utf8'));
    assert.equal(zipped.host_permissions, undefined);
    assert.deepEqual(checkManifest(zipped, entries.map((e) => e.name)), []);
    assert.deepEqual(checkFiles(entries), []);
  });
});

test('package is deterministic', () => {
  withTemp((out) => {
    const a = readFileSync(buildPackage({ outDir: join(out, 'a'), tags: [] }).zipPath);
    const b = readFileSync(buildPackage({ outDir: join(out, 'b'), tags: [] }).zipPath);
    assert.ok(a.equals(b));
  });
});

test('refuses when git tag v<version> exists, or the version is below a released tag', () => {
  withTemp((out) => {
    assert.throws(() => buildPackage({ outDir: out, tags: [`v${manifest.version}`] }), /tag v[\d.]+ already exists/);
    assert.throws(() => buildPackage({ outDir: out, tags: ['v999.0'] }), /lower than released v999\.0/);
    assert.equal(existsSync(join(out, `image-hider-${manifest.version}.zip`)), false, 'nothing written');
  });
  assert.deepEqual(checkVersion('0.2.0', ['v0.1.0', 'v0.1.9', 'release-3', 'v1.0.0-beta']), []);
  assert.equal(checkVersion('0.1', ['v0.1.0']).length, 1, '0.1 and 0.1.0 are the same version');
  assert.equal(checkVersion('0.1.0', ['v0.1.0']).length, 1);
});

test('refuses test files, source maps, other file types and test references in extension/', () => {
  withExtensionCopy((ext, out) => {
    writeFileSync(join(ext, 'lib', 'state.test.js'), '');
    writeFileSync(join(ext, 'background.js.map'), '{}');
    writeFileSync(join(ext, 'notes.md'), '');
    writeFileSync(join(ext, 'lib', 'extra.js'), 'globalThis.testMode = true;');
    let message = '';
    assert.throws(() => buildPackage({ extDir: ext, outDir: out, tags: [] }), (err) => ((message = err.message), true));
    for (const f of ['lib/state.test.js: test file', 'background.js.map: source map', 'notes.md: unexpected', 'lib/extra.js: references']) {
      assert.match(message, new RegExp(f.replace(/[.]/g, '\\.')));
    }
    assert.equal(existsSync(out), false, 'nothing written');
  });
  assert.equal(checkFiles([{ name: 'tests/x.js', data: Buffer.from('') }]).length, 1);
  const html = (s) => checkFiles([{ name: 'options/o.html', data: Buffer.from(s) }]).length;
  assert.equal(html('<script src="o.js"></script><script src="../lib/a.js"></script>'), 0);
  assert.equal(html('<script>alert(1)</script>'), 1, 'inline script');
  assert.equal(html('<script src="https://cdn.example/a.js"></script>'), 1, 'remote script');
  assert.equal(html('<script src="//cdn.example/a.js"></script>'), 1, 'protocol-relative script');
  assert.equal(checkFiles([{ name: 'fixtures/a.png', data: Buffer.from('') }]).length, 1);
});

test('refuses an invalid manifest', () => {
  withExtensionCopy((ext, out) => {
    writeFileSync(join(ext, 'manifest.json'), '{ "manifest_version": 3,');
    assert.throws(() => buildPackage({ extDir: ext, outDir: out, tags: [] }), /not valid JSON/);
  });
  const names = listFiles(EXTENSION_DIR);
  const broken = (patch) => checkManifest({ ...structuredClone(manifest), ...patch }, names);
  assert.deepEqual(checkManifest(manifest, names), []);
  assert.match(broken({ host_permissions: ['http://*/*'] }).join(), /host_permissions/);
  assert.match(broken({ content_scripts: [] }).join(), /content_scripts/);
  assert.match(broken({ manifest_version: 2 }).join(), /manifest_version/);
  assert.match(broken({ version: '1.02' }).join(), /version/);
  assert.match(broken({ version: '1.2.3.4.5' }).join(), /version/);
  assert.match(broken({ description: 'x'.repeat(133) }).join(), /description/);
  assert.match(broken({ permissions: [...manifest.permissions, 'tabs'] }).join(), /permissions must be exactly/);
  assert.match(broken({ key: 'abc' }).join(), /key/);
  assert.match(broken({ update_url: 'https://example.com' }).join(), /update_url/);
  assert.match(broken({ icons: { ...manifest.icons, 128: 'icons/missing.png' } }).join(), /icons\/missing\.png/);
  assert.match(broken({ background: { service_worker: 'sw.js', type: 'module' } }).join(), /sw\.js/);
});

test('zip round-trips stored and deflated entries', () => {
  const entries = [
    { name: 'a.txt', data: Buffer.from('a'.repeat(1000)) }, // deflated
    { name: 'b/c.bin', data: Buffer.from([1, 2, 3]) }, // stored (deflate would grow it)
    { name: 'empty', data: Buffer.alloc(0) },
  ];
  assert.deepEqual(readZip(createZip(entries)), entries);
  assert.throws(() => createZip([{ name: '../x', data: Buffer.alloc(0) }]), /unsupported/);
});

test('compareVersions is numeric', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
});
