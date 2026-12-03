// SPEC 4.2 and acceptance criterion 13: the gray shade is configurable on the options page.
import { test, expect, fixtureUrl, gotoShown, turnOff, turnOn } from './helpers.js';
import { VIEWPORT, extensionMarks, imagesSettled, isGray, rectOf, shot } from './pixels.js';

const BASIC = fixtureUrl('a.test', 'basic.html');
const KEY = 'grayColor';

const setGray = (hider, value) => hider.sw.evaluate(([k, v]) => chrome.storage.local.set({ [k]: v }), [KEY, value]);
const storedGray = (hider) => hider.sw.evaluate((k) => chrome.storage.local.get(k), KEY);

/** Rects of every target basic.html marks as hidden (`data-expect="hidden*"`). */
async function hiddenTargets(page) {
  const list = await page.evaluate(() =>
    [...document.querySelectorAll('[data-expect^="hidden"]')].map((el) => ({ id: el.id, expect: el.dataset.expect })),
  );
  const out = [];
  for (const t of list) {
    const pseudo = { 'hidden-before': '::before', 'hidden-after': '::after' }[t.expect];
    out.push({ name: `${t.id}${pseudo ?? ''}`, rect: await rectOf(page, `#${t.id}`, pseudo) });
  }
  return out;
}

/** Targets not yet painted the gray `level`. */
async function notGray(page, targets, level) {
  const img = await shot(page);
  return targets.filter((t) => !isGray(img, t.rect, undefined, level)).map((t) => t.name);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

test('criterion 13: stored shade on ON and reload; options page edits apply live; non-grays are not saved', async ({
  page,
  hider,
  context,
  extensionId,
}) => {
  await setGray(hider, '#404040');
  await gotoShown(page, hider, BASIC);
  await imagesSettled(page);
  const targets = await hiddenTargets(page);
  expect(targets.length).toBeGreaterThanOrEqual(16);

  await turnOn(page, hider);
  await expect.poll(() => notGray(page, targets, 0x40), { message: 'targets #404040 after ON' }).toEqual([]);

  await page.reload();
  await imagesSettled(page);
  await expect.poll(() => notGray(page, targets, 0x40), { message: 'targets #404040 after reload' }).toEqual([]);

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options/options.html`);
  await expect(options.locator('#gray-hex')).toHaveValue('#404040');
  await expect(options.locator('#gray-level')).toHaveValue('64');

  await options.locator('#gray-hex').fill('#CCC');
  await expect(options.locator('#status')).toHaveText('Saved');
  expect(await storedGray(hider)).toEqual({ [KEY]: '#cccccc' });
  await expect(options.locator('#gray-level')).toHaveValue('204');

  // Not a gray, or incomplete: not saved.
  for (const bad of ['#ff0000', '#80808']) {
    await options.locator('#gray-hex').fill(bad);
    await options.waitForTimeout(200);
    expect(await storedGray(hider), bad).toEqual({ [KEY]: '#cccccc' });
  }

  // The slider saves the matching code.
  await options.locator('#gray-level').evaluate((el) => {
    el.value = '32';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(options.locator('#gray-hex')).toHaveValue('#202020');
  expect(await storedGray(hider)).toEqual({ [KEY]: '#202020' });
  await options.close();

  await page.bringToFront();
  await expect.poll(() => notGray(page, targets, 0x20), { message: 'live change to #202020' }).toEqual([]);

  await turnOff(page, hider);
  expect(await extensionMarks(page)).toEqual([]);
});

test('version skew: a file list without lib/gray.js (stale registration or old service worker) still hides, default gray', async ({
  page,
  hider,
}) => {
  await setGray(hider, '#404040'); // ignored: without lib/gray.js the content script cannot read it
  await gotoShown(page, hider, BASIC);
  await imagesSettled(page);
  const targets = await hiddenTargets(page);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  const tabId = await hider.tabId(page);
  await hider.sw.evaluate(async (id) => {
    const target = { tabId: id };
    await chrome.scripting.executeScript({
      target,
      func: () => {
        // As if this world never ran lib/gray.js (the registered run on load did).
        delete globalThis.__imageHider.gray;
        globalThis.__imageHiderBoot = { hidden: true };
      },
    });
    // The content file list of the previous release (0.1.0 before SPEC 4.2).
    const files = ['lib/media-hosts.js', 'lib/css-image.js', 'lib/size-threshold.js', 'content/hider-css.js', 'content/hider.js'];
    await chrome.scripting.executeScript({ target, files });
  }, tabId);

  await expect.poll(() => hider.attr(page)).toBe('on');
  await expect.poll(() => notGray(page, targets, 0x80), { message: 'hidden with the default gray' }).toEqual([]);
  expect(errors).toEqual([]);
});
