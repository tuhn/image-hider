// SPEC 2 "Origins of a hostname" and SPEC 6 registration matches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentScriptMatches, hostnameFromOrigin, originsFor } from '../../extension/lib/origins.js';

test('originsFor: http and https, never *:// (B2)', () => {
  assert.deepEqual(originsFor('a.test'), ['http://a.test/*', 'https://a.test/*']);
});

test('hostnameFromOrigin: exact hosts only', () => {
  assert.equal(hostnameFromOrigin('http://a.test/*'), 'a.test');
  assert.equal(hostnameFromOrigin('https://a.test/*'), 'a.test');
  assert.equal(hostnameFromOrigin('https://*.test/*'), null);
  assert.equal(hostnameFromOrigin('http://*/*'), null);
  assert.equal(hostnameFromOrigin('*://a.test/*'), null);
  assert.equal(hostnameFromOrigin('<all_urls>'), null);
  assert.equal(hostnameFromOrigin('chrome://favicon/*'), null);
  assert.equal(hostnameFromOrigin('garbage'), null);
});

test('contentScriptMatches: http(s) patterns only, deduped and sorted', () => {
  assert.deepEqual(
    contentScriptMatches(['https://b.test/*', 'http://a.test/*', 'https://b.test/*', 'chrome://favicon/*', 'file:///*']),
    ['http://a.test/*', 'https://b.test/*'],
  );
  assert.deepEqual(contentScriptMatches(['https://*.test/*', 'http://*.test/*']), ['http://*.test/*', 'https://*.test/*']);
  assert.deepEqual(contentScriptMatches([]), []);
  assert.deepEqual(contentScriptMatches(undefined), []);
});
