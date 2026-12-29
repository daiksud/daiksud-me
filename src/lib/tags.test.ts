import { describe, expect, it } from 'vitest';
import { tagDefinitions } from '../../tests/fixtures/tags';
import { indexPostTags, zennTagSlugs } from './tags';

describe('indexPostTags', () => {
  it('preserves the tags on each post but lists the post only once per tag', () => {
    const posts = [
      { id: 'first-post', data: { tags: ['custom', 'development', 'custom'] } },
      { id: 'second-post', data: { tags: ['essay', 'development'] } },
    ];

    const { taggedPosts, tagGroups } = indexPostTags(posts, tagDefinitions);
    expect(taggedPosts[0].tags).toEqual([
      { slug: 'custom', tone: 'muted' },
      { slug: 'development', tone: 'pink' },
      { slug: 'custom', tone: 'muted' },
    ]);
    expect(tagGroups).toEqual([
      { tag: { slug: 'development', tone: 'pink' }, posts },
      { tag: { slug: 'custom', tone: 'muted' }, posts: [posts[0]] },
      { tag: { slug: 'essay', tone: 'purple' }, posts: [posts[1]] },
    ]);
  });

  it('does not revive configured tags when there are no posts', () => {
    expect(indexPostTags([], tagDefinitions).tagGroups).toEqual([]);
  });

  it('orders used tags by post count and uses slug order for ties', () => {
    const posts = [
      { id: 'first-post', data: { tags: ['custom-z', 'essay', 'development', 'essay'] } },
      { id: 'second-post', data: { tags: ['development', 'custom-a'] } },
      { id: 'third-post', data: { tags: ['development', 'custom-a'] } },
    ];
    const { tagGroups } = indexPostTags(posts, tagDefinitions);

    expect(tagGroups.map(({ tag }) => tag.slug)).toEqual(['development', 'custom-a', 'custom-z', 'essay']);
  });

  it('counts a local article and a Zenn article with the same slug separately', () => {
    const posts = [
      { id: 'same-slug', collection: 'zenn', data: { tags: ['testing'] } },
      { id: 'same-slug', collection: 'posts', data: { tags: ['testing'] } },
    ];
    const { tagGroups } = indexPostTags(posts, tagDefinitions);
    expect(tagGroups[0].posts.map(({ collection }) => collection)).toEqual(['zenn', 'posts']);
  });

  it('keeps untagged articles in the post list without inflating any group', () => {
    const untagged = { id: 'untagged', data: { tags: [] } };
    const tagged = { id: 'tagged', data: { tags: ['astro'] } };
    const { taggedPosts, tagGroups } = indexPostTags([untagged, tagged], tagDefinitions);
    expect(taggedPosts.map(({ post }) => post.id)).toEqual(['untagged', 'tagged']);
    expect(taggedPosts[0].tags).toEqual([]);
    expect(tagGroups.map(({ posts }) => posts)).toEqual([[tagged]]);
  });
});

describe('Zenn topics', () => {
  const defined = new Set(['astro', 'zenn', 'development']);

  it('keeps the first occurrence of known topics and adds the origin exactly once', () => {
    const topics = ['astro', 'unknown', 'zenn', 'development', 'astro'];
    expect(zennTagSlugs(topics, defined)).toEqual(['astro', 'zenn', 'development']);
    expect(zennTagSlugs(['unknown'], defined)).toEqual(['zenn']);
  });
});
