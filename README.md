# Image Hider

<!-- owner-intro:start -->
Hide images with one click: every image on the current tab turns solid gray and the layout stays the same. Click again to show them.
<!-- owner-intro:end -->

## Install

TODO: store link

Load unpacked (Windows, macOS, Linux; needs Chrome 102 or later and [Git](https://git-scm.com/)):

1. Get the code:
   ```
   git clone https://github.com/tuhn/image-hider.git
   ```
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension` folder inside `image-hider`.
4. Optional: pin Image Hider from the puzzle-piece Extensions menu so its icon stays in the toolbar.

No build step or `npm install` is needed to use it.

## Usage

![Test page before and after clicking Image Hider: photos, video poster, background images and YouTube frames become gray boxes of the same size; gradients and the Google Maps frame stay unchanged](docs/img/before-after.png)

- Click the toolbar icon to hide images on the current tab. Click again to show them.
- The first time on each website, Chrome asks for access to that site. If you deny it, images are hidden on the current page only and come back when you reload.
- The badge shows `ON` while images are hidden, and `-` for two seconds on pages where the extension cannot run (for example `chrome://` pages and the Chrome Web Store).
- Hiding stays on when you reload or move between pages of the same website in that tab.
- Each website remembers your last click: if images were hidden there last time, they are hidden again when you open it in a new tab, come back to it later, or restart the browser. Turning hiding off forgets it. Tabs that are already open keep their own choice.
- What resets: closing a tab, restarting the browser, or reloading or updating the extension clears each tab's own choice; websites remembered as hidden are hidden again, all others start shown. Incognito windows follow the remembered websites but do not change them.
- To keep small images such as icons and thumbnails visible, right-click the icon and choose **Options**, then set a minimum size: only images wider and taller than it, as shown on the page, are hidden. `0` and `0` (the default) hides every image. Changes apply right away.
- On the same options page you can choose the shade of gray, from black to white, with the slider or a gray color code such as `#808080` (the default) or `#444`.

## What gets hidden

| Element | Hidden |
|---|---|
| Images, including responsive images and image buttons | Yes |
| Videos and their poster frames (playing videos are paused) | Yes |
| CSS background images | Yes |
| Embedded video players (YouTube, Vimeo, and others) | Yes |
| Gradients, maps, forms, other embedded frames | No |
| Canvas, inline SVG drawings, icon fonts, emoji | No |

Technique: [SPEC section 4](docs/SPEC.md#4-what-gets-hidden-and-how).

## Known limitations

- Images still download; they are only covered.
- Audio from embedded players such as YouTube keeps playing.
- Text drawn over a hidden background image can become hard to read.
- Each new website asks for permission on first use.

Full list: [SPEC section 11](docs/SPEC.md#11-known-limitations-v1-accepted).

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Lets a toolbar click reach the current tab, so the page you are on can be hidden even if you deny site access. |
| `scripting` | Runs the code that paints images gray, and sets it to run again when you reload a site you allowed. |
| `storage` | Remembers which tabs you turned hiding on for (session storage, cleared on exit), and keeps the websites you last left hidden and your settings (minimum size, gray shade) on your computer. |
| Optional access to `http://*/*` and `https://*/*` | Asked for one website at a time on your first click there, so hiding survives reloads; never requested for all sites at once. |

## Development

Prerequisites: Node.js 22+, Git, and Chrome 102+ for manual testing. End-to-end tests use Playwright's bundled Chromium (branded Chrome cannot side-load extensions in tests).

```
git clone https://github.com/tuhn/image-hider.git
cd image-hider
npm ci
npx playwright install chromium
```

| Script | Purpose |
|---|---|
| `npm run lint` | Lint every JS file with ESLint. |
| `npm test` | Unit tests (`node:test`, no browser). |
| `npm run test:e2e` | End-to-end tests in Playwright's bundled Chromium with the extension loaded. |
| `npm run fixtures` | Serve `tests/fixtures/` at http://localhost:8080 for manual testing; stop with Ctrl+C. |
| `npm run icons` | Regenerate the placeholder icons in `extension/icons/`. |
| `npm run fixture-images` | Regenerate the test images in `tests/fixtures/assets/`. |
| `npm run package` | Build the Chrome Web Store zip (see Release). |
| `npm run store-images` | Regenerate the store screenshot and promo tile in `docs/img/`. |

Layout:

```
extension/   the shipped extension: manifest, service worker, content/, lib/, options/, icons/
tests/       unit/, e2e/ and fixtures/ (HTML test pages)
scripts/     dev-only tools: packaging, image generation, fixture server
docs/        SPEC.md (behaviour), PLAN.md (design notes), STORE_LISTING.md, img/
PRIVACY.md   privacy policy
```

After a code change, open `chrome://extensions` and click the reload arrow on the Image Hider card, then reload any tab you are testing in. Reloading the extension resets every tab to shown, except websites remembered as hidden.

## Release

```
npm run package
```

Writes `dist/image-hider-<version>.zip` with the contents of `extension/` only. Bump `version` in `extension/manifest.json` for every release: the script refuses a version whose git tag `v<version>` already exists or is lower than a released tag. Tag the commit `v<version>` after uploading.

```
npm run store-images
```

Regenerates the store screenshot and promo tile in `docs/img/`. Listing text, permission justifications and assets: [docs/STORE_LISTING.md](docs/STORE_LISTING.md).

## Privacy

Image Hider collects no data and makes no network requests. It only remembers which tab and website you turned hiding on for, in Chrome's session storage on your computer, which is cleared when the browser closes, and keeps the names of websites you last left hidden and your settings (minimum size, gray shade) in Chrome's local storage on your computer. Full policy: [PRIVACY.md](PRIVACY.md).

## License

[MIT](LICENSE)
