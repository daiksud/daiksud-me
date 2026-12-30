import type { CollectionEntry } from 'astro:content';
import { profile } from '../config/site';

export const sortPostsByPublishedAt = <T extends { id: string; data: { publishedAt: Date } }>(posts: readonly T[]) =>
  [...posts].sort((a, b) => {
    const byDate = b.data.publishedAt.getTime() - a.data.publishedAt.getTime();
    if (byDate !== 0 || a.id === b.id) return byDate;
    return a.id < b.id ? -1 : 1;
  });

export function postLink(post: Pick<CollectionEntry<'posts' | 'zenn'>, 'collection' | 'id'>) {
  return post.collection === 'zenn'
    ? { href: `${profile.zennUrl}/articles/${post.id}`, target: '_blank', rel: 'noopener' } as const
    : { href: `/${post.id}` };
}
