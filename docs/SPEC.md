# SPEC: Image Hider

Status: v1, approved 2026-12-01; size threshold (4.1) approved 2026-12-02; remembered sites (3.5) and gray shade (4.2)
requested by the owner 2026-12-03. Owner: Tu. Changes to this file need owner approval.
Rationale for decisions marked (Bn) is in [PLAN.md](PLAN.md) section B.

## 1. Goal
One click on the toolbar icon toggles "hide images" for the current tab and current hostname.
Hidden media is painted solid gray (`#808080` by default, 4.2) in place. Layout (size, position, flow) does not change.
A site that had images hidden last time is hidden again when it is opened (3.5).

Two settings, on the options page: a size threshold, so only media larger than it is hidden (4.1), and the shade of
gray (4.2).

Non-goals (v1): popup UI, other settings, per-site settings beyond the remembered on/off of 3.5, per-element reveal, sync across devices, Firefox/Safari,
blocking network downloads of images (images still load, they are only covered).

## 2. Terms
- **Hostname**: `new URL(tab.url).hostname`, exact match. `a.example.com` and `example.com` are different.
  Ports and http/https share one hostname state (`localhost:3000` and `localhost:8080` are the same).
- **State key**: `${tabId}|${hostname}`, one top-level `storage.session` entry per key. Value `true` = hidden,
  `false` = shown. Absent = not decided yet in this tab: the remembered site decides (3.5).
- **Remembered site**: `hidden-site|${hostname}`, one top-level `storage.local` entry per hostname. Value `true` = the
  last toggle on that hostname turned hiding on. Absent = shown.
- **Page-only marker**: `page-only|${tabId}`, set by the deny path (3.1). Never used to re-apply hiding.
- **Scriptable URL**: `http:` or `https:`, excluding `chromewebstore.google.com` and `chrome.google.com/webstore*`.
  An undefined `tab.url` and everything else is non-scriptable. A failed injection on a scriptable URL
  (error page, PDF viewer, policy-blocked host) is treated as non-scriptable.
- **Origins of a hostname**: `["http://<hostname>/*", "https://<hostname>/*"]`. Never `*://<hostname>/*`:
  Chrome rejects it against the two separate optional patterns in section 6 (B2).

## 3. User flows
### 3.1 Toggle (icon click)
The handler must call `chrome.permissions.request` inside the click gesture. The gesture survives exactly one
extension-API callback, so the only async step allowed before `request` is one callback-form read (B3):
`chrome.storage.session.get(keys, cb)` reading the state key and page-only marker, then decide in `cb`.
No `permissions.contains` (`request` resolves `true` without a prompt when already granted).

Toggle direction: hidden if the state key or page-only marker is set, or the content script reports hidden.

ON (currently shown):
1. URL not scriptable: no-op, badge `-` and title "Image Hider is not available on this page" for 2 s, then clear both.
2. `permissions.request({origins})` for the hostname. A rejection counts as denied.
3. After it resolves, re-read the tab. If it closed or its hostname changed, stop without injecting or persisting.
4. Granted: persist the state key, reconcile the registration (section 6), inject into the current tab now
   (`injectImmediately: true`) and apply. After a successful injection, remember the site (3.5; not in incognito).
   Badge `ON`, title "Images hidden on <hostname>. Click to show".
5. Denied: hide the current page only via `activeTab` + `scripting.executeScript`. Set the page-only marker, not the state key.
   Badge `ON`, title "Hidden for this page only (no site access, will not survive reload)".

If the Phase 3 probe shows the gesture does not survive the callback, the fallback is: call `request` first, then
read state. Consequence: turning OFF a page-only page shows the permission prompt again (add to section 11).

### 3.2 Toggle OFF
Remove the page-only marker; if the tab has a state key for the hostname, set it to `false` (a page-only page has none and
keeps none). Forget the remembered site (3.5; not in incognito). Tell the content script to restore, clear badge, title
"Click to hide images". Do not revoke the host permission.

