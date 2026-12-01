// Image Hider service worker (ES module). Behaviour: docs/SPEC.md sections 2, 3, 6, 7.
// Rules: no module-level state (everything lives in chrome.storage.session), all event listeners
// registered synchronously at top level.
import { BADGE_COLOR, badgeFor } from './lib/badge.js';
import { contentScriptMatches, hostnameFromOrigin, originsFor } from './lib/origins.js';
import { CONTENT_FILES, SCRIPT_ID, reconcileAction, registrationFor } from './lib/registration.js';
import { keysForTab, moveTabKeys, pageOnlyKey, stateKey, tabsForHostname, toggleDirection } from './lib/state.js';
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

/** Badge mode from stored state: state key wins, then page-only marker, else shown. */
async function storedMode(tabId, url) {
  const hostname = hostnameOf(url);
  const key = hostname ? stateKey(tabId, hostname) : null;
  const marker = pageOnlyKey(tabId);
  const stored = await chrome.storage.session.get(key ? [key, marker] : [marker]);
  if (key && stored[key]) return ['hidden', hostname];
  if (stored[marker]) return ['pageOnly'];
  return ['shown'];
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

async function turnOff(tabId, hostname) {
  const keys = [pageOnlyKey(tabId)];
  if (hostname) keys.push(stateKey(tabId, hostname));
  await chrome.storage.session.remove(keys);
  await chrome.tabs.sendMessage(tabId, { type: 'restore' }, { frameId: 0 }).catch(ignore);
  await setBadge(tabId, 'shown');
}

async function turnOn(tabId, hostname, grantedPromise, contentHiddenPromise) {
  const [granted, contentHidden] = await Promise.all([grantedPromise, contentHiddenPromise]);
  // A live content script that is hidden without stored state (e.g. after a tab replacement race): toggle OFF.
  if (contentHidden) return turnOff(tabId, hostname);

  // Step 3: the tab may have closed or navigated while the prompt was open.
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || hostnameOf(tab.url) !== hostname) return;

  const key = granted ? stateKey(tabId, hostname) : pageOnlyKey(tabId);
  await chrome.storage.session.set({ [key]: true });
  if (granted) await reconcile().catch(log);
  if (!(await injectHidden(tabId))) {
    await chrome.storage.session.remove(key);
    await showUnavailable(tabId);
    return;
  }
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

  // The click gesture survives exactly one callback-form extension API call (SPEC 3.1, B3):
  // read state with the callback form, then call permissions.request synchronously inside it.
  chrome.storage.session.get([key, marker], (stored) => {
    if (chrome.runtime.lastError) {
      log('state read failed', chrome.runtime.lastError.message);
      return;
    }
    if (toggleDirection({ stateKey: !!stored[key], pageOnly: !!stored[marker] }) === 'off') {
      withTabLock(tabId, () => turnOff(tabId, hostname));
      return;
    }
    const granted = chrome.permissions.request({ origins: originsFor(hostname) }).then(
      (ok) => ok === true,
      () => false, // a rejection counts as denied
    );
    const contentHidden = chrome.tabs
      .sendMessage(tabId, { type: 'getState' }, { frameId: 0 })
      .then((r) => r?.hidden === true, () => false);
    withTabLock(tabId, () => turnOn(tabId, hostname, granted, contentHidden));
  });
}

// ---- content script hello (SPEC 3.3, 7) ----

async function onHello(tabId, url) {
  const hostname = hostnameOf(url);
  // A hello comes only from the registered document_start run, i.e. a new document.
  await chrome.storage.session.remove(pageOnlyKey(tabId));
  let hidden = false;
  if (hostname) {
    const key = stateKey(tabId, hostname);
    hidden = (await chrome.storage.session.get(key))[key] === true;
  }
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
});

chrome.runtime.onStartup.addListener(() => {
  reconcile().catch(log);
});
