import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupLogpush } from '../../scripts/analytics/setup-logpush.mjs';

const env = {
  CLOUDFLARE_API_TOKEN: 'test-management-token', CLOUDFLARE_ZONE_ID: '1'.repeat(32),
  R2_ACCOUNT_ID: '2'.repeat(32), R2_BUCKET_NAME: 'private-logs',
  LOGPUSH_ACCESS_KEY_ID: 'test-access-key', LOGPUSH_SECRET_ACCESS_KEY: 'test+secret&key=',
};
const bucket = `/accounts/${env.R2_ACCOUNT_ID}/r2/buckets/${env.R2_BUCKET_NAME}`;
const jobsPath = `/zones/${env.CLOUDFLARE_ZONE_ID}/logpush/jobs`;
const rule = {
  enabled: true, conditions: { prefix: '' },
  deleteObjectsTransition: { condition: { type: 'Age', maxAge: 14 * 86_400 } },
};

function cloudflare({ jobs = [], responses = {} } = {}) {
  const writes = [];
  const reads = {
    [`${bucket}/domains/managed`]: { enabled: false }, [`${bucket}/domains/custom`]: { domains: [] },
    [`${bucket}/lifecycle`]: { rules: [rule] }, [jobsPath]: jobs, ...responses,
  };
  async function fetchImpl(url, { headers, method, body, redirect }) {
    assert.equal(headers.Authorization, `Bearer ${env.CLOUDFLARE_API_TOKEN}`);
    assert.equal(redirect, 'error');
    const { origin, pathname, search } = new URL(url);
    assert.equal(origin, 'https://api.cloudflare.com');
    assert.equal(search, '');
    const path = pathname.slice('/client/v4'.length);
    let result;
    if (method === 'GET') result = reads[path];
    else {
      const data = JSON.parse(body);
      writes.push({ path, method, data });
      if (path === jobsPath && method === 'POST') {
        result = { ...data, id: 1 + jobs.length };
        jobs.push(result);
      } else if (method === 'PUT') {
        const existing = jobs.find(({ id }) => path === `${jobsPath}/${id}`);
        if (existing) result = Object.assign(existing, data);
      }
    }
    return Response.json({ success: !!result, result });
  }
  return { jobs, writes, fetchImpl, run: () => setupLogpush({ env, fetchImpl }) };
}

function accepts({ and, or, key, operator, value }, row) {
  if (and) return and.every((condition) => accepts(condition, row));
  if (or) return or.some((condition) => accepts(condition, row));
  if (operator === 'eq') return row[key] === value;
  if (operator === 'startsWith') return row[key].startsWith(value);
  throw new Error('Unexpected Logpush filter operator');
}

test('creates two full-rate NDJSON streams with separate destinations, minimal fields and the production filters', async () => {
  const api = cloudflare();
  await api.run();
  assert.deepEqual(api.writes.map(({ path, method }) => [path, method]), [[jobsPath, 'POST'], [jobsPath, 'POST']]);
  const expected = {
    traffic: ['EdgeStartTimestamp', 'RayID', 'EdgeResponseBytes', 'ClientRequestMethod', 'EdgeResponseStatus', 'EdgeResponseContentType'],
    pages: ['EdgeStartTimestamp', 'RayID', 'ClientIP', 'ClientRequestPath', 'ClientRequestReferer'],
  };
  const row = { ClientRequestHost: 'daiksud.me', ClientRequestSource: 'eyeball',
    ClientRequestMethod: 'GET', EdgeResponseStatus: 200, EdgeResponseContentType: 'text/html' };
  for (const [stream, fieldNames] of Object.entries(expected)) {
    const job = api.jobs.find(({ name }) => name === `daiksud-me-analytics-${stream}`);
    assert.equal(job.dataset, 'http_requests');
    assert.equal(job.enabled, true);
    assert.deepEqual(job.output_options, { field_names: fieldNames, output_type: 'ndjson', timestamp_format: 'rfc3339', sample_rate: 1 });
    const destination = new URL(job.destination_conf);
    assert.equal(destination.protocol, 'r2:');
    assert.equal(destination.host, env.R2_BUCKET_NAME);
    assert.equal(decodeURIComponent(destination.pathname), `/${stream}/{DATE}`);
    assert.deepEqual(Object.fromEntries(destination.searchParams), {
      'account-id': env.R2_ACCOUNT_ID, 'access-key-id': env.LOGPUSH_ACCESS_KEY_ID, 'secret-access-key': env.LOGPUSH_SECRET_ACCESS_KEY,
    });
    const { where } = JSON.parse(job.filter);
    for (const [change, expectedMatch] of [
      [{}, true], [{ EdgeResponseContentType: 'text/html; charset=utf-8' }, true],
      [{ ClientRequestHost: 'other.test' }, false], [{ ClientRequestSource: 'edgeWorkerFetch' }, false],
      [{ ClientRequestMethod: 'HEAD' }, stream === 'traffic'], [{ EdgeResponseStatus: 404 }, stream === 'traffic'],
      [{ EdgeResponseContentType: 'text/htmlfoobar' }, stream === 'traffic'],
      [{ EdgeResponseContentType: 'text/css' }, stream === 'traffic'],
    ]) assert.equal(accepts(where, { ...row, ...change }), expectedMatch);
  }
});

