// SPEC 4, 4.2 and 5: CSS text for the constructable stylesheets adopted by content/hider.js.
// Classic script: sets globalThis.__imageHider.css. Needs lib/gray.js first; listed before content/hider.js
// in the registration.
//
// Specificity is raised with `:not(#\#ih)` twice (an id that cannot occur in practice), so these rules beat
// page `!important` stylesheet rules of normal specificity. They still lose to inline `!important` (SPEC 11).
// The sheets are adopted by the document and by every open shadow root, so no rule depends on <html>.
(() => {
  const ns = (globalThis.__imageHider ??= {});
  const X = String.raw`:not(#\#ih):not(#\#ih)`;

  // "Gray filter": brightness(0) makes every pixel black, invert(level / 255) lifts it to the gray
  // (0.5029 = 128 = #808080 by default). The opaque background-color makes transparent areas gray too
  // (no effect on SVG <image>, B6).
  const grayFilter = (gray) => `filter: brightness(0) invert(${ns.gray.invertAmount(gray)}) !important;
  background-color: ${gray} !important;
  transition: none !important;`;

  // Marked CSS backgrounds: a 0x0 image is not painted, computed background-image stays the page's own (B9).
  const noBg = (gray) => `background-size: 0 0 !important;
  background-color: ${gray} !important;
  transition: none !important;`;

  ns.css = {
    /**
     * @param {string} gray normalized `#rrggbb` gray (SPEC 4.2)
     * <picture> itself is never styled (B5). iframes only when marked as media hosts.
     * `data-ih-small*` (SPEC 4.1): at or under the size threshold, so left as the page paints it.
     */
    main: (gray) => `
:is(img, input[type="image" i], video, image, iframe[data-ih-frame])${X}:not([data-ih-small]) {
  ${grayFilter(gray)}
}
[data-ih-bg]${X}:not([data-ih-small]) {
  ${noBg(gray)}
}
[data-ih-bg-before]${X}:not([data-ih-small-before])::before {
  ${noBg(gray)}
}
[data-ih-bg-after]${X}:not([data-ih-small-after])::after {
  ${noBg(gray)}
}
`,
    // SPEC 5: until the first full scan has marked the real backgrounds, no background image is painted.
    blanket: `
*${X}, *${X}::before, *${X}::after {
  background-size: 0 0 !important;
}
`,
  };
})();
