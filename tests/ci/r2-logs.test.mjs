import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { readR2Logs } from '../../scripts/analytics/r2-logs.mjs';

const bucket = 'test-bucket';
const batch = (rows) => gzipSync(rows.map((row) => JSON.stringify(row)).join('\n'));
const end = (keys = []) => ({ IsTruncated: false, Contents: keys.map((Key) => ({ Key })) });

test('reads both private prefixes across every page and delivers the original NDJSON records', async () => {
  const requests = [];
  const objects = new Map([
    ['traffic/20261203/first.log.gz', [{ EdgeStartTimestamp: '2026-12-01T15:00:00Z', ClientIP: '192.0.2.10' }]],
    ['traffic/20261203/second.log.gz', [{ EdgeStartTimestamp: '2026-12-02T15:00:00Z' }]],
    ['pages/20261203/content.log.gz', [{ ClientRequestPath: '/記事' }, { ClientRequestPath: '/' }]],
  ]);
  const client = { async send(command) {
    assert.equal(command.input.Bucket, bucket);
    if (command instanceof ListObjectsV2Command) {
      const { Prefix, ContinuationToken } = command.input;
      requests.push([Prefix, ContinuationToken]);
      if (Prefix === 'pages/') return end(['pages/20261203/content.log.gz']);
      if (ContinuationToken) return end(['traffic/20261203/second.log.gz']);
      return { IsTruncated: true, NextContinuationToken: 'page2', Contents: [
        { Key: 'traffic/', Size: 0 }, { Key: 'traffic/ownership-challenge-1a2b3c4d.txt' },
        { Key: 'traffic/test.txt.gz' }, { Key: 'traffic/20261203/first.log.gz' },
      ] };
    }
    assert.ok(command instanceof GetObjectCommand);
    const bytes = batch(objects.get(command.input.Key));
    return { Body: Readable.from([bytes.subarray(0, 9), bytes.subarray(9)]) };
  } };
  const rows = { traffic: [], pages: [] };
  await readR2Logs({ bucket, client, onRow: (stream, row) => rows[stream].push(row) });
  assert.equal(requests.length, 3);
  assert.ok(requests.some(([prefix, token]) => prefix === 'traffic/' && token === 'page2'));
  assert.deepEqual(rows.traffic.sort((a, b) => a.EdgeStartTimestamp.localeCompare(b.EdgeStartTimestamp)), [
    ...objects.get('traffic/20261203/first.log.gz'), ...objects.get('traffic/20261203/second.log.gz'),
  ]);
  assert.deepEqual(rows.pages, objects.get('pages/20261203/content.log.gz'));
});

test('repeated listings of the same log object do not count its records twice', async () => {
  const key = 'traffic/20261203/item.log.gz';
  const client = { async send(command) {
    if (command instanceof GetObjectCommand) return { Body: Readable.from([batch([{ value: 1 }])]) };
    if (command.input.Prefix === 'pages/') return end();
    return command.input.ContinuationToken ? end([key])
      : { ...end([key]), IsTruncated: true, NextContinuationToken: 'next' };
  } };
  const received = [];
  await readR2Logs({ bucket, client, onRow: (stream, row) => received.push([stream, row]) });
  assert.deepEqual(received, [['traffic', { value: 1 }]]);
});

test('rejects corrupt, partially downloaded and malformed batches without disclosing object keys or payloads', async () => {
  const sensitive = 'private-object-or-record';
  const valid = batch([{ value: sensitive }]);
  const badBody = async function* () { yield valid.subarray(0, 10); throw new Error(sensitive); };
  for (const body of [
    () => Readable.from([valid.subarray(0, -1)]),
    () => Readable.from([gzipSync('{"v":1}\n{' + sensitive)]),
    () => Readable.from([gzipSync('null')]),
    () => Readable.from(badBody()),
    () => { throw new Error(sensitive); },
  ]) {
    const client = { async send(command) {
      if (command instanceof GetObjectCommand) return { Body: body() };
      return end([command.input.Prefix + sensitive + '.log.gz']);
    } };
    await assert.rejects(readR2Logs({ client, bucket, onRow() {} }), (error) => {
      assert.doesNotMatch(error.message, new RegExp(sensitive));
      return true;
    });
  }
});

test('rejects incomplete listings, unknown objects and consumer errors without exposing raw input', async () => {
  const sensitive = 'unexpected-sensitive-details';
  for (const page of [
    { IsTruncated: true }, { IsTruncated: true, NextContinuationToken: 'same' },
    { Contents: [] }, { ...end(), KeyCount: 2 }, end(['traffic/' + sensitive + '.txt']), end(['other/' + sensitive + '.log.gz']),
    () => { throw new Error(sensitive); }, end(['traffic/row.log.gz']),
  ]) {
    const client = { async send(command) {
      if (command instanceof GetObjectCommand) return { Body: Readable.from([batch([{ field: sensitive }])]) };
      return typeof page === 'function' ? page() : page;
    } };
    await assert.rejects(readR2Logs({ client, bucket, onRow: (_stream, row) => { throw new Error(row.field); } }), (error) => {
      assert.doesNotMatch(error.message, new RegExp(sensitive));
      return true;
    });
  }
});

test('rejects a short response even when the delivered part is a complete gzip member', async () => {
  const received = batch([{ EdgeStartTimestamp: '2026-12-02T15:00:00Z' }]);
  const client = { async send(command) {
    if (command instanceof GetObjectCommand) {
      assert.equal(command.input.IfMatch, '"batch"');
      return { Body: Readable.from([received]), ContentLength: received.length };
    }
    return { IsTruncated: false, Contents: [{ Key: command.input.Prefix + 'batch.log.gz', ETag: '"batch"', Size: received.length + 10 }] };
  } };
  await assert.rejects(readR2Logs({ client, bucket, onRow() {} }), /complete traffic Logpush batch/);
});