### 3.3 Reload / navigation in the same tab
- Reload or same-hostname navigation: state persists, hiding re-applied automatically.
- Navigate to a different hostname: that hostname's own key in this tab decides; without one, the remembered site (3.5).
  Returning to a previously hidden hostname in the same tab hides again.
- Any new document removes the page-only marker (it reports in via `hello`, or `tabs.onUpdated` status `loading`).
- SPA route changes (pushState): no state change, new DOM nodes handled by the observer.
- Back/forward cache restore (`pageshow` with `persisted`): re-query state and re-apply/restore.

### 3.4 Tab and extension lifecycle
- Tab closed: delete all keys for that tabId (`tabs.onRemoved`).
- Tab replaced (prerender/discard, `tabs.onReplaced(addedTabId, removedTabId)`): move keys to the new tabId.
- Duplicated or reopened tab: new tabId, follows the remembered sites (3.5).
- Host permission removed (`permissions.onRemoved`): delete that hostname's keys and remembered site, tell its tabs to restore,
  clear badges, reconcile. On `onInstalled` and `onStartup`, forget remembered sites whose origins are no longer granted.
- Browser restart, extension reload, update or disable: `storage.session` is cleared, so every tab's own state is gone.
  `storage.local` is kept: remembered sites (3.5) load hidden again, everything else starts shown.
  Pages still hidden by an orphaned content script are taken over by the next injection (section 4) and toggle OFF on the next click.

### 3.5 Remembered sites
- The last toggle on a hostname with site access is remembered: ON (granted path, 3.1 step 4) sets the remembered site,
  OFF (3.2) removes it. The deny path (page only) never remembers: without site access nothing could hide the next page.
- When a tab loads its first document on a hostname (no state key yet), the SW answers the content script's `hello`
  from the remembered site and stores that answer as the tab's state key (`true` or `false`). From then on the tab
  keeps its own state for that hostname as before, so a toggle in one tab does not change other open tabs, also
  across their reloads (criterion 4). New tabs, tabs visiting the hostname for the first time, and every tab after a
  browser restart follow the remembered site.
- Badge on navigation (section 7) uses the same rule without storing anything: state key, else remembered site,
  else page-only marker.
- Incognito tabs (spanning mode shares `storage.local`) follow remembered sites but never add or remove one, so
  incognito browsing leaves no hostnames on disk.
- Only works on hostnames with site access: that is where the registered content script runs (section 6).

## 4. What gets hidden and how
Content script sets `data-image-hider="on"` on `<html>` and adds one constructable stylesheet to
`document.adoptedStyleSheets` and to every open shadow root (B4). It is removed on OFF and re-asserted on each scan
if the page replaced the array. Selectors use raised specificity; the sheet still loses to a page's inline `!important`.
CSS text lives in `extension/content/hider-css.js`.

Gray = the gray shade setting (4.2), `#808080` by default; below, `#808080` stands for it.
"Gray filter" = `filter: brightness(0) invert(0.5029) !important; background-color: #808080 !important`
(transparent areas also become gray; the invert amount follows the shade, 4.2). All targets get `transition: none !important` while hidden.

| Target | Selector / detection | Technique |
|---|---|---|
| `<img>` (incl. inside `<picture>`), `<input type=image>`, SVG `<image>` | CSS selector. `<picture>` itself is not styled: `filter` would make it a containing block and move positioned children (B5) | Gray filter. On SVG `<image>`, `background-color` has no effect, so transparent areas stay transparent (B6) |
| `<video>` incl. `poster` | CSS selector | Gray filter. Pause playing videos, mark `data-ih-paused`; on show resume only marked ones (`play()` rejection ignored). While hidden, a `play` event (capture phase, on document and each open shadow root) pauses the video and marks it. At most 5 pauses per second per video, then stop fighting the page. |
| CSS `background-image` with `url()` or `image-set()` containing url (including `data:` URLs), on elements and `::before`/`::after` | JS scan via `getComputedStyle`; mark `data-ih-bg`, `data-ih-bg-before`, `data-ih-bg-after` | `background-size: 0 0 !important; background-color: #808080 !important` for the marked element/pseudo. Computed `background-image` stays the page's own, so rescans stay correct (B9). Pure gradients are not touched. |
| `<iframe>` from media hosts | `src` matches an entry (host + optional path prefix) in `extension/lib/media-hosts.js`: YouTube incl. nocookie, Vimeo player, Dailymotion, Facebook video plugin, TikTok embed, Twitch player/clips, Spotify embed, Instagram embed. Mark `data-ih-frame` | Gray filter on the iframe element. Non-media iframes (maps, payments, forms, chat) untouched. |

