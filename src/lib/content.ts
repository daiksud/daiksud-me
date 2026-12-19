import { getCollection, getEntry } from 'astro:content';
import { sortPostsByPublishedAt } from './posts';
import { indexPostTags } from './tags';

export async function getBlogContent() {
  const [posts, catalog] = await Promise.all([
    getCollection('posts'),
    getEntry('tags', 'catalog'),
  ]);
  if (!catalog) {
    throw new Error('Missing tag catalog in src/content/tags.yaml');
  }

  const { taggedPosts, tagGroups } = indexPostTags(sortPostsByPublishedAt(posts), catalog.data.tags);
  const siteTags = tagGroups.map(({ tag }) => tag);
  return { posts: taggedPosts, tagGroups, siteTags };
}

export type BlogContent = Awaited<ReturnType<typeof getBlogContent>>;
