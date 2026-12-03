import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectEvents, validateEventSettings } from '../../scripts/analytics/request-events.mjs';

const availableFields = [
  'clientIP', 'clientRequestPath', 'clientRequestReferer', 'datetime', 'clientRequestHTTPHost',
  'requestSource', 'clientRequestHTTPMethodName', 'edgeResponseStatus', 'edgeResponseContentTypeName',
];
const settings = { enabled: true, availableFields, maxPageSize: 3, maxDuration: 5, notOlderThan: 86400 };
const limits = { maxPageSize: 3, maxDuration: 5, notOlderThan: 86400 };
const start = Date.parse('2026-12-02T15:00:00Z');

test('event settings require access to the fields selected and used in filters', () => {
  assert.deepEqual(validateEventSettings(settings), limits);
  for (const missing of availableFields) {
    assert.throws(() => validateEventSettings({
      ...settings, availableFields: availableFields.filter((field) => field !== missing),
    }), new RegExp(missing));
  }
  for (const change of [{ enabled: false }, { availableFields: null }, { maxPageSize: 0 }, { maxDuration: 0.5 }, { notOlderThan: null }]) {
    assert.throws(() => validateEventSettings({ ...settings, ...change }));
  }
});

test('fetches only matching page requests and consumes every complete window once, including events sharing a timestamp', async () => {
  const row = { clientIP: '192.0.2.7', clientRequestPath: '/example', clientRequestReferer: '' };
  const items = [
    { time: start, row }, { time: start, row },
    { time: start + 2000, row: { ...row, clientRequestPath: '/article' } },
    { time: start + 4000, row }, { time: start + 5000, row }, { time: start + 6000, row },
  ];
  const accepted = [];
  const durations = [];
  await collectEvents({
    start, end: start + 6000, limits, add: (record) => accepted.push(record),
    async queryZone(query, variables) {
      for (const filter of [/datetime_geq:\s*\$start/, /datetime_lt:\s*\$end/, /clientRequestHTTPHost:\s*"daiksud\.me"/,
        /requestSource:\s*"eyeball"/, /clientRequestHTTPMethodName:\s*"GET"/, /edgeResponseStatus:\s*200\b/,
        /edgeResponseContentTypeName:\s*"html"/, /limit:\s*\$limit/]) assert.match(query, filter);
      assert.equal(variables.limit, 3);
      const from = Date.parse(variables.start);
      const to = Date.parse(variables.end);
      durations.push(to - from);
      return { httpRequestsAdaptive: items.filter(({ time }) => time >= from && time < to).slice(0, variables.limit).map(({ row }) => row) };
    },
  });
  assert.ok(durations.every((ms) => ms > 0 && ms <= 5000));
  assert.deepEqual(accepted, items.slice(0, -1).map(({ row }) => row));
});

test('a full single-second window fails instead of reporting a truncated result', async () => {
  const rows = Array.from({ length: 3 }, () => ({ clientIP: '192.0.2.1', clientRequestPath: '/', clientRequestReferer: '' }));
  const accepted = [];
  await assert.rejects(collectEvents({
    start, end: start + 1000, limits, add: (row) => accepted.push(row),
    queryZone: async () => ({ httpRequestsAdaptive: rows }),
  }), /one.second/i);
  assert.deepEqual(accepted, []);
});

test('an explicit null referrer preserves the page request for counting', async () => {
  const row = { clientIP: '192.0.2.1', clientRequestPath: '/', clientRequestReferer: null };
  const accepted = [];
  await collectEvents({
    start, end: start + 1000, limits, add: (record) => accepted.push(record),
    queryZone: async () => ({ httpRequestsAdaptive: [row] }),
  });
  assert.deepEqual(accepted, [row]);
});

test('malformed responses never supply rows from the affected page to the visitor counter', async () => {
  const good = { clientIP: '192.0.2.1', clientRequestPath: '/', clientRequestReferer: '' };
  const missingReferrer = { clientIP: good.clientIP, clientRequestPath: good.clientRequestPath };
  for (const rows of [null, [good, missingReferrer], [good, { ...good, clientRequestReferer: 0 }], Array(4).fill(good)]) {
    const accepted = [];
    await assert.rejects(collectEvents({
      start, end: start + 1000, limits, add: (row) => accepted.push(row),
      queryZone: async () => ({ httpRequestsAdaptive: rows }),
    }));
    assert.deepEqual(accepted, []);
  }
});
