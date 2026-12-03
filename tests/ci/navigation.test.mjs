import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNavigation } from '../../scripts/analytics/navigation.mjs';

const knownPaths = new Set(['/', '/posts', '/profile']);
const hit = (clientRequestPath, clientRequestReferer = '', clientIP = '192.0.2.1') =>
  ({ clientRequestPath, clientRequestReferer, clientIP });

test('publishes daily distinct IPs and counts each observed same-site transition', () => {
  const navigation = createNavigation(knownPaths);
  navigation.add(hit('/profile?secret=hidden#section', 'https://daiksud.me/posts?token=hidden'));
  navigation.add(hit('/profile', 'https://daiksud.me/posts#other', '::ffff:c000:201'));
  navigation.add(hit('/posts', 'https://daiksud.me/'));
  navigation.add(hit('/posts', 'https://daiksud.me/profile', '2001:0DB8:0000:0000:0000:0000:0000:0001'));
  navigation.add(hit('/posts', 'https://daiksud.me/posts', '2001:db8::1'));
  navigation.add(hit('/', 'https://other.example/path', '2001:db8::1'));
  navigation.add(hit('/profile', null));
  navigation.add(hit('/profile'));

  assert.deepEqual(navigation.result(), {
    observedUniqueIps: 2,
    pages: [
      { path: '/', observedUniqueIps: 1 },
      { path: '/posts', observedUniqueIps: 2 },
      { path: '/profile', observedUniqueIps: 1 },
    ],
    transitions: [
      { from: '/', to: '/posts', count: 1 },
      { from: '/posts', to: '/profile', count: 2 },
      { from: '/profile', to: '/posts', count: 1 },
    ],
  });
});

test('only recognizes published destinations and absolute same-origin published referers', () => {
  const navigation = createNavigation(knownPaths);
  for (const from of [
    'http://daiksud.me/', 'https://daiksud.me:444/', 'https://other.daiksud.me/',
    'https://daiksud.me.other.example/', 'https://daiksud.me@other.example/',
    'https://user:password@daiksud.me/', 'https://daiksud.me/secret',
    '//daiksud.me/', '/posts', 'https:daiksud.me/posts', 'broken URL',
  ]) navigation.add(hit('/profile', from));
  for (const to of ['https://daiksud.me/', '//daiksud.me/posts', '/_analytics', '/404', '/unknown?secret=hidden']) {
    navigation.add(hit(to, 'https://daiksud.me/posts', '198.51.100.100'));
  }
  assert.deepEqual(navigation.result(), {
    observedUniqueIps: 1, pages: [{ path: '/profile', observedUniqueIps: 1 }], transitions: [],
  });
});

test('malformed records fail without exposing addresses or request data', () => {
  const navigation = createNavigation(knownPaths);
  for (const row of [
    undefined, {}, { clientRequestPath: '/posts' }, hit('/', '', '198.51.100.222-invalid'),
    hit('/', { private: 'payload' }),
  ]) {
    assert.throws(() => navigation.add(row), (error) => {
      assert.ok(['Missing request path', 'Missing or invalid request referer', 'Invalid client IP for a published page'].includes(error.message));
      return true;
    });
  }
  assert.deepEqual(navigation.result(), { observedUniqueIps: 0, pages: [], transitions: [] });
});
