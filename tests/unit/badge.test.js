// SPEC 3.1, 3.2, 7: badge text and titles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_COLOR, DEFAULT_TITLE, badgeFor } from '../../extension/lib/badge.js';

test('badge color and default title', () => {
  assert.equal(BADGE_COLOR, '#5f6368');
  assert.equal(DEFAULT_TITLE, 'Click to hide images');
});

test('badgeFor each mode', () => {
  assert.deepEqual(badgeFor('hidden', 'a.test'), { text: 'ON', title: 'Images hidden on a.test. Click to show' });
  assert.deepEqual(badgeFor('pageOnly'), {
    text: 'ON',
    title: 'Hidden for this page only (no site access, will not survive reload)',
  });
  assert.deepEqual(badgeFor('shown'), { text: '', title: 'Click to hide images' });
  assert.deepEqual(badgeFor('unavailable'), { text: '-', title: 'Image Hider is not available on this page' });
  assert.throws(() => badgeFor('nope'));
});
