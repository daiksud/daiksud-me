const dataset = 'http_requests';
const fields = {
  traffic: ['EdgeStartTimestamp', 'RayID', 'EdgeResponseBytes', 'ClientRequestMethod', 'EdgeResponseStatus', 'EdgeResponseContentType'],
  pages: ['EdgeStartTimestamp', 'RayID', 'ClientIP', 'ClientRequestPath', 'ClientRequestReferer'],
};

function jobSettings(stream, account, bucket, env) {
  const where = { and: [
    { key: 'ClientRequestHost', operator: 'eq', value: 'daiksud.me' },
    { key: 'ClientRequestSource', operator: 'eq', value: 'eyeball' },
  ] };
  if (stream === 'pages') where.and.push(
    { key: 'ClientRequestMethod', operator: 'eq', value: 'GET' },
    { key: 'EdgeResponseStatus', operator: 'eq', value: 200 },
    { or: [
      { key: 'EdgeResponseContentType', operator: 'eq', value: 'text/html' },
      { key: 'EdgeResponseContentType', operator: 'startsWith', value: 'text/html;' },
    ] },
  );
  const credentials = new URLSearchParams({
    'account-id': account, 'access-key-id': env.LOGPUSH_ACCESS_KEY_ID, 'secret-access-key': env.LOGPUSH_SECRET_ACCESS_KEY,
  });
  return {
    name: `daiksud-me-analytics-${stream}`,
    destination_conf: `r2://${bucket}/${stream}/{DATE}?${credentials}`,
    filter: JSON.stringify({ where }), enabled: true, filter_attack_traffic: false,
    output_options: { field_names: fields[stream], output_type: 'ndjson', timestamp_format: 'rfc3339', sample_rate: 1 },
  };
}

function ownedJob(jobs, settings, account) {
  const matches = jobs.filter((job) => job?.name === settings.name);
  if (!matches.length) return;
  const [job] = matches;
  const actual = URL.parse(job.destination_conf);
  const expected = new URL(settings.destination_conf);
  const accounts = actual?.searchParams.getAll('account-id');
  if (matches.length !== 1 || !Number.isSafeInteger(job.id) || job.id < 1 || job.dataset !== dataset
    || actual?.protocol !== 'r2:' || actual.host !== expected.host || actual.pathname !== expected.pathname
    || actual.username || actual.password || actual.hash || accounts.length !== 1 || accounts[0] !== account) {
    throw new Error(`Cannot confirm ownership of ${settings.name}`);
  }
  return job.id;
}

export async function setupLogpush({ env = process.env, fetchImpl = fetch } = {}) {
  for (const key of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ZONE_ID', 'R2_ACCOUNT_ID', 'R2_BUCKET_NAME',
    'LOGPUSH_ACCESS_KEY_ID', 'LOGPUSH_SECRET_ACCESS_KEY']) {
    if (!env[key]) throw new Error(`${key} is required`);
  }
  const { CLOUDFLARE_ZONE_ID: zone, R2_ACCOUNT_ID: account, R2_BUCKET_NAME: bucket } = env;
  if (![zone, account].every((id) => /^[a-f0-9]{32}$/i.test(id))) throw new Error('Invalid Cloudflare zone or account ID');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid R2 bucket name');

  async function api(operation, path, method = 'GET', data) {
    let status;
    try {
      const response = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      status = response.status;
      if (response.ok) {
        const envelope = await response.json();
        if (envelope?.success === true && envelope.result != null) return envelope.result;
      }
    } catch {
      // Transport errors and Cloudflare response bodies can contain the destination credentials.
    }
    throw new Error(`${operation} failed${Number.isInteger(status) ? ` (HTTP ${status})` : ''}`);
  }

  const bucketPath = `/accounts/${account}/r2/buckets/${bucket}`;
  const [managed, custom, lifecycle] = await Promise.all([
    api('Read managed bucket domain', `${bucketPath}/domains/managed`),
    api('List custom bucket domains', `${bucketPath}/domains/custom`),
    api('Read bucket lifecycle', `${bucketPath}/lifecycle`),
  ]);
  if (managed.enabled !== false || !Array.isArray(custom.domains) || custom.domains.length !== 0) {
    throw new Error('The R2 bucket must have managed access disabled and no custom domains');
  }
  if (!Array.isArray(lifecycle.rules) || !lifecycle.rules.some((rule) => {
    const condition = rule?.deleteObjectsTransition?.condition;
    return rule?.enabled === true && rule.conditions?.prefix === '' && condition?.type === 'Age'
      && condition.maxAge === 14 * 86_400;
  })) throw new Error('The R2 bucket requires an enabled 14-day whole-bucket object expiration rule');

  const jobsPath = `/zones/${zone}/logpush/jobs`;
  const jobs = await api('List Logpush jobs', jobsPath);
  if (!Array.isArray(jobs) || jobs.some((job) => !job || typeof job !== 'object')) throw new Error('Invalid Logpush job list');
  const plan = Object.keys(fields).map((stream) => {
    const settings = jobSettings(stream, account, bucket, env);
    return { settings, id: ownedJob(jobs, settings, account) };
  });
  for (const { settings, id } of plan) {
    const job = id
      ? await api(`Update ${settings.name}`, `${jobsPath}/${id}`, 'PUT', settings)
      : await api(`Create ${settings.name}`, jobsPath, 'POST', { dataset, ...settings });
    if (job.name !== settings.name || job.enabled !== true || !Number.isSafeInteger(job.id) || job.id < 1
      || (id && job.id !== id)) throw new Error(`Could not verify ${settings.name}`);
  }
}

if (import.meta.main) {
  try {
    await setupLogpush();
    console.log('Configured the traffic and pages Logpush jobs');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
