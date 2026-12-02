// E2E harness: launches Playwright's bundled Chromium with a temp copy of extension/ loaded unpacked.
// The copy's manifest gains host_permissions for http and https *.test, so permissions.request for a
// *.test hostname resolves true without a prompt (CLAUDE.md: nothing test-only in extension/).
// *.test resolves to the local fixture server. Clicks use CDP Extensions.triggerAction (PLAN B.4, D).
import { test as base, chromium, expect } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export { expect } from '@playwright/test';
export { FIXTURE_PORT, fixtureUrl } from './constants.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EXTENSION_SRC = join(repoRoot, 'extension');
// Both schemes: the extension requests http://<host>/* and https://<host>/* (SPEC 2), and an ungranted
// https half would open a prompt that tests cannot answer.
export const TEST_HOST_PERMISSIONS = ['http://*.test/*', 'https://*.test/*'];
export const CDP_ARGS = ['--enable-unsafe-extension-debugging', '--remote-debugging-port=0'];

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
  return { dir, manifest };
}

/** Blocks every request except the fixture hosts; answers known third-party iframes with stubs. */
export async function isolateNetwork(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') return route.continue(); // the extension's own pages (options)
    if (url.hostname.endsWith('.test') || url.hostname === '127.0.0.1') return route.continue();
    const stub = STUBS.find((s) => s.match(url));
    if (stub) return route.fulfill({ status: 200, contentType: 'text/html', body: stubHtml(stub.color) });
    return route.abort('blockedbyclient');
  });
}

/** Minimal browser-level CDP client over the --remote-debugging-port WebSocket. */
export async function connectBrowserCdp(userDataDir) {
  let text;
  for (let i = 0; i < 50 && !text; i++) {
    text = await readFile(join(userDataDir, 'DevToolsActivePort'), 'utf8').catch(() => null);
    if (!text) await new Promise((r) => setTimeout(r, 100));
  }
  if (!text) throw new Error('DevToolsActivePort not found');
  const [port, path] = text.trim().split(/\r?\n/);
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed'));
  });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${msg.error.code} ${msg.error.message}`));
    else p.resolve(msg.result);
  };
  return {
    send(method, params = {}, sessionId) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    close: () => ws.close(),
  };
}

async function waitForRegistration(serviceWorker) {
  await expect
    .poll(() => serviceWorker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length), {
      message: 'content script registration after install',
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
}

export async function launchWithExtension({ headless = true, patchManifest, extraArgs = [] } = {}) {
  const { dir: extensionDir, manifest } = await prepareExtension(patchManifest);
  const userDataDir = await mkdtemp(join(tmpdir(), 'image-hider-profile-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--host-resolver-rules=MAP *.test 127.0.0.1',
      ...CDP_ARGS,
      ...extraArgs,
    ],
  });
  await isolateNetwork(context);
  let [serviceWorker] = context.serviceWorkers();
  serviceWorker ??= await context.waitForEvent('serviceworker');
  const extensionId = new URL(serviceWorker.url()).host;
  // Granted hosts get the content script registered on install (reconcile); wait so the first
  // navigation of a test is not racing it.
  if (manifest.host_permissions?.length) await waitForRegistration(serviceWorker);
  const cleanup = async () => {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true, maxRetries: 5 });
    await rm(extensionDir, { recursive: true, force: true, maxRetries: 5 });
  };
  return { context, serviceWorker, extensionId, extensionDir, userDataDir, cleanup };
}

/** Clicks the toolbar action for `page` through CDP. Page URLs must be unique among open tabs. */
export async function clickAction(cdp, extensionId, page) {
  await page.bringToFront();
  const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const matches = targetInfos.filter((t) => t.type === 'tab' && t.url === page.url());
  if (matches.length !== 1) {
    throw new Error(`expected one tab target for ${page.url()}, got ${matches.length}: give pages unique URLs`);
  }
  await cdp.send('Extensions.triggerAction', { id: extensionId, targetId: matches[0].targetId });
}

/**
 * Bound helpers for one launched extension. `sw` follows service worker restarts.
 * @param {Awaited<ReturnType<typeof launchWithExtension>>} ext
 */
export function makeHider(ext, cdp) {
  const hider = {
    sw: ext.serviceWorker,
    click: (page) => clickAction(cdp, ext.extensionId, page),
    /** Tab id of a page on a granted host (tab.url is visible there). */
    async tabId(page) {
      const ids = await hider.sw.evaluate(
        async (url) => (await chrome.tabs.query({})).filter((t) => t.url === url).map((t) => t.id),
        page.url(),
      );
      if (ids.length !== 1) throw new Error(`expected one tab for ${page.url()}, got ${ids.length}`);
      return ids[0];
    },
    /** Tab id when exactly one tab is open (works on pages whose URL the extension cannot see). */
    async onlyTabId() {
      const ids = await hider.sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id));
      if (ids.length !== 1) throw new Error(`expected one tab, got ${ids.length}`);
      return ids[0];
    },
    store: () => hider.sw.evaluate(() => chrome.storage.session.get(null)),
    badge: (tabId) =>
      hider.sw.evaluate(async (id) => ({
        text: await chrome.action.getBadgeText({ tabId: id }),
        title: await chrome.action.getTitle({ tabId: id }),
      }), tabId),
    attr: (page) => page.evaluate(() => document.documentElement.getAttribute('data-image-hider')),
    /**
     * Stops the extension service worker through CDP; the next event starts a fresh one.
     * Verified by the target disappearing (as in the Phase 2 spike): Playwright's Worker `close`
     * event is not emitted for a worker closed this way.
     */
    async stopServiceWorker() {
      const targets = await workerTargets();
      if (!targets.length) throw new Error('extension service worker target not found');
      for (const t of targets) await cdp.send('Target.closeTarget', { targetId: t.targetId });
      await expect.poll(async () => (await workerTargets()).length, { message: 'service worker stopped' }).toBe(0);
    },
    /**
     * After a restart Playwright does not report the new worker, so `hider.sw` becomes a CDP-backed
     * stand-in with the same `evaluate(fn, arg)` shape. Each call attaches to whichever extension
     * worker target is live at that moment (starting one is up to the extension event being tested).
     */
    useCdpServiceWorker() {
      hider.sw = {
        async evaluate(fn, arg) {
          let targets = [];
          await expect.poll(async () => (targets = await workerTargets()).length, { message: 'service worker running' }).toBeGreaterThan(0);
          const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: targets[0].targetId, flatten: true });
          try {
            const expression = `(${fn})(${arg === undefined ? '' : JSON.stringify(arg)})`;
            const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
            if (res.exceptionDetails) throw new Error(`SW evaluate failed: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`);
            return res.result.value;
          } finally {
            await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
          }
        },
      };
    },
  };
  async function workerTargets() {
    return (await cdp.send('Target.getTargets')).targetInfos.filter(
      (t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${ext.extensionId}/`),
    );
  }
  return hider;
}

