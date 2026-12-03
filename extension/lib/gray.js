// SPEC 4.2: the shade of gray hidden media is painted with. Only true grays (#rrggbb with r = g = b), because the
// technique turns every pixel black and lifts it with `invert()`, which can only produce grays.
// Classic script shared by the content script, the options page and unit tests: sets
// globalThis.__imageHider.gray. Listed before content/hider-css.js in the registration.
(() => {
  const ns = (globalThis.__imageHider ??= {});

  const KEY = 'grayColor'; // chrome.storage.local
  const DEFAULT = '#808080';

  const hex2 = (n) => n.toString(16).padStart(2, '0');

  /** `#rgb` or `#rrggbb` (any case, surrounding spaces ignored) with equal channels, as `#rrggbb`; else null. */
  function parse(value) {
    if (typeof value !== 'string') return null;
    let s = value.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    if (!/^#[0-9a-f]{6}$/.test(s)) return null;
    return s.slice(1, 3) === s.slice(3, 5) && s.slice(3, 5) === s.slice(5, 7) ? s : null;
  }

  /** 0..255 channel value of a normalized gray. */
  const level = (gray) => parseInt(gray.slice(1, 3), 16);

  ns.gray = {
    KEY,
    DEFAULT,
    parse,
    /** Stored value as `#rrggbb`; missing or not a gray = DEFAULT. */
    normalize: (value) => parse(value) ?? DEFAULT,
    level,
    /** `#rrggbb` for a channel value; out of range or not a number is clamped/rounded. */
    fromLevel: (n) => {
      const v = Math.min(255, Math.max(0, Math.round(Number(n) || 0)));
      return `#${hex2(v)}${hex2(v)}${hex2(v)}`;
    },
    /**
     * Amount for `invert()` after `brightness(0)` so black becomes this gray: level / 255, nudged up by a quarter
     * step so neither rounding nor truncation to 8 bits lands one below. invert() clamps at 1.
     */
    invertAmount: (gray) => Math.min(1, (level(gray) + 0.25) / 255).toFixed(4),
  };
})();
