import assert from 'node:assert/strict';
import { checkIndexingHeader } from './indexing.browser.mjs';

export async function checkFooterFeed(page, base) {
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'RSS', exact: true });
  assert.ok(await link.isVisible(), 'RSS-06 visible footer RSS link');
  assert.equal(await link.getAttribute('href'), '/rss.xml', 'RSS-06 current host feed path');
  await page.mouse.move(0, 0);
  await link.scrollIntoViewIfNeeded();
  const box = await link.boundingBox();
  const clip = { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 };
  const unfocused = await page.screenshot({ clip, animations: 'disabled' });
  await page.getByRole('contentinfo').getByRole('link', { name: 'Zenn の daiksud', exact: true }).focus();
  await page.keyboard.press('Tab');
  const focused = await page.screenshot({ clip, animations: 'disabled' });
  assert.ok(await link.evaluate((node) => node === document.activeElement), 'RSS-06 keyboard focus reaches RSS');
  assert.notDeepEqual(focused, unfocused, 'RSS-06 focus is visibly indicated');
  const [response] = await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
  assert.equal(new URL(page.url()).pathname, '/rss.xml', 'RSS-06 feed destination');
  assert.equal(response.status(), 200, 'RSS-06 keyboard activation opens feed');
  assert.match(response.headers()['content-type'], /^(application\/(rss\+xml|xml)|text\/xml)(;|$)/i, 'RSS-06 XML media type');
  // Chromium can transcode an RSS navigation without an HTTP charset as Windows-1252.
  const xml = await page.request.get(response.url());
  checkIndexingHeader(xml);
  assert.equal(xml.status(), 200, 'RSS-01 feed is available');
  const feed = await parseFeed(page, await xml.text());
  assert.equal(feed.link, 'https://daiksud.me', 'RSS-06 feed keeps production origin');
  assert.deepEqual(feed.self, [{ href: 'https://daiksud.me/rss.xml', type: 'application/rss+xml' }],
    'RSS-05 channel identifies the production feed');
  const seen = new Set();
  let previous;
  for (const item of feed.items) {
    assert.ok(!seen.has(item.guid), `RSS-01 duplicate item: ${item.guid}`);
    seen.add(item.guid);
    if (previous) assert.ok(previous.date >= item.date, `RSS-01 ${previous.link} appears before newer article ${item.link}`);
    previous = item;
    assert.match(item.link, /^https:\/\/(?:daiksud\.me\/[^/?#]+|zenn\.dev\/daiksud\/articles\/[a-z0-9_-]+|x\.com\/daiksud\/status\/\d+)$/,
      'RSS-05 article URL belongs to the site or its author on Zenn or X');
    assert.equal(item.guid, item.link, 'RSS-05 production article identity');
  }
  await page.goto(base);
  return feed;
}

export async function checkFeedDiscovery(page) {
  const discovery = page.locator('head link[rel="alternate"][type="application/rss+xml"]');
  assert.equal(await discovery.count(), 1, 'RSS-05 one RSS discovery link');
  assert.equal(await discovery.getAttribute('href'), 'https://daiksud.me/rss.xml', 'RSS-05 production discovery URL');
  assert.equal(await discovery.getAttribute('title'), 'daiksud.me', 'RSS-05 feed title');
}

export async function checkFixtureFeed(page, base, { empty = false } = {}) {
  const response = await page.request.get(new URL('/rss.xml', base).href);
  assert.equal(response.status(), 200, 'RSS-01 feed is available');
  const feed = await parseFeed(page, await response.text());
  assert.equal(feed.title, 'daiksud.me', 'RSS-01 channel title');
  assert.equal(feed.language, 'ja', 'RSS-01 Japanese channel language');
  assert.equal(feed.description, '技術の実験や個人プロジェクト、そこから学んだこと・考えたことを綴るブログです。', 'RSS-01 channel description');
  assert.equal(feed.link, 'https://daiksud.me', 'RSS-01 production channel link');
  assert.deepEqual(feed.items, empty ? [] : [
    { title: 'フィクスチャーの記事', description: '生成HTMLを検証するための記事。', date: '2026-01-04T00:00:00.000Z', link: 'https://daiksud.me/fixture-post', guid: 'https://daiksud.me/fixture-post', categories: ['development', 'essay', 'fixture-tag'] },
    { title: '外部のテスト記事', description: 'Zenn に掲載した記事の要約です。', date: '2026-01-03T15:05:00.000Z', link: 'https://zenn.dev/daiksud/articles/fixture-zenn-post', guid: 'https://zenn.dev/daiksud/articles/fixture-zenn-post', categories: ['development', 'zenn'] },
    { title: 'Xのテスト記事', description: 'X に掲載した記事の要約です。', date: '2026-01-03T15:01:00.000Z', link: 'https://x.com/daiksud/status/2012345678901234567', guid: 'https://x.com/daiksud/status/2012345678901234567', categories: ['essay', 'x'] },
    { title: 'second-post', description: '公開記事とは独立したフィクスチャー。', date: '2026-01-03T00:00:00.000Z', link: 'https://daiksud.me/second-post', guid: 'https://daiksud.me/second-post', categories: ['fixture-tag'] },
    { title: 'third-post', description: '公開記事とは独立したフィクスチャー。', date: '2026-01-02T00:00:00.000Z', link: 'https://daiksud.me/third-post', guid: 'https://daiksud.me/third-post', categories: ['fixture-tag'] },
    { title: 'フィクスチャーのプロフィール', description: '共通記事表示を確認するプロフィール。', date: '2026-01-01T00:00:00.000Z', link: 'https://daiksud.me/profile', guid: 'https://daiksud.me/profile', categories: ['development', 'fixture-tag'] },
  ], empty ? 'RSS-04 empty collection has no feed items' : 'RSS-01 all listed posts, summaries, original dates and stable URLs in publication order');
  assert.equal(feed.fullContentCount, 0, 'RSS-01 summary-only feed');
}

export async function parseFeed(page, xml) {
  return page.evaluate((xml) => {
    const document = new DOMParser().parseFromString(xml, 'application/xml');
    if (document.querySelector('parsererror')) throw new Error('RSS-01 invalid XML');
    const channel = document.querySelector('rss > channel');
    if (!channel) throw new Error('RSS-01 missing RSS channel');
    const text = (node, name) => node.querySelector(name)?.textContent;
    return {
      title: text(channel, ':scope > title'),
      language: text(channel, ':scope > language'),
      description: text(channel, ':scope > description'),
      link: text(channel, ':scope > link'),
      self: [...channel.getElementsByTagNameNS('http://www.w3.org/2005/Atom', 'link')]
        .filter((link) => link.parentElement === channel && link.getAttribute('rel') === 'self')
        .map((link) => ({ href: link.getAttribute('href'), type: link.getAttribute('type') })),
      items: [...channel.querySelectorAll('item')].map((item) => ({
        title: text(item, 'title'), description: text(item, 'description'),
        categories: [...item.querySelectorAll(':scope > category')].map((node) => node.textContent),
        date: new Date(text(item, 'pubDate')).toISOString(),
        link: text(item, 'link'), guid: text(item, 'guid'),
      })),
      fullContentCount: document.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/', 'encoded').length,
    };
  }, xml);
}
