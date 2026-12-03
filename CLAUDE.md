# Image Hider (Chrome extension, Manifest V3)

Toolbar-click toggle that paints every image on the current tab solid gray (`#808080` by default), keeping layout intact.
`docs/SPEC.md` is the source of truth for behaviour. If code and SPEC disagree, stop and ask.

## Commands
- Load locally: chrome://extensions > Developer mode > Load unpacked > select `extension/`
- Unit tests: `npm test` (node:test, no browser)
- E2E tests: `npm run test:e2e` (Playwright bundled Chromium, `channel: 'chromium'`; branded Chrome cannot side-load)
- Lint: `npm run lint`
- Package for Chrome Web Store: `npm run package` -> `dist/image-hider-<version>.zip`
- Serve fixtures manually: `npm run fixtures` (http://localhost:8080)
- Node.js 22+.

## Layout
- `extension/` shipped as-is, nothing outside it goes into the zip
  - `manifest.json`, `background.js` (service worker, ES module)
  - `content/hider.js`, `content/hider-css.js` (CSS text for the adopted stylesheet)
  - `lib/` pure logic shared with tests. SW-only files are ES modules (state keys, URL checks, origins).
    Files the content script needs (media-host allowlist, CSS image parsing, size threshold, gray shade) are classic scripts that set
    `globalThis.__imageHider`, listed before `hider.js` in the registration; tests import them for side effects.
  - `icons/`
- `tests/unit`, `tests/e2e`, `tests/fixtures/*.html`
- `scripts/` dev-only tooling (packaging, icon generation, fixture server)
- Docs and their audiences (never duplicate content between them, link instead):
  - `README.md` humans installing or cloning. Structure fixed by SPEC section 13.
  - `docs/SPEC.md` behaviour contract. `docs/PLAN.md` implementation plan, API findings, decision log.
  - `CLAUDE.md` this file, for the agent only.

## Hard rules
- Vanilla JS (ES2022), no bundler, no runtime dependencies. devDependencies only for tests/lint/packaging.
- No remote code, no eval, no network requests from the extension (CWS policy).
- Service worker is ephemeral: no module-level state. Persist per-tab state in `chrome.storage.session`; settings and
  remembered sites in `chrome.storage.local` (never write it from incognito tabs, SPEC 3.5).
- Register all SW event listeners synchronously at top level.
- Permissions are fixed by SPEC "Permissions". Adding any permission needs my approval first.
- Hiding must never change an element's box size or position. Never modify `src`, `srcset`, `poster` or inline styles; use `data-ih-*` attributes + the adopted stylesheet.
- Showing must restore the page exactly (remove every attribute/style/listener the extension added).
- Nothing test-only in `extension/`. E2E gets host access from a temp copy of the manifest.

## Gotchas
- `chrome.permissions.request` needs the `action.onClicked` gesture. The gesture survives one callback-form extension API call (SPEC 3.1), never an `await` chain. No `permissions.contains` first.
- Request host access as `http://<host>/*` + `https://<host>/*`. `*://<host>/*` is rejected against the manifest's two optional patterns.
- `storage.session` is cleared on extension reload/update and browser restart. Dynamic content scripts may be too: reconcile on `runtime.onInstalled` and `runtime.onStartup` from `chrome.permissions.getAll()`.
- `registerContentScripts` rejects an existing id and empty `matches`; `updateContentScripts` rejects an unknown id. Use the single `reconcile()` under `navigator.locks`.
- Chrome clears per-tab badge/title on cross-document navigation. Re-set on content script `hello`.
- chrome://, edge://, view-source:, the Chrome Web Store, error pages and the PDF viewer cannot be scripted. Handle gracefully.
- Content scripts do not know their tab id. Ask the SW; it reads `sender.tab.id` and `sender.url`.

## Definition of done (every task)
1. `npm run lint && npm test && npm run test:e2e` all pass. Show the output.
2. Update SPEC "Known limitations" if behaviour deviates from SPEC.
3. List which manual checks from SPEC "Manual test checklist" you could not automate.
4. If the change touches npm scripts, layout, permissions, install steps or user-visible behaviour,
   update README.md in the same commit. Never edit the owner intro block in README.md.
5. Small, focused commits with descriptive messages.
