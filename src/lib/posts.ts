import type { BlogContent } from './content';
import { profile } from '../config/site';

export const sortPostsByPublishedAt = <T extends { id: string; data: { publishedAt: Date } }>(posts: readonly T[]) =>
  [...posts].sort((a, b) => {
    const byDate = b.data.publishedAt.getTime() - a.data.publishedAt.getTime();
    if (byDate !== 0 || a.id === b.id) return byDate;
    return a.id < b.id ? -1 : 1;
  });

export function postLink(post: Pick<BlogContent['posts'][number]['post'], 'collection' | 'id'>) {
  if (post.collection === 'posts') return { href: `/${post.id}` };
  const href = post.collection === 'x'
    ? `${profile.xUrl}/status/${post.id}`
    : `${profile.zennUrl}/articles/${post.id}`;
  return { href, target: '_blank', rel: 'noopener' } as const;
}
