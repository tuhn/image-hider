// SPEC 2: hostname and scriptable URL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostnameOf, isScriptableUrl } from '../../extension/lib/urls.js';

test('hostnameOf: exact hostname, ports and schemes share it', () => {
  assert.equal(hostnameOf('http://localhost:3000/a'), 'localhost');
  assert.equal(hostnameOf('https://localhost:8080/b?x#y'), 'localhost');
  assert.equal(hostnameOf('https://a.example.com/'), 'a.example.com');
  assert.notEqual(hostnameOf('https://a.example.com/'), hostnameOf('https://example.com/'));
  assert.equal(hostnameOf('HTTPS://Example.COM/'), 'example.com');
});

test('hostnameOf: undefined, empty, invalid or host-less gives null', () => {
  assert.equal(hostnameOf(undefined), null);
  assert.equal(hostnameOf(''), null);
  assert.equal(hostnameOf('not a url'), null);
  assert.equal(hostnameOf('about:blank'), null);
});

test('isScriptableUrl: http and https pages', () => {
  assert.equal(isScriptableUrl('http://a.test:8787/basic.html'), true);
  assert.equal(isScriptableUrl('https://example.com/'), true);
  assert.equal(isScriptableUrl('https://chrome.google.com/'), true, 'only /webstore is the store');
  assert.equal(isScriptableUrl('https://chrome.google.com/webstorefront'), true, 'path segment, not prefix');
});

test('isScriptableUrl: everything else is not scriptable', () => {
  for (const url of [
    undefined,
    '',
    'chrome://version/',
    'edge://settings',
    'view-source:https://example.com/',
    'about:blank',
    'file:///C:/x.html',
    'data:text/html,hi',
    'chrome-extension://abc/page.html',
    'https://chromewebstore.google.com/detail/x',
    'https://chrome.google.com/webstore',
    'https://chrome.google.com/webstore/detail/x',
  ]) {
    assert.equal(isScriptableUrl(url), false, String(url));
  }
});