Dynamic content: one `MutationObserver` per tree (document and each open shadow root) on `childList`, `subtree`, and
attributes `class`, `style`, `src`, `srcset`, `poster`. Background rescans: changed subtrees only, plus a full rescan on
stylesheet `load`, `<style>` change, window `load` and debounced `resize`.
Scans are batched with `requestIdleCallback` (timeout 200 ms, fallback `setTimeout`), observer callbacks debounced 100 ms.

Double injection: one instance per page, kept on `globalThis` with `destroy()`. A new instance (re-injection, or after an
extension reload left an orphan) destroys the old one first.

Restore (OFF) must remove: the html attribute, all `data-ih-*` marks, adopted stylesheets, listeners, observers,
and resume extension-paused videos. Page must be pixel-identical to a never-hidden load (except video playback position,
and page CSS transitions, which may animate once after OFF).

### 4.1 Size threshold
- Setting: width W and height H in CSS px, whole numbers 0..10000, stored as `minSize: {width, height}` in
  `chrome.storage.local` (one global value, not per site, never synced). Missing or invalid = `0 x 0`.
  Code: `extension/lib/size-threshold.js`.
- `0 x 0` (default) = no threshold: everything in the table above is hidden, exactly as without this setting.
- Otherwise a target is hidden only if its rendered border box is wider than W **and** taller than H
  (strictly; transforms ignored). Equal or thinner on either side = left as the page paints it.
  Applies to every row of the table: `<img>`, `<input type=image>`, SVG `<image>`, `<video>`, media iframes,
  and CSS backgrounds (the element's own box; for `::before`/`::after` the pseudo's computed `width`/`height`,
  and a pseudo size that is not a px value counts as large).
- Technique: targets stay hidden by default; while a threshold is set, one `ResizeObserver` per session observes
  every target and marks those at or under it `data-ih-small` (element) or `data-ih-small-before` /
  `data-ih-small-after` (pseudo), which the stylesheet excludes. The observer reports after layout and before
  paint, so a large target is never painted unhidden, also when it grows past the threshold later.
- Videos at or under the threshold are not paused. A video the extension paused that becomes small is resumed
  and unmarked; one that becomes large while playing is paused and marked (4, video row).
