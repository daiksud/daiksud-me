import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogDay, eventDay } from '../../scripts/analytics/log-day.mjs';

const start = '2026-12-02T15:00:00.123456789Z';
const ray = '0123456789abcdef';
const knownPaths = new Set(['/', '/posts']);
const traffic = (overrides) => ({
  EdgeStartTimestamp: start, RayID: ray, EdgeResponseBytes: 17, ClientRequestMethod: 'GET',
  EdgeResponseStatus: 200, EdgeResponseContentType: 'text/html; charset=utf-8', ...overrides,
});
const page = (overrides) => ({
  EdgeStartTimestamp: start, RayID: ray, ClientIP: '192.0.2.1',
  ClientRequestPath: '/posts?secret=request', ClientRequestReferer: 'https://daiksud.me/?secret=referer',
  ...overrides,
});
const empty = { observedUniqueIps: 0, pages: [], transitions: [] };

test('assigns requests to Tokyo calendar days by their original event timestamp', () => {
  for (const [timestamp, date] of [
    ['2026-12-02T14:59:59.999999999Z', '2026-12-02'], ['2026-12-02T15:00:00Z', '2026-12-03'],
    ['2026-12-03T00:00:00.123456789+09:00', '2026-12-03'], ['2026-12-02T07:00:00-08:00', '2026-12-03'],
  ]) assert.equal(eventDay({ EdgeStartTimestamp: timestamp }), date);
  for (const timestamp of [undefined, 123, '2026-12-02', '2026-02-30T00:00:00Z', '2026-12-03T00:00:00', 'secret-value']) {
    assert.throws(() => eventDay({ EdgeStartTimestamp: timestamp }), /^Error: Invalid Logpush event timestamp$/);
  }
});

test('replays count once while events sharing a Ray ID remain separate at full timestamp precision', () => {
  const day = createLogDay(knownPaths);
  const later = { EdgeStartTimestamp: '2026-12-02T15:00:00.123456790Z' };
  for (const fields of [later, later, {}, {}]) day.add('pages', page(fields));
  assert.equal(day.result(), null);
  for (const fields of [{}, later, later, {}]) day.add('traffic', traffic(fields));
  assert.deepEqual(day.result(), { requests: 2, responseBytes: 34, navigation: {
    observedUniqueIps: 1, pages: [{ path: '/posts', observedUniqueIps: 1 }],
    transitions: [{ from: '/', to: '/posts', count: 2 }],
  } });
});

test('verifies every eligible HTML request even when its destination is outside the public page list', () => {
  const day = createLogDay(knownPaths);
  day.add('traffic', traffic());
  assert.equal(day.result(), null);
  day.add('pages', page({ ClientRequestPath: '/unknown/private-value' }));
  assert.deepEqual(day.result(), { requests: 1, responseBytes: 17, navigation: empty });
});

test('only publishes an empty page summary when actual traffic proves there were no eligible HTML requests', () => {
  const day = createLogDay(knownPaths);
  assert.equal(day.result(), null);
  for (const [i, fields] of [
    { EdgeResponseContentType: 'text/css' }, { EdgeResponseStatus: 404 },
    { ClientRequestMethod: 'POST' }, { EdgeResponseContentType: 'text/htmlx' },
    { EdgeResponseContentType: 'TEXT/HTML' }, { EdgeResponseContentType: 'text/html ; charset=utf-8' },
  ].entries()) day.add('traffic', traffic({ ...fields, RayID: String(i) }));
  assert.deepEqual(day.result(), { requests: 6, responseBytes: 102, navigation: empty });
});

test('equal stream sizes with different request identities leave the day incomplete', () => {
  const day = createLogDay(knownPaths);
  day.add('traffic', traffic());
  day.add('pages', page({ RayID: 'different-ray' }));
  assert.equal(day.result(), null);
});

test('conflicting redeliveries and malformed records fail without revealing request fields', () => {
  for (const [stream, before, after] of [
    ['traffic', traffic(), traffic({ EdgeResponseBytes: 50 })],
    ['pages', page(), page({ ClientRequestReferer: 'https://example.org/secret' })],
    ['pages', page(), page({ ClientIP: '192.0.2.77' })],
  ]) {
    const day = createLogDay(knownPaths);
    day.add(stream, before);
    assert.throws(() => day.add(stream, after), /^Error: Conflicting Logpush records for the same request$/);
  }
  const day = createLogDay(knownPaths);
  assert.throws(() => day.add('traffic', traffic({ EdgeResponseBytes: 'secret' })), /^Error: Invalid Logpush traffic fields$/);
  assert.throws(() => day.add('pages', page({ ClientRequestReferer: undefined })), /^Error: Invalid Logpush page fields$/);
});
