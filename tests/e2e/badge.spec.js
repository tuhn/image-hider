// SPEC 3.1 step 1, SPEC 7 and acceptance criterion 8.
import { test, expect } from './helpers.js';

const UNAVAILABLE = { text: '-', title: 'Image Hider is not available on this page' };
const SHOWN = { text: '', title: 'Click to hide images' };

test('criterion 8: click on a non-scriptable page does not throw and shows "-" for about 2 s', async ({
  page,
  hider,
}) => {
  await hider.sw.evaluate(() => {
    globalThis.__errors = [];
    const push = (x) => globalThis.__errors.push(String(x));
    addEventListener('error', (e) => push(e.message));
    addEventListener('unhandledrejection', (e) => push(e.reason?.message ?? e.reason));
    const warn = console.warn.bind(console);
    console.warn = (...args) => {
      push(args.join(' '));
      warn(...args);
    };
  });

  for (const target of ['chrome://version/', 'about:blank']) {
    await page.goto(target);
    const tabId = await hider.onlyTabId();
    const clicked = Date.now();
    await hider.click(page);
    await expect.poll(() => hider.badge(tabId), { message: target }).toEqual(UNAVAILABLE);
    await expect.poll(() => hider.badge(tabId), { message: `${target} cleared`, timeout: 6000 }).toEqual(SHOWN);
    expect(Date.now() - clicked).toBeGreaterThanOrEqual(1900);
  }

  expect(await hider.sw.evaluate(() => globalThis.__errors)).toEqual([]);
  expect(await hider.store()).toEqual({});
});
