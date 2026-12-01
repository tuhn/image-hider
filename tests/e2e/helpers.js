// E2E harness: launches Playwright's bundled Chromium with a temp copy of extension/ loaded unpacked.
// The copy's manifest gains host_permissions for *.test so tests need no permission prompt
// (CLAUDE.md: nothing test-only in extension/). *.test resolves to the local fixture server.
import { test as base, chromium } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export { expect } from '@playwright/test';
export { FIXTURE_PORT, fixtureUrl } from './constants.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EXTENSION_SRC = join(repoRoot, 'extension');
export const TEST_HOST_PERMISSIONS = ['http://*.test/*'];

/** Third-party iframes in fixtures. Served from stubs, never from the network. */
const STUBS = [
  { match: (u) => /(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname) && u.pathname.startsWith('/embed/'), color: '#c00' },
  { match: (u) => u.hostname === 'www.google.com' && u.pathname.startsWith('/maps/embed'), color: '#3a7' },
];

function stubHtml(color) {
  return `<!doctype html><html><body style="margin:0;background:${color};width:100vw;height:100vh"></body></html>`;
}

/**
 * Copies extension/ to a temp dir and patches its manifest.
 * @param {(manifest: object) => void} [patch] extra manifest changes for a single test
 */
export async function prepareExtension(patch) {
  const dir = await mkdtemp(join(tmpdir(), 'image-hider-ext-'));
  await cp(EXTENSION_SRC, dir, { recursive: true });
  const manifestPath = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = [...TEST_HOST_PERMISSIONS];
  patch?.(manifest);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

/** Blocks every request except the fixture hosts; answers known third-party iframes with stubs. */
export async function isolateNetwork(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname.endsWith('.test') || url.hostname === '127.0.0.1') return route.continue();
    const stub = STUBS.find((s) => s.match(url));
    if (stub) return route.fulfill({ status: 200, contentType: 'text/html', body: stubHtml(stub.color) });
    return route.abort('blockedbyclient');
  });
}

export async function launchWithExtension({ headless = true, patchManifest, extraArgs = [] } = {}) {
  const extensionDir = await prepareExtension(patchManifest);
  const userDataDir = await mkdtemp(join(tmpdir(), 'image-hider-profile-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--host-resolver-rules=MAP *.test 127.0.0.1',
      ...extraArgs,
    ],
  });
  await isolateNetwork(context);
  let [serviceWorker] = context.serviceWorkers();
  serviceWorker ??= await context.waitForEvent('serviceworker');
  const extensionId = new URL(serviceWorker.url()).host;
  const cleanup = async () => {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true, maxRetries: 5 });
    await rm(extensionDir, { recursive: true, force: true, maxRetries: 5 });
  };
  return { context, serviceWorker, extensionId, extensionDir, userDataDir, cleanup };
}

/** Test with a fresh browser + extension per test. */
export const test = base.extend({
  extension: async ({ headless }, use) => {
    const ext = await launchWithExtension({ headless });
    await use(ext);
    await ext.cleanup();
  },
  context: async ({ extension }, use) => use(extension.context),
  page: async ({ context }, use) => use(context.pages()[0] ?? (await context.newPage())),
  serviceWorker: async ({ extension }, use) => use(extension.serviceWorker),
  extensionId: async ({ extension }, use) => use(extension.extensionId),
});
