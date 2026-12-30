import { checkSharedPreview } from './open-graph.browser.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkArticleStart, checkEmptyContent, checkExternalLink, checkFixtureContent } from './content.browser.mjs';
import { checkNotFound } from './not-found.browser.mjs';
import { checkHomeGeometry } from '../home-layout.browser.mjs';
import { checkFeedDiscovery, checkFixtureFeed, checkFooterFeed } from './rss.browser.mjs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const base = process.argv[2];
const fixtures = process.argv[3] === '--fixtures';
const empty = process.argv[3] === '--empty';
const browser = await chromium.launch();
try {
  for (const width of empty ? [1440] : fixtures ? [390] : [1920, 1440, 1280, 1279, 1000, 999, 390]) {
    const started = performance.now();
    console.log(`Reader viewport ${width} started: ${base}`);
    const context = await browser.newContext({ viewport: { width, height: 1200 } });
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    let mainResponse;
    page.on('response', (response) => {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) mainResponse = response;
    });
    const navigate = async (operation) => {
      await operation();
      await page.waitForLoadState('load');
      const status = mainResponse?.status();
      assert.equal(status, 200, `Main document HTTP ${status}`);
      await checkSharedNavigation();
    };
    const navigation = page.getByRole('navigation', { name: 'ページナビゲーション', exact: true });
    const main = page.getByRole('main');
    const checkSharedNavigation = async () => {
      await checkFeedDiscovery(page);
      const currentPath = new URL(page.url()).pathname;
      const active = await navigation.locator('a[aria-current="page"]').evaluateAll(
        (links) => links.map((link) => link.getAttribute('href')));
      assert.deepEqual(active, ['/', '/posts', '/tags', '/profile'].includes(currentPath) ? [currentPath] : [],
        `NAV-01 current navigation matches ${currentPath}`);
      const brokenLabels = await page.evaluate(() =>
        [...document.querySelectorAll('[aria-labelledby], [aria-describedby]')].flatMap((node) =>
          ['aria-labelledby', 'aria-describedby'].flatMap((attribute) => {
            const ids = node.getAttribute(attribute);
            if (ids === null) return [];
            return ids.trim().split(/\s+/).filter((id) => !document.getElementById(id)?.textContent.trim());
          })));
      assert.deepEqual(brokenLabels, [], `Accessible names and descriptions resolve on ${page.url()}`);
      const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
      for (const role of ['banner', 'contentinfo']) {
        const box = await page.getByRole(role).boundingBox();
        assert.ok(Math.abs(box.x) <= 1 && Math.abs(box.x + box.width - viewportWidth) <= 1,
          `NAV-01 ${role} spans the viewport at ${width}px`);
      }
      assert.equal(await navigation.getByRole('link').count(), 4, 'NAV-01 exactly four site pages');
      for (const [name, href] of [['ホーム', '/'], ['記事一覧', '/posts'], ['タグ一覧', '/tags'], ['プロフィール', '/profile']]) {
        assert.equal(await navigation.getByRole('link', { name, exact: true }).getAttribute('href'), href, 'NAV-01 shared navigation');
        assert.equal(await page.getByRole('banner').getByRole('link', { name, exact: true }).count(), 0,
          'NAV-01 header does not duplicate page navigation');
      }
      const headerLinks = await page.getByRole('banner').getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
      assert.ok(headerLinks.every((href) => !['/posts', '/tags', '/profile'].includes(href)), 'NAV-01 header has no duplicate page destinations');
      const footer = page.getByRole('contentinfo');
      for (const [name, href] of [
        ['GitHub', 'https://github.com/daiksud'], ['X', 'https://x.com/daiksud'], ['Zenn', 'https://zenn.dev/daiksud'],
      ]) {
        await checkExternalLink(footer.getByRole('link', { name: `${name} の daiksud`, exact: true }), href);
      }
    };
    const readArticle = async (title, href) => {
      const heading = main.getByRole('heading', { level: 1 });
      assert.equal((await heading.innerText()).trim(), title, 'POST-01 post title');
      const article = main.getByRole('article', { name: title, exact: true });
      assert.ok(await article.isVisible(), 'POST-04 accessible article');
      const missingTargets = await article.evaluate((element) =>
        [...element.querySelectorAll('a[href^="#"]')].map((link) => link.getAttribute('href'))
          .filter((href) => href.length > 1 && !document.getElementById(decodeURIComponent(href.slice(1)))));
      assert.deepEqual(missingTargets, [], `Article links resolve on ${href}`);
      const mainBox = await main.boundingBox();
      const articleBox = await article.boundingBox();
      const outline = main.getByRole('complementary', { name: 'この記事の目次', exact: true });
      const outlineBox = await outline.count() ? await outline.boundingBox() : null;
      const groupRight = outlineBox ? outlineBox.x + outlineBox.width : articleBox.x + articleBox.width;
      assert.ok(Math.abs(groupRight - articleBox.x - Math.min(1200, mainBox.width)) <= 1,
        'NAV-05 article and contents together use at most 1200px and fit narrower main areas');
      assert.ok(Math.abs(articleBox.x - mainBox.x - (mainBox.x + mainBox.width - groupRight)) <= 1,
        'NAV-05 article and contents are centered together within the main area');
      if (width >= 1280) {
        const menuBox = await page.getByRole('complementary', { name: 'サイトメニュー', exact: true }).boundingBox();
        assert.ok(Math.abs(menuBox.x) <= 1 && Math.abs(menuBox.width - 240) <= 1,
          'NAV-05 article centering preserves the desktop menu at the viewport left edge');
      }
      await checkArticleStart(article, title, `cat ${decodeURIComponent(href.slice(1))}.md`);
      assert.equal(await navigation.getByRole('link', { name: '記事一覧', exact: true }).getAttribute('aria-current'), null,
        'POST-01 index is not current page');
    };
    try {
      await navigate(() => page.goto(base, { waitUntil: 'load' }));
      await page.keyboard.press('Tab');
      const firstLink = page.getByRole('link', { name: '本文へスキップ', exact: true });
      assert.ok(await firstLink.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node === document.activeElement && box.top >= 0 && box.bottom <= innerHeight
          && box.left >= 0 && box.right <= innerWidth;
      }), 'NAV-03 first Tab reveals the skip link inside the viewport');
      if (width === 1440 || width === 390) await checkNotFound(browser, base, width);
      const feed = await checkFooterFeed(page, base);
      if (empty) {
        await checkFixtureFeed(page, base, { empty: true });
        await checkEmptyContent(page, base);
        continue;
      }
      if (width === (fixtures ? 390 : 1440)) await checkSharedPreview(page, base);
      if (fixtures) {
        await checkFixtureFeed(page, base);
        await checkFixtureContent(page, base);
        await navigate(() => page.goto(new URL('/fixture-post', base).href));
        continue;
      }
      const postsNavigation = navigation.getByRole('link', { name: '記事一覧', exact: true });
      await page.mouse.move(0, 0);
      const inactivePosts = await postsNavigation.screenshot({ animations: 'disabled' });
      const about = page.getByRole('region', { name: '自己紹介', exact: true });
      for (const [name, domain] of [['GitHub', 'github.com'], ['X', 'x.com'], ['Zenn', 'zenn.dev']]) {
        await checkExternalLink(about.getByRole('link', { name, exact: true }), `https://${domain}/daiksud`);
      }
      const projects = page.getByRole('region', { name: '作ったもの', exact: true });
      await checkExternalLink(projects.getByRole('link', { name: 'リポジトリ一覧', exact: true }), 'https://github.com/daiksud?tab=repositories');
      for (const name of ['gh-qw', 'gh-settings', 'agents']) {
        await checkExternalLink(projects.getByRole('link', { name, exact: true }), `https://github.com/daiksud/${name}`);
      }
      const toc = page.getByRole('navigation', { name: 'このページの内容', exact: true });
      const ls = page.getByRole('region', { name: 'ようこそ', exact: true }).getByText('ls', { exact: true });
      assert.ok(await ls.isVisible(), 'NAV-03 table of contents is ls output');
      const commandBox = await ls.boundingBox();
      const tocBox = await toc.boundingBox();
      assert.ok(commandBox.y + commandBox.height <= tocBox.y + 1 || commandBox.x + commandBox.width <= tocBox.x + 1,
        'NAV-03 command precedes its output');
      for (const [name, hash] of [['最新の記事', '#posts'], ['自己紹介', '#about'], ['作ったもの', '#projects']]) {
        const target = page.getByRole('region', { name, exact: true });
        assert.equal(await target.count(), 1, 'NAV-03 unique named destination');
        const link = toc.getByRole('link', { name, exact: true });
        assert.equal(await link.getAttribute('href'), hash, 'NAV-03 Home anchor');
        assert.match((await link.innerText()).trim(), /^#/, 'NAV-03 visible terminal output marker');
        // Observe the rendered focus indication without fixing its CSS implementation.
        await link.hover();
        await page.evaluate(() => document.activeElement?.blur());
        const box = await link.boundingBox();
        const clip = { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 };
        const unfocused = await page.screenshot({ clip, animations: 'disabled' });
        await link.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        assert.ok(await link.evaluate((element) => element === document.activeElement), 'NAV-03 Tab operation');
        assert.notDeepEqual(await page.screenshot({ clip, animations: 'disabled' }), unfocused, 'NAV-03 visible focus');
        await page.keyboard.press('Enter');
        assert.equal(new URL(page.url()).hash, hash, 'NAV-03 anchor destination');
        assert.ok(await target.evaluate((element) => element === document.activeElement), 'NAV-03 destination receives focus');
        const destination = await target.boundingBox();
        assert.ok(destination.y >= 0 && destination.y < page.viewportSize().height, 'NAV-03 reader is near the destination');
      }
      const skip = page.getByRole('link', { name: '本文へスキップ', exact: true });
      await skip.focus();
      await page.keyboard.press('Enter');
      assert.ok(await main.evaluate((element) => element === document.activeElement), 'NAV-03 skip to content');
      await checkHomeGeometry(page, width);
      const aboutProfile = page.getByRole('region', { name: '自己紹介', exact: true }).getByRole('link', { name: 'プロフィールを見る' });
      await navigate(() => aboutProfile.click());
      assert.equal(new URL(page.url()).pathname, '/profile', 'NAV-02 About to Profile destination');
      const profileTitle = (await main.getByRole('heading', { level: 1 }).innerText()).trim();
      await readArticle(profileTitle, '/profile');
      await navigate(() => navigation.getByRole('link', { name: 'ホーム', exact: true }).click());
      assert.equal(new URL(page.url()).pathname, '/', 'NAV-01 Home destination');
      await navigate(() => navigation.getByRole('link', { name: 'プロフィール', exact: true }).click());
      assert.equal(new URL(page.url()).pathname, '/profile', 'NAV-01 Profile destination');
      await readArticle(profileTitle, '/profile');
      await navigate(() => navigation.getByRole('link', { name: '記事一覧', exact: true }).click());
      assert.equal(new URL(page.url()).pathname, '/posts', 'NAV-01 Posts destination');
      assert.equal(await navigation.getByRole('link', { name: '記事一覧', exact: true }).getAttribute('aria-current'), 'page');
      const zenn = feed.items.find((item) => item.link.startsWith('https://zenn.dev/daiksud/articles/'));
      assert.ok(zenn, 'RSS-01 feed includes Zenn articles');
      const zennDestination = page.locator(`a[href="${zenn.link}"]`);
      const zennArticle = main.getByRole('article', { name: zenn.title, exact: true }).filter({ has: zennDestination });
      await checkExternalLink(zennArticle.getByRole('link', { name: zenn.title, exact: true }), zenn.link);
      assert.ok(await zennArticle.getByText('Zenn', { exact: true }).isVisible(), 'The post index identifies Zenn');
      const internalLink = page.locator('a[href^="/"]');
      const post = main.getByRole('listitem')
        .filter({ has: page.getByRole('list', { name: 'タグ一覧', exact: true }) })
        .getByRole('heading', { level: 2 }).getByRole('link').and(internalLink).first();
      const postHref = await post.getAttribute('href');
      const postTitle = (await post.innerText()).trim();
      assert.match(postHref, /^\/[^/]+$/, 'POST-01 root-level post route');
      await navigate(() => post.click());
      assert.equal(new URL(page.url()).pathname, postHref, 'POST-01 post destination');
      await readArticle(postTitle, postHref);
      await page.mouse.move(0, 0);
      assert.notDeepEqual(await postsNavigation.screenshot({ animations: 'disabled' }), inactivePosts,
        'POST-01 Posts has a visible selected state');
      const tag = main.getByRole('list', { name: 'タグ一覧', exact: true }).getByRole('link').first();
      const tagHref = await tag.getAttribute('href');
      const tagName = (await tag.innerText()).trim();
      await navigate(() => tag.click());
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, tagHref, 'TAG-01 tag route');
      const group = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: tagName, exact: true }) });
      assert.equal(await group.count(), 1, 'TAG-01 tag destination');
      assert.ok(await group.evaluate((node) => node === document.activeElement),
        'TAG-01 keyboard focus follows the selected tag');
      const listedPost = group.getByRole('list').getByRole('link')
        .and(page.locator('a:not([href="https://x.com/daiksud/articles"])')).first();
      const listedHref = await listedPost.getAttribute('href');
      if (listedHref.startsWith('https://')) {
        assert.ok(feed.items.some((item) => item.link === listedHref), 'TAG-01 external article belongs to the feed');
        await checkExternalLink(listedPost, listedHref);
      } else {
        const listedTitle = (await listedPost.innerText()).trim();
        assert.match(listedHref, /^\/[^/]+$/, 'TAG-01 root-level post route');
        await navigate(() => listedPost.click());
        await readArticle(listedTitle, listedHref);
        assert.ok(await main.getByRole('list', { name: 'タグ一覧', exact: true }).getByRole('link').count(), 'TAG-01 listed post tags');
      }
      await navigate(() => navigation.getByRole('link', { name: 'タグ一覧', exact: true }).click());
      assert.equal(new URL(page.url()).pathname, '/tags', 'NAV-01 Tags destination');
      assert.equal(await navigation.getByRole('link', { name: 'タグ一覧', exact: true }).getAttribute('aria-current'), 'page');
      const zennGroup = main.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '#zenn', exact: true }) });
      await checkExternalLink(zennGroup.getByRole('link', { name: zenn.title, exact: true }).and(zennDestination), zenn.link);
      assert.ok(await zennGroup.getByText('Zenn', { exact: true }).first().isVisible(), 'The tag index identifies Zenn');
    } catch (error) {
      try {
        const output = process.env.ACCEPTANCE_ARTIFACT_DIR ?? 'test-results/browser';
        await mkdir(output, { recursive: true });
        await page.screenshot({ path: join(output, `reader-${width}.png`), fullPage: true, timeout: 5_000 });
        await context.tracing.stop({ path: join(output, `reader-${width}.zip`) });
      } catch (captureError) {
        console.error(`Could not retain browser diagnostics: ${captureError.message}`);
      }
      throw new Error(`Reader failed at ${width}px on ${page.url()}`, { cause: error });
    } finally {
      await context.close();
      console.log(`Reader viewport ${width} closed after ${Math.round(performance.now() - started)}ms: ${base}`);
    }
  }
  console.log(empty ? 'Empty content acceptance passed' : fixtures ? 'Fixture content acceptance passed'
    : 'Reader acceptance passed: NAV-01 NAV-02 NAV-03 NAV-04 NAV-05 POST-01 POST-03 POST-04 TAG-01 NOTFOUND-01 NOTFOUND-02');
} finally {
  await browser.close();
}
