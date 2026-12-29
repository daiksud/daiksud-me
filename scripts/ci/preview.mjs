import { setTimeout as delay } from 'node:timers/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { previewUrl } from './preview-url.mjs';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRecordList(value) {
  return Array.isArray(value) && value.every(isRecord);
}

function validId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export async function readGithub(path, execute = promisify(execFile)) {
  let pages;
  try {
    const { stdout } = await execute('gh', ['api', `repos/daiksud/daiksud-me/${path}`, '--paginate', '--slurp'], {
      timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
    });
    pages = JSON.parse(stdout);
  } catch (error) {
    // Both gh and JSON.parse can embed remote response text in their errors.
    const reason = error instanceof SyntaxError ? 'invalid JSON'
      : error.killed ? 'timed out'
      : Number.isInteger(error.code) ? `gh exited with code ${error.code}` : 'request failed';
    throw new Error(`GitHub API ${path}: ${reason}`);
  }
  if (Array.isArray(pages) && pages.length) {
    if (/^deployments(?:\?|$)/.test(path) && pages.every(isRecordList)
      && pages.every((page) => page.every((deployment) => validId(deployment.id)))) return pages.flat();
    if (/^deployments\/\d+\/statuses(?:\?|$)/.test(path) && pages.every(isRecordList)) return pages.flat();
    if (/^commits\/[0-9a-f]{40}\/check-runs(?:\?|$)/.test(path)
      && pages.every((page) => isRecordList(page?.check_runs)
        && page.check_runs.every((check) => !check.check_suite || validId(check.check_suite.id)))) {
      return { check_runs: pages.flatMap((page) => page.check_runs) };
    }
    if (/^check-suites\/\d+$/.test(path) && pages.length === 1
      && isRecord(pages[0]) && validId(pages[0].id) && path === `check-suites/${pages[0].id}`) return pages[0];
  }
  throw new Error(`Unexpected GitHub API response for ${path}`);
}

export async function waitForPreview(read, source, {
  timeoutMs = 600_000, intervalMs = 10_000, now = Date.now, pause = delay,
} = {}) {
  const started = now();
  let waitingFor;
  do {
    const result = await inspectPreview(read, source);
    if (result.evidence) return result.evidence;
    waitingFor = result.waitingFor;
    const remaining = timeoutMs - (now() - started);
    if (remaining <= 0) break;
    await pause(Math.min(intervalMs, remaining));
  } while (now() - started < timeoutMs);
  throw new Error(`Preview readiness timed out waiting for ${waitingFor}`);
}

function linksToBuild(check, status) {
  const url = check?.details_url;
  return typeof url === 'string' && url.trim() !== '' && status?.log_url === url;
}

function isPrSource({ sha, branch }) {
  return typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha)
    && typeof branch === 'string' && branch !== '' && branch !== 'main';
}

function isProviderCheck(check, sha) {
  return check?.head_sha === sha
    && check.app?.id === 85455
    && check.app.slug === 'cloudflare-workers-and-pages'
    && check.name === 'Workers Builds: daiksud-me';
}

function isSourceSuite(suite, { sha, branch }) {
  return suite?.repository?.full_name === 'daiksud/daiksud-me'
    && suite.head_sha === sha && suite.head_branch === branch;
}

function isPreviewDeployment(deployment, sha) {
  return deployment?.sha === sha && deployment.environment === 'preview'
    && deployment.production_environment === false;
}

export async function findPreview(read, source) {
  return (await inspectPreview(read, source)).evidence ?? null;
}

async function inspectPreview(read, source) {
  if (!isPrSource(source)) throw new Error('A PR source SHA and non-main branch are required');
  const expectedUrl = previewUrl(source.branch);
  if (!expectedUrl) throw new Error('The source branch cannot produce a Cloudflare Preview alias');
  const { check_runs: checks } = await read(`commits/${source.sha}/check-runs?per_page=100`);
  const candidates = checks.filter((check) => isProviderCheck(check, source.sha) && check.check_suite?.id);
  // Attempts in the same suite share a source. Refresh it on the next poll.
  const seenSuites = new Set();
  for (const check of candidates.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))) {
    if (seenSuites.has(check.check_suite.id)) continue;
    seenSuites.add(check.check_suite.id);
    const suite = await read(`check-suites/${check.check_suite.id}`);
    if (!isSourceSuite(suite, source)) continue;
    if (check.status !== 'completed') return { waitingFor: 'build completion' };
    if (check.conclusion !== 'success') throw new Error(`Preview provider failed: ${check.conclusion}`);
    const deployments = await read(`deployments?sha=${source.sha}&environment=preview&per_page=100`);
    let waitingFor = 'a preview deployment';
    for (const deployment of deployments) {
      if (!isPreviewDeployment(deployment, source.sha)) continue;
      waitingFor = 'a matching successful deployment status';
      const statuses = await read(`deployments/${deployment.id}/statuses?per_page=100`);
      const status = statuses[0];
      const evidence = { check, suite, deployment, status };
      const url = matchEvidence(evidence, source, expectedUrl);
      if (url) return { evidence: { ...evidence, url } };
      if (linksToBuild(check, status)
        && status.environment_url === expectedUrl
        && ['failure', 'error'].includes(status.state)) {
        throw new Error(`Preview deployment failed: ${status.state}`);
      }
    }
    return { waitingFor };
  }
  return { waitingFor: 'a matching check' };
}

export function matchPreview(evidence, source) {
  if (!isPrSource(source)) return null;
  return matchEvidence(evidence, source, previewUrl(source.branch));
}

function matchEvidence({ check, suite, deployment, status }, source, expectedUrl) {
  const matches = isProviderCheck(check, source.sha)
    && check.status === 'completed' && check.conclusion === 'success'
    && isSourceSuite(suite, source)
    && isPreviewDeployment(deployment, source.sha)
    && status?.state === 'success'
    && linksToBuild(check, status)
    && status?.environment_url === expectedUrl;
  return matches ? status.environment_url : null;
}

if (import.meta.main) {
  try {
    const [sha, branch] = process.argv.slice(2);
    const started = Date.now();
    const result = await waitForPreview(readGithub, { sha, branch });
    console.log(JSON.stringify({
      sourceHeadSha: sha, sourceBranch: branch, previewUrl: result.url,
      checkId: result.check.id, suiteId: result.check.check_suite.id,
      deploymentId: result.deployment.id, statusId: result.status.id,
      providerWaitMs: Date.now() - started,
    }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
