// SPEC 4 background row: does a computed `background-image` contain an image (url() or image-set with a url,
// including data: URLs)? Pure gradients do not. Classic script shared by the content script and unit tests:
// sets globalThis.__imageHider.hasImageUrl. Listed before content/hider.js in the registration.
(() => {
  const ns = (globalThis.__imageHider ??= {});

  // `image-set("a.png" 1x)`: a bare string inside image-set() is an image URL too.
  const IMAGE_SET_STRING = /image-set\(\s*["']/i;
  const URL_TOKEN = /(^|[\s,(])url\(/i;
  const QUOTED = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g;

  ns.hasImageUrl = (value) => {
    if (!value || value === 'none') return false;
    if (IMAGE_SET_STRING.test(value)) return true;
    // Ignore "url(" inside quoted strings (e.g. within a data: URL), then look for a url() token.
    return URL_TOKEN.test(value.replace(QUOTED, '""'));
  };
})();
