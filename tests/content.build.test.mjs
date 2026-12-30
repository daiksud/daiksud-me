// @ts-nocheck
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { checkSharedPreview } from './acceptance/open-graph.browser.mjs';
import { parseFeed } from './acceptance/rss.browser.mjs';
import { serveBuild } from './acceptance/server.mjs';

const projectDirs = [];
async function prepareProject() {
  const projectDir = await mkdtemp(join(tmpdir(), 'apex-build-'));
  projectDirs.push(projectDir);
  await cp('src', join(projectDir, 'src'), {
    recursive: true,
    filter: (source) => source !== join('src', 'content') && !source.includes('.test.'),
  });
  for (const file of ['astro.config.ts', 'package.json', 'tsconfig.json']) {
    await cp(file, join(projectDir, file));
  }
  await cp('tests/fixtures/content', join(projectDir, 'src/content'), { recursive: true });
  await cp('tests/fixtures/public', join(projectDir, 'public'), { recursive: true });
  await cp('public/og-image.png', join(projectDir, 'public/og-image.png'));
  await symlink(join(process.cwd(), 'node_modules'), join(projectDir, 'node_modules'), 'dir');
  return projectDir;
}

const astroCli = join(process.cwd(), 'node_modules', 'astro', 'bin', 'astro.mjs');

function buildOptions(projectDir) {
  return {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, ZENN_ARTICLES_DIR: join(projectDir, 'src/content/zenn') },
  };
}

function buildProject(projectDir) {
  const started = performance.now();
  try {
    execFileSync(process.execPath, [astroCli, 'build'], { ...buildOptions(projectDir), timeout: 60_000 });
  } catch (error) {
    const elapsed = Math.round(performance.now() - started);
    throw new Error(`Fixture build failed after ${elapsed}ms in ${projectDir}\n${error.stdout ?? ''}`, { cause: error });
  }
}

it('RSS-03 preserves Japanese and XML-sensitive title and summary text', async () => {
  const projectDir = await prepareProject();
  const postPath = join(projectDir, 'src/content/posts/fixture-post.md');
  await writeFile(postPath, (await readFile(postPath, 'utf8'))
    .replace(/^title:.*$/m, `title: ${JSON.stringify('日本語 & <記事> "引用" \'例\'')}`)
    .replace(/^description:.*$/m, `description: ${JSON.stringify('要約 & <説明> "引用" \'例\'')}`));
  buildProject(projectDir);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const item = (await parseFeed(page, await readFile(join(projectDir, 'dist/rss.xml'), 'utf8'))).items[0];
    expect(item.title).toBe('日本語 & <記事> "引用" \'例\'');
    expect(item.description).toBe('要約 & <説明> "引用" \'例\'');
  } finally {
    await browser.close();
  }
}, 60_000);

it('RSS-02 and OG-02 preserve feed identity on summary edits and redraw cards on title edits', async () => {
  const projectDir = await prepareProject();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const buildFeed = async () => {
      buildProject(projectDir);
      return parseFeed(page, await readFile(join(projectDir, 'dist/rss.xml'), 'utf8'));
    };
    // Exercise both edits in the same two builds, on separate articles.
    const secondPost = join(projectDir, 'src/content/posts/second-post.md');
    const source = await readFile(secondPost, 'utf8');
    const cardPath = join(projectDir, 'dist/og/second-post.png');
    await writeFile(secondPost, source.replace('title: second-post', 'title: 春の記録'));
    const before = (await buildFeed()).items[0];
    const originalCard = await readFile(cardPath);
    const postPath = join(projectDir, 'src/content/posts/fixture-post.md');
    await writeFile(postPath, (await readFile(postPath, 'utf8'))
      .replace('description: 生成HTMLを検証するための記事。', 'description: An edited fixture summary.\nupdatedAt: 2026-01-06'));
    await writeFile(secondPost, source.replace('title: second-post', 'title: 夏の記録'));
    const after = (await buildFeed()).items[0];
    expect((await readFile(cardPath)).equals(originalCard)).toBe(false);
    expect(after.description).toBe('An edited fixture summary.');
    expect(after.guid).toBe(before.guid);
    expect(after.date).toBe(before.date);
    expect(after.guid).toBe('https://daiksud.me/fixture-post');
    expect(after.date).toBe('2026-01-04T00:00:00.000Z');
  } finally {
    await browser.close();
  }
}, 30_000);

