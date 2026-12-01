// SPEC 4 video row and acceptance criterion 7.
import { test, expect, fixtureUrl, gotoShown, turnOff, turnOn } from './helpers.js';
import { extensionMarks } from './pixels.js';

const VIDEO = fixtureUrl('a.test', 'video.html');

/** paused / marked per video id, including the one in #host's shadow root. */
function videoState(page) {
  return page.evaluate(() => {
    const vids = [...document.querySelectorAll('video'), document.getElementById('host').shadowRoot.querySelector('video')];
    return Object.fromEntries(vids.map((v) => [v.id, { paused: v.paused, marked: v.hasAttribute('data-ih-paused') }]));
  });
}

async function waitPlaying(page, ids) {
  await expect
    .poll(async () => {
      const s = await videoState(page);
      return ids.every((id) => !s[id].paused);
    }, { message: `${ids} playing` })
    .toBe(true);
}

test('criterion 7: playing paused and resumed, paused stays paused, started-while-hidden resumes', async ({
  page,
  hider,
}) => {
  await gotoShown(page, hider, VIDEO);
  await waitPlaying(page, ['v-playing', 'v-shadow']);

  await turnOn(page, hider);
  await expect
    .poll(() => videoState(page), { message: 'playing videos paused and marked' })
    .toMatchObject({
      'v-playing': { paused: true, marked: true },
      'v-shadow': { paused: true, marked: true },
      'v-paused': { paused: true, marked: false },
      'v-later': { paused: true, marked: false },
    });

  // Started while hidden: paused again by the capture-phase play listener and marked.
  await page.evaluate(() => document.getElementById('v-later').play().catch(() => {}));
  await expect
    .poll(() => videoState(page), { message: 'started while hidden' })
    .toMatchObject({ 'v-later': { paused: true, marked: true } });

  await turnOff(page, hider);
  await waitPlaying(page, ['v-playing', 'v-shadow', 'v-later']);
  const s = await videoState(page);
  expect(s['v-paused']).toEqual({ paused: true, marked: false });
  await expect.poll(() => extensionMarks(page)).toEqual([]);
});

test('a page that keeps calling play() wins after 5 pauses in a second', async ({ page, hider }) => {
  await gotoShown(page, hider, VIDEO);
  await turnOn(page, hider);
  await page.evaluate(() => window.fight().catch(() => {}));
  await waitPlaying(page, ['v-fight']);
  await page.waitForTimeout(1200);
  expect((await videoState(page))['v-fight'].paused).toBe(false);
  expect(await page.evaluate(() => window.pauses)).toBe(5);
});
