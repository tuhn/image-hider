// Image Hider content script (classic script). Behaviour: docs/SPEC.md sections 4 and 5.
// Phase 3 minimum: state handshake and the <html> attribute. The hiding stylesheet arrives in Phase 4.
//
// Two ways in:
// - registered at document_start (approach C, SPEC 5): apply synchronously, then `hello`; restore if the SW says shown.
// - injected by a click: the SW first sets `globalThis.__imageHiderBoot`, then this file applies immediately.
(() => {
  const ATTR = 'data-image-hider';
  const INSTANCE = '__imageHiderInstance';

  function log(...args) {
    try {
      if (!('update_url' in chrome.runtime.getManifest())) console.warn('[image-hider]', ...args);
    } catch {
      // orphaned runtime: stay silent
    }
  }

  // One instance per page: a new one (re-injection, or after an extension reload) replaces the old.
  try {
    globalThis[INSTANCE]?.destroy();
  } catch (err) {
    log('destroy of previous instance failed', err);
  }

  const boot = globalThis.__imageHiderBoot;
  delete globalThis.__imageHiderBoot;

  let hidden = false;
  let destroyed = false;

  function apply() {
    hidden = true;
    document.documentElement?.setAttribute(ATTR, 'on');
  }

  function restore() {
    hidden = false;
    document.documentElement?.removeAttribute(ATTR);
  }

  function hello() {
    let reply;
    try {
      reply = chrome.runtime.sendMessage({ type: 'hello' });
    } catch (err) {
      log('hello failed', err);
      restore();
      return;
    }
    reply.then(
      (res) => {
        if (destroyed) return;
        if (res?.hidden === true) apply();
        else restore();
      },
      (err) => {
        log('hello rejected', err);
        if (!destroyed) restore(); // default is shown
      },
    );
  }

  function onMessage(msg, _sender, sendResponse) {
    try {
      switch (msg?.type) {
        case 'apply':
          apply();
          break;
        case 'restore':
          restore();
          break;
        case 'getState':
          break;
        default:
          return false;
      }
      sendResponse({ hidden });
    } catch (err) {
      log('message failed', err);
    }
    return false;
  }

  function onPageShow(event) {
    try {
      if (event.persisted) hello(); // back/forward cache restore: re-query state (SPEC 3.3)
    } catch (err) {
      log('pageshow failed', err);
    }
  }

  const instance = {
    destroy() {
      destroyed = true;
      restore();
      removeEventListener('pageshow', onPageShow, true);
      try {
        chrome.runtime.onMessage.removeListener(onMessage);
      } catch {
        // orphaned runtime
      }
      if (globalThis[INSTANCE] === instance) delete globalThis[INSTANCE];
    },
  };
  globalThis[INSTANCE] = instance;

  try {
    chrome.runtime.onMessage.addListener(onMessage);
    addEventListener('pageshow', onPageShow, true);
    apply();
    if (!boot?.hidden) hello();
  } catch (err) {
    log('start failed', err);
  }
})();
