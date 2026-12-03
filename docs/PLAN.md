# PLAN: Image Hider

Status: reviewed 2026-12-01. All section B resolutions approved by the owner (B1: gray). Behaviour contract: [SPEC.md](SPEC.md).

Evidence labels: **[doc]** = developer.chrome.com. **[src]** = Chromium `main` source, read 2026-11-25, not a documented
contract. **[inf]** = my inference, to be tested. Nothing has been executed yet.

## A. API verification
Doc base: `https://developer.chrome.com/docs/extensions`. "browser.* since Chrome 148" labels on the pages are about the
namespace alias and do not affect minimums.

| API | Min Chrome | Finding | Source |
|---|---|---|---|
| `action` / `action.onClicked` | 88 | Does not fire if the action has a popup. Action click grants `activeTab`. | [doc] `/reference/api/action`, `/develop/concepts/activeTab` |
| `permissions.request/contains/getAll` (promises) | 96 | Request must be inside a user gesture, and for optional or withheld permissions. Behaviour after `await`: **not documented**. | [doc] `/reference/api/permissions` |
| request in `onClicked` | - | Gesture is checked *before* "already granted", so a gestureless call rejects even for a granted host. In a service worker the gesture is carried through **one** extension API callback hop, never two. Whether it is still live when an `await` continuation runs is unproven. | [src] `extensions/browser/api/permissions/permissions_api.cc`, `extensions/renderer/extension_interaction_provider.cc`, `extensions/renderer/bindings/api_request_handler.cc` |
| `permissions.onAdded/onRemoved` | not stated | Available, no version label. | [doc] `/reference/api/permissions` |
| `optional_host_permissions` | 102 | The per-key doc page is 404. Version is from What's new. | [doc] `/whatsnew` (2022-04-04), `/develop/concepts/declare-permissions` |
| `scripting.registerContentScripts` / `update` / `unregister` / `getRegistered` | 96 | Register rejects on an existing id. Update rejects on an unknown id. Both all-or-nothing. `matches` must be specified; empty is an error [src `content_script_utils.cc`]. | [doc] `/reference/api/scripting` |
| `persistAcrossSessions` | 96 (type) | Default true. No field-level version label. Docs do not say what happens on extension update/reload; reconcile regardless. | [doc] `/reference/api/scripting` |
| no `cssOrigin` on a registered script | - | Only `insertCSS`/`removeCSS` take `origin: USER`. | [doc] same |
| `executeScript` `injectImmediately` | 102 | Method itself 88/90. | [doc] same |
| `storage.session` | 102 | 10 MB (1 MB up to 111). Not exposed to content scripts by default. **Cleared when the extension is disabled, reloaded, updated, and on browser restart.** | [doc] `/reference/api/storage` |
| `tabs.onReplaced` | not stated | Callback is `(addedTabId, removedTabId)`. Doc mentions prerender/instant only. Fires on WebContents replacement; desktop discard still replaces (the preserve-WebContents feature is off by default on desktop). | [doc] `/reference/api/tabs`; [src] `tabs_event_router.cc`, `tab_lifecycle_unit.cc`, `chrome_features.cc`/`content_features.cc` |
| `tabs.onUpdated`, `Tab.url` | not stated | `Tab.url` needs `tabs`, a host permission or `activeTab`. | [doc] `/reference/api/tabs`, activeTab page |
| `action.setBadgeText({tabId})`, `setTitle`, `setBadgeBackgroundColor` | 88 (API) | Doc: "Automatically resets when the tab is closed". Cross-document main-frame navigation also clears per-tab values, **undocumented** [src `extension_action_runner.cc`]. `setBadgeTextColor` is 110: not used. | [doc] `/reference/api/action` |
| `activeTab` | not stated | Survives same-origin navigation, revoked on cross-origin navigation or tab close. Not granted on chrome:// pages. | [doc] activeTab page |
| module service worker | 92 | `"type": "module"`. | [doc] `/whatsnew` (2021-04-13) |
| match patterns | not stated | `*` scheme is http or https. No port means all ports. | [doc] `/develop/concepts/match-patterns` |
| SW lifetime | 110 timers | Stopped after 30 s idle; API calls reset the timer. A 2 s `setTimeout` is safe. | [doc] `/develop/concepts/service-workers/lifecycle` |
| permission warnings | - | `storage`, `scripting`, `activeTab`: none. `webNavigation`: "Read your browsing history". | [doc] `/reference/permissions-list` |
| store images | - | Icon and 1+ screenshot mandatory; 440x280 tile optional. | [doc] `https://developer.chrome.com/docs/webstore/images` |

