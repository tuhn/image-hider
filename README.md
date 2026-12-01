# Image Hider

<!-- owner-intro:start -->
TODO: owner intro (2-3 sentences: what it does, for whom, why).
<!-- owner-intro:end -->

## Install

TODO: store link

TODO: load-unpacked steps. The extension is not buildable yet; progress is tracked in [docs/PLAN.md](docs/PLAN.md).

## Usage

- Click the toolbar icon to hide images on the current tab. Click again to show them.
- The first time on each website, Chrome asks for access to that site. If you deny it, images are hidden on the current page only and come back when you reload.
- The badge shows `ON` while images are hidden, and `-` for two seconds on pages where the extension cannot run (for example `chrome://` pages and the Chrome Web Store).
- Hiding stays on when you reload or move between pages of the same website in that tab.
- It resets when you go to a different website, close the tab, restart the browser, or reload or update the extension.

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

TODO: permission list, written once `extension/manifest.json` exists.

## Development

TODO: prerequisites, npm scripts, layout and reload steps, written once `package.json` exists.

## Release

TODO: written once `npm run package` exists.

## Privacy

TODO: privacy summary and link to `PRIVACY.md`, written once `PRIVACY.md` exists.

## License

TODO: license
