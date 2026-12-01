// SPEC 3.1, 3.2, 7: per-tab badge text and title. Pure, SW-only ES module.

export const BADGE_COLOR = '#5f6368';
export const DEFAULT_TITLE = 'Click to hide images';

/** @param {'hidden'|'pageOnly'|'shown'|'unavailable'} mode */
export function badgeFor(mode, hostname) {
  switch (mode) {
    case 'hidden':
      return { text: 'ON', title: `Images hidden on ${hostname}. Click to show` };
    case 'pageOnly':
      return { text: 'ON', title: 'Hidden for this page only (no site access, will not survive reload)' };
    case 'shown':
      return { text: '', title: DEFAULT_TITLE };
    case 'unavailable':
      return { text: '-', title: 'Image Hider is not available on this page' };
    default:
      throw new Error(`unknown badge mode: ${mode}`);
  }
}
