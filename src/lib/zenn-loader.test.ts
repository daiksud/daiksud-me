import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadZennArticles } from './zenn';

const article = '---\ntitle: 掲載記事\npublished: true\npublished_at: 2020-01-01\n---\n本文';
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zenn-fixture-'));
  vi.stubEnv('ZENN_ARTICLES_DIR', directory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

it('removes articles on the next load after retraction or deletion', async () => {
  const withdrawn = join(directory, 'withdrawn.md');
  const deleted = join(directory, 'deleted.md');
  await writeFile(withdrawn, article);
  await writeFile(deleted, article);
  expect((await loadZennArticles()).map(({ id }) => id).sort()).toEqual(['deleted', 'withdrawn']);

  await writeFile(withdrawn, '---\npublished: false\n---\n');
  await rm(deleted);
  expect(await loadZennArticles()).toEqual([]);
});
