import type { CollectionEntry } from 'astro:content';
import { describe, expect, it } from 'vitest';
import { postLink, sortPostsByPublishedAt } from './posts';

describe('post publication order', () => {
  it('returns the newest posts first from unordered content', () => {
    const posts = [
      { id: 'oldest', data: { publishedAt: new Date('2026-01-01') } },
      { id: 'newest', data: { publishedAt: new Date('2026-01-03') } },
      { id: 'middle', data: { publishedAt: new Date('2026-01-02') } },
    ] as CollectionEntry<'posts'>[];
    expect(sortPostsByPublishedAt(posts).map((post) => post.id)).toEqual(['newest', 'middle', 'oldest']);
  });
});

describe('article links', () => {
  it('resolves identical slugs by their origin and opens only Zenn in another tab', () => {
    const id = 'same-slug';
    expect(postLink({ id, collection: 'posts' })).toEqual({ href: '/same-slug' });
    expect(postLink({ id, collection: 'zenn' })).toEqual({
      href: 'https://zenn.dev/daiksud/articles/same-slug',
      target: '_blank',
      rel: 'noopener',
    });
  });
});
