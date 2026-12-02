// SPEC 4 and 5: CSS text for the constructable stylesheets adopted by content/hider.js.
// Classic script: sets globalThis.__imageHider.css. Listed before content/hider.js in the registration.
//
// Specificity is raised with `:not(#\#ih)` twice (an id that cannot occur in practice), so these rules beat
// page `!important` stylesheet rules of normal specificity. They still lose to inline `!important` (SPEC 11).
// The sheets are adopted by the document and by every open shadow root, so no rule depends on <html>.
(() => {
  const ns = (globalThis.__imageHider ??= {});
  const X = String.raw`:not(#\#ih):not(#\#ih)`;

  // "Gray filter": brightness(0) makes every pixel black, invert(0.502) lifts it to 128 = #808080.
  // The opaque background-color makes transparent areas gray too (no effect on SVG <image>, B6).
  const GRAY_FILTER = `filter: brightness(0) invert(0.502) !important;
  background-color: #808080 !important;
  transition: none !important;`;

  // Marked CSS backgrounds: a 0x0 image is not painted, computed background-image stays the page's own (B9).
  const NO_BG = `background-size: 0 0 !important;
  background-color: #808080 !important;
  transition: none !important;`;

  ns.css = {
    // <picture> itself is never styled (B5). iframes only when marked as media hosts.
    // `data-ih-small*` (SPEC 4.1): at or under the size threshold, so left as the page paints it.
    main: `
:is(img, input[type="image" i], video, image, iframe[data-ih-frame])${X}:not([data-ih-small]) {
  ${GRAY_FILTER}
}
[data-ih-bg]${X}:not([data-ih-small]) {
  ${NO_BG}
}
[data-ih-bg-before]${X}:not([data-ih-small-before])::before {
  ${NO_BG}
}
[data-ih-bg-after]${X}:not([data-ih-small-after])::after {
  ${NO_BG}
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