afterAll(async () => {
  await Promise.all(projectDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

it.each(['populated', 'empty'])('builds %s content that readers can navigate and read', async (content) => {
  const projectDir = await prepareProject();
  if (content === 'empty') {
    // Exercise a warm build after the last article is removed.
    buildProject(projectDir);
    await rm(join(projectDir, 'src/content/posts'), { recursive: true });
    await writeFile(join(projectDir, 'src/content/x-articles.yaml'), '');
    const articles = join(projectDir, 'src/content/zenn');
    for (const file of await readdir(articles)) {
      if (file.endsWith('.md')) await rm(join(articles, file));
    }
  }
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  try {
    await promisify(execFile)(process.execPath, ['tests/acceptance/reader.browser.mjs', server.url, content === 'empty' ? '--empty' : '--fixtures'], {
      timeout: 120_000,
      env: { ...process.env, ACCEPTANCE_ARTIFACT_DIR: `test-results/acceptance/fixtures-${content}` },
    });
  } finally {
    await server.close();
  }
}, 120_000);

it.each([
  ['malformed YAML', "'123':\n  title: AI: Code review\n"],
  ['invalid status ID', "'../articles': { title: Example, description: Test, publishedAt: '2026-01-01T00:00:00Z' }"],
])('rejects X article metadata with %s', async (_, source) => {
  const projectDir = await prepareProject();
  await writeFile(join(projectDir, 'src/content/x-articles.yaml'), source);
  const result = spawnSync(process.execPath, [astroCli, 'build'], buildOptions(projectDir));
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toContain('src/content/x-articles.yaml');
}, 30_000);

describe('tag references during build', () => {
  it('rejects duplicate catalog slugs before rendering conflicting tag groups', async () => {
    const projectDir = await prepareProject();
    await cp('tests/fixtures/invalid/duplicate-tags.yaml', join(projectDir, 'src/content/tags.yaml'));
    const result = spawnSync(process.execPath, [astroCli, 'build'], buildOptions(projectDir));

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('Duplicate tag slug "fixture-tag"');
  }, 30_000);

  it('rejects an undefined tag on an article older than the latest three', async () => {
    const projectDir = await prepareProject();
    await cp('tests/fixtures/invalid/old-post.md', join(projectDir, 'src/content/posts/old-post.md'));
    const result = spawnSync(process.execPath, [astroCli, 'build'], buildOptions(projectDir));

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain('old-post');
    expect(result.stdout + result.stderr).toContain('undefined-tag');
  }, 30_000);
});


describe('root article route collisions', () => {
  it.each(['posts', 'tags', '404'])('rejects an article that would occupy /%s', async (slug) => {
    const projectDir = await prepareProject();
    await cp('tests/fixtures/content/posts/fixture-post.md', join(projectDir, `src/content/posts/${slug}.md`));
    const result = spawnSync(process.execPath, [astroCli, 'build'], buildOptions(projectDir));

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain(`Post slug "${slug}" conflicts with an existing page`);
  }, 30_000);
});

it('OG-01 describes each static page with production Open Graph metadata', async () => {
  const projectDir = await prepareProject();
  const postPath = join(projectDir, 'src/content/posts/fixture-post.md');
  const title = '日本語 & <記事> "引用" </script>';
  const description = '要約 & <説明> "引用"';
  await writeFile(postPath, (await readFile(postPath, 'utf8'))
    .replace(/^title:.*$/m, `title: ${JSON.stringify(title)}`)
    .replace(/^description:.*$/m, `description: ${JSON.stringify(description)}`));
  buildProject(projectDir);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const [path, expectedTitle, expectedDescription, type] of [
      ['/', 'daiksud.me', '技術の実験や個人プロジェクト、そこから学んだこと・考えたことを綴るブログです。', 'website'],
      ['/posts', '記事一覧 | daiksud.me', 'つくったもの、学んだこと、考えたことを綴った記事の一覧です。', 'website'],
      ['/tags', 'タグ一覧 | daiksud.me', 'タグごとに新しい記事から探せます。', 'website'],
      ['/profile', 'フィクスチャーのプロフィール | daiksud.me', '共通記事表示を確認するプロフィール。', 'article'],
      ['/fixture-post', `${title} | daiksud.me`, description, 'article'],
    ]) {
      const html = await readFile(join(projectDir, 'dist', path, 'index.html'), 'utf8');
      const parsed = await page.evaluate((html) => {
        const document = new DOMParser().parseFromString(html, 'text/html');
        return {
          canonical: [...document.head.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute('href')),
          structured: [...document.head.querySelectorAll('script[type="application/ld+json"]')]
            .map((node) => JSON.parse(node.textContent)),
          author: document.head.querySelector('meta[name="author"]')?.content,
          profile: document.head.querySelector('link[rel="author"]')?.getAttribute('href'),
          language: document.documentElement.lang,
          title: document.title,
          description: document.querySelector('meta[name="description"]').content,
          card: document.head.querySelector('meta[name="twitter:card"]')?.content,
          article: [...document.head.querySelectorAll('meta[property^="article:"]')]
            .map((meta) => [meta.getAttribute('property'), meta.content]),
          metadata: [...document.head.querySelectorAll('meta[property^="og:"]')]
            .map((meta) => [meta.getAttribute('property'), meta.content]),
        };
      }, html);
      const expected = [
        ['og:title', expectedTitle], ['og:description', expectedDescription],
        ['og:type', type], ['og:url', `https://daiksud.me${path}`], ['og:site_name', 'daiksud.me'],
        ['og:locale', 'ja_JP'],
      ];
      const metadata = parsed.metadata.filter(([name]) => expected.some(([property]) => property === name));
      expect(metadata.sort()).toEqual(expected.sort());
      expect(parsed.canonical).toEqual([`https://daiksud.me${path}`]);
      if (type === 'article') {
        expect(parsed.structured).toHaveLength(1);
        expect(parsed.structured[0]).toMatchObject({
          '@type': 'BlogPosting', headline: expectedTitle.replace(' | daiksud.me', ''),
          url: 'https://daiksud.me' + path, description: expectedDescription,
          author: { name: 'daiksud', url: 'https://daiksud.me/profile' },
          image: Object.fromEntries(parsed.metadata)['og:image'],
        });
      } else {
        expect(parsed.structured).toEqual([]);
      }
      expect(parsed.author).toBe(type === 'article' ? 'daiksud' : undefined);
      expect(parsed.profile).toBe(type === 'article' ? 'https://daiksud.me/profile' : undefined);
      expect(parsed.language).toBe('ja');
      expect(parsed.title).toBe(expectedTitle);
      expect(parsed.description).toBe(expectedDescription);
      expect(parsed.card).toBe(type === 'article' ? 'summary_large_image' : undefined);
      if (path === '/profile') {
        expect(parsed.article).toEqual([
          ['article:published_time', '2026-01-01T00:00:00.000Z'],
          ['article:modified_time', '2026-01-05T00:00:00.000Z'],
          ['article:tag', 'development'], ['article:tag', 'fixture-tag'],
        ]);
      } else if (type === 'website') {
        expect(parsed.article).toEqual([]);
      }
    }
  } finally {
    await browser.close();
  }
}, 30_000);

it('OG-02 uses the brand image, generated article cards and an explicit image with its own dimensions', async () => {
  const projectDir = await prepareProject();
  const posts = join(projectDir, 'src/content/posts');
  const custom = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#114477' } }).jpeg().toBuffer();
  await writeFile(join(posts, 'cover.jpg'), custom);
  const rotated = await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#117744' } })
    .withMetadata({ orientation: 6 }).png().toBuffer();
  await writeFile(join(posts, 'rotated.png'), rotated);
  for (const [slug, image] of [['fixture-post', './cover.jpg\nogImageAlt: 青い空 & 海'], ['third-post', './rotated.png']]) {
    const postPath = join(posts, slug + '.md');
    const source = await readFile(postPath, 'utf8');
    await writeFile(postPath, source.replace('tags:', `ogImage: ${image}\ntags:`));
  }
  buildProject(projectDir);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const checkImage = async (path, alt, type, width, height) => {
      const html = await readFile(join(projectDir, 'dist', path, 'index.html'), 'utf8');
      const images = await page.evaluate((html) => [...new DOMParser()
        .parseFromString(html, 'text/html').head.querySelectorAll('meta[property^="og:image"]')]
        .map((meta) => [meta.getAttribute('property'), meta.content]), html);
      const url = new URL(Object.fromEntries(images)['og:image']);
      expect(url.origin).toBe('https://daiksud.me');
      expect(images.sort()).toEqual([
        ['og:image', url.href], ['og:image:alt', alt], ['og:image:type', type],
        ['og:image:width', String(width)], ['og:image:height', String(height)],
      ].sort());
      return url.pathname;
    };
    const brandAlt = '暗い背景のターミナル風ウィンドウに青いカーソルと daiksud.me、つくる。学ぶ。書く。繰り返す。の文字を配置した画像。';
    for (const path of ['/', '/posts', '/tags']) {
      expect(await checkImage(path, brandAlt, 'image/png', 1536, 864)).toBe('/og-image.png');
    }
    expect((await readFile(join(projectDir, 'dist/og-image.png'))).equals(await readFile('public/og-image.png'))).toBe(true);
    for (const [slug, title] of [['profile', 'フィクスチャーのプロフィール'], ['second-post', 'second-post']]) {
      const path = await checkImage('/' + slug, title, 'image/png', 1200, 630);
      expect(path).toBe(`/og/${slug}.png`);
      const image = await readFile(join(projectDir, 'dist', path));
      expect(await sharp(image).metadata()).toMatchObject({ format: 'png', width: 1200, height: 630 });
    }
    const path = await checkImage('/fixture-post', '青い空 & 海', 'image/jpeg', 960, 540);
    expect((await readFile(join(projectDir, 'dist', path))).equals(custom)).toBe(true);
    const rotatedPath = await checkImage('/third-post', 'third-post', 'image/png', 630, 1200);
    expect((await readFile(join(projectDir, 'dist', rotatedPath))).equals(rotated)).toBe(true);
    const server = await serveBuild(join(projectDir, 'dist'));
    try {
      await checkSharedPreview(page, server.url);
    } finally {
      await server.close();
    }
  } finally {
    await browser.close();
  }
}, 30_000);

