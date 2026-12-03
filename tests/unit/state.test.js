// SPEC 2 state keys, 3.4 lifecycle, 3.1 toggle direction, 3.5 remembered sites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  keysForTab,
  moveTabKeys,
  pageOnlyKey,
  parseKey,
  rememberKey,
  rememberedHostnames,
  stateKey,
  tabMode,
  tabsForHostname,
  toggleDirection,
} from '../../extension/lib/state.js';

test('key formats', () => {
  assert.equal(stateKey(12, 'a.test'), '12|a.test');
  assert.equal(pageOnlyKey(12), 'page-only|12');
});

test('parseKey round-trips and rejects foreign keys', () => {
  assert.deepEqual(parseKey('12|a.test'), { kind: 'state', tabId: 12, hostname: 'a.test' });
  assert.deepEqual(parseKey('page-only|7'), { kind: 'pageOnly', tabId: 7 });
  for (const k of ['foo', 'x|a.test', '12|', 'page-only|x', 'page-only|', '-1|a.test']) assert.equal(parseKey(k), null, k);
});

const stored = {
  '1|a.test': true,
  '1|b.test': true,
  '11|a.test': true,
  'page-only|1': true,
  'page-only|11': true,
  '2|a.test': true,
  unrelated: 5,
};

test('keysForTab: exact tab id, not a prefix of a longer id', () => {
  assert.deepEqual(keysForTab(stored, 1).sort(), ['1|a.test', '1|b.test', 'page-only|1']);
  assert.deepEqual(keysForTab(stored, 3), []);
});

test('moveTabKeys(stored, removedTabId, addedTabId): onReplaced argument order is (added, removed)', () => {
  const { set, remove } = moveTabKeys(stored, 1, 99);
  assert.deepEqual(set, { '99|a.test': true, '99|b.test': true, 'page-only|99': true });
  assert.deepEqual(remove.sort(), ['1|a.test', '1|b.test', 'page-only|1']);
  assert.deepEqual(moveTabKeys(stored, 3, 4), { set: {}, remove: [] });
});

test('tabsForHostname: state keys only', () => {
  assert.deepEqual(
    tabsForHostname(stored, 'a.test').sort((x, y) => x.tabId - y.tabId),
    [
      { key: '1|a.test', tabId: 1 },
      { key: '2|a.test', tabId: 2 },
      { key: '11|a.test', tabId: 11 },
    ],
  );
  assert.deepEqual(tabsForHostname(stored, 'c.test'), []);
});

test('toggleDirection: hidden if key, marker or content script says so', () => {
  const cases = [
    [{}, 'on'],
    [{ stateKey: true }, 'off'],
    [{ pageOnly: true }, 'off'],
    [{ contentHidden: true }, 'off'],
    [{ stateKey: false, pageOnly: false, contentHidden: false }, 'on'],
  ];
  for (const [input, expected] of cases) assert.equal(toggleDirection(input), expected, JSON.stringify(input));
});

test('rememberKey format; never parsed as a session key', () => {
  assert.equal(rememberKey('a.test'), 'hidden-site|a.test');
  assert.equal(parseKey(rememberKey('a.test')), null);
});

test('rememberedHostnames: true entries with a hostname only', () => {
  const local = {
    'hidden-site|a.test': true,
    'hidden-site|b.test': false,
    'hidden-site|': true,
    'hidden-site|c.test': 'yes',
    minSize: { width: 0, height: 0 },
    grayColor: '#808080',
  };
  assert.deepEqual(rememberedHostnames(local), ['a.test']);
  assert.deepEqual(rememberedHostnames({}), []);
});

test('tabMode: tab state wins, remembered only when the tab has none, then page-only', () => {
  assert.equal(tabMode({ state: true }), 'hidden');
  assert.equal(tabMode({ state: false, remembered: true }), 'shown', 'explicit shown in this tab');
  assert.equal(tabMode({ state: undefined, remembered: true }), 'hidden', 'first visit follows the remembered site');
  assert.equal(tabMode({ state: undefined, remembered: false }), 'shown');
  assert.equal(tabMode({ pageOnly: true }), 'pageOnly');
  assert.equal(tabMode({ state: false, pageOnly: true }), 'pageOnly');
  assert.equal(tabMode({ state: true, pageOnly: true }), 'hidden');
  assert.equal(tabMode(), 'shown');
});
