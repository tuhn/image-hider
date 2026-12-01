// SPEC 4 "Dynamic content" and acceptance criterion 6.
import { test, expect, fixtureUrl, gotoShown, turnOff, turnOn } from './helpers.js';
import { VIEWPORT, extensionMarks, isGray, rectOf, shot } from './pixels.js';

const DYNAMIC = fixtureUrl('a.test', 'dynamic.html');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

async function grayOf(page, sel) {
  return isGray(await shot(page), await rectOf(page, sel));
}

/** Pixel value at the centre of an element. */
async function centre(page, sel) {
  const r = await rectOf(page, sel);
  const img = await shot(page);
  const i = (Math.floor(r.y + r.height / 2) * img.width + Math.floor(r.x + r.width / 2)) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

/** Page-side DOM change on one element: add/remove a class, or set inline background-image. */
const change = (page, sel, op, value) =>
  page.evaluate(([s, o, v]) => {
    const el = document.querySelector(s);
    if (o === 'add') el.classList.add(v);
    else if (o === 'remove') el.classList.remove(v);
    else el.style.backgroundImage = v;
  }, [sel, op, value]);

test('criterion 6: images added by JS 1 s after load, class/style-toggled backgrounds, lazy images', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, DYNAMIC);
  await turnOn(page, hider); // before the late content exists

  await page.locator('#late-bg').waitFor();
  await expect.poll(() => grayOf(page, '#late-img'), { message: 'late <img>' }).toBe(true);
  await expect.poll(() => grayOf(page, '#late-bg'), { message: 'late background' }).toBe(true);

  // Class toggle: on, off (the mark goes and the original colour is back), on again.
  const plain = await centre(page, '#toggle-class');
  expect(plain).toEqual([0xf4, 0xf4, 0xf4]);
  await change(page, '#toggle-class', 'add', 'has-bg');
  await expect.poll(() => grayOf(page, '#toggle-class'), { message: 'class added' }).toBe(true);
  await change(page, '#toggle-class', 'remove', 'has-bg');
  await expect.poll(() => centre(page, '#toggle-class'), { message: 'class removed' }).toEqual(plain);
  expect(await page.locator('#toggle-class').getAttribute('data-ih-bg')).toBeNull();
  await change(page, '#toggle-class', 'add', 'has-bg');
  await expect.poll(() => grayOf(page, '#toggle-class'), { message: 'class added again' }).toBe(true);

  // Inline style toggle.
  await change(page, '#toggle-style', 'style', 'url(assets/bg.png)');
  await expect.poll(() => grayOf(page, '#toggle-style'), { message: 'inline style added' }).toBe(true);
  await change(page, '#toggle-style', 'style', '');
  await expect.poll(() => centre(page, '#toggle-style'), { message: 'inline style removed' }).toEqual(plain);

  // Lazy content below the fold.
  for (const sel of ['#lazy-native', '#lazy-js', '#lazy-bg']) {
    await page.locator(sel).scrollIntoViewIfNeeded();
  }
  await expect.poll(() => page.evaluate(() => document.getElementById('lazy-js').getAttribute('src'))).toBeTruthy();
  await expect.poll(() => page.locator('#lazy-bg').getAttribute('class')).toContain('loaded');
  for (const sel of ['#lazy-native', '#lazy-js', '#lazy-bg']) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    await expect.poll(() => grayOf(page, sel), { message: `lazy ${sel}` }).toBe(true);
  }

  await turnOff(page, hider);
  await expect.poll(() => extensionMarks(page)).toEqual([]);
});

test('criterion 6 on a hidden reload: late content added after load is hidden (registered script)', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, DYNAMIC);
  await turnOn(page, hider);
  await page.reload();
  await page.locator('#late-bg').waitFor();
  await expect.poll(() => grayOf(page, '#late-img')).toBe(true);
  await expect.poll(() => grayOf(page, '#late-bg')).toBe(true);
});
