// SPEC 4.2: gray shade. Classic scripts, imported for side effects (hider-css.js needs gray.js first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../extension/lib/gray.js';
import '../../extension/content/hider-css.js';

const { gray, css } = globalThis.__imageHider;

test('storage key and default', () => {
  assert.equal(gray.KEY, 'grayColor');
  assert.equal(gray.DEFAULT, '#808080');
  assert.equal(gray.normalize(undefined), '#808080');
});

test('parse accepts grays as #rgb or #rrggbb, any case, and returns #rrggbb', () => {
  assert.equal(gray.parse('#404040'), '#404040');
  assert.equal(gray.parse(' #AbAbAb '), '#ababab');
  assert.equal(gray.parse('#888'), '#888888');
  assert.equal(gray.parse('#000'), '#000000');
  assert.equal(gray.parse('#FFFFFF'), '#ffffff');
});

test('parse rejects colours that are not gray and anything malformed', () => {
  for (const bad of ['#808081', '#f00', '#12', '808080', '#8080808', 'gray', '', null, 128, {}, '#ggg']) {
    assert.equal(gray.parse(bad), null, JSON.stringify(bad));
    assert.equal(gray.normalize(bad), '#808080', JSON.stringify(bad));
  }
});

test('level and fromLevel round-trip; fromLevel clamps', () => {
  for (let n = 0; n <= 255; n++) assert.equal(gray.level(gray.fromLevel(n)), n);
  assert.equal(gray.fromLevel(128), '#808080');
  assert.equal(gray.fromLevel(-4), '#000000');
  assert.equal(gray.fromLevel(300), '#ffffff');
  assert.equal(gray.fromLevel('abc'), '#000000');
});

test('invertAmount lands on the level whether the browser rounds or truncates', () => {
  for (let n = 0; n <= 255; n++) {
    const v = Number(gray.invertAmount(gray.fromLevel(n))) * 255;
    assert.equal(Math.round(v), n, `round ${n}`);
    assert.equal(Math.min(255, Math.floor(v)), n, `floor ${n}`);
  }
  assert.equal(gray.invertAmount('#808080'), '0.5029');
  assert.equal(gray.invertAmount('#ffffff'), '1.0000');
});

test('main stylesheet uses the given gray for filter and background colour', () => {
  const text = css.main('#404040');
  assert.match(text, /invert\(0\.2520\) !important/);
  assert.equal(text.match(/background-color: #404040 !important/g).length, 4);
  assert.doesNotMatch(text, /#808080/);
  assert.doesNotMatch(css.blanket, /background-color/);
});
