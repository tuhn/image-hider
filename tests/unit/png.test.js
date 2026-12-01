// scripts/png.mjs: the decoder used by E2E pixel checks round-trips the encoder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePng, encodePng } from '../../scripts/png.mjs';

test('decodePng(encodePng(...)) returns the same RGBA pixels', () => {
  const fn = (x, y) => [x * 10, y * 20, (x + y) * 5, x === 0 ? 0 : 255];
  const { width, height, data } = decodePng(encodePng(7, 5, fn));
  assert.equal(width, 7);
  assert.equal(height, 5);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 7; x++) {
    assert.deepEqual([...data.subarray((y * 7 + x) * 4, (y * 7 + x) * 4 + 4)], fn(x, y));
  }
});
