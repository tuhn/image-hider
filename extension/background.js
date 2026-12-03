// Image Hider service worker (ES module). Behaviour: docs/SPEC.md sections 2, 3, 6, 7.
// Per-tab state lives in chrome.storage.session; remembered sites (SPEC 3.5) in chrome.storage.local.
// Rules: no module-level state (everything lives in chrome.storage.session), all event listeners
// registered synchronously at top level.
import { BADGE_COLOR, badgeFor } from './lib/badge.js';
import { contentScriptMatches, hostnameFromOrigin, originsFor } from './lib/origins.js';
import { CONTENT_FILES, SCRIPT_ID, reconcileAction, registrationFor } from './lib/registration.js';
import {
  keysForTab,
  moveTabKeys,
  pageOnlyKey,
  rememberKey,
  rememberedHostnames,
  stateKey,
  tabMode,
  tabsForHostname,
  toggleDirection,
} from './lib/state.js';
import { hostnameOf, isScriptableUrl } from './lib/urls.js';

const UNAVAILABLE_MS = 2000;

// ---- helpers (functions only, no state) ----

/** SPEC 8: log only when loaded unpacked (no update_url). */
function log(...args) {
  if (!('update_url' in chrome.runtime.getManifest())) console.warn('[image-hider]', ...args);
}

const ignore = () => {};

async function setBadge(tabId, mode, hostname) {
  const { text, title } = badgeFor(mode, hostname);
  // A tab can close at any time: per-tab calls then reject, which is fine.
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text }),
    chrome.action.setTitle({ tabId, title }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR }),
  ]).catch(ignore);
}

async function isRemembered(hostname) {
  const key = rememberKey(hostname);
  return (await chrome.storage.local.get(key))[key] === true;
}

/**
 * Badge mode from stored state (SPEC 3.5, 7): the tab's state key, else the remembered choice (what the
 * content script's `hello` is about to decide), then the page-only marker. Reads only, never decides a tab.
 */
async function storedMode(tabId, url) {
  const hostname = hostnameOf(url);
  const key = hostname ? stateKey(tabId, hostname) : null;
  const marker = pageOnlyKey(tabId);
  const stored = await chrome.storage.session.get(key ? [key, marker] : [marker]);
  const state = key ? stored[key] : undefined;
  const mode = tabMode({
    state,
    remembered: state === undefined && hostname ? await isRemembered(hostname) : false,
    pageOnly: stored[marker] === true,
  });
  return mode === 'hidden' ? ['hidden', hostname] : [mode];
}

async function refreshBadge(tabId, url) {
  if (url === undefined) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    url = tab.url;
  }
  await setBadge(tabId, ...(await storedMode(tabId, url)));
}

async function showUnavailable(tabId) {
  await setBadge(tabId, 'unavailable');
  // SW stays alive well past 2 s after an event (PLAN A). Restore from state rather than blindly clearing.
  setTimeout(() => refreshBadge(tabId).catch(log), UNAVAILABLE_MS);
}

function withTabLock(tabId, fn) {
  return navigator.locks.request(`image-hider-tab-${tabId}`, fn).catch(log);
}

/**
 * Short lock around read-then-write of a tab's state key. Separate from withTabLock, which a toggle holds
 * while the permission prompt is open; a page loading meanwhile must not wait for the prompt.
 */
function withStateLock(tabId, fn) {
  return navigator.locks.request(`image-hider-state-${tabId}`, fn);
}

/**
 * SPEC 3.5: hidden or shown for this tab and hostname. On the tab's first document on the hostname, the
 * remembered choice decides and is stored as the tab's own state, so later toggles in other tabs do not
 * change this tab (criterion 4).
 */
function resolveTabState(tabId, hostname) {
  return withStateLock(tabId, async () => {
    const key = stateKey(tabId, hostname);
    const value = (await chrome.storage.session.get(key))[key];
    if (typeof value === 'boolean') return value;
    const hidden = await isRemembered(hostname);
    await chrome.storage.session.set({ [key]: hidden });
    return hidden;
  });
}

/** SPEC 3.5: incognito tabs follow remembered sites but never change them. */
async function remember(hostname, hidden) {
  const key = rememberKey(hostname);
  if (hidden) await chrome.storage.local.set({ [key]: true });
  else await chrome.storage.local.remove(key);
}

