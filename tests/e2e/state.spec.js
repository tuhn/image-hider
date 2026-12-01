// SPEC 3.1, 3.2, 3.3 and acceptance criterion 3 (attribute level; pixels are re-asserted in Phase 4).
import { test, expect, fixtureUrl } from './helpers.js';

const A = fixtureUrl('a.test', 'basic.html');
const B = fixtureUrl('b.test', 'basic.html');
const HIDDEN_A = { text: 'ON', title: 'Images hidden on a.test. Click to show' };
const PAGE_ONLY = { text: 'ON', title: 'Hidden for this page only (no site access, will not survive reload)' };
const SHOWN = { text: '', title: 'Click to hide images' };

/** On a granted host the registered script applies at document_start and restores after `hello` says shown. */
async function gotoShown(page, hider, url) {
  await page.goto(url);
  await expect.poll(() => hider.attr(page), { message: `shown after hello on ${url}` }).toBeNull();
}

test('granted ON: state key, badge, attribute (also proves the gesture survives the storage callback, B3)', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);

  await hider.click(page);
  // A lost gesture makes permissions.request reject, which would land on the page-only title instead.
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);
  expect(await hider.attr(page)).toBe('on');
  expect(await hider.store()).toEqual({ [`${tabId}|a.test`]: true });
});

test('criterion 3: reload keeps hidden, other hostname shown, returning hides again', async ({ page, hider }) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);

  await page.reload();
  await expect.poll(() => hider.badge(tabId), { message: 'badge re-set on hello after reload' }).toEqual(HIDDEN_A);
  expect(await hider.attr(page)).toBe('on');

  await gotoShown(page, hider, B);
  await expect.poll(() => hider.badge(tabId)).toEqual(SHOWN);
  expect(await hider.store()).toEqual({ [`${tabId}|a.test`]: true });

  await page.goto(A);
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);
  expect(await hider.attr(page)).toBe('on');

  // History navigation back to a.test (may be a back/forward cache restore).
  await gotoShown(page, hider, B);
  await page.goBack();
  expect(new URL(page.url()).hostname).toBe('a.test');
  await expect.poll(() => hider.attr(page)).toBe('on');
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);
});

test('OFF removes state, restores the page, resets the title (SPEC 3.2)', async ({ page, hider }) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);

  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(SHOWN);
  expect(await hider.attr(page)).toBeNull();
  expect(await hider.store()).toEqual({});
  const origins = (await hider.sw.evaluate(() => chrome.permissions.getAll())).origins;
  expect(origins).toEqual(expect.arrayContaining(['http://*.test/*', 'https://*.test/*'])); // not revoked

  await page.reload();
  await expect.poll(() => hider.attr(page)).toBeNull();
});

test('denied: page-only marker, page-only title, OFF without a prompt, reload resets', async ({ page, hider }) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);
  await hider.sw.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(false);
  });

  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(PAGE_ONLY);
  expect(await hider.attr(page)).toBe('on');
  expect(await hider.store()).toEqual({ [`page-only|${tabId}`]: true });

  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(SHOWN);
  expect(await hider.attr(page)).toBeNull();
  expect(await hider.store()).toEqual({});

  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(PAGE_ONLY);
  await page.reload();
  await expect.poll(() => hider.attr(page)).toBeNull();
  await expect.poll(() => hider.store()).toEqual({});
  await expect.poll(() => hider.badge(tabId)).toEqual(SHOWN);
});

test('rejected request counts as denied', async ({ page, hider }) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);
  await hider.sw.evaluate(() => {
    chrome.permissions.request = () => Promise.reject(new Error('stub'));
  });
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(PAGE_ONLY);
  expect(await hider.store()).toEqual({ [`page-only|${tabId}`]: true });
});

test('click after the service worker was stopped still toggles from stored state', async ({ page, hider }) => {
  await gotoShown(page, hider, A);
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);

  hider.useCdpServiceWorker();
  await hider.stopServiceWorker();
  await hider.click(page); // cold start: OFF from storage.session
  await expect.poll(() => hider.attr(page)).toBeNull();
  await expect.poll(() => hider.badge(tabId)).toEqual(SHOWN);

  await hider.stopServiceWorker();
  await hider.click(page); // cold start: ON, gesture still live (else the page-only title)
  await expect.poll(() => hider.attr(page)).toBe('on');
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);
  expect(await hider.attr(page)).toBe('on');
});
