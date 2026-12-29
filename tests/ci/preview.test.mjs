import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { matchPreview, findPreview, waitForPreview, readGithub } from '../../scripts/ci/preview.mjs';
import { previewUrl } from '../../scripts/ci/preview-url.mjs';

const sha = 'a'.repeat(40);
const branch = 'ci/161-pr-stages';
const url = 'https://ci-161-pr-stages-daiksud-me.daiksud-a1f.workers.dev/';
const logUrl = 'https://dash.cloudflare.com/builds/fixture';
const evidence = {
  check: { head_sha: sha, app: { id: 85455, slug: 'cloudflare-workers-and-pages' }, name: 'Workers Builds: daiksud-me', status: 'completed', conclusion: 'success', details_url: logUrl },
  suite: { head_sha: sha, head_branch: branch, repository: { full_name: 'daiksud/daiksud-me' } },
  deployment: { id: 123, sha, environment: 'preview', production_environment: false },
  status: { state: 'success', log_url: logUrl, environment_url: url },
};

test('returns the recorded URL only from matching provider, suite, deployment and success status', () => {
  assert.equal(matchPreview(evidence, { sha, branch }), url);
});

test('matches the provider alias for punctuation and uppercase branch names', () => {
  const sourceBranch = 'Fix/API_v2...---';
  const expected = 'https://fix-api-v2-daiksud-me.daiksud-a1f.workers.dev/';
  const record = structuredClone(evidence);
  record.suite.head_branch = sourceBranch;
  record.status.environment_url = expected;
  assert.equal(matchPreview(record, { sha, branch: sourceBranch }), expected);
});

test('preserves the provider DNS boundary and hashes the original long branch', () => {
  assert.equal(new URL(previewUrl('a'.repeat(60))).hostname.split('.')[0].length, 63);
  assert.equal(previewUrl('a'.repeat(52)), `https://${'a'.repeat(52)}-daiksud-me.daiksud-a1f.workers.dev/`);
  assert.equal(previewUrl('a'.repeat(53)), `https://${'a'.repeat(47)}-abe3-daiksud-me.daiksud-a1f.workers.dev/`);
  assert.equal(previewUrl('a'.repeat(60)), `https://${'a'.repeat(47)}-11ee-daiksud-me.daiksud-a1f.workers.dev/`);
  assert.notEqual(previewUrl('A'.repeat(60)), previewUrl('a'.repeat(60)));
});

test('rejects branch aliases without a leading letter instead of inventing a URL', () => {
  for (const sourceBranch of ['123-feature', '___', '']) assert.equal(previewUrl(sourceBranch), null);
});

test('shared URL CLI prints the normalized URL and fails for invalid aliases', async () => {
  const execute = promisify(execFile);
  const result = await execute(process.execPath, ['scripts/ci/preview-url.mjs', 'fix/api_v2']);
  assert.equal(result.stdout.trim(), 'https://fix-api-v2-daiksud-me.daiksud-a1f.workers.dev/');
  await assert.rejects(execute(process.execPath, ['scripts/ci/preview-url.mjs', '123-feature']), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /cannot produce a Cloudflare Preview alias/);
    return true;
  });
});

test('Preview readiness rejects an unusable alias', async () => {
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/ci/preview.mjs', sha, '123-feature']), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /cannot produce a Cloudflare Preview alias/);
    return true;
  });
});

