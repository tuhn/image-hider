// SPEC 3.4 and acceptance criteria 4 and 5.
import { test, expect, fixtureUrl } from './helpers.js';

const HIDDEN_A = { text: 'ON', title: 'Images hidden on a.test. Click to show' };
const SHOWN = { text: '', title: 'Click to hide images' };
const url = (n) => fixtureUrl('a.test', `basic.html?t=${n}`);

async function gotoShown(page, hider, target) {
  await page.goto(target);
  await expect.poll(() => hider.attr(page)).toBeNull();
}

test('criterion 4: two tabs on the same hostname are independent', async ({ context, page, hider }) => {
  const page2 = await context.newPage();
  await gotoShown(page, hider, url(1));
  await gotoShown(page2, hider, url(2));
  const [tab1, tab2] = [await hider.tabId(page), await hider.tabId(page2)];

  await hider.click(page);
  await expect.poll(() => hider.badge(tab1)).toEqual(HIDDEN_A);
  expect(await hider.badge(tab2)).toEqual(SHOWN);
  expect(await hider.attr(page2)).toBeNull();

  await page2.reload();
  await expect.poll(() => hider.attr(page2)).toBeNull();
  await page.reload();
  await expect.poll(() => hider.badge(tab1)).toEqual(HIDDEN_A);
  expect(await hider.attr(page)).toBe('on');

  await hider.click(page2);
  await expect.poll(() => hider.badge(tab2)).toEqual(HIDDEN_A);
  await hider.click(page);
  await expect.poll(() => hider.badge(tab1)).toEqual(SHOWN);
  expect(await hider.attr(page)).toBeNull();
  expect(await hider.attr(page2)).toBe('on');
  expect(await hider.store()).toEqual({ [`${tab1}|a.test`]: false, [`${tab2}|a.test`]: true });
});

test('criterion 5: closing a tab removes its keys', async ({ context, page, hider }) => {
  const keep = await context.newPage();
  await gotoShown(keep, hider, url(2));
  await gotoShown(page, hider, url(1));
  const [tab1, tab2] = [await hider.tabId(page), await hider.tabId(keep)];

  await hider.click(page);
  await expect.poll(() => hider.badge(tab1)).toEqual(HIDDEN_A);
  await hider.click(keep);
  await expect.poll(() => hider.badge(tab2)).toEqual(HIDDEN_A);

  await page.close();
  await expect.poll(() => hider.store()).toEqual({ [`${tab2}|a.test`]: true });
});

test('tab replacement (discard) carries the state to the new tab id', async ({ context, page, hider }) => {
  await gotoShown(page, hider, url(1));
  const tabId = await hider.tabId(page);
  await hider.click(page);
  await expect.poll(() => hider.badge(tabId)).toEqual(HIDDEN_A);

  const other = await context.newPage(); // the active tab cannot be discarded
  await other.bringToFront();
  const newId = await hider.sw.evaluate(async (id) => (await chrome.tabs.discard(id))?.id ?? null, tabId);
  expect(newId).not.toBeNull();
  // Chromium may keep the id on discard; then there is nothing to move.
  await expect.poll(() => hider.store()).toEqual({ [`${newId}|a.test`]: true });
});