**Minimum: `"minimum_chrome_version": "102"`**, set by `optional_host_permissions`, `storage.session` and
`injectImmediately`. Becomes 106 if we adopt `documentId` targeting (only needed for B4 alternative).
E2E runs on the bundled Chromium only, so 102 itself will be doc-verified, not executed.

## B. SPEC issues and proposed resolutions

### B.1 Blocking: cannot implement as written, or docs contradict each other
| # | SPEC | Problem | Proposed resolution |
|---|---|---|---|
| 1 | 1, 4, 9.1; CLAUDE.md | **White or gray.** 4f7f0f7 replaced the word "white" with "gray", but the CSS (`brightness(0) invert(1)`, `#fff`) still paints white, and CLAUDE.md says white. The same edit altered "white text on hero image" in section 11. No gray value is given. | **Owner: gray.** `#808080`: filter `brightness(0) invert(0.502)` (= 128) plus an opaque `background-color` for filtered targets, `background-color:#808080` for backgrounds, tests tolerate +-1 per channel. Mid gray keeps black and white overlaid text readable. SPEC and the CLAUDE.md line updated per B.5; section 11 example reworded to "white text on hero image". |
| 2 | 3.1, 6 | **`*://host/*` is rejected.** With `http://*/*` and `https://*/*` as separate optional patterns, Chromium requires a *single* manifest pattern to contain the requested one, and neither covers both schemes; `request` errors "not in manifest" and `contains` is false. [src] `permissions_api_helpers.cc`, `url_pattern.cc`. Confirm by probe in Phase 1. | Request, check and register `["http://host/*", "https://host/*"]`. Manifest unchanged. (Alternative: declare `*://*/*`.) |
| 3 | 3.1.2 vs 3.1.3 | `contains` in step 2 is an await before `request`, but step 3 says request is the first await. Also toggle direction needs a storage read, itself async, before we know whether to request. Calling `request` blindly re-prompts when turning OFF a denied ("this page only") page. | Drop `contains` (`request` resolves true without a prompt when granted). Read `storage.session` with the **callback** form, then call `request` directly in that callback: one hop, gesture kept [src]. Prove in Phase 3 with a real action click before committing. Fallback if it fails: `request` first, then act on state; the OFF re-prompt becomes a known limitation. Needs a CLAUDE.md gotcha reword. |
| 4 | 4, 9.2 | "One injected stylesheet" has no mechanism that can be fully removed: CSS in a registered content script cannot be removed and lives on every granted page, failing "no extension styles". | One constructable sheet in `document.adoptedStyleSheets` and every open shadow root, added on ON, removed on OFF, re-asserted on scans. Selectors get raised specificity. CSS text lives in `content/hider-css.js`, replacing `content/hider.css` (CLAUDE.md layout change). Limitation: loses to a page's inline `!important`. Alternative measured in Phase 2: SW `insertCSS` with `origin: USER`, which beats page `!important` and appears to reach shadow trees [src], but cannot be removed after permission revocation. |
| 5 | 4 | Hiding `<picture>` with `filter` makes it a containing block for `position:absolute` children, so an absolutely positioned `<img>` can move. Violates the no-layout-change rule. | Style the inner `<img>` only. |
| 6 | 4 | `background-color` has no effect on SVG `<image>`, so transparent areas stay transparent. | Filter only; add to section 11. |
| 7 | 10 last bullet vs 2 | "Extension reloaded: hosts still auto-hide after reload" is impossible: reload clears `storage.session` [doc]. | Reword: "after clicking ON again (no prompt), page reload keeps hiding". Add extension reload/update to 3.4 and README "what resets". |
| 8 | 5 | CSS background images are only known after a JS scan, so no approach A/B/C meets "not visibly painted" for them. | While hidden and until the first full scan ends, a blanket `background-size: 0 0 !important` on all elements and pseudos. Computed `background-image` stays readable. Gradients blink out briefly: accepted by owner. |
| 9 | 4 | After `background-image:none` is applied, rescans read `none`, so a class change that removes or restores an image is undetectable. | Use `background-size: 0 0 !important` for marked elements too, so computed `background-image` is always the page's own. Verify in Phase 2. |
| 10 | 3.1 deny vs 2, 7 | Page-only state is not persisted, but OFF and the badge refresh need it, and `onUpdated` "from stored state" would erase its badge. | Store a `page-only\|tabId` marker separate from state keys (never used to re-apply); it is deleted when a new document reports in or commits. Effective state = key or marker. |
| 11 | 6 | `updateContentScripts` fails before the first registration; empty `matches` is invalid; click and `permissions.onAdded` reconcile concurrently. | One idempotent `reconcile()` under `navigator.locks`: no origins = unregister; registered = update; else register. Per-tab lock for clicks. |
| 12 | 4; CLAUDE.md | `lib/media-hosts.js` cannot be a static ES import in a content script [inf: docs silent], and dynamic import needs `web_accessible_resources`. | Content-side lib files are classic scripts that set `globalThis.__imageHider`, listed before `hider.js` in the registration; unit tests import them for side effects. SW-only lib stays ESM. |

