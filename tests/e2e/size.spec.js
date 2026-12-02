// SPEC 4.1 and acceptance criterion 11: only media larger than the size threshold is hidden.
import { test, expect, fixtureUrl, gotoShown, turnOff, turnOn } from './helpers.js';
import { VIEWPORT, allRects, diffCount, extensionMarks, imagesSettled, isGray, rectOf, shot } from './pixels.js';

const SIZE = fixtureUrl('a.test', 'size.html');
const VIDEO = fixtureUrl('a.test', 'video.html');
const KEY = 'minSize';

/** size.html at a 100 x 100 threshold: [selector, pseudo, hidden]. */
const TARGETS = [
  ['#img-big', undefined, true],
  ['#img-small', undefined, false],
  ['#img-banner', undefined, false],
  ['#grow', undefined, false],
  ['#bg-big', undefined, true],
  ['#bg-small', undefined, false],
  ['#host', '::before', false],
  ['#host', '::after', true],
  ['#video-big', undefined, true],
  ['#video-small', undefined, false],
  ['#frame-big', undefined, true],
  ['#frame-small', undefined, false],
];

const setThreshold = (hider, value) => hider.sw.evaluate(([k, v]) => chrome.storage.local.set({ [k]: v }), [KEY, value]);

async function rects(page) {
  return Promise.all(TARGETS.map(async ([sel, ps, hidden]) => ({ name: `${sel}${ps ?? ''}`, rect: await rectOf(page, sel, ps), hidden })));
}

/** Names whose pixels are not yet as wanted: gray when `hide(t)`, else identical to `before`. */
async function wrong(page, before, list, hide) {
  const img = await shot(page);
  return list.filter((t) => (hide(t) ? !isGray(img, t.rect) : diffCount(before, img, t.rect) !== 0)).map((t) => t.name);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

test('criterion 11: only targets larger than W x H turn gray; reload, resize and live threshold changes follow', async ({
  page,
  hider,
  context,
  extensionId,
}) => {
  await setThreshold(hider, { width: 100, height: 100 });
  await gotoShown(page, hider, SIZE);
  await imagesSettled(page);
  const list = await rects(page);
  const geometry = await allRects(page);
  const before = await shot(page);
  for (const t of list) expect(isGray(before, t.rect), `${t.name} before ON`).toBe(false);

  await turnOn(page, hider);
  await expect.poll(() => wrong(page, before, list, (t) => t.hidden), { message: 'large gray, small unchanged' }).toEqual([]);
  expect(await allRects(page)).toEqual(geometry);

  // Registered document_start path: same result after a reload.
  await page.reload();
  await imagesSettled(page);
  await expect.poll(() => wrong(page, before, list, (t) => t.hidden), { message: 'after reload' }).toEqual([]);

  // A target that grows past the threshold is hidden; one that shrinks under it is shown again.
  await page.evaluate(() => {
    document.getElementById('grow').style.cssText = 'width: 200px; height: 150px';
  });
  const grown = await rectOf(page, '#grow');
  await expect.poll(async () => isGray(await shot(page), grown), { message: '#grow hidden once large' }).toBe(true);
  await page.evaluate(() => {
    document.getElementById('grow').style.cssText = '';
  });
  await expect
    .poll(() => wrong(page, before, list, (t) => t.hidden), { message: '#grow shown again once small' })
    .toEqual([]);

  // Options page: shows the stored threshold; 0 x 0 hides everything, live on the open tab.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options/options.html`);
  await expect(options.locator('#width')).toHaveValue('100');
  await expect(options.locator('#height')).toHaveValue('100');
  await options.locator('#width').fill('0');
  await options.locator('#height').fill('0');
  await expect(options.locator('#status')).toHaveText('Saved');
  expect(await hider.sw.evaluate((k) => chrome.storage.local.get(k), KEY)).toEqual({ [KEY]: { width: 0, height: 0 } });
  // Invalid input is not saved.
  await options.locator('#width').fill('-3');
  await options.waitForTimeout(200);
  expect(await hider.sw.evaluate((k) => chrome.storage.local.get(k), KEY)).toEqual({ [KEY]: { width: 0, height: 0 } });
  await options.close();

  await page.bringToFront();
  await expect.poll(() => wrong(page, before, list, () => true), { message: 'all hidden at 0 x 0' }).toEqual([]);

  await setThreshold(hider, { width: 100, height: 100 });
  await expect.poll(() => wrong(page, before, list, (t) => t.hidden), { message: 'back to 100 x 100' }).toEqual([]);

  await turnOff(page, hider);
  await expect.poll(async () => diffCount(before, await shot(page)), { message: 'OFF restores the page' }).toBe(0);
  expect(await extensionMarks(page)).toEqual([]);
});

test('videos at or under the threshold keep playing; a lower threshold pauses them, a higher one resumes', async ({
  page,
  hider,
}) => {
  const state = () =>
    page.evaluate(() => {
      const v = document.getElementById('v-playing');
      return { paused: v.paused, marked: v.hasAttribute('data-ih-paused'), small: v.hasAttribute('data-ih-small') };
    });
  await setThreshold(hider, { width: 100, height: 100 }); // the fixture's videos are 160 x 90
  await gotoShown(page, hider, VIDEO);
  await expect.poll(async () => (await state()).paused, { message: 'v-playing playing' }).toBe(false);

  await turnOn(page, hider);
  await expect.poll(state, { message: 'small video keeps playing' }).toEqual({ paused: false, marked: false, small: true });
  await page.waitForTimeout(300);
  expect(await state()).toEqual({ paused: false, marked: false, small: true });

  await setThreshold(hider, { width: 0, height: 0 });
  await expect.poll(state, { message: 'paused once over the threshold' }).toEqual({ paused: true, marked: true, small: false });

  await setThreshold(hider, { width: 100, height: 100 });
  await expect.poll(state, { message: 'resumed once under it again' }).toEqual({ paused: false, marked: false, small: true });

  await turnOff(page, hider);
  expect(await extensionMarks(page)).toEqual([]);
});