for (const [name, change] of [
  ['provider app', (value) => { value.check.app.id = 1; }],
  ['provider slug', (value) => { value.check.app.slug = 'other'; }],
  ['check name', (value) => { value.check.name = 'other'; }],
  ['provider conclusion', (value) => { value.check.conclusion = 'failure'; }],
  ['provider SHA', (value) => { value.check.head_sha = 'b'.repeat(40); }],
  ['suite repository', (value) => { value.suite.repository.full_name = 'other/repo'; }],
  ['former repository name', (value) => { value.suite.repository.full_name = 'daiksudme/apex'; }],
  ['suite branch', (value) => { value.suite.head_branch = 'other'; }],
  ['suite SHA', (value) => { value.suite.head_sha = 'b'.repeat(40); }],
  ['deployment SHA', (value) => { value.deployment.sha = 'b'.repeat(40); }],
  ['production deployment flagged as preview', (value) => { value.deployment.production_environment = true; }],
  ['missing production flag', (value) => { delete value.deployment.production_environment; }],
  ['deployment environment', (value) => { value.deployment.environment = 'production'; }],
  ['status success', (value) => { value.status.state = 'failure'; }],
  ['provider link', (value) => { value.status.log_url = 'https://other.invalid/'; }],
  ['recorded URL', (value) => { value.status.environment_url = 'https://other.invalid/'; }],
  ['missing suite', (value) => { delete value.suite; }],
  ['missing status', (value) => { delete value.status; }],
]) {
  test(`rejects ${name} mismatch or missing evidence`, () => {
    const value = structuredClone(evidence);
    change(value);
    assert.equal(matchPreview(value, { sha, branch }), null);
  });
}

test('does not infer a Preview from absent source identity or incomplete records', () => {
  assert.equal(matchPreview({}, { sha, branch }), null);
  assert.equal(matchPreview(evidence, { sha }), null);
  assert.equal(matchPreview(evidence, { branch }), null);
});

test('refuses the production branch even if all records carry the expected preview alias', () => {
  const production = structuredClone(evidence);
  production.suite.head_branch = 'main';
  production.status.environment_url = previewUrl('main');
  assert.equal(matchPreview(production, { sha, branch: 'main' }), null);
});

test('consumes an already recorded matching deployment and retains its source evidence', async () => {
  const record = structuredClone(evidence);
  record.check.id = 45;
  record.check.check_suite = { id: 67 };
  record.status.id = 89;
  const responses = {
    [`commits/${sha}/check-runs?per_page=100`]: { check_runs: [record.check] },
    [`deployments?sha=${sha}&environment=preview&per_page=100`]: [record.deployment],
    'check-suites/67': record.suite,
    'deployments/123/statuses?per_page=100': [record.status],
  };
  const read = async (path) => responses[path];
  const result = await findPreview(read, { sha, branch });
  assert.ok(result, 'matching existing Preview must be available immediately');
  assert.equal(result.url, url);
  assert.equal(result.deployment.id, 123);
  assert.equal(result.status.id, 89);
  assert.equal(result.check.id, 45);
});

test('fails on the matching latest deployment status instead of reusing an older success', async () => {
  const record = structuredClone(evidence);
  record.check.check_suite = { id: 67 };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [record.check] };
    if (path.startsWith('check-suites/')) return record.suite;
    if (path.includes('/statuses')) return [{ ...record.status, state: 'failure' }, record.status];
    return [record.deployment];
  };
  await assert.rejects(findPreview(read, { sha, branch }), /Preview deployment failed: failure/);
});

test('waits for delayed evidence within an ordinary readiness limit', async () => {
  let elapsed = 0;
  const record = structuredClone(evidence);
  record.check.check_suite = { id: 67 };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [record.check] };
    if (path.startsWith('check-suites/')) return record.suite;
    if (path.includes('/statuses')) return [record.status];
    return elapsed >= 5 ? [record.deployment] : [];
  };
  const result = await waitForPreview(read, { sha, branch }, {
    timeoutMs: 10, intervalMs: 5, now: () => elapsed, pause: async (ms) => { elapsed += ms; },
  });
  assert.ok(result, 'delayed matching evidence must become available');
  assert.equal(result.deployment.id, 123);
});

test('fails bounded waiting and preserves API errors', async () => {
  let elapsed = 0;
  const options = { timeoutMs: 10, intervalMs: 5, now: () => elapsed, pause: async (ms) => { elapsed += ms; } };
  const missing = async (path) => path.includes('/check-runs') ? { check_runs: [] } : [];
  await assert.rejects(waitForPreview(missing, { sha, branch }, options), /Preview readiness timed out/);
  await assert.rejects(waitForPreview(async () => { throw new Error('API forbidden'); }, { sha, branch }, options), /API forbidden/);
});