test('reruns update only the owned jobs, restore configuration and rotate redacted destination credentials', async () => {
  const unrelated = { id: 17, name: 'unrelated', dataset: 'http_requests' };
  const api = cloudflare({ jobs: [unrelated] });
  await api.run();
  for (const job of api.jobs.slice(1)) {
    job.destination_conf = job.destination_conf.replace(encodeURIComponent(env.LOGPUSH_SECRET_ACCESS_KEY), 'REDACTED');
    job.enabled = false;
    job.output_options = { field_names: ['ClientIP'] };
  }
  await setupLogpush({ env: { ...env, LOGPUSH_SECRET_ACCESS_KEY: 'rotated-key' }, fetchImpl: api.fetchImpl });
  assert.deepEqual(api.writes.slice(2).map(({ path, method }) => [path, method]),
    [[`${jobsPath}/2`, 'PUT'], [`${jobsPath}/3`, 'PUT']]);
  assert.equal(api.jobs.length, 3);
  assert.deepEqual(unrelated, { id: 17, name: 'unrelated', dataset: 'http_requests' });
  for (const { data } of api.writes.slice(2)) {
    assert.ok(!('dataset' in data));
    assert.ok(data.enabled);
    assert.equal(new URL(data.destination_conf).searchParams.get('secret-access-key'), 'rotated-key');
  }
});

test('public or unverified bucket settings and incomplete expiration rules prevent all job writes', async () => {
  for (const [suffix, response] of [
    ['domains/managed', { enabled: true }], ['domains/managed', {}],
    ['domains/custom', { domains: [{ enabled: false }] }], ['domains/custom', {}],
    ['lifecycle', {}], ['lifecycle', { rules: [] }], ['lifecycle', { rules: [{ ...rule, enabled: false }] }],
    ['lifecycle', { rules: [{ ...rule, conditions: { prefix: 'pages/' } }] }],
    ['lifecycle', { rules: [{ ...rule, deleteObjectsTransition: { condition: { type: 'Age', maxAge: 15 * 86_400 } } }] }],
  ]) {
    const api = cloudflare({ responses: { [`${bucket}/${suffix}`]: response } });
    await assert.rejects(api.run(), /R2 bucket/);
    assert.deepEqual(api.writes, []);
  }
});

test('a duplicate job name, unrelated dataset or unexpected destination blocks all writes', async () => {
  const first = cloudflare();
  await first.run();
  const pages = first.jobs[1];
  for (const jobs of [
    [pages, { ...pages, id: 10 }], [{ ...pages, dataset: 'other' }], [{ ...pages, id: 0 }],
    ...['r2://other/', 'r2://private-logs/traffic/{DATE}', 'r2://private-logs/pages/{DATE}?account-id=other',
      'https://example.org/private'].map((destination_conf) => [{ ...pages, destination_conf }]),
  ]) {
    const api = cloudflare({ jobs });
    await assert.rejects(api.run(), /Cannot confirm ownership of daiksud-me-analytics-pages/);
    assert.deepEqual(api.writes, []);
  }
});

test('errors never expose API responses, transport messages, request URLs or S3 credentials', async () => {
  const raw = [env.CLOUDFLARE_API_TOKEN, env.LOGPUSH_ACCESS_KEY_ID, env.LOGPUSH_SECRET_ACCESS_KEY, 'raw-secret'].join(' ');
  for (const failure of [
    () => { throw new Error(raw); }, () => Response.json({ success: false, errors: [{ message: raw }] }, { status: 400 }),
    () => new Response(raw), () => Response.json({ success: false, errors: [{ message: raw }] }),
  ]) {
    const api = cloudflare();
    const fetchImpl = (url, init) => init.method === 'GET' ? api.fetchImpl(url, init) : failure();
    await assert.rejects(setupLogpush({ env, fetchImpl }), /^Error: Create daiksud-me-analytics-traffic failed(?: \(HTTP (?:200|400)\))?$/);
  }
});
