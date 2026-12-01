// SPEC 4 "Restore" and acceptance criterion 2: OFF leaves nothing behind.
import { CONTENT_FILES } from '../../extension/lib/registration.js';
import { test, expect, fixtureUrl, gotoShown, turnOff, turnOn } from './helpers.js';
import { VIEWPORT, diffCount, extensionMarks, imagesSettled, isGray, rectOf, shot, styleSnapshot } from './pixels.js';

const BASIC = fixtureUrl('a.test', 'basic.html');
const SHADOW = fixtureUrl('a.test', 'shadow.html');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

async function waitHidden(page, selectors) {
  await expect
    .poll(async () => {
      const img = await shot(page);
      const out = [];
      for (const [sel, ps] of selectors) out.push(isGray(img, await rectOf(page, sel, ps)));
      return out.every(Boolean);
    }, { message: 'hidden' })
    .toBe(true);
}

/** ON then OFF must leave the page exactly as it was. */
async function expectRoundTrip(page, hider, url, probes, between) {
  await gotoShown(page, hider, url);
  await imagesSettled(page);
  const styles = await styleSnapshot(page);
  const before = await shot(page);
  expect(await extensionMarks(page)).toEqual([]);

  await turnOn(page, hider);
  await waitHidden(page, probes);
  expect((await extensionMarks(page)).length).toBeGreaterThan(0);
  await between?.();

  await turnOff(page, hider);
  await expect.poll(() => extensionMarks(page), { message: 'no data-ih-* left' }).toEqual([]);
  await expect.poll(() => styleSnapshot(page), { message: 'no extension styles left' }).toEqual(styles);
  await expect.poll(async () => diffCount(before, await shot(page)), { message: 'pixels equal to pre-ON' }).toBe(0);
}

test('criterion 2: OFF removes every mark and style, screenshot equals the pre-ON screenshot', async ({
  page,
  hider,
}) => {
  await expectRoundTrip(page, hider, BASIC, [['#img-plain'], ['#bg-url'], ['#pseudo-after', '::after'], ['#iframe-youtube']]);
});

test('criterion 2 in open shadow roots', async ({ page, hider }) => {
  await expectRoundTrip(page, hider, SHADOW, [['#outer >>> #s-img'], ['#outer >>> #s-bg'], ['#outer >>> #s-before', '::before']]);
});

test('re-injection while hidden replaces the instance; OFF still restores everything', async ({ page, hider }) => {
  await expectRoundTrip(page, hider, BASIC, [['#img-plain'], ['#bg-url']], async () => {
    const tabId = await hider.tabId(page);
    // Same two steps as the click path: boot flag, then the content files (a second instance on the page).
    await hider.sw.evaluate(
      async ([id, files]) => {
        const target = { tabId: id };
        await chrome.scripting.executeScript({ target, func: () => (globalThis.__imageHiderBoot = { hidden: true }) });
        await chrome.scripting.executeScript({ target, files });
      },
      [tabId, CONTENT_FILES],
    );
    await waitHidden(page, [['#img-plain'], ['#bg-url']]);
  });
});
