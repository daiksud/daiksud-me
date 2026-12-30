import assert from 'node:assert/strict';
import sharp from 'sharp';
import { checkIndexingHeader } from './indexing.browser.mjs';
import { parseFeed } from './rss.browser.mjs';

const websiteTitles = new Map([
  ['/', 'daiksud.me'], ['/posts', '記事一覧 | daiksud.me'], ['/tags', 'タグ一覧 | daiksud.me'],
]);

export async function checkSharedPreview(page, base) {
  for (const path of websiteTitles.keys()) await checkPreview(page, base, path);
  await using response = await page.request.get(new URL('/rss.xml', base).href, { maxRedirects: 0 });
  assert.equal(response.status(), 200, 'OG-01 feed for shared article discovery');
  const feed = await parseFeed(page, await response.text());
  const localArticles = feed.items.filter((item) => new URL(item.link).origin === 'https://daiksud.me');
  assert.ok(localArticles.length > 0, 'OG-01 local articles to check');
  for (const item of localArticles) {
    await checkPreview(page, base, new URL(item.link).pathname, item);
  }
}

async function checkPreview(page, base, path, post) {
  await using response = await page.request.get(new URL(`${path}?shared=1#preview`, base).href, { maxRedirects: 0 });
  assert.equal(response.status(), 200, `OG-01 shared page ${path}`);
  checkIndexingHeader(response);
  const meta = await page.evaluate((html) => {
    const document = new DOMParser().parseFromString(html, 'text/html');
    const { head } = document;
    function value(property) {
      const nodes = head.querySelectorAll(`meta[property="og:${property}"]`);
      if (nodes.length !== 1 || !nodes[0].content.trim()) throw new Error(`Expected one nonempty og:${property}`);
      return nodes[0].content;
    }
    return {
      robots: [...head.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')].map((node) => node.content),
      pageTitles: [...head.querySelectorAll('title')].map((node) => node.textContent),
      pageDescriptions: [...head.querySelectorAll('meta[name="description"]')].map((node) => node.content),
      published: [...head.querySelectorAll('meta[property="article:published_time"]')].map((node) => node.content),
      cards: [...head.querySelectorAll('meta[name="twitter:card"]')].map((node) => node.content),
      siteName: value('site_name'), locale: value('locale'),
      url: value('url'), title: value('title'), description: value('description'), type: value('type'),
      image: value('image'), alt: value('image:alt'), mime: value('image:type'),
      width: value('image:width'), height: value('image:height'),
    };
  }, await response.text());
  assert.doesNotMatch(meta.robots.join(','), /\b(?:noindex|none)\b/i, `Indexing blocked by HTML: ${path}`);
  assert.deepEqual(meta.pageTitles, [meta.title], `OG-01 title agrees with HTML ${path}`);
  assert.deepEqual(meta.pageDescriptions, [meta.description], `OG-01 description agrees with HTML ${path}`);
  assert.equal(meta.siteName, 'daiksud.me', `OG-01 site identity ${path}`);
  assert.equal(meta.locale, 'ja_JP', `OG-01 Japanese locale ${path}`);
  assert.equal(meta.url, `https://daiksud.me${path}`, 'OG-01 URL excludes query, fragment and serving origin');
  assert.equal(meta.type, post ? 'article' : 'website', `OG-01 page type ${path}`);
  const imagePath = new URL(meta.image).pathname;
  assert.equal(meta.image, `https://daiksud.me${imagePath}`, 'OG-02 production image URL');
  const dimensions = [meta.width, meta.height];
  if (post) {
    assert.equal(meta.title, `${post.title} | daiksud.me`, `OG-01 article title ${path}`);
    assert.equal(meta.description, post.description, `OG-01 article summary ${path}`);
    assert.deepEqual(meta.cards, ['summary_large_image'], `OG-01 article card ${path}`);
    // RSS dates are precise to the second even when the source contains milliseconds.
    assert.equal(meta.published.length, 1, `OG-01 single publication time ${path}`);
    assert.equal(Math.floor(Date.parse(meta.published[0]) / 1000), Date.parse(post.date) / 1000,
      `OG-01 publication time agrees with RSS ${path}`);
    assert.notEqual(imagePath, '/og-image.png', `OG-02 article image ${path}`);
    if (imagePath.startsWith('/og/')) {
      assert.equal(imagePath, `/og${path}.png`, 'OG-02 generated image matches the article');
      assert.equal(meta.alt, post.title, 'OG-02 generated image alternative');
      assert.deepEqual(dimensions, ['1200', '630'], 'OG-02 generated image dimensions');
    }
  } else {
    assert.deepEqual(meta.published, [], `OG-01 no publication time on website ${path}`);
    assert.deepEqual(meta.cards, [], `OG-01 no article card on website ${path}`);
    assert.equal(meta.title, websiteTitles.get(path), `OG-01 website title ${path}`);
    assert.equal(imagePath, '/og-image.png', `OG-02 shared brand image ${path}`);
    assert.equal(meta.mime, 'image/png', `OG-02 brand image type ${path}`);
    assert.equal(meta.alt, '暗い背景のターミナル風ウィンドウに青いカーソルと daiksud.me、つくる。学ぶ。書く。繰り返す。の文字を配置した画像。');
    assert.deepEqual(dimensions, ['1536', '864'], `OG-02 brand image dimensions ${path}`);
    // The home page already checked the bytes of this shared image.
    if (path !== '/') return;
  }
  const hosted = new URL(base);
  hosted.pathname = imagePath;
  await using image = await page.request.get(hosted.href, { maxRedirects: 0 });
  assert.equal(image.status(), 200, `OG-02 served image ${imagePath}`);
  checkIndexingHeader(image);
  assert.match(meta.mime, /^image\/(png|jpeg|webp|gif)$/, 'OG-02 supported image type');
  assert.equal(image.headers()['content-type'].split(';')[0], meta.mime, `OG-02 hosted media type ${imagePath}`);
  const body = await image.body();
  const { format } = await sharp(body).metadata();
  assert.equal(`image/${format}`, meta.mime, `OG-02 actual image format ${imagePath}`);
  const decoded = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [String(image.naturalWidth), String(image.naturalHeight)];
  }, `data:${meta.mime};base64,${body.toString('base64')}`);
  assert.deepEqual(decoded, dimensions, `OG-02 decoded dimensions ${imagePath}`);
}
