// Builds dist/image-hider-<version>.zip for the Chrome Web Store from extension/ only (SPEC 9.9, 12).
// Dev-only, no dependencies. Usage: npm run package
// Refuses to build when:
// - extension/ holds a test file, source map, unexpected file type, or a reference to tests/ or test hooks;
// - manifest.json is invalid for the store or breaks SPEC 6 (e.g. has host_permissions);
// - the version is not bumped: git tag v<version> exists, or the version is not above every v* tag.
// The zip is deterministic (sorted entries, fixed timestamps) and read back before the script reports success.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { crc32 } from './png.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXTENSION_DIR = join(repoRoot, 'extension');
export const DIST_DIR = join(repoRoot, 'dist');

export const ALLOWED_TYPES = ['.js', '.json', '.png', '.html'];
const SPEC_PERMISSIONS = ['activeTab', 'scripting', 'storage'];
const SPEC_OPTIONAL_HOSTS = ['http://*/*', 'https://*/*'];
const VERSION_RE = /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/; // CWS: 1-4 dot-separated integers 0-65535

/** Paths of every file under dir, relative, with forward slashes, sorted. */
export function listFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).replaceAll('\\', '/'))
    .sort();
}

/**
 * @param {{ name: string, data: Buffer }[]} files
 * @returns {string[]} problems, empty when the files may ship
 */
export function checkFiles(files) {
  const errors = [];
  for (const { name, data } of files) {
    if (/\.(test|spec)\.[cm]?js$/.test(name) || /(^|\/)(tests?|__tests__|fixtures)\//.test(name)) {
      errors.push(`${name}: test file`);
    } else if (name.endsWith('.map')) {
      errors.push(`${name}: source map`);
    } else if (!ALLOWED_TYPES.includes(extname(name))) {
      errors.push(`${name}: unexpected file type (allowed: ${ALLOWED_TYPES.join(', ')})`);
    } else if (/\.(js|html)$/.test(name) && /tests\/|playwright|sourceMappingURL|__TEST|testMode/i.test(data.toString('utf8'))) {
      errors.push(`${name}: references tests, Playwright, a source map or a test hook`);
    } else if (name.endsWith('.html') && /<script\b(?![^>]*\bsrc=["'](?!https?:|\/\/)[^"']+["'])/i.test(data.toString('utf8'))) {
      errors.push(`${name}: inline or remote <script> (CWS: no remote code; extension CSP blocks inline)`);
    }
  }
  return errors;
}

/**
 * Store requirements plus SPEC 6. `names` are the files that will be in the zip.
 * @returns {string[]} problems
 */
export function checkManifest(manifest, names) {
  const errors = [];
  const has = (rel) => names.includes(normalize(rel).replaceAll('\\', '/'));
  const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...b].sort());

  if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3');
  if (typeof manifest.name !== 'string' || !manifest.name || manifest.name.length > 75) {
    errors.push('name must be 1-75 characters');
  }
  if (typeof manifest.description !== 'string' || !manifest.description || manifest.description.length > 132) {
    errors.push('description (the store summary) must be 1-132 characters');
  }
  if (typeof manifest.version !== 'string' || !VERSION_RE.test(manifest.version)) {
    errors.push(`version "${manifest.version}" must be 1-4 dot-separated integers 0-65535 without leading zeros`);
  }
  if ('host_permissions' in manifest) errors.push('host_permissions must not be set (SPEC 6: optional per hostname)');
  if ('content_scripts' in manifest) errors.push('content_scripts must not be set (SPEC 6: registered dynamically)');
  if ('key' in manifest) errors.push('key must not be set (the store assigns it)');
  if ('update_url' in manifest) errors.push('update_url must not be set (the store adds it)');
  if (!same(manifest.permissions, SPEC_PERMISSIONS)) {
    errors.push(`permissions must be exactly ${SPEC_PERMISSIONS.join(', ')} (SPEC 6)`);
  }
  if (!same(manifest.optional_host_permissions, SPEC_OPTIONAL_HOSTS)) {
    errors.push(`optional_host_permissions must be exactly ${SPEC_OPTIONAL_HOSTS.join(', ')} (SPEC 6)`);
  }
  if ('optional_permissions' in manifest) errors.push('optional_permissions must not be set (SPEC 6)');

  const sw = manifest.background?.service_worker;
  if (!sw) errors.push('background.service_worker is missing');
  else if (!has(sw)) errors.push(`background.service_worker ${sw} is not in the package`);
  const options = manifest.options_ui?.page;
  if (options && !has(options)) errors.push(`options_ui.page ${options} is not in the package`);
  if (!manifest.icons?.['128']) errors.push('icons.128 is missing (store icon)');
  const icons = { ...manifest.icons, ...manifest.action?.default_icon };
  for (const rel of new Set(Object.values(icons))) if (!has(rel)) errors.push(`icon ${rel} is not in the package`);
  return errors;
}