it('TOC-01 shows an ordered sticky outline beside the article', async () => {
  const projectDir = await prepareProject();
  const fixture = await readFile('tests/fixtures/toc/basic.md', 'utf8');
  const paragraphs = Array(32).fill('This paragraph keeps the article long enough to read while its outline remains available beside the text.').join('\n\n');
  await writeFile(join(projectDir, 'src/content/posts/toc.md'), fixture + '\n\n' + paragraphs);
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(server.url + '/toc');
    const article = page.getByRole('article', { name: 'Outline fixture', exact: true });
    const pane = page.getByRole('complementary', { name: 'この記事の目次', exact: true });
    const toc = page.getByRole('navigation', { name: '目次', exact: true });
    expect(await toc.getByRole('link').allTextContents()).toEqual(['First section', 'Details']);
    expect(await toc.getByRole('listitem').count()).toBe(2);
    const outline = await toc.evaluate((nav) => {
      const links = [...nav.querySelectorAll('a')];
      return {
        targets: links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1)))?.textContent),
        indented: links[1].getBoundingClientRect().left > links[0].getBoundingClientRect().left,
      };
    });
    expect(outline).toEqual({ targets: ['First section', 'Details'], indented: true });
    const articleBox = await article.boundingBox();
    const paneBox = await pane.boundingBox();
    expect(paneBox.x).toBeGreaterThanOrEqual(articleBox.x + articleBox.width);
    expect(Math.abs(paneBox.y - articleBox.y)).toBeLessThanOrEqual(1);
    expect(await article.getByRole('navigation', { name: '目次', exact: true }).count()).toBe(0);

    await page.evaluate(() => window.scrollTo({ top: 450, behavior: 'instant' }));
    const firstPane = await pane.boundingBox();
    const firstArticle = await article.boundingBox();
    await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
    const secondPane = await pane.boundingBox();
    const secondArticle = await article.boundingBox();
    expect(firstPane.y).toBeGreaterThanOrEqual(0);
    expect(secondPane.y + secondPane.height).toBeLessThanOrEqual(900);
    expect(Math.abs(firstPane.y - secondPane.y)).toBeLessThanOrEqual(1);
    expect(secondArticle.y).toBeLessThan(firstArticle.y - 200);
  } finally {
    await browser.close();
    await server.close();
  }
}, 30_000);

