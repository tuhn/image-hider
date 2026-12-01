// SPEC 4 background row: which computed background-image values contain an image. Classic script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../extension/lib/css-image.js';

const { hasImageUrl } = globalThis.__imageHider;

test('url(), image-set() with url, data: URLs and mixed layers are images', () => {
  for (const v of [
    'url("http://a.test/assets/bg.png")',
    'url(http://a.test/x.png)',
    'image-set(url("http://a.test/a.png") 1x, url("http://a.test/b.png") 2x)',
    '-webkit-image-set(url("http://a.test/a.png") 1x)',
    'image-set("http://a.test/a.png" 1x)',
    'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27%3E%3C/svg%3E")',
    'linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.2)), url("http://a.test/bg.png")',
    'URL("http://a.test/x.png")',
    'cross-fade(url("a.png") 50%, url("b.png"))',
  ]) {
    assert.equal(hasImageUrl(v), true, v);
  }
});

test('none, empty and pure gradients are not images', () => {
  for (const v of [
    'none',
    '',
    undefined,
    'linear-gradient(90deg, rgb(255, 0, 128), rgb(0, 192, 255))',
    'radial-gradient(circle, rgb(255, 212, 0), rgb(0, 138, 62))',
    'repeating-linear-gradient(45deg, red 0px, blue 10px)',
    'linear-gradient(red, blue), conic-gradient(red, blue)',
    'image-set(linear-gradient(red, blue) 1x)',
  ]) {
    assert.equal(hasImageUrl(v), false, String(v));
  }
});