/** Numeric comparison of dotted versions; missing parts count as 0. */
export function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * @param {string} version manifest version
 * @param {string[]} tags git tag names
 * @returns {string[]} problems
 */
export function checkVersion(version, tags) {
  const released = tags.filter((t) => /^v\d+(\.\d+){0,3}$/.test(t)).map((t) => t.slice(1));
  const same = released.find((v) => compareVersions(v, version) === 0);
  if (same !== undefined) {
    return [`git tag v${same} already exists: bump "version" in extension/manifest.json`];
  }
  const newer = released.filter((v) => compareVersions(v, version) > 0).sort(compareVersions);
  if (newer.length) return [`version ${version} is lower than released v${newer.at(-1)}: bump "version" in extension/manifest.json`];
  return [];
}

export function gitTags(cwd = repoRoot) {
  try {
    return execFileSync('git', ['tag', '--list'], { cwd, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  } catch (err) {
    throw new Error(`cannot read git tags (run from a git clone): ${err.message}`, { cause: err });
  }
}

// ZIP (PKWARE APPNOTE 6.3), the subset the store and every unzip tool read: deflate or store, no
// extra fields, ASCII names, no directory entries. Timestamps fixed at 1980-01-01 00:00 so equal input
// gives byte-equal zips.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** @param {{ name: string, data: Buffer }[]} entries */
export function createZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    if (!/^[\x20-\x7e]+$/.test(name) || name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error(`unsupported zip entry name: ${name}`);
    }
    const nameBuf = Buffer.from(name, 'ascii');
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by: MS-DOS, 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    // extra, comment, disk start, internal attrs, external attrs: all 0
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Reads a zip written by createZip (or any zip without zip64/encryption). CRCs are verified. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip: end of central directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory entry');
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`${name}: bad local header`);
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const body = buf.subarray(start, start + size);
    let data;
    if (method === 0) data = Buffer.from(body);
    else if (method === 8) data = inflateRawSync(body);
    else throw new Error(`${name}: unsupported compression method ${method}`);
    if (crc32(data) !== crc) throw new Error(`${name}: CRC mismatch`);
    out.push({ name, data });
  }
  return out;
}

/**
 * Checks extension/ and writes the zip. Throws with every problem listed when the package must not be built.
 * @param {{ extDir?: string, outDir?: string, tags?: string[] }} [options] tags default to the repo's git tags
 * @returns {{ zipPath: string, version: string, names: string[], bytes: number }}
 */
export function buildPackage({ extDir = EXTENSION_DIR, outDir = DIST_DIR, tags } = {}) {
  const files = listFiles(extDir).map((name) => ({ name, data: readFileSync(join(extDir, name)) }));
  const names = files.map((f) => f.name);
  const errors = checkFiles(files);

  let manifest = null;
  const manifestFile = files.find((f) => f.name === 'manifest.json');
  if (!manifestFile) errors.push('manifest.json is missing');
  else {
    try {
      manifest = JSON.parse(manifestFile.data.toString('utf8'));
    } catch (err) {
      errors.push(`manifest.json is not valid JSON: ${err.message}`);
    }
  }
  if (manifest) {
    errors.push(...checkManifest(manifest, names));
    if (typeof manifest.version === 'string') errors.push(...checkVersion(manifest.version, tags ?? gitTags()));
  }
  if (errors.length) throw new Error(`package refused:\n- ${errors.join('\n- ')}`);

  const zip = createZip(files);
  const back = readZip(zip);
  const same = back.length === files.length && back.every((e, i) => e.name === files[i].name && e.data.equals(files[i].data));
  if (!same) throw new Error('zip read-back does not match extension/');

  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, `image-hider-${manifest.version}.zip`);
  writeFileSync(zipPath, zip);
  return { zipPath, version: manifest.version, names, bytes: zip.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  try {
    const { zipPath, version, names, bytes } = buildPackage();
    console.log(`Image Hider ${version}: ${names.length} files, ${bytes} bytes`);
    for (const n of names) console.log(`  ${n}`);
    console.log(`Wrote ${relative(process.cwd(), zipPath) || zipPath}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