it('TOC-02a omits outlines for zero or one heading', async () => {
  const projectDir = await prepareProject();
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const slug of ['second-post', 'profile']) {
      await page.goto(server.url + '/' + slug);
      expect(await page.getByRole('navigation', { name: '目次', exact: true }).count()).toBe(0);
      expect(await page.getByRole('complementary', { name: 'この記事の目次', exact: true }).count()).toBe(0);
      expect(await page.locator('summary').filter({ hasText: 'この記事の目次' }).count()).toBe(0);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}, 30_000);

it('TOC-02b includes only h2 and h3, including on Profile', async () => {
  const projectDir = await prepareProject();
  for (const slug of ['toc', 'profile']) {
    await cp('tests/fixtures/toc/mixed.md', join(projectDir, 'src/content/posts/' + slug + '.md'));
  }
  await cp('tests/fixtures/toc/excluded.md', join(projectDir, 'src/content/posts/excluded.md'));
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const slug of ['toc', 'profile', 'excluded']) {
      await page.goto(server.url + '/' + slug);
      const toc = page.getByRole('navigation', { name: '目次', exact: true });
      expect(await toc.getByRole('link').allTextContents()).toEqual(slug === 'excluded' ? [] : ['First section', 'Details']);
      expect(await toc.count()).toBe(slug === 'excluded' ? 0 : 1);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}, 30_000);

