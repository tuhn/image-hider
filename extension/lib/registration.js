// SPEC 6: the single dynamic content script registration. Pure, SW-only ES module.

export const SCRIPT_ID = 'image-hider';

/** Injected in order: the classic lib scripts and the CSS text set globalThis.__imageHider for hider.js. */
export const CONTENT_FILES = [
  'lib/media-hosts.js',
  'lib/css-image.js',
  'lib/size-threshold.js',
  'lib/gray.js',
  'content/hider-css.js',
  'content/hider.js',
];

export function registrationFor(matches) {
  return {
    id: SCRIPT_ID,
    matches,
    js: CONTENT_FILES,
    runAt: 'document_start',
    allFrames: false,
    persistAcrossSessions: true,
  };
}

/** No origins = unregister (empty matches is invalid); registered = update; else register. */
export function reconcileAction(isRegistered, matches) {
  if (matches.length === 0) return isRegistered ? 'unregister' : 'none';
  return isRegistered ? 'update' : 'register';
}