for (const [name, path, pages, expected] of [
  ['deployment arrays', 'deployments?per_page=100', [[{ id: 1 }], [{ id: 2 }]], [{ id: 1 }, { id: 2 }]],
  ['check-run objects', `commits/${sha}/check-runs?per_page=100`, [{ check_runs: [{ id: 1 }] }, { check_runs: [{ id: 2 }] }], { check_runs: [{ id: 1 }, { id: 2 }] }],
  ['single suite', 'check-suites/1', [{ id: 1, head_sha: sha }], { id: 1, head_sha: sha }],
]) {
  test(`decodes paginated ${name}`, async () => {
    const execute = async (command, args) => {
      assert.equal(command, 'gh');
      assert.deepEqual(args, ['api', `repos/daiksud/daiksud-me/${path}`, '--paginate', '--slurp']);
      return { stdout: JSON.stringify(pages) };
    };
    assert.deepEqual(await readGithub(path, execute), expected);
  });
}

test('rejects malformed native API shapes', async () => {
  for (const [path, pages] of [
    ['deployments?per_page=100', [{ id: 1 }]],
    [`commits/${sha}/check-runs?per_page=100`, [[{ id: 1 }]]],
    ['check-suites/1', [[{ id: 1 }]]],
  ]) {
    await assert.rejects(readGithub(path, async () => ({ stdout: JSON.stringify(pages) })), /Unexpected GitHub API response/);
  }
});

for (const conclusion of ['failure', 'cancelled', 'timed_out', 'action_required']) {
  test(`fails immediately for the matching terminal provider result ${conclusion}`, async () => {
    const record = structuredClone(evidence);
    record.check.check_suite = { id: 67 };
    record.check.conclusion = conclusion;
    const read = async (path) => {
      if (path.includes('/check-runs')) return { check_runs: [record.check] };
      if (path.startsWith('check-suites/')) return record.suite;
      return [];
    };
    let elapsed = 0;
    await assert.rejects(waitForPreview(read, { sha, branch }, {
      timeoutMs: 10, intervalMs: 5, now: () => elapsed, pause: async (ms) => { elapsed += ms; },
    }), new RegExp(`Preview provider failed: ${conclusion}`));
    record.suite.head_branch = 'unrelated';
    assert.equal(await findPreview(read, { sha, branch }), null);
  });
}

test('ignores unrelated failed status and pending matching evidence', async () => {
  const record = structuredClone(evidence);
  record.check.check_suite = { id: 67 };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [record.check] };
    if (path.startsWith('check-suites/')) return record.suite;
    if (path.includes('/statuses')) return [record.status];
    return [record.deployment];
  };
  record.status.state = 'failure';
  record.status.log_url = 'https://other.invalid/';
  assert.equal(await findPreview(read, { sha, branch }), null);
  record.status.log_url = logUrl;
  record.status.state = 'pending';
  assert.equal(await findPreview(read, { sha, branch }), null);
});

test('selects the latest matching provider attempt over an older failure', async () => {
  const record = structuredClone(evidence);
  record.check.check_suite = { id: 67 };
  const old = { ...record.check, id: 1, conclusion: 'failure' };
  const latest = { ...record.check, id: 2 };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [old, latest] };
    if (path.startsWith('check-suites/')) return record.suite;
    if (path.includes('/statuses')) return [record.status];
    return [record.deployment];
  };
  assert.equal((await findPreview(read, { sha, branch })).url, url);
  latest.status = 'in_progress';
  latest.conclusion = null;
  assert.equal(await findPreview(read, { sha, branch }), null);
});

test('Preview CLI rejects invalid source identity', async () => {
  for (const args of [[], ['not-a-sha', branch], [sha, ''], [sha, 'main']]) {
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/ci/preview.mjs', ...args]), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /A PR source SHA and non-main branch are required/);
      return true;
    });
  }
});

test('reports the failed build even if the Deployments API is unavailable', async () => {
  const failed = { ...evidence.check, check_suite: { id: 67 }, conclusion: 'failure' };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [failed] };
    if (path.startsWith('check-suites/')) return evidence.suite;
    throw new Error('Deployments API unavailable');
  };
  await assert.rejects(findPreview(read, { sha, branch }), /Preview provider failed: failure/);
});

