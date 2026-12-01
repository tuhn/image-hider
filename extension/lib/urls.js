// SPEC 2: hostname and scriptable URL. Pure, SW-only ES module.

/** `new URL(url).hostname`, or null when the URL is missing, invalid or has no host. */
export function hostnameOf(url) {
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/** http(s) pages except the Chrome Web Store. Undefined URL (restricted page) is not scriptable. */
export function isScriptableUrl(url) {
  if (!url) return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (!u.hostname) return false;
  if (u.hostname === 'chromewebstore.google.com') return false;
  if (u.hostname === 'chrome.google.com' && /^\/webstore(\/|$)/.test(u.pathname)) return false;
  return true;
}
