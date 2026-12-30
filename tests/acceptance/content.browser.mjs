import assert from 'node:assert/strict';

export async function checkExternalLink(link, href) {
  assert.ok(await link.isVisible(), 'External link is available');
  assert.equal(await link.getAttribute('href'), href, 'External destination');
  assert.equal(await link.getAttribute('target'), '_blank');
  const relations = (await link.getAttribute('rel')).split(/\s+/);
  assert.ok(relations.includes('noopener'), 'External link protects its opener');
  assert.ok(!relations.includes('noreferrer'), 'External link preserves referral');
}

async function checkFixtureZenn(scope) {
  await checkExternalLink(scope.getByRole('link', { name: '外部のテスト記事', exact: true }),
    'https://zenn.dev/daiksud/articles/fixture-zenn-post');
  assert.ok(await scope.getByText('Zenn', { exact: true }).isVisible(), 'The article source is visible');
  assert.ok(await scope.getByText('2026年1月4日', { exact: true }).isVisible(), 'The publication date uses JST');
}

async function checkFixtureX(scope) {
  await checkExternalLink(scope.getByRole('link', { name: 'Xのテスト記事', exact: true }),
    'https://x.com/daiksud/status/2012345678901234567');
  const source = scope.getByRole('link', { name: 'X', exact: true });
  await checkExternalLink(source, 'https://x.com/daiksud/articles');
  assert.ok(await source.locator('[data-brand="x"]').isVisible(), 'The X logo is visible in the source link');
  assert.ok(await scope.getByText('2026年1月4日', { exact: true }).isVisible(), 'The publication date uses JST');
}

