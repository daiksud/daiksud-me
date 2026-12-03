import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect } from '../../scripts/analytics/collect.mjs';

const day = (date, requests = 6) => ({ date, requests, visits: 2, responseBytes: 900 });
const group = { count: 6, sum: { visits: 2, edgeResponseBytes: 900 } };
const settings = { enabled: true, notOlderThan: 31 * 86400, maxDuration: 30 * 86400 };
const cloudflare = (zone) => Response.json({ data: { viewer: { zones: [zone] } }, errors: null });

async function fixture(t, days = []) {
  const dir = await mkdtemp(join(tmpdir(), 'daily-analytics-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivePath = join(dir, '_analytics');
  await writeFile(archivePath, JSON.stringify({ timezone: 'Asia/Tokyo', days }));
  return {
    archivePath,
    zoneId: 'test-zone',
    token: 'test-token',
    now: new Date('2026-12-03T15:30:00Z'), // December 4 in Tokyo
  };
}

function api(readGroups, limits = settings) {
  return async (url, options) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    const { query, variables } = JSON.parse(options.body);
    assert.equal(variables.zoneTag, 'test-zone');
    if (query.includes('settings')) return cloudflare({ settings: { httpRequestsAdaptiveGroups: limits } });
    assert.match(query, /datetime_geq:\s*\$start/);
    assert.match(query, /datetime_lt:\s*\$end/);
    assert.match(query, /clientRequestHTTPHost:\s*"daiksud\.me"/);
    assert.match(query, /requestSource:\s*"eyeball"/);
    return readGroups(variables);
  };
}

test('first collection publishes the previous complete Tokyo day, including only its public metrics', async (t) => {
  const options = await fixture(t);
  const windows = [];
  await collect({ ...options, fetchImpl: api(({ start, end }) => {
    windows.push([start, end]);
    return cloudflare({ httpRequestsAdaptiveGroups: [group], zoneTag: 'private' });
  }) });
  assert.deepEqual(windows, [['2026-12-02T15:00:00.000Z', '2026-12-03T15:00:00.000Z']]);
  assert.deepEqual(JSON.parse(await readFile(options.archivePath)), {
    timezone: 'Asia/Tokyo', days: [day('2026-12-03')],
  });
});

test('recovery fills available missing days and replaces yesterday without duplicating older records', async (t) => {
  const old = day('2026-10-01');
  const kept = day('2026-12-02', 17);
  const options = await fixture(t, [old, kept, day('2026-12-03', 9)]);
  const windows = [];
  const fetchImpl = api(({ start }) => {
    windows.push(start);
    return cloudflare({ httpRequestsAdaptiveGroups: [] });
  }, { ...settings, notOlderThan: 3 * 86400 + 3600 });
  await collect({ ...options, fetchImpl });
  assert.deepEqual(windows, ['2026-11-30T15:00:00.000Z', '2026-12-02T15:00:00.000Z']);
  const zero = (date) => ({ date, requests: 0, visits: 0, responseBytes: 0 });
  assert.deepEqual(JSON.parse(await readFile(options.archivePath)).days, [old, zero('2026-12-01'), kept, zero('2026-12-03')]);
});

test('manual collection replaces only the requested date and an identical rerun has identical output', async (t) => {
  const kept = day('2026-12-03', 10);
  const options = await fixture(t, [day('2026-12-01', 19), kept]);
  const fetchImpl = api(({ start }) => {
    assert.equal(start, '2026-11-30T15:00:00.000Z');
    return cloudflare({ httpRequestsAdaptiveGroups: [group] });
  });
  await collect({ ...options, fetchImpl, date: '2026-12-01' });
  const once = await readFile(options.archivePath, 'utf8');
  await collect({ ...options, fetchImpl, date: '2026-12-01' });
  assert.equal(await readFile(options.archivePath, 'utf8'), once);
  assert.deepEqual(JSON.parse(once).days, [day('2026-12-01'), kept]);
});

test('invalid, unfinished and partially expired dates never change the archive', async (t) => {
  const options = await fixture(t);
  const before = await readFile(options.archivePath, 'utf8');
  let dataQueries = 0;
  const fetchImpl = api(() => {
    dataQueries++;
    return cloudflare({ httpRequestsAdaptiveGroups: [group] });
  });
  for (const date of ['2026-02-30', '2026-12-1', '2026-12-04', '2026-12-05', '2026-11-03']) {
    await assert.rejects(collect({ ...options, date, fetchImpl }));
  }
  assert.equal(dataQueries, 0);
  assert.equal(await readFile(options.archivePath, 'utf8'), before);
});

test('a failed or incomplete response on a later day leaves the entire original archive intact', async (t) => {
  const options = await fixture(t, [day('2026-12-01')]);
  const before = await readFile(options.archivePath, 'utf8');
  for (const badResponse of [
    () => new Response(null, { status: 503 }),
    () => Response.json({ data: { viewer: { zones: [] } } }),
    () => Response.json({ data: { viewer: { zones: [{ httpRequestsAdaptiveGroups: [] }] } }, errors: [{ message: 'denied' }] }),
    () => cloudflare({}),
    () => cloudflare({ httpRequestsAdaptiveGroups: [{ count: 20, sum: { visits: null, edgeResponseBytes: 0 } }] }),
  ]) {
    const fetchImpl = api(({ start }) => start === '2026-12-01T15:00:00.000Z'
      ? cloudflare({ httpRequestsAdaptiveGroups: [group] }) : badResponse());
    await assert.rejects(collect({ ...options, fetchImpl }));
    assert.equal(await readFile(options.archivePath, 'utf8'), before);
  }
});

test('unavailable analytics or missing retention information cannot produce a zero-traffic day', async (t) => {
  const options = await fixture(t, [day('2026-12-01')]);
  const before = await readFile(options.archivePath, 'utf8');
  for (const limits of [{ ...settings, enabled: false }, { ...settings, notOlderThan: null }]) {
    const fetchImpl = api(() => cloudflare({ httpRequestsAdaptiveGroups: [] }), limits);
    await assert.rejects(collect({ ...options, fetchImpl }), /did not grant/);
    assert.equal(await readFile(options.archivePath, 'utf8'), before);
  }
});
