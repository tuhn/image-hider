import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, fixtureUrl, EXTENSION_SRC } from './helpers.js';

const manifest = JSON.parse(readFileSync(join(EXTENSION_SRC, 'manifest.json'), 'utf8'));

test('service worker is running', async ({ serviceWorker, extensionId }) => {
  expect(extensionId).toMatch(/^[a-p]{32}$/);
  expect(serviceWorker.url()).toBe(`chrome-extension://${extensionId}/background.js`);

  const info = await serviceWorker.evaluate(() => ({
    version: chrome.runtime.getManifest().version,
    isServiceWorker: self.constructor.name === 'ServiceWorkerGlobalScope',
    state: self.serviceWorker?.state,
  }));
  expect(info).toEqual({ version: manifest.version, isServiceWorker: true, state: 'activated' });
});

test('harness serves fixtures on *.test with third-party iframes stubbed', async ({ page }) => {
  const response = await page.goto(fixtureUrl('a.test', 'basic.html'));
  expect(response?.status()).toBe(200);
  await expect(page.locator('#img-plain')).toHaveJSProperty('naturalWidth', 160);

  const frameUrls = page.frames().map((f) => new URL(f.url()).hostname);
  expect(frameUrls).toEqual(expect.arrayContaining(['a.test', 'www.youtube.com', 'www.google.com']));
  const youtube = page.frames().find((f) => f.url().includes('youtube.com/embed/'));
  expect(await youtube.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(204, 0, 0)');
});