/** SPEC 3.5: forget remembered sites whose access was removed while the extension was not running. */
async function pruneRemembered() {
  const stale = [];
  for (const hostname of rememberedHostnames(await chrome.storage.local.get(null))) {
    if (!(await chrome.permissions.contains({ origins: originsFor(hostname) }))) stale.push(rememberKey(hostname));
  }
  if (stale.length) await chrome.storage.local.remove(stale);
}

/** SPEC 6: one idempotent reconcile of the registration against granted origins. */
function reconcile() {
  return navigator.locks.request('image-hider-reconcile', async () => {
    const { origins } = await chrome.permissions.getAll();
    const matches = contentScriptMatches(origins);
    const registered = (await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })).length > 0;
    switch (reconcileAction(registered, matches)) {
      case 'register':
        await chrome.scripting.registerContentScripts([registrationFor(matches)]);
        break;
      case 'update':
        await chrome.scripting.updateContentScripts([registrationFor(matches)]);
        break;
      case 'unregister':
        await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
        break;
      default:
        break;
    }
  });
}

/**
 * Injects the content script into the tab's main frame and applies hiding immediately.
 * The boot flag tells hider.js it was injected by a click (apply now, no `hello`), as opposed to the
 * registered document_start run. Both injections share the extension's isolated world.
 * @returns {Promise<boolean>} false when the page cannot be scripted (error page, PDF viewer, policy).
 */
async function injectHidden(tabId) {
  const target = { tabId };
  try {
    await chrome.scripting.executeScript({
      target,
      injectImmediately: true,
      func: () => {
        globalThis.__imageHiderBoot = { hidden: true };
      },
    });
    await chrome.scripting.executeScript({ target, injectImmediately: true, files: CONTENT_FILES });
    return true;
  } catch (err) {
    log('injection failed', err?.message);
    return false;
  }
}

// ---- toggle (SPEC 3.1, 3.2) ----

/** @param {boolean} rememberChoice false in incognito (SPEC 3.5) */
async function turnOff(tabId, hostname, rememberChoice) {
  await withStateLock(tabId, async () => {
    await chrome.storage.session.remove(pageOnlyKey(tabId));
    if (!hostname) return;
    // A tab that has state for the hostname keeps it as an explicit "shown" (SPEC 3.5). A page-only page
    // (no site access, so no state key) stays without one.
    const key = stateKey(tabId, hostname);
    if (key in (await chrome.storage.session.get(key))) await chrome.storage.session.set({ [key]: false });
  });
  if (hostname && rememberChoice) await remember(hostname, false);
  await chrome.tabs.sendMessage(tabId, { type: 'restore' }, { frameId: 0 }).catch(ignore);
  await setBadge(tabId, 'shown');
}

async function turnOn(tabId, hostname, rememberChoice, grantedPromise, contentHiddenPromise) {
  const [granted, contentHidden] = await Promise.all([grantedPromise, contentHiddenPromise]);
  // A live content script that is hidden without stored state (e.g. after a tab replacement race): toggle OFF.
  if (contentHidden) return turnOff(tabId, hostname, rememberChoice);

  // Step 3: the tab may have closed or navigated while the prompt was open.
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || hostnameOf(tab.url) !== hostname) return;

  const key = granted ? stateKey(tabId, hostname) : pageOnlyKey(tabId);
  await withStateLock(tabId, () => chrome.storage.session.set({ [key]: true }));
  if (granted) await reconcile().catch(log);
  if (!(await injectHidden(tabId))) {
    await chrome.storage.session.remove(key);
    await showUnavailable(tabId);
    return;
  }
  // Remembered only with site access: without it nothing could hide the site's next page (SPEC 3.5).
  if (granted && rememberChoice) await remember(hostname, true);
  await setBadge(tabId, granted ? 'hidden' : 'pageOnly', hostname);
}