test('a missing build log cannot associate a deployment success or failure with the build', async () => {
  for (const log of [undefined, null, '', ' ', 1]) {
    const record = structuredClone(evidence);
    record.check.check_suite = { id: 67 };
    record.check.details_url = log;
    record.status.log_url = log;
    assert.equal(matchPreview(record, { sha, branch }), null);
    const read = async (path) => {
      if (path.includes('/check-runs')) return { check_runs: [record.check] };
      if (path.startsWith('check-suites/')) return record.suite;
      if (path.includes('/statuses')) return [{ ...record.status, state: 'error' }];
      return [record.deployment];
    };
    assert.equal(await findPreview(read, { sha, branch }), null);
  }
});

test('does not resume polling after the readiness deadline', async () => {
  let elapsed = 0;
  const read = async () => {
    if (elapsed >= 12) throw new Error('GitHub API called after the deadline');
    return { check_runs: [] };
  };
  await assert.rejects(waitForPreview(read, { sha, branch }, {
    timeoutMs: 12, intervalMs: 10, now: () => elapsed, pause: async (ms) => { elapsed += ms; },
  }), /Preview readiness timed out/);
  assert.equal(elapsed, 12);
});

test('reports a failed API endpoint without printing response fragments or gh stderr', async () => {
  for (const execute of [
    async () => ({ stdout: 'PRIVATE_RESPONSE' }),
    async () => { throw Object.assign(new Error('PRIVATE_STDERR'), { code: 1 }); },
  ]) {
    await assert.rejects(readGithub('check-suites/67', execute), (error) => {
      assert.match(error.message, /check-suites\/67/);
      assert.doesNotMatch(error.message, /PRIVATE/);
      return true;
    });
  }
});

test('rejects a malformed API item even on a later page containing valid records', async () => {
  for (const item of [null, 1, [], 'error']) {
    for (const [path, pages] of [
      ['deployments', [[evidence.deployment], [item]]],
      ['deployments/123/statuses', [[evidence.status], [item]]],
      [`commits/${sha}/check-runs`, [{ check_runs: [evidence.check] }, { check_runs: [item] }]],
    ]) {
      await assert.rejects(readGithub(path, async () => ({ stdout: JSON.stringify(pages) })), /Unexpected GitHub API response/);
    }
  }
});

test('rejects a check suite returned for a different check suite ID', async () => {
  const execute = async () => ({ stdout: JSON.stringify([{ ...evidence.suite, id: 68 }]) });
  await assert.rejects(readGithub('check-suites/67', execute), /Unexpected GitHub API response/);
});

test('validates the PR source before using it for a Preview lookup', async () => {
  const unavailable = async () => { throw new Error('GitHub API unavailable'); };
  for (const source of [{ sha: 'abc', branch }, { sha: [sha], branch }, { sha, branch: 'main' }, { sha }]) {
    await assert.rejects(findPreview(unavailable, source), /A PR source SHA and non-main branch are required/);
  }
  await assert.rejects(findPreview(unavailable, { sha, branch: '123' }), /cannot produce a Cloudflare Preview alias/);
});

test('rejects invalid resource IDs before using them in a subsequent API endpoint', async () => {
  for (const id of [0, -1, 1.5, '67?', ['67']]) {
    const check = { ...evidence.check, check_suite: { id } };
    const deployment = { ...evidence.deployment, id };
    for (const [path, pages] of [
      [`commits/${sha}/check-runs`, [{ check_runs: [check] }]],
      ['deployments', [[deployment]]],
    ]) {
      await assert.rejects(readGithub(path, async () => ({ stdout: JSON.stringify(pages) })), /Unexpected GitHub API response/);
    }
  }
});