### B.2 Under-specified behaviour
| # | SPEC | Gap | Proposed resolution |
|---|---|---|---|
| 13 | 2 | `chrome.google.com` is a store host only under `/webstore`. `tab.url` is undefined on restricted pages. Error pages, some PDFs and policy-blocked hosts are http(s) but not injectable. | Treat `chromewebstore.google.com` and `chrome.google.com/webstore*` as store. Undefined URL = non-scriptable. Injection rejection = the step 1 no-op, and do not persist. |
| 14 | 2 | Ports and schemes share a hostname. Duplicated tab, reopened tab. | Shared state across ports/schemes. New tab id = shown. |
| 15 | 3.1 | Tab navigates or closes while the prompt is open; `request` rejects. | Re-read the tab; if hostname differs, do not inject or persist. Rejection = denied. |
| 16 | 3.1.1 | Restore after the 2 s `-` badge. | Clear badge and title, ignore closed-tab errors. |
| 17 | 3.1.5 | Double injection; orphaned scripts after extension reload. | Instance handle on `globalThis` with `destroy()`; a new instance tears the old one down. Content script live state counts toward toggle direction. `injectImmediately: true`. |
| 18 | 3.2, 6 | Permission revoked while hidden. | `onRemoved`: delete that hostname's keys, message affected tabs to restore, clear badge, reconcile. |
| 19 | 4 | Transitions on `filter`/background would fade media in and out. | `transition: none !important` on targets while ON. A page transition may animate after OFF; tests compare after settling. |
| 20 | 4 | `filter` creates a stacking context: no layout change, but paint order can change. | Accept, add to section 11. |
| 21 | 4 | Observer list misses `srcset`, `poster`, `href`, `type`, `id`, late stylesheets, sibling/`:has()` effects, `:hover`, media queries, CSSOM edits. It does not enter shadow roots. | Media targets are pure CSS and unaffected. For backgrounds: observe each open root; full rescan on stylesheet `load`/`<style>` change, window `load`, debounced `resize`. Rest to section 11. |
| 22 | 4 | `play` on document is not seen for videos in shadow roots; a page may call `play()` in a loop. | Listener per open root. Pause at most 5 times per second per video, then stop fighting. |
| 23 | 4, 9.7 | A video paused before ON but started while ON gets marked and resumes on OFF. | Follow section 4; 9.7 applies to videos untouched while hidden. Any marked video resumes. |
| 24 | 4 | Iframe matching is by hostname, but Facebook, Instagram, TikTok and Spotify need paths; no mark is defined for iframes. | Allowlist entries are host + optional path prefix. Mark `data-ih-frame`. |
| 25 | 4, 11 | Neither covered nor listed: `content:url()`, `<object>`/`<embed>`, `cursor`, Picture-in-Picture, inline `data:` SVG backgrounds (select arrows, checkboxes: these *are* hidden under the rule). | Add the first four to section 11. Keep data URLs hidden as written. |
| 26 | 5 | First paint cannot be captured exactly by a screenshot. | CDP `Page.startScreencast` frames plus repeated pixel sampling, warm and stopped SW. Report the method's frame granularity. |
| 27 | 6 | Incognito unspecified. | Default `spanning`, no manifest key. |
| 28 | 7 | Badge color; reset on navigation. | `#5f6368`. Re-set on content-script hello and on `onUpdated`. |
| 29 | 8 | How "dev" is detected; debounce value; idle starvation. | Dev = manifest has no `update_url`. 100 ms debounce, `requestIdleCallback` timeout 200 ms. |
| 30 | 9.3 | Needs hiding, but PROMPT tests it in Phase 3. | Phase 3 asserts state, badge and the `<html>` attribute from a minimal content script; Phase 4 re-asserts pixels. |
| 31 | 9.9, PROMPT P5 | "Version not bumped" has no reference point. | Fail if git tag `v<version>` exists. Owner tags releases. |