it('TOC-03 opens a mobile outline and preserves native heading links without JavaScript', async () => {
  const projectDir = await prepareProject();
  await cp('tests/fixtures/toc/labels.md', join(projectDir, 'src/content/posts/toc.md'));
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 600 } });
    await page.goto(server.url + '/toc');
    const disclosure = page.locator('summary').filter({ hasText: 'この記事の目次' });
    const toc = page.getByRole('navigation', { name: '目次', exact: true });
    expect(await disclosure.isVisible()).toBe(true);
    expect(await toc.count()).toBe(0);
    await disclosure.focus();
    await page.keyboard.press('Enter');
    expect(await toc.count()).toBe(1);
    const article = page.getByRole('article');
    const headerBox = await article.locator('header').boundingBox();
    const disclosureBox = await disclosure.boundingBox();
    const tocBox = await toc.boundingBox();
    const firstSection = await article.getByRole('heading', { level: 2 }).first().boundingBox();
    expect(disclosureBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
    expect(tocBox.y + tocBox.height).toBeLessThanOrEqual(firstSection.y);

    const links = toc.getByRole('link');
    const labels = await links.allTextContents();
    expect(labels).toEqual(['日本語の見出し', '日本語の見出し', 'With emphasis and code', '<span> & “quoted”']);
    const destinations = await links.evaluateAll((links) => links.map((link) => decodeURIComponent(link.hash.slice(1))));
    const headings = article.locator('h2, h3');
    expect(new Set(destinations).size).toBe(4);
    expect(destinations).toEqual(await headings.evaluateAll((headings) => headings.map((heading) => heading.id)));
    expect(labels).toEqual(await headings.allTextContents());
    await links.nth(1).click();
    expect(await page.locator(':target').getAttribute('id')).toBe(destinations[1]);
    expect(await page.locator(':target').textContent()).toBe('日本語の見出し');
    expect(await page.locator(':target').evaluate((heading) => {
      const rect = heading.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight;
    })).toBe(true);

    await page.goto(server.url + '/toc');
    await disclosure.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    expect(await links.first().evaluate((link) => {
      const style = getComputedStyle(link);
      return link === document.activeElement && link.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    })).toBe(true);
    await page.keyboard.press('Enter');
    expect(await page.locator(':target').getAttribute('id')).toBe(destinations[0]);
  } finally {
    await browser.close();
    await server.close();
  }
}, 30_000);

