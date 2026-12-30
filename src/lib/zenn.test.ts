import { describe, expect, it } from 'vitest';
import { parseZennArticle } from './zenn';

const now = new Date('2026-04-30T15:00:00Z');

function read(date: string, body = '本文', clock = now) {
  const markdown = `---
title: Zenn の記事
topics: [ai, github]
published: true
${date}
---

${body}`;
  return parseZennArticle('test-article.md', markdown, clock);
}

describe('Zenn articles', () => {
  it('keeps prose after a URL on a hard-broken line and omits a standalone card', () => {
    const body = '設定手順  \nhttps://example.com を開いて設定を確認します。\n\nhttps://example.com/card';
    expect(read('published_at: 2026-01-01', body)?.description)
      .toBe('設定手順 https://example.com を開いて設定を確認します。');
  });

  it('includes a date-only publication at midnight in Japan and honors scheduled minutes', () => {
    expect(read('published_at: 2026-05-01')).toEqual({
      id: 'test-article', title: 'Zenn の記事', description: '本文',
      publishedAt: now, topics: ['ai', 'github'],
    });
    expect(read('published_at: 2026-05-01 00:01')).toBeUndefined();
    const release = new Date('2026-04-30T15:01:00Z');
    expect(read('published_at: 2026-05-01 00:01', '本文', release)?.publishedAt).toEqual(release);
  });

  it('ignores unpublished drafts even without a date or title', () => {
    expect(parseZennArticle('draft.md', '---\npublished: false\n---\n', now)).toBeUndefined();
  });

  it.each(['', 'published_at: 2026-02-29', 'published_at: 2026-01-01 24:00', 'published_at: 2026-01-01T20:30Z'])(
    'names the file and field for a missing or invalid date (%s)', (date) => {
      expect(() => read(date)).toThrow(/test-article\.md.*published_at/);
    },
  );

  it('extracts plain text from paragraphs without headings, image URLs or code blocks', () => {
    const body = [
      '## 見出し', '![image](test.png)', ':::message\n**本文**と[リンク](https://example.com)\n:::',
      '```js\nalert(1)\n```', '日本語 & `code`',
    ].join('\n\n');
    expect(read('published_at: 2026-01-01', body)?.description).toBe('本文とリンク 日本語 & code');
  });

  it('shortens long excerpts without splitting a surrogate pair', () => {
    const text = 'あ'.repeat(99) + '📚';
    expect(read('published_at: 2026-01-01', text + '続き')?.description).toBe(text + '…');
  });

  it('keeps the body between Zenn directives separated by hard line breaks', () => {
    const body = ['導入', ':::message', '注意書き', ':::'].join('  \n');
    expect(read('published_at: 2026-01-01', body)?.description).toBe('導入 注意書き');
  });

  it.each([
    '@[Daiki](https://x.com/daiksud) が公開しました。',
    '\\@[Daiki](https://x.com/daiksud) が公開しました。',
    '`@`[Daiki](https://x.com/daiksud) が公開しました。',
  ])('retains the attribution in prose beginning with %s', (body) => {
    expect(read('published_at: 2026-01-01', body)?.description).toBe('@Daiki が公開しました。');
  });

  it('preserves an escaped at sign even on a standalone link', () => {
    const body = '\\@[Daiki](https://x.com/daiksud)\n\n@[card](https://example.com)';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('@Daiki');
  });

  it.each([' ', '  ', '   '])('recognizes embeds with indentation %j but keeps escaped mentions', (indent) => {
    const body = indent + '@[youtube](movie-id)\r\n本文\r\n' + indent + '\\@[Daiki](https://example.com)';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('本文 @Daiki');
  });

  it('keeps a standalone link when its label is not an embed tag', () => {
    const body = '@[山田さん](https://example.com)\n@[two words](https://example.com)';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('@山田さん @two words');
  });

  it.each(['\\', '  '])('omits embeds followed by a hard break %j', (marker) => {
    const body = '冒頭\n@[card](https://example.com)' + marker + '\n本文';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('冒頭 本文');
  });

  it('keeps the label if an escaped backslash follows the link', () => {
    const body = '@[Daiki](https://example.com)\\\\' + '\n本文';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('@Daiki\\ 本文');
  });

  it('excludes Zenn embed labels from excerpts but keeps ordinary linked text', () => {
    const body = '@[youtube](movie-id)\n本文と[文献](https://example.com)\n\n@[card](https://example.com)';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('本文と文献');
  });

  it('keeps the sentence after a leading URL and omits a standalone URL card', () => {
    const body = 'https://example.com\n\nhttps://example.com/docs を参照してください。';
    expect(read('published_at: 2026-01-01', body)?.description).toBe('https://example.com/docs を参照してください。');
  });

  it.each(['か\u3099', '👩‍💻', '🇯🇵'])('keeps the final visible character %s intact at the excerpt limit', (last) => {
    const text = 'あ'.repeat(99) + last;
    expect(read('published_at: 2026-01-01', text)?.description).toBe(text);
    expect(read('published_at: 2026-01-01', text + '続き')?.description).toBe(text + '…');
  });

  it.each(['', 'published: "false"', 'published: 1'])('identifies a missing or non-boolean publication flag (%s)', (flag) => {
    const markdown = '---\ntitle: 未公開\n' + flag + '\n---\n';
    expect(() => parseZennArticle('article.md', markdown, now)).toThrow(/article\.md.*published/);
  });

  it('uses the title when only non-text blocks are available for the summary', () => {
    const body = ['## 見出し', '![図](diagram.png)', '~~~js\nalert(1)\n~~~'].join('\n\n');
    expect(read('published_at: 2026-01-01', body)?.description).toBe('Zenn の記事');
  });

  it('accepts the final scheduled minute on a valid leap day in Japan', () => {
    const date = 'published_at: 2024-02-29 23:59';
    const release = new Date('2024-02-29T14:59:00Z');
    expect(read(date, '本文', new Date(release.getTime() - 1))).toBeUndefined();
    expect(read(date, '本文', release)?.publishedAt).toEqual(release);
  });

  it('considers later paragraphs only when they contribute to the excerpt', () => {
    const text = '例'.repeat(100);
    const prefix = text + '\n\n## 章\n\n![図](diagram.png)';
    expect(read('published_at: 2026-01-01', prefix)?.description).toBe(text);
    expect(read('published_at: 2026-01-01', prefix + '\n\n続き')?.description).toBe(text + '…');
  });
});
