import type { CollectionEntry } from 'astro:content';
import { profile } from '../config/site';

export const sortPostsByPublishedAt = <T extends { data: { publishedAt: Date } }>(posts: readonly T[]) =>
  [...posts].sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );

export function postLink(post: Pick<CollectionEntry<'posts' | 'zenn'>, 'collection' | 'id'>) {
  return post.collection === 'zenn'
    ? { href: `${profile.zennUrl}/articles/${post.id}`, target: '_blank', rel: 'noopener' } as const
    : { href: `/${post.id}` };
}
