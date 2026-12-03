# Privacy policy: Image Hider

Effective date: TODO: owner sets the date this policy is published.

Image Hider is a Chrome extension that covers the images on the current tab with solid gray when you click its toolbar icon.

## Data collected

None. Image Hider does not collect, store on a server, sell, or share any personal or browsing data.

## Network requests

None. The extension contains no code that sends requests to any server, loads no remote code, and has no analytics or error reporting.

## What is kept on your computer

To remember which tabs have images hidden or shown, the extension keeps entries in Chrome's session storage (`chrome.storage.session`). Each entry is a tab number with either a website hostname (for example `12|example.com`) or a "this page only" marker (`page-only|12`).
This storage stays in memory on your computer, is never synced, and Chrome deletes it when the browser closes or the extension is reloaded, updated or disabled. The extension also removes a tab's entries when the tab is closed.

So that a website you left with images hidden is hidden again the next time you open it, the extension keeps the hostname of each such website (for example `hidden-site|example.com`) in Chrome's local storage (`chrome.storage.local`) on your computer. A hostname is removed when you turn hiding off on that website or remove the extension's access to it. Nothing is added or removed from incognito windows.

The settings on the options page, the minimum image size to hide (two numbers, width and height in pixels) and the gray shade (a color code such as `#808080`), are kept in local storage too.

Local storage is never synced and is removed when you uninstall the extension.

## Site access

The first time you hide images on a website, Chrome asks whether Image Hider may access that site. The access is used only to paint images gray on that site's pages. Page content is read only inside your browser to find images, and is never stored or sent anywhere.
You can remove site access at any time in `chrome://extensions` > Image Hider > Details > Site access.

## Changes

Changes to this policy are published at this address with a new effective date.

## Contact

TODO: owner contact (email or issue tracker URL).