- Options page (`options_ui`, embedded in chrome://extensions; also right-click the icon > Options): two number
  fields, each valid edit saved at once, invalid or empty input not saved. Content scripts read the value on start
  and follow `storage.onChanged`, so open hidden tabs update live (full rescan). Restore also removes the
  `data-ih-small*` marks and disconnects the observer.

### 4.2 Gray shade
- Setting: one gray `#rrggbb` with three equal channels (`#000000` to `#ffffff`), stored as `grayColor` in
  `chrome.storage.local` (global, never synced). Missing or not a gray = `#808080`. Code: `extension/lib/gray.js`.
- Only grays, because the gray filter turns every pixel black and lifts it with `invert(amount)`, which can only
  produce grays. Amount = `(level + 0.25) / 255`, 4 decimals, at most 1 (level = channel value 0..255), so the
  painted pixel is the level whether the browser rounds or truncates. CSS backgrounds and transparent areas use the
  shade as `background-color`.
- The content script builds the main stylesheet text from the shade. It reads the setting on start and follows
  `storage.onChanged`; a change replaces the adopted sheet's text (`replaceSync`), recolouring every tree at once.
  Until the setting is read, the default is used.
- Options page: a slider (0..255) and a colour code field (`#rrggbb` or `#rgb`, any case) with a swatch, kept in step.
  Every slider move and every valid code is saved at once; a code that is not a gray or incomplete is not saved.

## 5. Avoiding image flash on reload
Requirement: on reload of a hidden page, images should not be visibly painted before being covered.
CSS background images are only known after the scan, so until the first full scan finishes, a blanket
`background-size: 0 0 !important` applies to all elements and pseudos. Gradients blink out briefly on reload; accepted (B8).
**Approach C** (decided 2026-12-01 by the Phase 2 spike, results in [PLAN.md](PLAN.md) B.4):
the registered content script, at `document_start` and before any message, synchronously adopts the hide stylesheet
and sets `data-image-hider="on"` (including the blanket background rule above). It then sends `hello`; if the SW answers
shown, it removes the stylesheet and attribute completely (as in Restore, section 4). No extra permission.
Consequence: on a shown page of a granted host, media and CSS backgrounds show gray / blank for a few frames on each
load until the SW answers (section 11).
Rejected: A (content script waits for the SW before applying) flashed images in 5/20 reloads with a warm SW and 19/20
with a stopped SW. B (`insertCSS` on navigation) has the same SW latency and needs the `webNavigation` permission.

## 6. Permissions
- `permissions`: `storage`, `scripting`, `activeTab`
- `optional_host_permissions`: `http://*/*`, `https://*/*` (requested per hostname at click time, as the two origins in section 2)
- No `content_scripts` in manifest. Use `chrome.scripting.registerContentScripts` / `updateContentScripts`, one registration id `image-hider`, matches = granted origins, `runAt: document_start`, `allFrames: false`, `persistAcrossSessions: true`.
- Reconcile with `chrome.permissions.getAll()` on `onInstalled`, `onStartup`, `permissions.onAdded`, `permissions.onRemoved` and after a grant.
  One idempotent `reconcile()` under `navigator.locks`: no origins = unregister; already registered = update; else register.
- `storage` also covers `chrome.storage.local` for the settings (4.1, 4.2) and remembered sites (3.5). `options_ui` needs no permission.
- `minimum_chrome_version`: `"102"` (`optional_host_permissions`, `storage.session`, `injectImmediately`). Doc links in PLAN.md section A.
- Incognito: default (`spanning`), no manifest key.

## 7. Badge and icon
- Badge per tab (`setBadgeText({tabId})`): `ON` when hidden, empty when shown. Badge color `#5f6368`.
- Chrome clears per-tab badge values on cross-document navigation, so set the badge again on the content script `hello`
  and on `tabs.onUpdated` (url/status change) from stored state and the page-only marker.
- Icons 16, 32, 48, 128 PNG. Placeholder icons generated by `scripts/make-icons.mjs` (no deps); owner replaces before publishing.

## 8. Performance
- Applying on a 5,000-element fixture: main thread blocking under 50 ms per chunk, full apply under 500 ms.
- No continuous polling. Observer callbacks debounced (section 4).
- Content script must not throw on any page; wrap entry points. If a classic lib it needs is missing (version skew: a
  registration or a running service worker from before the files changed lists fewer files), fall back to no size
  threshold and the default gray instead of throwing. Log with a `[image-hider]` prefix only in dev
  (dev = manifest has no `update_url`, i.e. loaded unpacked).

## 9. Acceptance criteria (automated where possible)
1. Fixture `basic.html` (img, picture/srcset, transparent PNG, video with poster, background-image div, `::before` background, gradient div, YouTube iframe, Google Maps iframe): after ON, every listed media target is gray (`#808080`, +-1 per channel); gradient and Maps iframe unchanged; `getBoundingClientRect()` of every element identical before/after.
2. OFF restores: no `data-ih-*` attributes left, no extension styles, screenshot equal to pre-ON screenshot.
3. Reload keeps hidden; navigating to another hostname in same tab is shown; navigating back is hidden.
4. Two tabs on the same hostname are independent.
5. Closing a tab removes its keys from `storage.session`.
6. Dynamic: images added by JS 1 s after load, lazy-loaded images, and class-toggled backgrounds get hidden.
7. Video playing before ON is paused; resumes after OFF. Video that was paused before ON and not started while hidden stays paused after OFF. A video started while hidden is marked and resumes after OFF.
8. Non-scriptable page click does not throw and shows the `-` badge.
9. Packaging zip contains only `extension/` contents, manifest valid, no `host_permissions`, no source maps or test files. Packaging fails if git tag `v<version>` already exists.
10. README.md meets every rule in section 13; every command it lists runs successfully on a clean clone.
11. Size threshold (4.1), fixture `size.html` at `100 x 100`: targets larger on both sides are gray; small ones,
    thin banners and a small `::before` are pixel-unchanged; geometry unchanged; same after reload. An element
    grown past the threshold turns gray, shrunk back it shows again. Setting `0 x 0` on the options page hides
    everything live; back to `100 x 100` shows the small ones again. A small playing video is not paused; a
    lower threshold pauses it, a higher one resumes it. OFF leaves no marks.
12. Remembered sites (3.5): after ON on `a.test`, a new tab on `a.test` loads hidden, `b.test` loads shown, a tab already
    open on `a.test` stays shown across reloads. After `storage.session` is cleared (as on restart), every `a.test` tab
    loads hidden. After OFF, a new `a.test` tab loads shown. The deny path remembers nothing.
13. Gray shade (4.2), fixture `basic.html`: with `#404040` stored, every hidden target is `#404040` (+-1) after ON and
    after reload. On the options page, `#CCC` is saved as `#cccccc`; `#ff0000` and incomplete codes are not saved;
    the slider at 32 saves `#202020` and the open hidden tab turns `#202020` live. OFF leaves no marks.

## 10. Manual test checklist (cannot be fully automated)
- Permission prompt appears on first ON for a new hostname; deny path works and shows the "this page only" title.
- Real sites: news site, YouTube watch page, Instagram, Google Images, a site with dark theme.
- Service worker killed (chrome://serviceworker-internals > Stop) then click icon: still works.
- Extension reloaded in chrome://extensions: tabs start shown except remembered sites (3.5); clicking ON on a previously granted host shows no prompt, and page reloads keep hiding.
- Chrome stable (E2E runs on Playwright's bundled Chromium only).
- Options page: opens from chrome://extensions > Details > Extension options and from right-click on the icon > Options; readable in dark mode, gray slider and swatch usable.
- Remembered sites: real browser restart (session restore) re-hides a remembered site; in an incognito window toggling neither adds nor removes a remembered site (Playwright's persistent context has no incognito).

## 11. Known limitations (v1, accepted)
- Cross-origin iframe players keep playing audio (cannot pause without the player's API).
- Text placed over a removed background image may become unreadable (e.g. white text on hero image).
- Not covered: `<canvas>`, inline SVG drawings, icon fonts, emoji, CSS `mask`/`border-image`/`list-style-image`/`cursor`, `content: url()`, `<object>`/`<embed>`, Picture-in-Picture windows, closed shadow roots, images inside non-media iframes, favicons.
- Background images that appear only through `:hover`, media-query changes without resize, sibling/`:has()` selector effects or CSSOM edits are missed until the next rescan.
- A page's inline `!important` styles on a target beat the hiding stylesheet.
- SVG `<image>` transparent areas stay transparent.
- `filter` creates a stacking context, so paint order of overlapping content can change (layout does not).
- Small `data:` URL icons (select arrows, checkboxes) are hidden as gray squares.
- Gradient backgrounds blink out briefly while a hidden page reloads, and when hiding is turned on (the section 5
  blanket rule also covers the first scan after a click, so no background image shows before it is marked).
- On hosts the user has granted, a page that is shown still loads hidden for a moment: images and videos are gray and
  CSS backgrounds blank for about 1 to 3 frames (up to ~80 ms when the service worker was asleep), then appear (section 5).
- First click on each new hostname shows a permission prompt (consequence of optional host permissions).
- Browser restart and extension reload/update reset every tab's own state; sites remembered as hidden (3.5) are hidden
  again on load, others start shown.
- A toggle in one tab does not change other tabs already open on the same site, even when they reload (3.5).
- With a non-default gray shade (4.2), a hidden page may show the default `#808080` for a frame or two while it loads,
  until the setting is read.
- Images are still downloaded; this is visual hiding, not bandwidth saving.
- With a size threshold (4.1), targets at or under it can be painted gray (and small playing videos paused) for a
  moment when hiding starts or a hidden page loads, until the first scan reaches them. Large targets never show.
- A `::before`/`::after` that changes size while its element keeps its size is re-measured only at the next rescan.
- After the extension files change on disk without the extension being reloaded, the old service worker can keep
  running (seen in Chromium 159 even across a browser restart). Pages then hide with the default gray and no size
  threshold, and new behaviour such as remembered sites does not apply until the extension is reloaded (section 8).

## 12. Chrome Web Store release
- Developer account registered, one-time fee paid.
- Zip from `npm run package`. Version bumped in `manifest.json`, release tagged `v<version>` after upload.
- Listing: name, summary (<= 132 chars), description, category, language, 128x128 store icon, at least one 1280x800 screenshot. Small promo tile 440x280 is optional.
- Privacy practices tab: single purpose statement, justification for each permission (`storage`, `scripting`, `activeTab`, optional host access), certify no user data collected.
- Privacy policy: `PRIVACY.md` published at a public URL (states: no data collected, no network requests, state kept locally in
  session storage, settings and remembered hostnames in local storage).
- README.md complete per section 13, license chosen by owner.

## 13. README.md requirements
Audience: (a) a user installing the extension, (b) a developer cloning the repo. Not the agent, not the store reviewer.

### 13.1 Owner intro block
The file starts with an intro written by the owner between these markers. Keep it verbatim, never rewrite:
```
<!-- owner-intro:start -->
...
<!-- owner-intro:end -->
```

### 13.2 Sections, exactly this order, no others
1. **Install**: Chrome Web Store link (placeholder `TODO: store link` until published); load unpacked steps for Windows, macOS, Linux (one shared list, OS differences only where they exist).
2. **Usage**: click icon; permission prompt on first use per hostname and what happens if denied; badge meaning; what persists (reload, same hostname) and what resets (other hostname, tab close, browser restart, extension reload/update).
3. **What gets hidden**: one table, element type -> hidden yes/no. Link to SPEC section 4 for technique.
4. **Known limitations**: 3 to 5 bullets of the ones a user will notice first, then link to SPEC section 11.
5. **Permissions**: each permission, one plain-language sentence why it is needed.
6. **Development**: prerequisites with versions (Node.js 22+); every npm script with a one-line purpose (table); project layout one level deep; how to reload after code changes.
7. **Release**: `npm run package`, version bump rule, link to `docs/STORE_LISTING.md`.
8. **Privacy**: one paragraph, link to `PRIVACY.md`.
9. **License**: owner decides. If not decided, write `TODO: license` and ask the owner.

Until a section's subject exists in the repo, it holds one line `TODO: <what is missing>` (no invented facts).

### 13.3 Rules
- Under 150 lines. Plain Markdown, renders correctly on GitHub.
- No badges, emoji, marketing words ("blazing", "seamless", "powerful"), no feature hype.
- No content copied from SPEC or CLAUDE.md beyond one-line summaries; link instead.
- Commands in fenced code blocks, copy-pasteable, no `$` prompt prefix. Give PowerShell and bash only where they differ.
- One screenshot max (`docs/img/before-after.png`, the 1280x800 store screenshot), with alt text.
- Every listed command must be executed by the agent before commit and must succeed on a clean clone (`git clone` the repo into a temp folder outside the project, then `npm ci`). Never run `git clean` in the working repo.
- Stated facts must match the code: permissions vs `manifest.json`, scripts vs `package.json`, layout vs repo tree.