### B.3 Process and environment
| # | Item | Proposed resolution |
|---|---|---|
| 32 | README.md with the owner intro is missing (PROMPT step 0.5); CLAUDE.md DoD 4 cannot apply yet. | DoD 4 starts at Phase 6. Owner adds README intro before Phase 6. License undecided. |
| 33 | Branded Chrome no longer side-loads by flag [playwright.dev/docs/chrome-extensions]. | E2E uses Playwright `channel: 'chromium'`. Chrome stable is manual only. |
| 34 | PROMPT says Node 20+, which is past end of life and lacks `node --test` globs. Local is 22.20. | `engines: >=22`. |
| 35 | `npm run fixtures` and `node scripts/*` are not in the settings allowlist. | They will ask for permission; owner may add them. |
| 36 | 2026-12-02 owner request: hide only images larger than H x W. | Owner chose: rendered size (not natural), wider AND taller (strict), every target type, one global value on an options page. `ResizeObserver` exempts small targets (`data-ih-small*`) before paint, so large ones never flash; small ones may be gray briefly on start (SPEC 11). `storage.local` (no new permission, not synced). E2E harness lets `chrome-extension:` requests through `isolateNetwork` so the options page loads. |

### B.4 Decision log
- 2026-12-01: owner chose gray for B1 and approved every other proposed resolution in B.1 to B.3 as written.
- Decided by evidence in a later phase, as already approved: B2 (Phase 1 probe confirms the rejection), B3 (Phase 3 gesture probe picks the main approach or the fallback), B4/B9 (Phase 2 measures adopted sheet vs USER-origin `insertCSS`). Results are recorded here; a result that forces anything outside the approved options goes back to the owner.
- 2026-12-01, Phase 1 probes (`tests/e2e/probes.spec.js`, bundled Chromium 159.0.8154.6, headless, extension copy without
  `host_permissions`). Executed, no longer [src]/[inf]:
  - **B2 confirmed.** Inside a CDP-triggered action click, `permissions.request({origins: ['*://a.test/*']})` rejects with
    "Only permissions specified in the manifest may be requested." The split pair `http://a.test/*` + `https://a.test/*`
    is accepted and stays pending (prompt shown). Without a gesture both reject with "This function must be called during
    a user gesture", so the gesture check runs before the manifest check. `contains` returns `false` for both forms.
  - **CDP click works (PLAN D first choice).** `Extensions.triggerAction({id, targetId})` succeeds only on a browser-level
    CDP session (page session: "Method not allowed"), only with a target of type `tab` (`Target.getTargets` needs
    `filter: [{type: 'tab'}]`; a `page` target gives "Action can only be triggered on a tab target"), and needs launch
    flags `--enable-unsafe-extension-debugging` and `--remote-debugging-port=0` (endpoint from `DevToolsActivePort` in the
    profile dir). `action.onClicked` fires with `tab.url` set, `activeTab` is granted (`executeScript` on the tab succeeds
    without host access), and `permissions.request` sees a live gesture.
  - Consequence for Phase 3: the split-origin request opens a real prompt that tests cannot answer, so granted-path tests
    rely on the test-copy `host_permissions` (request expected to resolve `true` without a prompt: verify in Phase 3) and
    the denied path stubs `request`. The CDP click can drive the B3 gesture probe directly. Nothing here leaves the approved options.
