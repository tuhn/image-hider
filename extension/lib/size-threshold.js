// SPEC 4.1: size threshold. Only media larger than width x height (CSS px, as rendered) is hidden.
// Classic script shared by the content script, the options page and unit tests: sets
// globalThis.__imageHider.size. Listed before content/hider.js in the registration.
(() => {
  const ns = (globalThis.__imageHider ??= {});

  const KEY = 'minSize'; // chrome.storage.local
  const MAX = 10000;
  const DEFAULT = Object.freeze({ width: 0, height: 0 });

  /** Whole pixels in 0..MAX; anything else (missing, negative, NaN, text) becomes 0. */
  function px(v) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(n, MAX) : 0;
  }

  ns.size = {
    KEY,
    MAX,
    DEFAULT,
    /** @returns {{ width: number, height: number }} */
    normalize: (value) => ({ width: px(value?.width), height: px(value?.height) }),
    /** 0 x 0 = no threshold: everything is hidden, as without this setting. */
    isActive: (t) => t.width > 0 || t.height > 0,
    /** Hidden when strictly wider than t.width AND strictly taller than t.height. */
    isLarge: (width, height, t) => width > t.width && height > t.height,
  };
})();