export async function checkEmptyContent(page, base) {
  const main = page.getByRole('main');
  const latest = page.getByRole('region', { name: '最新の記事', exact: true });
  assert.ok(await latest.getByRole('heading', { name: '記事はまだありません。', exact: true }).isVisible(), 'Home explains the empty post collection');
  assert.equal(await latest.getByRole('link', { name: 'もっと読む', exact: true }).count(), 0, 'No more posts to read');
  for (const path of ['/', '/posts', '/tags']) {
    assert.equal((await page.goto(new URL(path, base).href)).status(), 200, 'Empty collection pages are available');
    assert.equal(await page.getByRole('navigation', { name: 'タグ一覧', exact: true }).count(), 0,
      'Sidebar omits an empty navigation landmark');
    if (path === '/posts') {
      assert.ok(await main.getByRole('heading', { name: '記事はまだありません。', exact: true }).isVisible(), 'Posts explains the empty collection');
    } else if (path === '/tags') {
      assert.ok(await main.getByText('タグの付いた記事はまだありません。', { exact: true }).isVisible());
      assert.equal(await main.getByRole('heading', { name: /^#/ }).count(), 0, 'Tag index omits unused catalog groups');
      assert.equal(await main.getByRole('link', { name: /^#/ }).count(), 0, 'Tag index has no unused tag links');
    }
  }
}

export async function checkArticleStart(article, title, command) {
  const terminal = article.getByText(command, { exact: true });
  assert.ok(await terminal.isVisible(), 'POST-04 terminal command is visible');
  const commandBox = await terminal.boundingBox();
  const titleBox = await article.getByRole('heading', { level: 1, name: title, exact: true }).boundingBox();
  assert.ok(commandBox.y + commandBox.height <= titleBox.y, 'POST-04 terminal command precedes the title');
  assert.equal((await article.getByRole('heading').first().innerText()).trim(), title, 'POST-04 title is the first article heading');
  const articleBox = await article.boundingBox();
  assert.ok(titleBox.x - articleBox.x <= 32 && articleBox.x + articleBox.width - titleBox.x - titleBox.width <= 32,
    'POST-04 title fills the article pane with ordinary internal padding');
  const firstSection = article.getByRole('heading', { level: 2 }).first();
  if (await firstSection.count()) {
    const sectionBox = await firstSection.boundingBox();
    const endNavigation = await article.getByRole('navigation', { name: '記事ナビゲーション', exact: true }).boundingBox();
    for (const box of [sectionBox, endNavigation]) {
      assert.ok(Math.abs(box.x - titleBox.x) <= 1 && Math.abs(box.x + box.width - titleBox.x - titleBox.width) <= 1,
        'POST-04 article title, body and end navigation share their reading width');
    }
  }
  await checkArticleNavigation(article);
}

async function checkArticleNavigation(article) {
  const navigation = article.getByRole('navigation', { name: '記事ナビゲーション', exact: true });
  assert.equal(await navigation.count(), 1, 'POST-05 article has dedicated end navigation');
  assert.equal(await navigation.getByRole('link').count(), 1, 'POST-05 one recovery destination');
  const link = navigation.getByRole('link', { name: '記事一覧', exact: true });
  assert.ok(await link.isVisible(), 'POST-05 All posts is readable');
  assert.equal(await link.getAttribute('href'), '/posts', 'POST-05 root-relative post index');
  assert.equal(await link.getAttribute('target'), null, 'POST-05 same-tab link');
  assert.ok(await navigation.evaluate((element) => {
    const content = element.closest('article').querySelector('.post-content');
    return content && !content.contains(element)
      && Boolean(content.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
      && element.getBoundingClientRect().top >= content.getBoundingClientRect().bottom;
  }),
  'POST-05 navigation follows all article content');
  return link;
}

async function tagColors(scope, reference) {
  const colors = new Map();
  for (const [slug, hue] of [
    ['fixture-tag', (r, g, b) => b > r && r > g],
    ['development', (r, g, b) => r > g && g > b],
    ['essay', (r, g, b) => b > g && g > r],
  ]) {
    const link = scope.getByRole('link', { name: `#${slug}`, exact: true });
    assert.ok(await link.isVisible(), `${slug} color is visible`);
    const color = await link.evaluate((node) => getComputedStyle(node).color);
    assert.ok(hue(...color.match(/\d+/g).map(Number)), `${slug} uses its catalog hue`);
    if (reference) assert.equal(color, reference.get(slug), `${slug} color is consistent across pages`);
    colors.set(slug, color);
  }
  return colors;
}

export async function checkFixtureContent(page, base) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const main = page.getByRole('main');
  const navigation = page.getByRole('navigation', { name: 'ページナビゲーション', exact: true });
  await navigation.getByRole('link', { name: 'タグ一覧', exact: true }).click();
  const colors = await tagColors(main);
  await navigation.getByRole('link', { name: 'ホーム', exact: true }).click();
  const sidebarTags = page.getByRole('navigation', { name: 'タグ一覧', exact: true });
  for (const [slug, color] of colors) {
    const link = sidebarTags.getByRole('link', { name: `#${slug}`, exact: true });
    assert.ok(await link.isVisible());
    assert.ok(await link.evaluate((node, expected) => [node, ...node.querySelectorAll('*')].some((paint) => {
      const rect = paint.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(paint).backgroundColor === expected;
    }), color), `${slug} sidebar marker uses the same visible color`);
  }
  await sidebarTags.getByRole('link', { name: '#fixture-tag', exact: true }).click();
  assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, '/tags#tag-fixture-tag', 'Home sidebar tag opens its group');
  assert.ok(await main.getByRole('heading', { name: '#fixture-tag', exact: true }).isVisible());
  await navigation.getByRole('link', { name: 'ホーム', exact: true }).click();
  const latest = page.getByRole('region', { name: '最新の記事', exact: true });
  assert.deepEqual(await latest.getByRole('heading', { level: 3 }).allTextContents(),
    ['フィクスチャーの記事', '外部のテスト記事', 'Xのテスト記事'], 'Home shows the latest three posts across sources');
  assert.ok(await latest.getByText('6件の記事', { exact: true }).isVisible());
  await checkFixtureZenn(latest.getByRole('article', { name: '外部のテスト記事', exact: true }));
  await checkFixtureX(latest.getByRole('article', { name: 'Xのテスト記事', exact: true }));
  assert.ok(await latest.getByText('生成HTMLを検証するための記事。', { exact: true }).isVisible(), 'Post summary is readable');
  await latest.getByRole('link', { name: 'フィクスチャーの記事', exact: true }).click();
  assert.equal(new URL(page.url()).pathname, '/fixture-post', 'Home opens the root-level article');
  assert.ok(await main.getByRole('article', { name: 'フィクスチャーの記事', exact: true }).isVisible());
  await navigation.getByRole('link', { name: 'ホーム', exact: true }).click();
  const more = latest.getByRole('link', { name: 'もっと読む', exact: true });
  assert.ok(await more.isVisible(), 'Home offers a link to more posts');
  const lastPost = latest.getByRole('article').last();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const postBox = await lastPost.boundingBox();
    const titleBox = await lastPost.getByRole('heading').getByRole('link').boundingBox();
    const moreBox = await more.boundingBox();
    assert.ok(moreBox.y >= postBox.y + postBox.height, 'Read more follows the latest posts');
    assert.ok(Math.abs(moreBox.x - titleBox.x) <= 1, `Read more aligns with the post title at ${width}px`);
  }
  await more.click();
  assert.equal(new URL(page.url()).pathname, '/posts', 'Read more opens the post index in the same tab');
  assert.deepEqual(await main.getByRole('heading', { level: 2 }).allTextContents(),
    ['フィクスチャーの記事', '外部のテスト記事', 'Xのテスト記事', 'second-post', 'third-post', 'フィクスチャーのプロフィール'],
    'The post index includes published articles only, newest first');
  assert.ok(await main.getByText('6件の記事', { exact: true }).isVisible());
  const zenn = main.getByRole('article', { name: '外部のテスト記事', exact: true });
  await checkFixtureZenn(zenn);
  assert.ok(await zenn.getByText('Zenn に掲載した記事の要約です。', { exact: true }).isVisible());
  assert.deepEqual((await zenn.getByRole('list', { name: 'タグ一覧' }).getByRole('link').allTextContents()).sort(),
    ['#development', '#zenn'], 'Only known topics and the source tag are linked');
  const x = main.getByRole('article', { name: 'Xのテスト記事', exact: true });
  await checkFixtureX(x);
  assert.ok(await x.getByText('X に掲載した記事の要約です。', { exact: true }).isVisible());
  assert.deepEqual(await x.getByRole('list', { name: 'タグ一覧' }).getByRole('link').allTextContents(), ['#essay', '#x']);
  for (const id of ['fixture-zenn-post', '2012345678901234567']) {
    for (const path of [`/${id}`, `/og/${id}.png`]) {
      assert.equal((await page.request.get(new URL(path, base).href, { maxRedirects: 0 })).status(), 404,
        'External articles have no local page or generated image');
    }
  }
  await main.getByRole('link', { name: 'フィクスチャーのプロフィール', exact: true }).click();
  assert.equal(new URL(page.url()).pathname, '/profile', 'Profile participates in the post listing');
  assert.ok(await main.getByRole('article', { name: 'フィクスチャーのプロフィール', exact: true }).isVisible());
  await navigation.getByRole('link', { name: 'タグ一覧', exact: true }).click();
  const development = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '#development', exact: true }) });
  const zennGroup = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '#zenn', exact: true }) });
  for (const section of [development, zennGroup]) {
    await checkFixtureZenn(section.getByRole('listitem').filter({ hasText: '外部のテスト記事' }));
  }
  const xGroup = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '#x', exact: true }) });
  await checkFixtureX(xGroup.getByRole('listitem').filter({ hasText: 'Xのテスト記事' }));
  await development.getByRole('link', { name: 'フィクスチャーのプロフィール', exact: true }).click();
  assert.equal(new URL(page.url()).pathname, '/profile', 'Profile participates in its tag listing');
  assert.ok(await main.getByRole('article', { name: 'フィクスチャーのプロフィール', exact: true }).isVisible());
  await navigation.getByRole('link', { name: 'タグ一覧', exact: true }).click();
  assert.deepEqual(await main.getByRole('heading', { level: 2 }).allTextContents(),
    ['#fixture-tag', '#development', '#essay', '#x', '#zenn'], 'Used tags ordered by usage and identifier');
  await tagColors(main, colors);
  assert.equal(await main.getByRole('link', { name: '#unused-tag', exact: true }).count(), 0, 'Unused tag omitted');
  const group = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '#fixture-tag', exact: true }) });
  assert.ok(await group.getByText('4件の記事', { exact: true }).isVisible(), 'Tag counts all posts');
  assert.deepEqual(await group.getByRole('list').getByRole('link').allTextContents(),
    ['フィクスチャーの記事', 'second-post', 'third-post'], 'Tag lists only its newest three posts');
  await page.setViewportSize({ width: 390, height: 900 });
  await group.getByRole('link', { name: 'フィクスチャーの記事', exact: true }).click();
  const article = main.getByRole('article', { name: 'フィクスチャーの記事', exact: true });
  await checkArticleStart(article, 'フィクスチャーの記事', 'cat fixture-post.md');
  await tagColors(article.getByRole('list', { name: 'タグ一覧', exact: true }), colors);
  assert.ok(await article.getByRole('heading', { name: 'フィクスチャー本文', exact: true }).isVisible());
  assert.ok(await article.getByText('公開記事とは独立した検証用データです。', { exact: true }).isVisible());
  assert.ok(await article.getByRole('code').getByText('const fixture = 42;', { exact: true }).isVisible(), 'Code is readable');
  const table = article.getByRole('table');
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['Feature', 'Result']);
  assert.deepEqual(await table.getByRole('cell').allTextContents(), ['Markdown', 'Generated HTML']);
  const image = article.getByRole('img', { name: 'Fixture diagram', exact: true });
  assert.ok(await image.isVisible(), 'Image has an accessible alternative');
  assert.ok(await image.evaluate(async (element) => {
    await element.decode();
    return element.naturalWidth > 0 && element.naturalHeight > 0;
  }), 'Fixture image loads and can be decoded');
  await checkExternalLink(article.getByRole('link', { name: 'Fixture reference', exact: true }), 'https://example.com/fixture-reference');
  await article.getByRole('link', { name: 'Second fixture article', exact: true }).click();
  assert.equal(new URL(page.url()).pathname, '/second-post', 'Internal Markdown navigation');
  assert.ok(await main.getByRole('heading', { level: 1, name: 'second-post', exact: true }).isVisible());
  await navigation.getByRole('link', { name: 'プロフィール', exact: true }).click();
  const profile = main.getByRole('article', { name: 'フィクスチャーのプロフィール', exact: true });
  await checkArticleStart(profile, 'フィクスチャーのプロフィール', 'cat profile.md');
  assert.ok(await profile.getByRole('heading', { name: 'フィクスチャーの自己紹介', exact: true }).isVisible());
  assert.ok(await profile.getByText('プロフィールも共通の記事です。', { exact: true }).isVisible(), 'Fixture Profile body is readable');
  assert.ok(await profile.getByText('2026年1月1日', { exact: true }).isVisible(), 'Profile publication date');
  assert.ok(await profile.getByText('2026年1月5日', { exact: true }).isVisible(), 'Profile update date');
  assert.ok(await profile.getByRole('link', { name: '#development', exact: true }).isVisible(), 'Profile follows tag rules');
  for (const slug of ['fixture-post', 'second-post', 'third-post']) {
    assert.equal((await page.request.get(new URL(`/posts/${slug}`, base).href, { maxRedirects: 0 })).status(), 404,
      'Old nested article route is absent');
  }

  for (const width of [390, 1440]) {
    const context = await page.context().browser().newContext({
      javaScriptEnabled: false, viewport: { width, height: 800 },
    });
    try {
      for (const slug of ['fixture-post', 'second-post', 'profile']) {
        const direct = await context.newPage();
        try {
          assert.equal((await direct.goto(new URL(`/${slug}`, base).href)).status(), 200);
          const article = direct.getByRole('article');
          if (width < 1000 && slug === 'fixture-post') {
            await direct.locator('summary').filter({ hasText: 'この記事の目次' }).click();
          }
          assert.equal(await direct.getByRole('navigation', { name: '目次', exact: true }).count(),
            slug === 'fixture-post' ? 1 : 0, 'POST-05 with and without an article outline');
          const link = await checkArticleNavigation(article);
          await link.scrollIntoViewIfNeeded();
          await direct.mouse.move(0, 0);
          await link.focus();
          await direct.keyboard.press('Tab');
          await direct.keyboard.press('Shift+Tab');
          assert.ok(await link.evaluate((node) => node === document.activeElement), 'POST-05 keyboard focus');
          assert.ok(await link.evaluate((node) => {
            const style = getComputedStyle(node);
            return node.matches(':focus-visible') && !['none', 'hidden'].includes(style.outlineStyle)
              && parseFloat(style.outlineWidth) > 0 && style.outlineColor !== 'transparent'
              && !/^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(style.outlineColor);
          }), 'POST-05 visible focus');
          assert.ok(await direct.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            'POST-05 article navigation fits the viewport');
          await Promise.all([
            direct.waitForURL(new URL('/posts', base).href),
            direct.keyboard.press('Enter'),
          ]);
          assert.equal(context.pages().length, 1, 'POST-05 no new tab');
          assert.equal(new URL(direct.url()).origin, new URL(base).origin, 'POST-05 remains on the current host');
          assert.ok(await direct.getByRole('main').getByRole('link', { name: 'フィクスチャーの記事', exact: true }).isVisible(),
            'POST-05 reader reaches the post index');
        } finally {
          await direct.close();
        }
      }
    } finally {
      await context.close();
    }
  }
}