it('TOC-04 keeps long outlines readable within mobile and desktop viewports', async () => {
  const projectDir = await prepareProject();
  const slug = 'read-' + 'long'.repeat(24);
  const fixture = await readFile('tests/fixtures/toc/long.md', 'utf8');
  const sections = Array.from({ length: 24 }, (_, index) => '\n\n## Additional section ' + (index + 1) + '\n\nSupporting article content.').join('');
  await writeFile(join(projectDir, 'src/content/posts/' + slug + '.md'), fixture + sections);
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(server.url + '/posts');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    for (const width of [320, 390, 999, 1000, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(server.url + '/' + slug);
      if (width < 1000) await page.locator('summary').filter({ hasText: 'この記事の目次' }).click();
      const toc = page.getByRole('navigation', { name: '目次', exact: true });
      const geometry = await toc.evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        return {
          documentFits: document.documentElement.scrollWidth <= innerWidth,
          tocFits: box.left >= 0 && box.right <= innerWidth && nav.scrollWidth <= nav.clientWidth,
          linksFit: [...nav.querySelectorAll('a')].every((link) => [...link.getClientRects()].every((rect) => rect.left >= box.left && rect.right <= box.right + 1)),
        };
      });
      expect(geometry).toEqual({ documentFits: true, tocFits: true, linksFit: true });
      const articleBox = await page.getByRole('article').boundingBox();
      const tocBox = await toc.boundingBox();
      if (width >= 1000) {
        expect(tocBox.x).toBeGreaterThanOrEqual(articleBox.x + articleBox.width);
        await page.evaluate(() => window.scrollTo({ top: 450, behavior: 'instant' }));
        const pane = await page.getByRole('complementary', { name: 'この記事の目次', exact: true }).boundingBox();
        expect(pane.y).toBeGreaterThanOrEqual(0);
        expect(pane.y + pane.height).toBeLessThanOrEqual(900);
      } else {
        expect(tocBox.x).toBeGreaterThanOrEqual(articleBox.x);
        expect(tocBox.x + tocBox.width).toBeLessThanOrEqual(articleBox.x + articleBox.width);
      }
      if (width === 1920) {
        const header = await page.getByRole('banner').evaluate((element) => {
          const { left, right } = element.getBoundingClientRect();
          return { left, right, viewportWidth: document.documentElement.clientWidth };
        });
        expect(Math.abs(header.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(header.right - header.viewportWidth)).toBeLessThanOrEqual(1);
      }
      await toc.getByRole('link').last().click();
      expect(await page.locator(':target').textContent()).toBe('Additional section 24');
    }
  } finally {
    await browser.close();
    await server.close();
  }
}, 30_000);