- 2026-12-01, environment: Playwright Chromium cannot be launched from the agent's shell on the owner's machine
  (`spawn UNKNOWN`); E2E and probes are run by the owner in PowerShell and the output is pasted back.
- 2026-12-01, Phase 2 flash spike (branch `spike/flash`, not merged; bundled Chromium 159, headless, 1280x720).
  **Owner chose C**; SPEC 5 and 11 updated.
  - Method: `flash.html` with two 2400x1600 PNGs, a small PNG, an inline `data:` SVG `<img>` and a CSS background,
    all at fixed regions. Each scenario ran 20 reloads after an uncounted warm-up.
    - CDP `Page.startScreencast` frames from first paint on, 5x5 samples per region, classified image / gray / other.
    - "Stopped SW" = browser CDP `Target.closeTarget` on the worker before each reload, verified 20/20 per scenario.
    - Frame granularity: median 16.7 ms, max 33.7 ms.
    - B was a proxy (`tabs.onUpdated` `loading` + `insertCSS` USER); no permission was added (owner).

    | Scenario | Reloads with image pixels on screen | CSS applied, median / max ms | First paint, median ms |
    |---|---|---|---|
    | A, warm SW | 5/20 (`data:` img only) | 21.7 / 31.4 | 36 |
    | A, stopped SW | 19/20 (all targets, 1-3 frames) | 81.6 / 95.3 | 40 |
    | B proxy, warm / stopped | 4/20 / 20/20 | 21.5 / 76.4 (medians) | 40 / 44 |
    | C, hidden page | 0/20 | 15.8 / 18.4 | 40 |
    | C, shown page, warm / stopped | gray on screen 3/20 / 19/20 | removed 18.9 / 74.6 (medians) | 44 / 36 |

  - Finding: CSS applied a few ms before first paint can still miss the first presented frame, because the frame's
    main-thread state is taken about 1-2 frames before presentation. Element Timing `renderTime` (presentation time) vs
    apply time therefore under-reports flashes (it showed 0 for A warm). Pixel frames are the valid signal for regression tests.
  - B4: the adopted sheet with `:not(#id)` specificity beats a page `!important` stylesheet rule, but loses to inline
    `!important`. `insertCSS` USER also beats inline `!important`; AUTHOR behaves like the adopted sheet.
    **None of them reaches into an open shadow root**, which refutes the [src] note in B.1 row 4.
    `removeCSS` removes cleanly. Decision unchanged: adopted sheet per tree.
  - B9 confirmed: under `background-size: 0 0 !important`, computed `background-image` stays the page's `url(...)`,
    a class toggle reads `none` then `url(...)` again, and the area renders as background colour.

- 2026-12-01, Phase 3 (bundled Chromium 159, headless, CDP `Extensions.triggerAction` clicks):
  - **B3 main approach holds.** `chrome.storage.session.get(keys, cb)` followed by `permissions.request` inside `cb`
    still has the gesture: on a granted host `request` resolves `true` without a prompt, also on a cold service worker
    started by the click. SPEC 3.1 fallback not needed.
  - Test host access: the temp manifest copy needs **both** `http://*.test/*` and `https://*.test/*`; the extension
    requests both schemes and an ungranted half would open a prompt. `extension/` is untouched (`tests/unit/ship.test.js`).
  - Denied path: tests replace `chrome.permissions.request` in the SW (resolve `false` or reject); assignment works.
  - SW stop: CDP `Target.closeTarget` stops it (target disappears), but Playwright emits neither the old Worker's `close`
    nor a `serviceworker` event for the restarted worker. Tests then evaluate in the SW through CDP `Target.attachToTarget`.
