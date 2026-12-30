import { describe, expect, it } from 'vitest';
import { postLink, sortPostsByPublishedAt } from './posts';

describe('post publication order', () => {
  it('returns the newest posts first from unordered content', () => {
    const posts = [
      { id: 'oldest', data: { publishedAt: new Date('2026-01-01') } },
      { id: 'newest', data: { publishedAt: new Date('2026-01-03') } },
      { id: 'middle', data: { publishedAt: new Date('2026-01-02') } },
    ];
    expect(sortPostsByPublishedAt(posts).map((post) => post.id)).toEqual(['newest', 'middle', 'oldest']);
  });

  it('uses the instant of publication for articles posted on the same Japanese date', () => {
    const posts = Object.freeze([
      { id: 'before', data: { publishedAt: new Date('2026-01-01T23:58:00+09:00') } },
      { id: 'after', data: { publishedAt: new Date('2026-01-01T14:59:00Z') } },
    ]);
    expect(sortPostsByPublishedAt(posts).map(({ id }) => id)).toEqual(['after', 'before']);
  });

  it('keeps the same order across builds when publication times are equal', () => {
    const publishedAt = new Date('2026-01-01');
    const a = { id: 'alpha', data: { publishedAt } };
    const b = { id: 'beta', data: { publishedAt } };
    expect(sortPostsByPublishedAt([b, a])).toEqual([a, b]);
    expect(sortPostsByPublishedAt([a, b])).toEqual([a, b]);
  });
});

describe('article links', () => {
  it('resolves identical slugs by their origin and opens external articles in another tab', () => {
    const id = 'same-slug';
    expect(postLink({ id, collection: 'posts' })).toEqual({ href: '/same-slug' });
    expect(postLink({ id, collection: 'zenn' })).toEqual({
      href: 'https://zenn.dev/daiksud/articles/same-slug',
      target: '_blank',
      rel: 'noopener',
    });
    expect(postLink({ id: '2138168137518657897', collection: 'x' })).toEqual({
      href: 'https://x.com/daiksud/status/2138168137518657897',
      target: '_blank',
      rel: 'noopener',
    });
  });

  it('rejects an X article key that is not a status ID', () => {
    expect(() => postLink({ id: '../articles', collection: 'x' })).toThrow('Invalid X status ID');
  });
});
