// SPEC 2 state keys and 3.1/3.4/3.5 decisions. Pure, SW-only ES module.
// `stored` arguments are the object returned by `chrome.storage.session.get(null)`
// (`chrome.storage.local.get(null)` for remembered sites).

const PAGE_ONLY = 'page-only|';

/** `${tabId}|${hostname}`: `true` = hidden, `false` = shown, absent = not decided yet in this tab (SPEC 3.5). */
export function stateKey(tabId, hostname) {
  return `${tabId}|${hostname}`;
}

/** Set by the deny path; never used to re-apply hiding. */
export function pageOnlyKey(tabId) {
  return `${PAGE_ONLY}${tabId}`;
}

function parseTabId(s) {
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** `{kind: 'state', tabId, hostname}` | `{kind: 'pageOnly', tabId}` | null for foreign keys. */
export function parseKey(key) {
  if (key.startsWith(PAGE_ONLY)) {
    const tabId = parseTabId(key.slice(PAGE_ONLY.length));
    return tabId === null ? null : { kind: 'pageOnly', tabId };
  }
  const bar = key.indexOf('|');
  if (bar < 0) return null;
  const tabId = parseTabId(key.slice(0, bar));
  const hostname = key.slice(bar + 1);
  if (tabId === null || !hostname) return null;
  return { kind: 'state', tabId, hostname };
}

/** Every key (state and page-only) belonging to tabId. */
export function keysForTab(stored, tabId) {
  return Object.keys(stored).filter((k) => parseKey(k)?.tabId === tabId);
}

/** For `tabs.onReplaced(addedTabId, removedTabId)`: note the argument order here is (removed, added). */
export function moveTabKeys(stored, removedTabId, addedTabId) {
  const set = {};
  const remove = [];
  for (const key of keysForTab(stored, removedTabId)) {
    const parsed = parseKey(key);
    const next = parsed.kind === 'pageOnly' ? pageOnlyKey(addedTabId) : stateKey(addedTabId, parsed.hostname);
    set[next] = stored[key];
    remove.push(key);
  }
  return { set, remove };
}

/** State keys for a hostname, across tabs. */
export function tabsForHostname(stored, hostname) {
  return Object.keys(stored)
    .map((key) => ({ key, parsed: parseKey(key) }))
    .filter(({ parsed }) => parsed?.kind === 'state' && parsed.hostname === hostname)
    .map(({ key, parsed }) => ({ key, tabId: parsed.tabId }));
}

/** SPEC 3.1: hidden if the state key or page-only marker is set, or the content script reports hidden. */
export function toggleDirection({ stateKey: key = false, pageOnly = false, contentHidden = false } = {}) {
  return key || pageOnly || contentHidden ? 'off' : 'on';
}

// ---- remembered sites (SPEC 3.5): chrome.storage.local, one top-level entry per hostname ----

const REMEMBER = 'hidden-site|';

/** `hidden-site|${hostname}`: value `true` = the last toggle on this hostname turned hiding on. */
export function rememberKey(hostname) {
  return `${REMEMBER}${hostname}`;
}

/** Hostnames remembered as hidden, from `chrome.storage.local.get(null)`. */
export function rememberedHostnames(stored) {
  return Object.keys(stored)
    .filter((k) => k.startsWith(REMEMBER) && k.length > REMEMBER.length && stored[k] === true)
    .map((k) => k.slice(REMEMBER.length));
}

/**
 * SPEC 3.5, 7: what a tab shows for a hostname. The tab's own state key wins (`true` hidden, `false` shown);
 * without one (the tab's first document on that hostname) the remembered choice decides; then the page-only marker.
 * @param {{ state?: boolean, remembered?: boolean, pageOnly?: boolean }} s
 * @returns {'hidden'|'pageOnly'|'shown'}
 */
export function tabMode({ state, remembered = false, pageOnly = false } = {}) {
  if (state === true || (state === undefined && remembered)) return 'hidden';
  return pageOnly ? 'pageOnly' : 'shown';
}