test('a timeout reports the last missing piece of Preview evidence', async () => {
  const check = { ...evidence.check, check_suite: { id: 67 } };
  for (const [checks, deployments, reason] of [
    [[], [], /matching check/],
    [[{ ...check, status: 'queued' }], [], /build completion/],
    [[check], [], /preview deployment/],
    [[check], [evidence.deployment], /deployment status/],
  ]) {
    const read = async (path) => {
      if (path.includes('/check-runs')) return { check_runs: checks };
      if (path.startsWith('check-suites/')) return evidence.suite;
      if (path.includes('/statuses')) return [];
      return deployments;
    };
    await assert.rejects(waitForPreview(read, { sha, branch }, { timeoutMs: 0 }), reason);
  }
});

test('selects the correct suite when two branches share both the SHA and the alias', async () => {
  const otherBranch = branch.replace('/', '-');
  assert.equal(previewUrl(otherBranch), url);
  const current = { ...evidence.check, id: 10, check_suite: { id: 67 } };
  const other = { ...evidence.check, id: 11, check_suite: { id: 68 }, conclusion: 'failure' };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [other, current] };
    if (path === 'check-suites/68') return { ...evidence.suite, head_branch: otherBranch };
    if (path === 'check-suites/67') return evidence.suite;
    if (path.includes('/statuses')) return [evidence.status];
    return [evidence.deployment];
  };
  assert.equal((await findPreview(read, { sha, branch })).check.id, current.id);
});

test('an unrelated error for a different long-branch alias cannot mask the matching deployment', async () => {
  const longBranch = 'a'.repeat(53);
  const expected = `https://${'a'.repeat(47)}-abe3-daiksud-me.daiksud-a1f.workers.dev/`;
  const check = { ...evidence.check, check_suite: { id: 67 } };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [check] };
    if (path.startsWith('check-suites/')) return { ...evidence.suite, head_branch: longBranch };
    if (path.startsWith('deployments/124/')) return [{ ...evidence.status, state: 'error' }];
    if (path.startsWith('deployments/123/')) return [{ ...evidence.status, environment_url: expected }];
    return [{ ...evidence.deployment, id: 124 }, evidence.deployment];
  };
  assert.equal((await findPreview(read, { sha, branch: longBranch })).url, expected);
});

test('sees a suite correction on a later poll despite repeated attempts for that suite', async () => {
  const check = { ...evidence.check, check_suite: { id: 67 } };
  let elapsed = 0;
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [{ ...check, id: 1 }, { ...check, id: 2 }] };
    if (path.startsWith('check-suites/')) return elapsed ? evidence.suite : { ...evidence.suite, head_branch: null };
    if (path.includes('/statuses')) return [evidence.status];
    return [evidence.deployment];
  };
  const result = await waitForPreview(read, { sha, branch }, {
    timeoutMs: 10, intervalMs: 5, now: () => elapsed, pause: async (ms) => { elapsed += ms; },
  });
  assert.equal(result.check.id, 2);
});

test('an inactive or pending status on the first page supersedes success on an older page', async () => {
  const check = { ...evidence.check, check_suite: { id: 67 } };
  for (const state of ['inactive', 'queued', 'in_progress', 'pending', 'error']) {
    const execute = async (_, args) => {
      const path = args[1];
      let pages;
      if (path.includes('/check-runs')) pages = [{ check_runs: [check] }];
      else if (path.includes('/check-suites/')) pages = [{ ...evidence.suite, id: 67 }];
      else if (path.includes('/statuses')) pages = [[{ ...evidence.status, state }], [evidence.status]];
      else pages = [[evidence.deployment]];
      return { stdout: JSON.stringify(pages) };
    };
    const lookup = findPreview((path) => readGithub(path, execute), { sha, branch });
    if (state === 'error') await assert.rejects(lookup, /Preview deployment failed: error/);
    else assert.equal(await lookup, null);
  }
});

test('losing access while reading a deployment status is not a readiness timeout', async () => {
  const check = { ...evidence.check, check_suite: { id: 67 } };
  const read = async (path) => {
    if (path.includes('/check-runs')) return { check_runs: [check] };
    if (path.startsWith('check-suites/')) return evidence.suite;
    if (path.includes('/statuses')) throw new Error('Deployment status unavailable');
    return [evidence.deployment];
  };
  await assert.rejects(waitForPreview(read, { sha, branch }, { timeoutMs: 0 }), /Deployment status unavailable/);
});
