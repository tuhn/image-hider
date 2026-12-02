// SPEC 4.1: size threshold. Classic script, imported for side effects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../extension/lib/size-threshold.js';

const { size } = globalThis.__imageHider;

test('storage key and default', () => {
  assert.equal(size.KEY, 'minSize');
  assert.deepEqual(size.DEFAULT, { width: 0, height: 0 });
  assert.equal(size.isActive(size.DEFAULT), false, '0 x 0 hides everything');
});

test('normalize keeps whole pixels in 0..10000', () => {
  assert.deepEqual(size.normalize({ width: 120, height: '80' }), { width: 120, height: 80 });
  assert.deepEqual(size.normalize({ width: 99.9, height: 1e9 }), { width: 99, height: 10000 });
  for (const bad of [undefined, null, {}, 'x', { width: -5, height: 'abc' }, { width: NaN, height: Infinity }]) {
    assert.deepEqual(size.normalize(bad), { width: 0, height: 0 }, JSON.stringify(bad));
  }
});

test('isActive when either side is set', () => {
  assert.equal(size.isActive({ width: 1, height: 0 }), true);
  assert.equal(size.isActive({ width: 0, height: 1 }), true);
});

test('isLarge needs both sides strictly over the threshold', () => {
  const t = { width: 100, height: 50 };
  assert.equal(size.isLarge(101, 51, t), true);
  assert.equal(size.isLarge(100, 51, t), false, 'equal width is not larger');
  assert.equal(size.isLarge(101, 50, t), false, 'equal height is not larger');
  assert.equal(size.isLarge(900, 40, t), false, 'thin banner');
  assert.equal(size.isLarge(40, 900, t), false);
  assert.equal(size.isLarge(0, 0, { width: 0, height: 0 }), false, 'an empty box is never large');
  assert.equal(size.isLarge(300, 1, { width: 200, height: 0 }), true, 'height 0 means any height');
});
