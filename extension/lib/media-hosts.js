// SPEC 4 iframe row: media-host allowlist. Classic script shared by the content script and unit tests:
// sets globalThis.__imageHider.isMediaFrameUrl. Listed before content/hider.js in the registration.
(() => {
  const ns = (globalThis.__imageHider ??= {});

  /** [hostname, path prefix]. Hostname is exact; the prefix is matched against the URL path. */
  const MEDIA_HOSTS = [
    ['www.youtube.com', '/embed/'],
    ['youtube.com', '/embed/'],
    ['m.youtube.com', '/embed/'],
    ['www.youtube-nocookie.com', '/embed/'],
    ['youtube-nocookie.com', '/embed/'],
    ['player.vimeo.com', '/video/'],
    ['www.dailymotion.com', '/embed/'],
    ['geo.dailymotion.com', '/player'],
    ['www.facebook.com', '/plugins/video.php'],
    ['facebook.com', '/plugins/video.php'],
    ['www.tiktok.com', '/embed/'],
    ['www.tiktok.com', '/player/'],
    ['player.twitch.tv', '/'],
    ['clips.twitch.tv', '/embed'],
    ['open.spotify.com', '/embed'],
    ['www.instagram.com', '/'],
    ['instagram.com', '/'],
  ];

  ns.MEDIA_HOSTS = MEDIA_HOSTS;

  /** True when an iframe URL (already resolved, e.g. `iframe.src`) is a known media player embed. */
  ns.isMediaFrameUrl = (url) => {
    if (!url) return false;
    let u;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return MEDIA_HOSTS.some(([host, prefix]) => u.hostname === host && u.pathname.startsWith(prefix));
  };
})();
