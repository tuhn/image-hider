// Image Hider content script (classic script). Behaviour: docs/SPEC.md sections 4 and 5.
// Needs lib/media-hosts.js, lib/css-image.js, lib/size-threshold.js, lib/gray.js and content/hider-css.js first
// (globalThis.__imageHider).
//
// Two ways in:
// - registered at document_start (approach C, SPEC 5): apply synchronously, then `hello`; restore if the SW says shown.
// - injected by a click: the SW first sets `globalThis.__imageHiderBoot`, then this file applies immediately.
//
// While hidden ("a session"): one adopted stylesheet per tree (document + every open shadow root) paints media gray;
// a JS scan marks elements whose CSS background is an image (`data-ih-bg*`) and media iframes (`data-ih-frame`);
// playing videos are paused and marked (`data-ih-paused`). Until the first full scan ends, a blanket sheet keeps
// every background image unpainted. With a size threshold (SPEC 4.1), a ResizeObserver marks targets at or under it
// `data-ih-small*`, which the stylesheet leaves alone. The gray shade (SPEC 4.2) is baked into the main sheet's text
// and replaced in place when the setting changes. Restore removes all of it.
(() => {
  const ATTR = 'data-image-hider';
  const INSTANCE = '__imageHiderInstance';
  const MARK = {
    bg: 'data-ih-bg',
    before: 'data-ih-bg-before',
    after: 'data-ih-bg-after',
    frame: 'data-ih-frame',
    paused: 'data-ih-paused',
    small: 'data-ih-small',
    smallBefore: 'data-ih-small-before',
    smallAfter: 'data-ih-small-after',
  };
  const SMALL_MARKS = [MARK.small, MARK.smallBefore, MARK.smallAfter];
  const SMALL_SELECTOR = SMALL_MARKS.map((a) => `[${a}]`).join(',');
  const MARKS = Object.values(MARK);
  const MARK_SELECTOR = MARKS.map((a) => `[${a}]`).join(',');
  const OBSERVED_ATTRS = ['class', 'style', 'src', 'srcset', 'poster'];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // Elements that never paint a CSS background of their own.
  const SKIP = new Set(['head', 'script', 'style', 'link', 'meta', 'title', 'base', 'noscript', 'template', 'br', 'wbr', 'source', 'track']);

  const CHUNK_MS = 10; // SPEC 8: under 50 ms main-thread blocking per chunk
  const IDLE_TIMEOUT_MS = 200; // SPEC 4
  const DEBOUNCE_MS = 100; // SPEC 4: observer callbacks
  const RESIZE_DEBOUNCE_MS = 200;
  const MAX_PAUSES = 5; // per video per second, then stop fighting the page (SPEC 4)
  const PAUSE_WINDOW_MS = 1000;

  function log(...args) {
    try {
      if (!('update_url' in chrome.runtime.getManifest())) console.warn('[image-hider]', ...args);
    } catch {
      // orphaned runtime: stay silent
    }
  }

  /** SPEC 8: the content script must not throw on any page. */
  const guard =
    (fn) =>
    (...args) => {
      try {
        return fn(...args);
      } catch (err) {
        log(err);
        return undefined;
      }
    };

  // One instance per page: a new one (re-injection, or after an extension reload) replaces the old.
  try {
    globalThis[INSTANCE]?.destroy();
  } catch (err) {
    log('destroy of previous instance failed', err);
  }

  const boot = globalThis.__imageHiderBoot;
  delete globalThis.__imageHiderBoot;

  const lib = (globalThis.__imageHider ??= {});
  // Version skew: a content file list from another version (a registration not yet reconciled, or an old service
  // worker still running after the files changed on disk) can leave out a lib this file needs. Fall back instead of
  // throwing (SPEC 8): no size threshold and the default gray, so hiding still works.
  lib.size ??= {
    KEY: 'minSize',
    DEFAULT: Object.freeze({ width: 0, height: 0 }),
    normalize: () => ({ width: 0, height: 0 }),
    isActive: () => false,
    isLarge: () => true,
  };
  lib.gray ??= {
    KEY: 'grayColor',
    DEFAULT: '#808080',
    normalize: () => '#808080',
    invertAmount: () => '0.5029',
  };
  let destroyed = false;
  /** Non-null while hidden. */
  let session = null;
  /** SPEC 4.1, from chrome.storage.local. Until it is read, no threshold: everything is hidden. */
  let threshold = lib.size.DEFAULT;
  const sized = () => lib.size.isActive(threshold);
  /** SPEC 4.2, from chrome.storage.local. Until it is read, the default gray. */
  let gray = lib.gray.DEFAULT;

  let mainSheet;
  let blanketSheet;
  try {
    mainSheet = new CSSStyleSheet();
    mainSheet.replaceSync(lib.css.main(gray));
    blanketSheet = new CSSStyleSheet();
    blanketSheet.replaceSync(lib.css.blanket);
  } catch (err) {
    log('stylesheet setup failed', err);
  }
  const ours = (sheet) => sheet === mainSheet || sheet === blanketSheet;

  // ---- stylesheets per tree ----

  function adopt(s, root) {
    const want = s.blanket ? [mainSheet, blanketSheet] : [mainSheet];
    const current = root.adoptedStyleSheets;
    const present = current.filter(ours);
    if (present.length === want.length && want.every((x) => present.includes(x))) return;
    root.adoptedStyleSheets = [...current.filter((x) => !ours(x)), ...want];
  }

  function unadopt(root) {
    const current = root.adoptedStyleSheets;
    if (current.some(ours)) root.adoptedStyleSheets = current.filter((x) => !ours(x));
  }

  /** Re-assert after the page replaced an adoptedStyleSheets array or the html attribute (SPEC 4). */
  function reassert(s) {
    for (const root of s.roots.keys()) adopt(s, root);
    const html = document.documentElement;
    if (html && html.getAttribute(ATTR) !== 'on') html.setAttribute(ATTR, 'on');
  }

  // ---- marks ----

  function setMark(s, el, attr, on) {
    if (on) {
      if (!el.hasAttribute(attr)) el.setAttribute(attr, '');
      s.marked.add(el);
    } else if (el.hasAttribute(attr)) {
      el.removeAttribute(attr);
    }
  }

  // ---- video (SPEC 4 video row) ----

  function pauseVideo(s, v) {
    if (v.paused || s.gaveUp.has(v) || v.hasAttribute(MARK.small)) return;
    const now = performance.now();
    const recent = (s.pauses.get(v) ?? []).filter((t) => now - t < PAUSE_WINDOW_MS);
    if (recent.length >= MAX_PAUSES) {
      s.gaveUp.add(v); // the page keeps restarting it: let it play
      return;
    }
    recent.push(now);
    s.pauses.set(v, recent);
    v.pause();
    setMark(s, v, MARK.paused, true);
  }

  // ---- trees: document and open shadow roots ----

  function attachRoot(s, root) {
    if (s.roots.has(root)) return;
    adopt(s, root);
    const mo = new MutationObserver(guard((records) => onMutations(s, records)));
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: OBSERVED_ATTRS });
    // Media events are not composed: one capture listener per tree.
    root.addEventListener('play', s.onPlay, { capture: true, signal: s.ac.signal });
    s.roots.set(root, mo);
  }

  // ---- scanning ----

  function* walk(root) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node = root.nodeType === Node.ELEMENT_NODE ? root : tw.nextNode();
    while (node) {
      yield node;
      node = tw.nextNode();
    }
  }

  function pseudoHasImage(el, pseudo) {
    const ps = getComputedStyle(el, pseudo);
    const content = ps.content;
    if (content === 'none' || content === 'normal') return false; // no pseudo box
    return lib.hasImageUrl(ps.backgroundImage);
  }

  /** SPEC 4.1: a pseudo's own used size. A size Chrome does not resolve to px counts as large (hidden). */
  function pseudoSmall(el, pseudo) {
    const ps = getComputedStyle(el, pseudo);
    const w = parseFloat(ps.width);
    const h = parseFloat(ps.height);
    return Number.isFinite(w) && Number.isFinite(h) && !lib.size.isLarge(w, h, threshold);
  }

  /** Read phase: decide what an element needs. Writes happen after the chunk's reads (no style thrash). */
  function inspect(s, item, el, out) {
    if (el.shadowRoot) {
      attachRoot(s, el.shadowRoot);
      s.queue.push({ gen: walk(el.shadowRoot), full: item.full });
    }
    const tag = el.localName;
    if (el.namespaceURI === SVG_NS) {
      // SVG <image> is hidden by CSS (only its size is tracked); other SVG content has no CSS background
      if (tag === 'image') out.push({ el, track: true });
      if (tag !== 'svg') return;
    } else if (SKIP.has(tag)) {
      return;
    }
    if (tag === 'video') {
      out.push({ el, pause: !el.paused, track: true });
      return;
    }
    if (tag === 'img' || (tag === 'input' && el.type === 'image')) {
      out.push({ el, track: true }); // the gray filter covers the box
      return;
    }
    if (tag === 'iframe') {
      const media = lib.isMediaFrameUrl(el.src);
      out.push({ el, frame: media, track: media });
      if (media) return;
    }
    const d = {
      el,
      bg: lib.hasImageUrl(getComputedStyle(el).backgroundImage),
      before: pseudoHasImage(el, '::before'),
      after: pseudoHasImage(el, '::after'),
    };
    d.track = d.bg || d.before || d.after;
    d.beforeSmall = d.before && sized() && pseudoSmall(el, '::before');
    d.afterSmall = d.after && sized() && pseudoSmall(el, '::after');
    out.push(d);
  }

  function write(s, d) {
    if ('frame' in d) setMark(s, d.el, MARK.frame, d.frame);
    if ('bg' in d) {
      setMark(s, d.el, MARK.bg, d.bg);
      setMark(s, d.el, MARK.before, d.before);
      setMark(s, d.el, MARK.after, d.after);
      setMark(s, d.el, MARK.smallBefore, d.beforeSmall);
      setMark(s, d.el, MARK.smallAfter, d.afterSmall);
    }
    if (d.pause) pauseVideo(s, d.el);
    if (d.track) track(s, d.el, d);
    else untrack(s, d.el);
  }

  // ---- size threshold (SPEC 4.1) ----

  /** Observed while a threshold is set. `info` says which pseudos carry an image (their size is read on resize). */
  function track(s, el, info) {
    if (!s.ro) return;
    const known = s.cands.has(el);
    s.cands.set(el, { before: !!info.before, after: !!info.after });
    if (!known) s.ro.observe(el); // the first notification comes before the next paint
  }

  function untrack(s, el) {
    if (!s.cands.delete(el)) return;
    s.ro?.unobserve(el);
    for (const a of SMALL_MARKS) el.removeAttribute(a);
  }

  /** ResizeObserver callback: runs after layout, before paint, so a large target is never painted unhidden. */
  function onResize(s, entries) {
    if (session !== s || !sized()) return;
    const decisions = [];
    for (const e of entries) {
      const el = e.target;
      const c = s.cands.get(el);
      if (!c) continue;
      if (!el.isConnected) {
        untrack(s, el);
        continue;
      }
      const box = e.borderBoxSize?.[0];
      const w = box ? box.inlineSize : e.contentRect.width;
      const h = box ? box.blockSize : e.contentRect.height;
      decisions.push({
        el,
        small: !lib.size.isLarge(w, h, threshold),
        beforeSmall: c.before && pseudoSmall(el, '::before'),
        afterSmall: c.after && pseudoSmall(el, '::after'),
      });
    }
    for (const d of decisions) {
      setMark(s, d.el, MARK.small, d.small);
      setMark(s, d.el, MARK.smallBefore, d.beforeSmall);
      setMark(s, d.el, MARK.smallAfter, d.afterSmall);
      if (d.el.localName !== 'video') continue;
      if (!d.small) pauseVideo(s, d.el);
      else if (d.el.hasAttribute(MARK.paused)) {
        // paused by this extension, now at or under the threshold: hand it back
        d.el.removeAttribute(MARK.paused);
        d.el.play()?.catch(() => {});
      }
    }
  }

  /** Threshold read or changed: rebuild the observer, then re-collect every target with a full scan. */
  function resetSizing(s) {
    s.ro?.disconnect();
    s.ro = sized() ? new ResizeObserver(guard((entries) => onResize(s, entries))) : null;
    s.cands.clear();
    if (!s.ro) {
      for (const root of s.roots.keys()) {
        for (const el of root.querySelectorAll(SMALL_SELECTOR)) for (const a of SMALL_MARKS) el.removeAttribute(a);
        for (const v of root.querySelectorAll('video')) pauseVideo(s, v);
      }
    }
    if (s.fullStarted) startFullScan(s); // else the first full scan is still to come
  }

  function setThreshold(value) {
    const t = lib.size.normalize(value);
    if (t.width === threshold.width && t.height === threshold.height) return;
    threshold = t;
    if (session && !destroyed) resetSizing(session);
  }

  // ---- gray shade (SPEC 4.2) ----

  /** The adopted sheet is shared by every tree, so replacing its text recolours the whole page at once. */
  function setGray(value) {
    const g = lib.gray.normalize(value);
    if (g === gray) return;
    gray = g;
    mainSheet?.replaceSync(lib.css.main(gray));
  }

  // ---- settings (chrome.storage.local) ----

  const onStorageChanged = guard((changes, area) => {
    if (area !== 'local' || destroyed) return;
    if (lib.size.KEY in changes) setThreshold(changes[lib.size.KEY].newValue);
    if (lib.gray.KEY in changes) setGray(changes[lib.gray.KEY].newValue);
  });

  function loadSettings() {
    try {
      chrome.storage.onChanged.addListener(onStorageChanged);
      chrome.storage.local.get([lib.size.KEY, lib.gray.KEY]).then(
        guard((items) => {
          if (destroyed) return;
          setGray(items[lib.gray.KEY]);
          setThreshold(items[lib.size.KEY]);
        }),
        guard((err) => log('reading settings failed', err)),
      );
    } catch (err) {
      log('settings unavailable', err); // orphaned runtime: hide everything, default gray
    }
  }

  function runChunk(s) {
    s.idle = null;
    if (session !== s) return;
    const start = performance.now();
    reassert(s);
    const decisions = [];
    while (s.queue.length && performance.now() - start < CHUNK_MS) {
      const item = s.queue[0];
      const next = item.gen.next();
      if (next.done) s.queue.shift();
      else if (next.value.isConnected) inspect(s, item, next.value, decisions);
    }
    for (const d of decisions) if (d.el.isConnected) write(s, d);

    if (s.fullRunning && !s.queue.some((i) => i.full)) {
      s.fullRunning = false;
      if (s.blanket) {
        s.blanket = false; // SPEC 5: first full scan done, real backgrounds are marked now
        for (const root of s.roots.keys()) adopt(s, root);
      }
      if (s.fullAgain) {
        s.fullAgain = false;
        startFullScan(s);
      }
    }
    schedule(s);
  }

  function schedule(s) {
    if (s.idle || !s.queue.length || session !== s) return;
    const run = guard(() => runChunk(s));
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
      s.idle = () => cancelIdleCallback(id);
    } else {
      const id = setTimeout(run, 0);
      s.idle = () => clearTimeout(id);
    }
  }

  function startFullScan(s) {
    if (s.fullRunning) {
      s.fullAgain = true; // styles changed under a running scan: go again once it ends
      return;
    }
    s.fullStarted = true;
    s.fullRunning = true;
    s.dirty.clear(); // covered by the full walk
    s.queue = s.queue.filter((i) => i.full);
    s.queue.push({ gen: walk(document), full: true });
    schedule(s);
  }

  /** Debounced full rescan: stylesheet load, <style> change, window load, resize (SPEC 4). */
  function requestFullScan(s, delay = DEBOUNCE_MS) {
    if (!s.fullStarted) return; // the first full scan is still to come and will see everything
    clearTimeout(s.fullTimer);
    s.fullTimer = setTimeout(guard(() => session === s && startFullScan(s)), delay);
  }

  const isStyleNode = (n) => n.localName === 'style' || (n.localName === 'link' && /\bstylesheet\b/i.test(n.rel ?? ''));

  function onMutations(s, records) {
    if (session !== s || !s.fullStarted) return;
    let full = false;
    for (const r of records) {
      if (r.type === 'attributes') {
        s.dirty.add(r.target);
        continue;
      }
      if (r.target.localName === 'style') full = true; // <style> text replaced
      for (const n of r.addedNodes) {
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        if (n.localName === 'style') full = true; // a <link> rescans on its load event instead
        s.dirty.add(n);
      }
      for (const n of r.removedNodes) if (n.nodeType === Node.ELEMENT_NODE && isStyleNode(n)) full = true;
    }
    if (full) requestFullScan(s);
    if (s.dirty.size && !s.dirtyTimer) {
      s.dirtyTimer = setTimeout(guard(() => flushDirty(s)), DEBOUNCE_MS);
    }
  }

  /** Changed subtrees only (SPEC 4): one walk per topmost changed node. */
  function flushDirty(s) {
    s.dirtyTimer = 0;
    if (session !== s) return;
    const nodes = new Set([...s.dirty].filter((n) => n.isConnected));
    s.dirty.clear();
    for (const n of nodes) {
      let covered = false;
      for (let p = n.parentNode; p && !covered; p = p.parentNode) covered = nodes.has(p);
      if (!covered) s.queue.push({ gen: walk(n), full: false });
    }
    schedule(s);
  }

  // ---- apply / restore ----

  function apply() {
    if (session) {
      reassert(session);
      return;
    }
    if (!mainSheet) return;
    const s = {
      ac: new AbortController(),
      roots: new Map(), // tree root -> MutationObserver
      marked: new Set(),
      blanket: true,
      queue: [], // { gen, full }
      fullStarted: false,
      fullRunning: false,
      fullAgain: false,
      dirty: new Set(),
      dirtyTimer: 0,
      fullTimer: 0,
      idle: null,
      pauses: new WeakMap(),
      gaveUp: new WeakSet(),
      onPlay: null,
      ro: null, // ResizeObserver while a size threshold is set (SPEC 4.1)
      cands: new Map(), // tracked element -> { before, after }: which pseudos carry an image
    };
    session = s;
    s.onPlay = guard((e) => {
      if (session === s && e.target?.localName === 'video') pauseVideo(s, e.target);
    });
    const signal = s.ac.signal;

    if (sized()) s.ro = new ResizeObserver(guard((entries) => onResize(s, entries)));
    document.documentElement?.setAttribute(ATTR, 'on');
    attachRoot(s, document);
    for (const v of document.querySelectorAll('video')) pauseVideo(s, v);

    document.addEventListener(
      'load',
      guard((e) => isStyleNode(e.target) && requestFullScan(s)),
      { capture: true, signal },
    );
    addEventListener('load', guard(() => requestFullScan(s)), { signal });
    addEventListener(
      'resize',
      guard(() => requestFullScan(s, RESIZE_DEBOUNCE_MS)),
      { passive: true, signal },
    );
    const first = guard(() => session === s && startFullScan(s));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first, { once: true, signal });
    else first();
  }

  function restore() {
    const s = session;
    session = null;
    if (s) {
      s.ac.abort(); // every listener this session added
      s.ro?.disconnect();
      s.cands.clear();
      s.idle?.();
      clearTimeout(s.dirtyTimer);
      clearTimeout(s.fullTimer);
      s.queue = [];
      s.dirty.clear();
      const videos = [];
      for (const el of s.marked) {
        if (el.hasAttribute(MARK.paused)) videos.push(el);
        for (const a of MARKS) el.removeAttribute(a);
      }
      s.marked.clear();
      for (const [root, mo] of s.roots) {
        mo.disconnect();
        unadopt(root);
        for (const el of root.querySelectorAll(MARK_SELECTOR)) for (const a of MARKS) el.removeAttribute(a);
      }
      s.roots.clear();
      document.documentElement?.removeAttribute(ATTR);
      // Resume only what this extension paused; a rejected play() is the page's business.
      for (const v of videos) v.play()?.catch(() => {});
    }
    document.documentElement?.removeAttribute(ATTR);
  }

  // ---- messaging ----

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
      guard((res) => {
        if (destroyed) return;
        if (res?.hidden === true) apply();
        else restore();
      }),
      guard((err) => {
        log('hello rejected', err);
        if (!destroyed) restore(); // default is shown
      }),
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
      sendResponse({ hidden: session !== null });
    } catch (err) {
      log('message failed', err);
    }
    return false;
  }

  const onPageShow = guard((event) => {
    if (event.persisted) hello(); // back/forward cache restore: re-query state (SPEC 3.3)
  });

  const instance = {
    destroy() {
      destroyed = true;
      restore();
      removeEventListener('pageshow', onPageShow, true);
      try {
        chrome.runtime.onMessage.removeListener(onMessage);
        chrome.storage.onChanged.removeListener(onStorageChanged);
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
    loadSettings();
    apply();
    if (!boot?.hidden) hello();
  } catch (err) {
    log('start failed', err);
  }
})();