- 2026-12-01, environment update: E2E runs from the agent through the desktop app's Terminal panel (the owner's
  PowerShell), not through the agent's Bash.

- 2026-12-01, Phase 4 (bundled Chromium 159, headless):
  - Engine: `content/hider.js` + `content/hider-css.js` (main sheet and SPEC 5 blanket sheet, adopted per tree),
    classic `lib/media-hosts.js` and `lib/css-image.js`. Scan chunks of 10 ms under `requestIdleCallback`
    (timeout 200 ms), reads first and writes marks after each chunk (no style thrash). The blanket is also used
    after a click until the first full scan ends (SPEC 11 updated). `hider.css` in PROMPT is `hider-css.js` (B4).
  - Pixels: E2E decodes screenshots with `scripts/png.mjs` (no `pngjs` needed). Videos use canvas `captureStream`.
  - SPEC 8, `tests/e2e/perf.spec.js`, generated page with 5,000 body elements (1,000 img, 1,500 url() backgrounds,
    500 `::before`, 500 gradients). CDP trace, extension time per main-thread task:

    | Path | Tasks | Max per task | Extension total | Full apply (first to last task) | Tasks > 50 ms |
    |---|---|---|---|---|---|
    | Click on loaded page | 4 | 11.4 ms | 26.2 ms | 69.7 ms | 0 |
    | Reload while hidden | 11 | 11.1 ms | 49.8 ms | 214 ms after DOMContentLoaded (incl. window-load rescan) | 0 |

- 2026-12-03, owner request: gray shade setting and remembered sites (SPEC 4.2, 3.5).
  - Shade: only grays. The gray filter (`brightness(0) invert(x)`) can only produce grays; arbitrary colours would need
    a different technique per target (for example `object-position` for replaced elements, nothing exact for SVG
    `<image>` or iframes). Amount `(level + 0.25) / 255` is exact in Chromium 159 for the levels tested (0x20, 0x40, 0x80).
    The shade is baked into the main sheet text and swapped with `replaceSync`; a custom property would need a
    declaration the page could override.
  - Remembered sites: per hostname in `storage.local`, only with site access (the registered script is the only thing
    that can hide a newly opened page without a click, and no new permission was wanted). Tri-state session key
    (`true` / `false` / absent) keeps criterion 4: a tab decides once per hostname from the remembered site, then
    keeps its own state. The SW decides under a short per-tab `image-hider-state-<id>` lock, separate from the toggle
    lock that is held while a permission prompt is open. Incognito never writes `storage.local` (spanning mode would
    otherwise persist incognito hostnames to disk).
  - Environment: `npm run test:e2e` now runs from the agent's Bash (29 tests, 27 pass, 2 probes skipped).