function onActionClicked(tab) {
  const tabId = tab.id;
  if (!isScriptableUrl(tab.url)) {
    withTabLock(tabId, () => showUnavailable(tabId));
    return;
  }
  const hostname = hostnameOf(tab.url);
  const key = stateKey(tabId, hostname);
  const marker = pageOnlyKey(tabId);
  const rememberChoice = !tab.incognito;

  // The click gesture survives exactly one callback-form extension API call (SPEC 3.1, B3):
  // read state with the callback form, then call permissions.request synchronously inside it.
  chrome.storage.session.get([key, marker], (stored) => {
    if (chrome.runtime.lastError) {
      log('state read failed', chrome.runtime.lastError.message);
      return;
    }
    if (toggleDirection({ stateKey: !!stored[key], pageOnly: !!stored[marker] }) === 'off') {
      withTabLock(tabId, () => turnOff(tabId, hostname, rememberChoice));
      return;
    }
    const granted = chrome.permissions.request({ origins: originsFor(hostname) }).then(
      (ok) => ok === true,
      () => false, // a rejection counts as denied
    );
    const contentHidden = chrome.tabs
      .sendMessage(tabId, { type: 'getState' }, { frameId: 0 })
      .then((r) => r?.hidden === true, () => false);
    withTabLock(tabId, () => turnOn(tabId, hostname, rememberChoice, granted, contentHidden));
  });
}

// ---- content script hello (SPEC 3.3, 7) ----

async function onHello(tabId, url) {
  const hostname = hostnameOf(url);
  // A hello comes only from the registered document_start run, i.e. a new document.
  await chrome.storage.session.remove(pageOnlyKey(tabId));
  const hidden = hostname ? await resolveTabState(tabId, hostname) : false;
  await setBadge(tabId, hidden ? 'hidden' : 'shown', hostname);
  return { hidden };
}

// ---- lifecycle (SPEC 3.4) ----

async function onTabRemoved(tabId) {
  const stored = await chrome.storage.session.get(null);
  const keys = keysForTab(stored, tabId);
  if (keys.length) await chrome.storage.session.remove(keys);
}

async function onTabReplaced(addedTabId, removedTabId) {
  const stored = await chrome.storage.session.get(null);
  const { set, remove } = moveTabKeys(stored, removedTabId, addedTabId);
  if (Object.keys(set).length) await chrome.storage.session.set(set);
  if (remove.length) await chrome.storage.session.remove(remove);
  await refreshBadge(addedTabId);
}

async function onPermissionsRemoved(origins) {
  const hostnames = new Set((origins ?? []).map(hostnameFromOrigin).filter(Boolean));
  if (hostnames.size) {
    await chrome.storage.local.remove([...hostnames].map(rememberKey));
    const stored = await chrome.storage.session.get(null);
    for (const hostname of hostnames) {
      for (const { key, tabId } of tabsForHostname(stored, hostname)) {
        await chrome.storage.session.remove(key);
        await chrome.tabs.sendMessage(tabId, { type: 'restore' }, { frameId: 0 }).catch(ignore);
        await setBadge(tabId, 'shown');
      }
    }
  }
  await reconcile();
}

// ---- listeners: synchronous, top level ----

chrome.action.onClicked.addListener((tab) => {
  try {
    onActionClicked(tab);
  } catch (err) {
    log('click failed', err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'hello' || sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) return false;
  onHello(sender.tab.id, sender.url ?? sender.tab.url).then(sendResponse, (err) => {
    log('hello failed', err);
    sendResponse({ hidden: false });
  });
  return true; // async response
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && !changeInfo.status) return;
  (async () => {
    // A new document drops the page-only marker (SPEC 3.3).
    if (changeInfo.status === 'loading') await chrome.storage.session.remove(pageOnlyKey(tabId));
    // Chrome clears per-tab badges on cross-document navigation (SPEC 7).
    await refreshBadge(tabId, tab.url);
  })().catch(log);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  onTabRemoved(tabId).catch(log);
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  onTabReplaced(addedTabId, removedTabId).catch(log);
});

chrome.permissions.onAdded.addListener(() => {
  reconcile().catch(log);
});

chrome.permissions.onRemoved.addListener(({ origins }) => {
  onPermissionsRemoved(origins).catch(log);
});

chrome.runtime.onInstalled.addListener(() => {
  reconcile().catch(log);
  pruneRemembered().catch(log);
});

chrome.runtime.onStartup.addListener(() => {
  reconcile().catch(log);
  pruneRemembered().catch(log);
});
