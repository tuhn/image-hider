// SPEC 3.5 and acceptance criterion 12: a site hidden last time is hidden again when it is opened.
import { test, expect, fixtureUrl, badges, gotoShown, turnOff, turnOn } from './helpers.js';

const url = (host, n) => fixtureUrl(host, `basic.html?r=${n}`);
const remembered = (hider) => hider.sw.evaluate(() => chrome.storage.local.get(null));

/** Opens a page that must load hidden through the registered script and `hello`. */
async function gotoHidden(page, hider, target) {
  await page.goto(target);
  const tabId = await hider.tabId(page);
  // The badge is set by `hello` before it answers, so a hidden badge means the page was told to stay hidden.
  await expect.poll(() => hider.badge(tabId), { message: `hidden on load of ${target}` }).toEqual(
    badges.hidden(new URL(target).hostname),
  );
  await page.waitForTimeout(100);
  expect(await hider.attr(page)).toBe('on');
  return tabId;
}

test('criterion 12: new tabs and a browser restart follow the last choice per site; open tabs keep their own', async ({
  context,
  page,
  hider,
}) => {
  await gotoShown(page, hider, url('a.test', 1));
  const open = await context.newPage();
  await gotoShown(open, hider, url('a.test', 2)); // already open before ON
  const openTab = await hider.tabId(open);

  await turnOn(page, hider);
  expect(await remembered(hider)).toEqual({ 'hidden-site|a.test': true });

  // A new tab on the same site is hidden from its first document; another site is not.
  const fresh = await context.newPage();
  await gotoHidden(fresh, hider, url('a.test', 3));
  await gotoShown(fresh, hider, url('b.test', 3));
  expect(await hider.badge(await hider.tabId(fresh))).toEqual(badges.shown);

  // The tab that was already open keeps its own state, also across a reload (criterion 4).
  await open.reload();
  await expect.poll(() => hider.attr(open)).toBeNull();
  expect(await hider.badge(openTab)).toEqual(badges.shown);

  // Browser restart (storage.session cleared): every tab on the site loads hidden again.
  await hider.sw.evaluate(() => chrome.storage.session.clear());
  await gotoHidden(page, hider, page.url());
  await gotoHidden(open, hider, open.url());

  // OFF forgets the site: a new tab loads shown, the other open tab keeps its own state.
  await turnOff(page, hider);
  expect(await remembered(hider)).toEqual({});
  const later = await context.newPage();
  await gotoShown(later, hider, url('a.test', 4));
  expect(await hider.badge(await hider.tabId(later))).toEqual(badges.shown);
  expect(await hider.attr(open)).toBe('on');
  expect(await hider.badge(openTab)).toEqual(badges.hidden('a.test'));
});
