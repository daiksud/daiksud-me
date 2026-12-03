import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect } from '../../scripts/analytics/collect.mjs';

const zeroNavigation = { observedUniqueIps: 0, pages: [], transitions: [] };

async function fixture(t, days = []) {
  const dir = await mkdtemp(join(tmpdir(), 'daily-analytics-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivePath = join(dir, '_analytics');
  await writeFile(archivePath, JSON.stringify({ timezone: 'Asia/Tokyo', days }));
  const warnings = [];
  return {
    archivePath, knownPaths: new Set(['/', '/posts']), warnings,
    now: new Date('2026-12-03T18:17:00Z'), // December 4, 03:17 in Tokyo
    firstFullDate: '2026-12-01', warn: (message) => warnings.push(message),
  };
}

function request(instant, number, contentType = 'text/css', bytes = 75) {
  return {
    EdgeStartTimestamp: instant, RayID: number.toString(16).padStart(16, '0'),
    EdgeResponseBytes: bytes, ClientRequestMethod: 'GET',
    EdgeResponseStatus: 200, EdgeResponseContentType: contentType,
  };
}

function page(row, path, referer) {
  return {
    EdgeStartTimestamp: row.EdgeStartTimestamp, RayID: row.RayID,
    ClientIP: '192.0.2.10', ClientRequestPath: path, ClientRequestReferer: referer,
  };
}

const prior = (date, requests = 2) => ({ date, requests, responseBytes: 412 });
const archive = async (options) => JSON.parse(await readFile(options.archivePath, 'utf8'));
const logs = (traffic, pages = []) => async ({ onRow }) => {
  for (const row of pages) onRow('pages', row);
  for (const row of traffic) onRow('traffic', row);
};

test('one manual run replaces the selected Tokyo day with only public metrics and is byte-identical on retry', async (t) => {
  const kept = prior('2026-12-02');
  const options = await fixture(t, [kept, prior('2026-12-03', 20)]);
  const home = request('2026-12-02T15:00:00.000000001Z', 1, 'text/html', 120);
  const posts = request('2026-12-03T14:59:59.999999999Z', 2, 'text/html', 120);
  const css = request('2026-12-03T12:00:00Z', 3);
  const readLogs = logs([
    request('2026-12-02T14:59:59.999999999Z', 4), home, posts, css, request('2026-12-03T15:00:00Z', 5),
  ], [page(home, '/', 'https://external.example/private'), page(posts, '/posts?private=query', 'https://daiksud.me/?secret=1')]);
  await collect({ ...options, date: '2026-12-03', readLogs });
  assert.deepEqual(await archive(options), {
    timezone: 'Asia/Tokyo', days: [kept, {
      date: '2026-12-03', requests: 3, responseBytes: 315,
      navigation: {
        observedUniqueIps: 1, pages: [{ path: '/', observedUniqueIps: 1 }, { path: '/posts', observedUniqueIps: 1 }],
        transitions: [{ from: '/', to: '/posts', count: 1 }],
      },
    }],
  });
  const once = await readFile(options.archivePath, 'utf8');
  await collect({ ...options, date: '2026-12-03', readLogs });
  assert.equal(await readFile(options.archivePath, 'utf8'), once);
  assert.deepEqual(options.warnings, []);
});

test('scheduled recovery recomputes the last 13 complete days, retains older records and drops the legacy visits metric', async (t) => {
  const old = prior('2026-11-20');
  const options = await fixture(t, [{ ...old, visits: 2 }, prior('2026-11-21', 99)]);
  const rows = [
    request('2026-11-20T14:59:59Z', 1), // November 20 is outside the window
    request('2026-11-20T15:00:00Z', 2), request('2026-12-02T17:00:00Z', 3),
    request('2026-12-03T15:00:00Z', 4), // today
  ];
  await collect({ ...options, firstFullDate: '2026-10-01', readLogs: logs(rows) });
  const cssDay = (date, requests) => ({ date, requests, responseBytes: 75 * requests, navigation: zeroNavigation });
  assert.deepEqual((await archive(options)).days, [old, cssDay('2026-11-21', 1), cssDay('2026-12-03', 1)]);
  assert.equal(options.warnings.length, 11);
  // A late delivery changes an already published day on the next scheduled run.
  rows.push(request('2026-11-21T10:00:00Z', 5));
  await collect({ ...options, firstFullDate: '2026-10-01', readLogs: logs(rows) });
  assert.deepEqual((await archive(options)).days, [old, cssDay('2026-11-21', 2), cssDay('2026-12-03', 1)]);
});

test('the first full logging date bounds recovery; no traffic or incomplete page coverage preserves existing values', async (t) => {
  const kept = prior('2026-12-02');
  const options = await fixture(t, [kept]);
  const html = request('2026-12-01T15:00:00Z', 1, 'text/html');
  await collect({ ...options, readLogs: logs([request('2026-11-29T15:00:00Z', 2), html, request('2026-12-02T15:00:00Z', 3)]) });
  assert.deepEqual((await archive(options)).days, [
    kept, { date: '2026-12-03', requests: 1, responseBytes: 75, navigation: zeroNavigation },
  ]);
  assert.deepEqual(options.warnings.map((message) => message.match(/\d{4}-\d{2}-\d{2}/)?.[0]), ['2026-12-01', '2026-12-02']);
  for (const warning of options.warnings) assert.doesNotMatch(warning, /RayID|192\.0\.2|text\/html|0000000000000001/);
});

test('a run before the first complete date does not read either log stream', async (t) => {
  const options = await fixture(t);
  await collect({ ...options, firstFullDate: '2026-12-04', readLogs: () => assert.fail('read before first date') });
  assert.deepEqual((await archive(options)).days, []);
  assert.deepEqual(options.warnings, []);
});

test('invalid dates, incomplete dates and dates outside retention are rejected before any R2 read', async (t) => {
  const options = await fixture(t);
  const before = await readFile(options.archivePath, 'utf8');
  const noRead = () => assert.fail('read logs for invalid input');
  for (const date of ['2026-11-30', '2026-02-30', '2026-12-4', '2026-12-04', '2026-12-05']) {
    await assert.rejects(collect({ ...options, date, readLogs: noRead }), /complete Tokyo log date/);
  }
  await assert.rejects(collect({ ...options, firstFullDate: '2026-01-01', date: '2026-11-20', readLogs: noRead }), /complete Tokyo log date/);
  await assert.rejects(collect({ ...options, firstFullDate: '', readLogs: noRead }), /ANALYTICS_FIRST_FULL_DATE/);
  assert.equal(await readFile(options.archivePath, 'utf8'), before);
});

test('an R2 failure after a valid day leaves the original archive byte-for-byte intact', async (t) => {
  const options = await fixture(t, [{ ...prior('2026-10-01'), visits: 1 }]);
  const before = await readFile(options.archivePath, 'utf8');
  const readLogs = async ({ onRow }) => {
    onRow('traffic', request('2026-11-30T15:00:00Z', 1));
    throw new Error('R2 stream failed');
  };
  await assert.rejects(collect({ ...options, readLogs }), /R2 stream failed/);
  assert.equal(await readFile(options.archivePath, 'utf8'), before);
  assert.deepEqual(options.warnings, []);
});

test('archives with malformed JSON, identifiers or unsafe paths cannot reach publication', async (t) => {
  const options = await fixture(t);
  const privateValue = 'private-referrer-user-id-1234';
  const record = prior('2026-12-01');
  const archives = [
    privateValue,
    JSON.stringify({ timezone: 'Asia/Tokyo', days: [], clientIP: privateValue }),
    JSON.stringify({ timezone: 'Asia/Tokyo', days: [{ ...record, ipHash: privateValue }] }),
    ...[
      { ...zeroNavigation, visitors: [privateValue] },
      { ...zeroNavigation, pages: [{ path: '/', observedUniqueIps: 1, digest: privateValue }] },
      { ...zeroNavigation, transitions: [{ from: '/', to: '/posts', count: 1, referrer: privateValue }] },
      { observedUniqueIps: 1, pages: [{ path: '/posts?token=' + privateValue, observedUniqueIps: 1 }], transitions: [] },
    ].map((navigation) => JSON.stringify({ timezone: 'Asia/Tokyo', days: [{ ...record, navigation }] })),
  ];
  for (const original of archives) {
    await writeFile(options.archivePath, original);
    await assert.rejects(collect({ ...options, readLogs: () => assert.fail('read before validating the archive') }),
      (error) => /archive/.test(error.message) && !error.message.includes(privateValue));
    assert.equal(await readFile(options.archivePath, 'utf8'), original);
  }
});
