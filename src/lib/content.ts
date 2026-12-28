import { getCollection, getEntry } from 'astro:content';
import { sortPostsByPublishedAt } from './posts';
import { indexPostTags } from './tags';

export async function getBlogContent() {
  const [posts, zenn, catalog] = await Promise.all([
    getCollection('posts'),
    getCollection('zenn'),
    getEntry('tags', 'catalog'),
  ]);
  if (!catalog) {
    throw new Error('Missing tag catalog in src/content/tags.yaml');
  }

  const defined = new Set(catalog.data.tags.map(({ slug }) => slug));
  const external = zenn.map((post) => {
    const topics = post.data.topics.filter((topic) => defined.has(topic));
    return { ...post, data: { ...post.data, tags: [...new Set([...topics, 'zenn'])] } };
  });
  const { taggedPosts, tagGroups } = indexPostTags(sortPostsByPublishedAt([...posts, ...external]), catalog.data.tags);
  const siteTags = tagGroups.map(({ tag }) => tag);
  return { posts: taggedPosts, tagGroups, siteTags };
}

export type BlogContent = Awaited<ReturnType<typeof getBlogContent>>;