/** Test with a fresh browser + extension per test. */
export const test = base.extend({
  extension: async ({ headless }, use) => {
    const ext = await launchWithExtension({ headless });
    await use(ext);
    await ext.cleanup();
  },
  cdp: async ({ extension }, use) => {
    const cdp = await connectBrowserCdp(extension.userDataDir);
    await use(cdp);
    cdp.close();
  },
  hider: async ({ extension, cdp }, use) => use(makeHider(extension, cdp)),
  context: async ({ extension }, use) => use(extension.context),
  page: async ({ context }, use) => use(context.pages()[0] ?? (await context.newPage())),
  serviceWorker: async ({ extension }, use) => use(extension.serviceWorker),
  extensionId: async ({ extension }, use) => use(extension.extensionId),
});

export const badges = {
  hidden: (hostname) => ({ text: 'ON', title: `Images hidden on ${hostname}. Click to show` }),
  shown: { text: '', title: 'Click to hide images' },
};

/** On a granted host the registered script applies at document_start and restores after `hello` says shown. */
export async function gotoShown(page, hider, url) {
  await page.goto(url);
  await expect.poll(() => hider.attr(page), { message: `shown after hello on ${url}` }).toBeNull();
}

/** Clicks ON from a shown page and waits for the badge. */
export async function turnOn(page, hider) {
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(badges.hidden(new URL(page.url()).hostname));
  return tabId;
}

/** Clicks OFF from a hidden page and waits for the badge. */
export async function turnOff(page, hider) {
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(badges.shown);
}
