// Generates the Chrome Web Store images with Playwright (SPEC 12, 13.3). Dev-only. Usage: npm run store-images
//   docs/img/before-after.png  1280x800 screenshot: tests/fixtures/basic.html before and after a real toolbar click
//   docs/img/promo-440x280.png 440x280 small promo tile
// Both are written as 24-bit PNG without alpha, as the store asks. The "after" half is the actual extension
// (the E2E harness: temp copy of extension/ with test host access, CDP toolbar click), not a mock-up.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectBrowserCdp, launchWithExtension, makeHider } from '../tests/e2e/helpers.js';
import { decodePng, encodePng } from './png.mjs';
import { startServer } from './serve-fixtures.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(repoRoot, 'docs', 'img');
const SCREENSHOT = { file: 'before-after.png', width: 1280, height: 800 };
const PROMO = { file: 'promo-440x280.png', width: 440, height: 280 };

async function until(what, fn, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Every data-expect="hidden*" target is covered, and the first full scan has lifted the blanket background rule. */
function fullyHidden(page) {
  return page.evaluate(() => {
    if (document.documentElement.getAttribute('data-image-hider') !== 'on') return false;
    const covered = [...document.querySelectorAll('[data-expect^="hidden"]')].every((el) => {
      const pseudo = { 'hidden-before': '::before', 'hidden-after': '::after' }[el.dataset.expect] ?? null;
      const cs = getComputedStyle(el, pseudo);
      return cs.filter !== 'none' || cs.backgroundSize === '0px 0px';
    });
    const gradientsBack = [...document.querySelectorAll('.gradient, .radial')].every(
      (el) => getComputedStyle(el).backgroundSize !== '0px 0px',
    );
    return covered && gradientsBack;
  });
}

const settle = (page) =>
  page.evaluate(async () => {
    await Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null))));
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

/** Screenshot of the fixture's test elements (without the fixture's own heading), as a PNG data URL. */
async function gridShot(page) {
  const box = await page.evaluate(() => {
    const rects = [...document.querySelectorAll('.grid > figure')].map((f) => f.getBoundingClientRect());
    const x = Math.min(...rects.map((r) => r.left));
    const y = Math.min(...rects.map((r) => r.top));
    return { x, y, width: Math.max(...rects.map((r) => r.right)) - x, height: Math.max(...rects.map((r) => r.bottom)) - y };
  });
  const pad = 12;
  const clip = { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
  const png = await page.screenshot({ clip, caret: 'hide', animations: 'disabled' });
  return `data:image/png;base64,${png.toString('base64')}`;
}

/** Renders html at width x height CSS px and returns a 24-bit RGB PNG of exactly that size. */
async function render(page, html, { width, height }) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await settle(page);
  const img = decodePng(await page.screenshot({ scale: 'css', caret: 'hide' }));
  if (img.width !== width || img.height !== height) throw new Error(`rendered ${img.width}x${img.height}, wanted ${width}x${height}`);
  return encodePng(width, height, (x, y) => {
    const i = (y * width + x) * 4;
    return [img.data[i], img.data[i + 1], img.data[i + 2], 255];
  }, { alpha: false });
}

const BASE_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #202124; }
`;

function screenshotHtml(before, after) {
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
    body { width: 1280px; height: 800px; background: #f1f3f4; display: flex; flex-direction: column; }
    header { height: 88px; display: flex; align-items: center; justify-content: center; gap: 14px;
             font-size: 30px; font-weight: 600; }
    header img { width: 40px; height: 40px; }
    header span { font-weight: 400; color: #5f6368; }
    main { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; padding: 0 32px 56px; align-content: center; }
    figure { margin: 0; display: flex; flex-direction: column; min-height: 0; max-height: 640px; }
    figcaption { font-size: 20px; font-weight: 600; margin: 0 0 10px; display: flex; align-items: center; gap: 10px; }
    .badge { font-size: 13px; font-weight: 700; color: #fff; background: #5f6368; border-radius: 4px; padding: 1px 6px; }
    .frame { min-height: 0; background: #fff; border-radius: 10px; box-shadow: 0 1px 3px rgba(60,64,67,.3);
             display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 8px; }
    .frame img { max-width: 100%; max-height: 100%; }
  </style>
  <header><img src="${iconUrl()}" alt="">Image Hider <span>one click, every image gray</span></header>
  <main>
    <figure><figcaption>Before</figcaption><div class="frame"><img src="${before}" alt=""></div></figure>
    <figure><figcaption>After <span class="badge">ON</span></figcaption><div class="frame"><img src="${after}" alt=""></div></figure>
  </main>`;
}

function promoHtml(before, after) {
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
    body { width: 440px; height: 280px; background: #202124; color: #fff; overflow: hidden; position: relative; }
    .text { position: absolute; left: 28px; top: 40px; width: 180px; }
    .text img { width: 60px; height: 60px; display: block; margin-bottom: 18px; }
    h1 { font-size: 30px; line-height: 1.1; margin: 0 0 10px; font-weight: 700; }
    p { font-size: 17px; line-height: 1.3; margin: 0; color: #e8eaed; }
    .shot { position: absolute; width: 190px; height: 124px; border-radius: 8px; background-color: #fff;
            background-size: 170% auto; background-position: 0 0; box-shadow: 0 4px 14px rgba(0,0,0,.5); }
    .before { left: 232px; top: 24px; background-image: url("${before}"); }
    .after { left: 222px; top: 134px; background-image: url("${after}"); }
  </style>
  <div class="shot before"></div><div class="shot after"></div>
  <div class="text"><img src="${iconUrl()}" alt=""><h1>Image Hider</h1><p>Paint every image gray. One click.</p></div>`;
}

function iconUrl() {
  const png = readFileSync(join(repoRoot, 'extension', 'icons', 'icon-128.png'));
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function main() {
  const server = await startServer(0);
  const url = `http://a.test:${server.address().port}/basic.html`;
  // deviceScaleFactor stays 1: at 2 headless Chromium paints the out-of-process iframe stubs at the wrong size.
  const ext = await launchWithExtension();
  const cdp = await connectBrowserCdp(ext.userDataDir);
  try {
    const hider = makeHider(ext, cdp);
    const page = ext.context.pages()[0] ?? (await ext.context.newPage());
    await page.setViewportSize({ width: 960, height: 1200 }); // the whole fixture fits, so the clip is never off-screen

    await page.goto(url);
    await until('the page to report shown', async () => (await hider.attr(page)) === null);
    await settle(page);
    const before = await gridShot(page);

    await hider.click(page);
    await until('every target to be hidden', () => fullyHidden(page));
    await settle(page);
    const after = await gridShot(page);

    const canvas = await ext.context.newPage();
    mkdirSync(outDir, { recursive: true });
    for (const [spec, html] of [
      [SCREENSHOT, screenshotHtml(before, after)],
      [PROMO, promoHtml(before, after)],
    ]) {
      const file = join(outDir, spec.file);
      writeFileSync(file, await render(canvas, html, spec));
      console.log(`Wrote ${relative(process.cwd(), file)} (${spec.width}x${spec.height}, 24-bit PNG)`);
    }
  } finally {
    cdp.close();
    await ext.cleanup();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
