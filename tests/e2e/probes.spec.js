// PLAN Phase 1 probes. They record Chromium behaviour, they do not assert product behaviour.
// Skipped unless PROBES=1. Run (PowerShell):  $env:PROBES='1'; npx playwright test probes; Remove-Item Env:PROBES
// Each probe prints one line starting with "[probe]" with JSON results; results go into PLAN B.4.
//
// Probe 1 (B2): is `*://host/*` rejected against the optional `http://*/*` + `https://*/*` patterns?
// Probe 2 (PLAN D): does CDP Extensions.triggerAction fire action.onClicked with a user gesture and activeTab?
// Both use an extension copy WITHOUT the test host_permissions, so permissions behave like production.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { fixtureUrl, launchWithExtension } from './helpers.js';

const test = base;
test.skip(!process.env.PROBES, 'probes run only with PROBES=1');

function report(name, data) {
  console.log(`[probe] ${name} ${JSON.stringify(data)}`);
  test.info().annotations.push({ type: 'probe', description: `${name} ${JSON.stringify(data)}` });
}

async function launchProduction(extraArgs = []) {
  return launchWithExtension({ patchManifest: (m) => delete m.host_permissions, extraArgs });
}

/** Minimal browser-level CDP client over the --remote-debugging-port WebSocket. */
async function connectBrowserCdp(userDataDir) {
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
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    close: () => ws.close(),
  };
}

const settle = (promise, ms = 3000) =>
  Promise.race([
    promise.then(
      (value) => ({ value }),
      (err) => ({ error: err.message }),
    ),
    new Promise((r) => setTimeout(() => r({ pending: `no result after ${ms} ms` }), ms)),
  ]);

test('probe 1: B2 pattern containment without a gesture', async () => {
  const ext = await launchProduction();
  try {
    const result = await ext.serviceWorker.evaluate(async () => {
      const settleIn = (p, ms = 3000) =>
        Promise.race([
          p.then((value) => ({ value }), (err) => ({ error: err.message })),
          new Promise((r) => setTimeout(() => r({ pending: `no result after ${ms} ms` }), ms)),
        ]);
      const out = {};
      const cases = { star: ['*://a.test/*'], split: ['http://a.test/*', 'https://a.test/*'] };
      for (const [name, origins] of Object.entries(cases)) {
        out[`${name}.contains`] = await settleIn(chrome.permissions.contains({ origins }));
        out[`${name}.request`] = await settleIn(chrome.permissions.request({ origins }));
      }
      out.getAll = await chrome.permissions.getAll();
      return out;
    });
    report('b2-no-gesture', result);
    expect(result).toHaveProperty(['star.request']); // key contains a dot: pass it as a one-element path
  } finally {
    await ext.cleanup();
  }
});

test('probe 2: CDP action click (gesture, activeTab, B2 with gesture)', async () => {
  const ext = await launchProduction(['--enable-unsafe-extension-debugging', '--remote-debugging-port=0']);
  const cdp = await connectBrowserCdp(ext.userDataDir).catch((err) => ({ error: err.message }));
  try {
    if (cdp.error) {
      report('cdp-connect', cdp);
      return;
    }
    const page = ext.context.pages()[0] ?? (await ext.context.newPage());
    await page.goto(fixtureUrl('a.test', 'basic.html'));
    // triggerAction needs a *tab* target. getTargets excludes type "tab" unless the filter asks for it.
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }, { type: 'page' }] });
    const target = targetInfos.find((t) => t.type === 'tab' && t.url.includes('a.test'));
    report('targets', { found: !!target, targets: targetInfos.map((t) => `${t.type} ${t.url}`) });

    // Listener added at runtime is fine for a probe: the worker is kept alive by the test.
    await ext.serviceWorker.evaluate(() => {
      globalThis.__probe = [];
      chrome.action.onClicked.addListener((tab) => {
        const mode = globalThis.__probeMode;
        const rec = { mode, fired: true, tabId: tab.id, tabUrl: tab.url ?? null };
        globalThis.__probe.push(rec);
        const settleIn = (p, ms = 3000) =>
          Promise.race([
            p.then((value) => ({ value }), (err) => ({ error: err.message })),
            new Promise((r) => setTimeout(() => r({ pending: `no result after ${ms} ms (prompt shown?)` }), ms)),
          ]);
        // permissions.request is the first call in the handler, inside the gesture.
        const origins = mode === 'star' ? ['*://a.test/*'] : ['http://a.test/*', 'https://a.test/*'];
        rec.requestPromise = settleIn(chrome.permissions.request({ origins })).then((r) => (rec.request = r));
        rec.activeTabPromise = settleIn(
          chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => location.href }).then((res) => res[0]?.result),
        ).then((r) => (rec.activeTab = r));
      });
    });

    // Click 1 ('star') tries a page-level session first, then the browser-level one.
    // Click 2 ('split') uses whichever session worked. Each click gets 3.5 s to settle.
    const params = { id: ext.extensionId, targetId: target?.targetId };
    const setMode = (m) => ext.serviceWorker.evaluate((x) => (globalThis.__probeMode = x), m);
    const pageSession = await ext.context.newCDPSession(page);
    const sessions = { page: (m, p) => pageSession.send(m, p), browser: (m, p) => cdp.send(m, p) };

    await setMode('star');
    let working = null;
    for (const name of ['page', 'browser']) {
      const r = await settle(sessions[name]('Extensions.triggerAction', params));
      report(`trigger-${name}-session-star`, r);
      if (!r.error && !r.pending) {
        working = name;
        break;
      }
    }
    await page.waitForTimeout(3500);
    if (working) {
      await setMode('split');
      report(`trigger-${working}-session-split`, await settle(sessions[working]('Extensions.triggerAction', params)));
      await page.waitForTimeout(3500);
    }

    const records = await ext.serviceWorker.evaluate(async () => {
      for (const r of globalThis.__probe) await Promise.all([r.requestPromise, r.activeTabPromise]);
      return globalThis.__probe.map(({ requestPromise: _a, activeTabPromise: _b, ...rest }) => rest);
    });
    report('onClicked-records', records);
    const granted = await ext.serviceWorker.evaluate(() => chrome.permissions.getAll());
    report('getAll-after', granted);
    expect(Array.isArray(records)).toBe(true);
  } finally {
    if (!cdp.error) cdp.close();
    await ext.cleanup();
  }
});
