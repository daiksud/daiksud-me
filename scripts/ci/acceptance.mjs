import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serveBuild } from '../../tests/acceptance/server.mjs';

const execute = promisify(execFile);

async function checkAnalytics(previewUrl) {
  const snapshot = JSON.parse(await readFile('public/_analytics', 'utf8'));
  assert.deepEqual(JSON.parse(await readFile('dist/_analytics', 'utf8')), snapshot,
    'The build publishes the repository analytics snapshot');
  if (previewUrl) {
    const response = await fetch(new URL('/_analytics', previewUrl), {
      redirect: 'manual', signal: AbortSignal.timeout(15_000),
    });
    assert.equal(response.status, 200, 'The public analytics URL responds directly');
    assert.match(response.headers.get('content-type') ?? '', /^application\/json(?:\s*;|$)/i);
    const source = process.env.PREVIEW_SOURCE_SHA;
    const expected = source
      ? JSON.parse((await execute('git', ['show', `${source}:public/_analytics`])).stdout)
      : snapshot;
    assert.deepEqual(await response.json(), expected, 'Preview serves the analytics snapshot from the deployed commit');
  }
}

async function runAcceptance(previewUrl) {
  const outputRoot = 'test-results/acceptance';
  const local = await serveBuild();
  try {
    await mkdir(outputRoot, { recursive: true });
    await checkAnalytics(previewUrl);
    const commands = [
      [process.execPath, ['--run', 'test:integration'], 'integration'],
      [process.execPath, ['tests/acceptance/reader.browser.mjs', local.url], 'local'],
      ...(previewUrl ? [[process.execPath, ['tests/acceptance/reader.browser.mjs', previewUrl], 'preview']] : []),
    ];
    for (const [index, [command, args, label]] of commands.entries()) {
      let result;
      const started = Date.now();
      try {
        result = await execute(command, args, {
          timeout: label === 'integration' ? 180_000 : 120_000, maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, ACCEPTANCE_ARTIFACT_DIR: join(outputRoot, label) },
        });
      } catch (error) {
        const details = JSON.stringify({ label, elapsedMs: Date.now() - started,
          code: error.code, signal: error.signal, killed: error.killed });
        await writeFile(join(outputRoot, `command-${index + 1}.log`),
          `${details}\n${error.stack ?? error.message}\n${error.stdout ?? ''}\n${error.stderr ?? ''}`);
        throw error;
      }
      await writeFile(join(outputRoot, `command-${index + 1}.log`), `${result.stdout}\n${result.stderr}`);
    }
  } finally {
    await local.close();
  }
}

if (import.meta.main) {
  try {
    await runAcceptance(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