it('MDX-01 keeps MDX articles discoverable and quoted X posts readable without the widget', async () => {
  const projectDir = await prepareProject();
  await writeFile(join(projectDir, 'src/content/posts/x-post.mdx'), `---
title: X post fixture
description: An article with a quoted X post.
publishedAt: 2026-01-05
tags: [fixture-tag]
---

import XPost from '../../components/XPost.astro';

## Embedded post

<XPost url="https://x.com/t_wada/status/904916106153828352">
  <p>Quoted post text.</p>
  <p>Example author, 2026-01-05</p>
</XPost>

<XPost url="https://x.com/example/status/123">
  <p>Another quote.</p>
</XPost>

## Details

A note stays available.[^note]

| Kind | Value |
| --- | --- |
| Example | Available |

[^note]: A footnote stays readable.
`);
  const posts = join(projectDir, 'src/content/posts');
  await cp(join(posts, 'x-post.mdx'), join(posts, 'other-x-post.mdx'));
  buildProject(projectDir);
  const server = await serveBuild(join(projectDir, 'dist'));
  const browser = await chromium.launch();
  try {
    for (const javaScriptEnabled of [false, true]) {
      const context = await browser.newContext({ javaScriptEnabled });
      try {
        const widgetRequests = [];
        await context.route('https://platform.x.com/widgets.js', (route) => {
          widgetRequests.push(route.request().headers());
          return route.abort();
        });
        const page = await context.newPage();
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          expect((await page.goto(server.url + '/x-post')).status()).toBe(200);
          expect(await page.getByRole('heading', { level: 1, name: 'X post fixture' }).count()).toBe(1);
          expect(await page.getByText('Quoted post text.', { exact: true }).isVisible()).toBe(true);
          expect(await page.getByText('Example author, 2026-01-05', { exact: true }).isVisible()).toBe(true);
          expect(await page.getByText('Another quote.', { exact: true }).isVisible()).toBe(true);
          const sources = page.getByRole('link', { name: 'Xで投稿を見る', exact: true });
          expect(await sources.count()).toBe(2);
          for (const [index, href] of ['https://x.com/t_wada/status/904916106153828352', 'https://x.com/example/status/123'].entries()) {
            const source = sources.nth(index);
            expect(await source.getAttribute('href')).toBe(href);
            expect(await source.getAttribute('target')).toBe('_blank');
            expect((await source.getAttribute('rel')).split(/\s+/)).toContain('noopener');
          }
          expect(await page.getByRole('table').count()).toBe(1);
          expect(await page.getByText('A footnote stays readable.', { exact: false }).count()).toBeGreaterThan(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
        if (javaScriptEnabled) expect(widgetRequests.length).toBeGreaterThan(0);
        for (const headers of widgetRequests) expect(headers.referer).toBeUndefined();
        // These attributes and the script URL are the public X embed contract.
        expect(await page.locator('blockquote.twitter-tweet a').evaluateAll((links) => links.map((link) => link.href))).toEqual([
          'https://x.com/t_wada/status/904916106153828352', 'https://x.com/example/status/123',
        ]);
        const widgets = page.locator('script[src="https://platform.x.com/widgets.js"]');
        expect(await widgets.count()).toBe(1);
        await page.goto(server.url + '/other-x-post');
        expect(await widgets.count()).toBe(1);
        for (const path of ['/', '/posts', '/tags']) {
          await page.goto(server.url + path);
          expect(await page.locator('a[href="/x-post"]').count()).toBeGreaterThan(0);
          expect(await page.locator('script[src="https://platform.x.com/widgets.js"]').count()).toBe(0);
        }
        const feed = await parseFeed(page, await readFile(join(projectDir, 'dist/rss.xml'), 'utf8'));
        expect(feed.items.find((item) => item.guid === 'https://daiksud.me/x-post')?.title).toBe('X post fixture');
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
}, 60_000);
