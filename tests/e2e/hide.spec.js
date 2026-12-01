// SPEC 4 and acceptance criterion 1 (pixels and geometry); criterion 3 re-asserted on pixels (PLAN C, Phase 4).
import { test, expect, fixtureUrl, gotoShown, turnOn } from './helpers.js';
import { VIEWPORT, allRects, diffCount, grayShare, imagesSettled, isGray, rectOf, shot } from './pixels.js';

const BASIC_A = fixtureUrl('a.test', 'basic.html');
const BASIC_B = fixtureUrl('b.test', 'basic.html');
const SHADOW = fixtureUrl('a.test', 'shadow.html');

/** basic.html declares what each element must do in `data-expect`. */
async function targetsOf(page) {
  const list = await page.evaluate(() =>
    [...document.querySelectorAll('[data-expect]')].map((el) => ({ id: el.id, expect: el.dataset.expect })),
  );
  const out = [];
  for (const t of list) {
    const pseudo = { 'hidden-before': '::before', 'hidden-after': '::after' }[t.expect];
    out.push({ ...t, pseudo, rect: await rectOf(page, `#${t.id}`, pseudo) });
  }
  return out;
}

const mustHide = (t) => t.expect.startsWith('hidden');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

test('criterion 1: every media target turns #808080, controls unchanged, no element moves or resizes', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, BASIC_A);
  await imagesSettled(page);
  const targets = await targetsOf(page);
  const rectsBefore = await allRects(page);
  const before = await shot(page);

  // Sanity: no target is gray to begin with, so a pass below means the extension painted it.
  for (const t of targets.filter(mustHide)) expect(grayShare(before, t.rect), `${t.id} before ON`).toBeLessThan(0.5);
  expect(targets.filter(mustHide).length).toBeGreaterThanOrEqual(16);

  await turnOn(page, hider);

  await expect
    .poll(async () => {
      const img = await shot(page);
      return targets.filter((t) => mustHide(t) && !isGray(img, t.rect)).map((t) => `${t.id}${t.pseudo ?? ''}`);
    }, { message: 'targets not yet #808080' })
    .toEqual([]);

  const after = await shot(page);
  for (const t of targets.filter((x) => x.expect === 'shown')) {
    expect(diffCount(before, after, t.rect), `${t.id} must be unchanged`).toBe(0);
  }
  // <picture> itself is not styled (B5): filter would make it a containing block.
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('picture')).filter)).toBe('none');

  expect(await allRects(page)).toEqual(rectsBefore);
});

test('criterion 3 on pixels: reload keeps hidden, other hostname shown, returning hides again', async ({
  page,
  hider,
}) => {
  const probes = ['#img-plain', '#bg-url'];
  const grayNow = async () => {
    const img = await shot(page);
    const out = [];
    for (const sel of probes) out.push(isGray(img, await rectOf(page, sel)));
    return out;
  };

  await gotoShown(page, hider, BASIC_A);
  await turnOn(page, hider);
  await expect.poll(grayNow).toEqual([true, true]);

  await page.reload();
  await expect.poll(grayNow, { message: 'hidden after reload' }).toEqual([true, true]);

  await gotoShown(page, hider, BASIC_B);
  await imagesSettled(page);
  expect(await grayNow()).toEqual([false, false]);

  await page.goto(BASIC_A);
  await expect.poll(grayNow, { message: 'hidden again on a.test' }).toEqual([true, true]);
});

test('open shadow roots, nested: media and backgrounds gray, gradient unchanged, geometry unchanged', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, SHADOW);
  await page.waitForFunction(() =>
    [...document.querySelector('#outer').shadowRoot.querySelectorAll('img')].every((i) => i.complete),
  );
  const hidden = [
    ['#outer >>> #s-img'],
    ['#outer >>> #s-bg'],
    ['#outer >>> #s-before', '::before'],
  ];
  const rects = [];
  for (const [sel, ps] of hidden) rects.push(await rectOf(page, sel, ps));
  // Nested root: query through both hosts in the page.
  rects.push(
    ...(await page.evaluate(() => {
      const inner = document.querySelector('#outer').shadowRoot.querySelector('#inner').shadowRoot;
      return ['#n-img', '#n-bg'].map((s) => {
        const r = inner.querySelector(s).getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
    })),
  );
  const gradient = await rectOf(page, '#outer >>> #s-gradient');
  const rectsBefore = await allRects(page);
  const before = await shot(page);

  await turnOn(page, hider);
  await expect
    .poll(async () => {
      const img = await shot(page);
      return rects.map((r) => isGray(img, r));
    })
    .toEqual(rects.map(() => true));
  expect(diffCount(before, await shot(page), gradient)).toBe(0);
  expect(await allRects(page)).toEqual(rectsBefore);
});
