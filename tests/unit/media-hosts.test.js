// SPEC 4 iframe row: media-host allowlist (host + optional path prefix). Classic script, imported for side effects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../extension/lib/media-hosts.js';

const { isMediaFrameUrl } = globalThis.__imageHider;

test('media embeds match', () => {
  for (const url of [
    'https://www.youtube.com/embed/aqz-KE-bpKQ',
    'https://youtube.com/embed/x?autoplay=1',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    'https://player.vimeo.com/video/76979871',
    'https://www.dailymotion.com/embed/video/x7tgad0',
    'https://geo.dailymotion.com/player.html?video=x7tgad0',
    'https://www.facebook.com/plugins/video.php?href=x',
    'https://www.tiktok.com/embed/v2/7000000000000000000',
    'https://www.tiktok.com/player/v1/7000000000000000000',
    'https://player.twitch.tv/?channel=x&parent=a.test',
    'https://clips.twitch.tv/embed?clip=x&parent=a.test',
    'https://open.spotify.com/embed/track/abc',
    'https://open.spotify.com/embed-podcast/episode/abc',
    'https://www.instagram.com/p/abc/embed/',
    'HTTPS://WWW.YOUTUBE.COM/embed/x',
  ]) {
    assert.equal(isMediaFrameUrl(url), true, url);
  }
});

test('non-media iframes and look-alikes do not match', () => {
  for (const url of [
    'https://www.google.com/maps/embed?pb=1',
    'https://js.stripe.com/v3/',
    'https://www.youtube.com/watch?v=x',
    'https://www.facebook.com/plugins/like.php',
    'https://open.spotify.com/track/abc',
    'https://evil-youtube.com/embed/x',
    'https://www.youtube.com.evil.test/embed/x',
    'https://vimeo.com/76979871',
    'about:blank',
    'javascript:void(0)',
    '',
    undefined,
    'not a url',
  ]) {
    assert.equal(isMediaFrameUrl(url), false, String(url));
  }
});
