// Pixel and geometry helpers for the hiding E2E tests (SPEC 9.1, 9.2). No dependencies: screenshots are
// decoded by scripts/png.mjs. Coordinates are CSS px of the viewport; tests run at deviceScaleFactor 1.
import { decodePng } from '../../scripts/png.mjs';

export const GRAY = 128;
export const VIEWPORT = { width: 1280, height: 1400 };

/** Viewport screenshot, decoded. */
export async function shot(page) {
  return decodePng(await page.screenshot({ type: 'png', caret: 'hide' }));
}

function* pixelsIn(img, rect, inset) {
  const x0 = Math.max(0, Math.ceil(rect.x + inset));
  const y0 = Math.max(0, Math.ceil(rect.y + inset));
  const x1 = Math.min(img.width, Math.floor(rect.x + rect.width - inset));
  const y1 = Math.min(img.height, Math.floor(rect.y + rect.height - inset));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      yield [img.data[i], img.data[i + 1], img.data[i + 2]];
    }
  }
}

/**
 * Share of pixels in rect (inset to skip anti-aliased edges) that are the gray `level` (default 128 = #808080)
 * +-1 per channel.
 */
export function grayShare(img, rect, inset = 2, level = GRAY) {
  let total = 0;
  let gray = 0;
  for (const px of pixelsIn(img, rect, inset)) {
    total++;
    if (px.every((c) => Math.abs(c - level) <= 1)) gray++;
  }
  if (!total) throw new Error(`empty region ${JSON.stringify(rect)}`);
  return gray / total;
}

export const isGray = (img, rect, inset, level) => grayShare(img, rect, inset, level) === 1;

/** Pixels that differ between two screenshots in rect (whole image when rect is omitted). */
export function diffCount(a, b, rect) {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  const r = rect ?? { x: 0, y: 0, width: a.width, height: a.height };
  const pa = [...pixelsIn(a, r, 0)];
  const pb = [...pixelsIn(b, r, 0)];
  let n = 0;
  for (let i = 0; i < pa.length; i++) if (pa[i].some((c, k) => c !== pb[i][k])) n++;
  return n;
}

/**
 * getBoundingClientRect of every element, including inside open shadow roots, keyed by tree path.
 * Runs in the page.
 */
export function allRects(page) {
  return page.evaluate(() => {
    const out = {};
    const visit = (root, prefix) => {
      let i = 0;
      for (const el of root.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        out[`${prefix}${i++}:${el.localName}${el.id ? `#${el.id}` : ''}`] = [r.x, r.y, r.width, r.height];
        if (el.shadowRoot) visit(el.shadowRoot, `${prefix}${i - 1}>`);
      }
    };
    visit(document, '');
    return out;
  });
}

/**
 * Viewport rect of an element (`#id`, or `host >>> #id` for an open shadow root) or of its
 * ::before / ::after box (absolutely positioned in the fixtures, so computed left/top/width/height are px).
 */
export function rectOf(page, selector, pseudo) {
  return page.evaluate(
    ([sel, ps]) => {
      const [host, inner] = sel.split(' >>> ');
      const el = inner ? document.querySelector(host).shadowRoot.querySelector(inner) : document.querySelector(host);
      if (!el) throw new Error(`no element ${sel}`);
      const r = el.getBoundingClientRect();
      if (!ps) return { x: r.x, y: r.y, width: r.width, height: r.height };
      const cs = getComputedStyle(el, ps);
      const px = (v) => parseFloat(v);
      return { x: r.x + px(cs.left), y: r.y + px(cs.top), width: px(cs.width), height: px(cs.height) };
    },
    [selector, pseudo],
  );
}

/** Every `data-ih-*` / `data-image-hider` attribute left in the document or open shadow roots. */
export function extensionMarks(page) {
  return page.evaluate(() => {
    const found = [];
    const visit = (root) => {
      for (const el of root.querySelectorAll('*')) {
        for (const a of el.getAttributeNames()) {
          if (a.startsWith('data-ih-') || a === 'data-image-hider') found.push(`${el.localName}#${el.id} ${a}`);
        }
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(document);
    return found;
  });
}

/**
 * Computed styles the hiding stylesheet touches, for every element and its pseudos, plus adopted sheet
 * counts per tree. Equal before ON and after OFF = no extension styles left.
 */
export function styleSnapshot(page) {
  return page.evaluate(() => {
    const props = ['filter', 'background-size', 'background-color', 'transition-property', 'transition-duration'];
    const out = { sheets: [], styles: {} };
    const visit = (root, prefix) => {
      out.sheets.push(`${prefix}:${root.adoptedStyleSheets.length}`);
      let i = 0;
      for (const el of root.querySelectorAll('*')) {
        const key = `${prefix}${i++}:${el.localName}`;
        for (const ps of [null, '::before', '::after']) {
          const cs = getComputedStyle(el, ps);
          out.styles[`${key}${ps ?? ''}`] = props.map((p) => cs.getPropertyValue(p)).join('|');
        }
        if (el.shadowRoot) visit(el.shadowRoot, `${key}>`);
      }
    };
    visit(document, '');
    return out;
  });
}

/** Resolves once every <img> in the document has finished loading (or failed). */
export function imagesSettled(page) {
  return page.evaluate(async () => {
    await Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null))));
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}
