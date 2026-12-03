import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { loadKnownPaths } from '../../scripts/analytics/public-pages.mjs';

test('only built pages can be named in the public navigation statistics', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'analytics-pages-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(loadKnownPaths(directory), /Build the site/);
  for (const file of ['index.html', 'posts/index.html', 'articles/記事/index.html', 'rfc:3986@example/index.html', '404.html', '_analytics', 'images/post.png']) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), '');
  }
  assert.deepEqual(await loadKnownPaths(directory), new Set(['/', '/posts', '/articles/' + encodeURIComponent('記事'), '/rfc:3986@example']));
});