- 2026-12-03, bug after the update (owner report: badge `ON`, nothing hidden, `lib.gray` undefined in `hider.js`):
  the new `hider.js` ran with the previous content file list (no `lib/gray.js`). Simulation (install 1e2bc8f, swap in
  the new files, relaunch the same profile): the service worker kept running the old code, with the old list in both
  the registration and the click injection, even with a bumped manifest version. Only reloading the extension
  (chrome://extensions reload arrow) is expected to replace it; `chrome.runtime.reload()` could not be automated
  (the side-loaded extension disappears in Playwright). Fix: `hider.js` falls back when a lib is missing
  (SPEC 8, 11); regression test in `tests/e2e/gray.spec.js`.

### B.5 Follow-ups (owner actions, no design questions open)
- Done 2026-12-01 (owner-approved): SPEC.md and CLAUDE.md updated with every B resolution; README.md skeleton created with the owner-intro markers and `TODO` placeholders.
- Before Phase 6: owner writes the intro text inside the markers (B32), and chooses a license.
  License chosen 2026-12-02: MIT (`LICENSE`). Intro still open.
- Optional: add `npm run fixtures` and `node scripts/*` to `.claude/settings.json` (B35).

## C. Phases (PROMPT section 2)
| Phase | Files | Criteria made to pass |
|---|---|---|
| 1 Scaffold | `package.json`, lockfile, `eslint.config.js`, `playwright.config.js`, `extension/{manifest.json,background.js,content/hider.js,icons/*}`, `scripts/{make-icons,serve-fixtures}.mjs`, `tests/fixtures/basic.html` + assets, `tests/e2e/{helpers,smoke.spec}.js`, one unit test | None; smoke test only. Probes: B2 pattern containment, CDP action click (section D) |
| 2 Flash spike | Done: branch `spike/flash` (not merged), results in B.4, C chosen. `flash.html` + `large.png` to be ported in Phase 4 for a pixel-based no-flash regression test | None; decided C. Measured B4, B9 |
| 3 SW state, permissions, badge | `extension/background.js`, `extension/lib/{state,urls,origins}.js`, minimal `hider.js`, unit tests, `tests/e2e/{state,tabs,badge}.spec.js` | 3 (attribute level), 4, 5, 8 |
| 4 Hiding engine | `extension/content/{hider,hider-css}.js`, `extension/lib/{media-hosts,css-image}.js`, fixtures `dynamic`, `video`, `shadow`, generated 5,000 elements, `tests/e2e/{hide,restore,dynamic,video,perf}.spec.js` | 1, 2, 6, 7; 3 re-asserted on pixels; SPEC 8 numbers reported |
| 5 Packaging, store | `scripts/{package,store-images}.mjs`, `PRIVACY.md`, `docs/STORE_LISTING.md`, `docs/img/before-after.png`, promo tile, package test | 9 |
| 6 README | `README.md` (intro block untouched) | 10 |
| 7 Review | Fixes only, wherever confirmed | All re-run |

Message contract: content script sends `hello`; SW answers `{hidden}` from `sender.tab.id` + `sender.url`.
SW sends `apply`, `restore`, `getState`. State keys are separate top-level entries in `storage.session` (no shared object, so no lost updates).

## D. Test strategy
**Unit (node:test, fake `chrome`, written first):** state keys and prefix deletion, `onReplaced` move (argument order),
hostname and scriptable checks, origin patterns, reconcile decision table, toggle decision table, media host+path rules,
`background-image` parsing (url, image-set, gradients, data URLs), manifest permissions equal SPEC 6, zip listing.

**Playwright E2E (bundled Chromium, persistent context, one worker):**
- Hosts `a.test` / `b.test` through `--host-resolver-rules` to the fixture server. YouTube and Maps iframes are stubbed with `context.route`; no real network.
- Host access: the helper copies `extension/` to a temp dir and adds `host_permissions: ["http://*.test/*"]` there. `extension/` is never modified, so nothing test-only can ship; the package test also asserts the manifest has no `host_permissions`.
- Click, first choice: CDP `Extensions.triggerAction` on a browser-level session with a `tab` target. Verified in the Phase 1 probe: gesture and `activeTab` are real; flags and details in B.4.
- Click, fallback: `chrome.action.onClicked.dispatch(tab)` in the SW with `chrome.permissions.request` stubbed from the test. Does not prove gesture or `activeTab`.
- Denied path: stub `request` to false. SW restart: stop the worker through CDP, then click. Discard: `chrome.tabs.discard` exercises `onReplaced`.
- Pixels: region screenshots decoded with `pngjs` (devDependency). Geometry: every element's `getBoundingClientRect`.
- Performance: Long Tasks plus `performance.now` around apply; numbers reported.

**Manual, and why:** permission prompt UI (browser chrome, not automatable); real `activeTab` deny path if the CDP click
is unavailable; real sites (content changes, logins); Chrome stable and 102 (side-load blocked / not installed);
chrome://extensions reload; cross-origin audio; store dashboard.

## E. Verification per phase
`npm run lint && npm test && npm run test:e2e` with output shown, plus criteria mapping above and the unautomated items
from SPEC 10. Phase 5 adds `npm run package` and zip listing; Phase 6 adds every README command on a clean clone.
