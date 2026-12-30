import { getCollection, getEntry } from 'astro:content';
import { sortPostsByPublishedAt } from './posts';
import { indexPostTags, zennTagSlugs } from './tags';
import { publishedXArticles } from './x-articles';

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
  const zennArticles = zenn.map((post) => ({
    ...post,
    data: { ...post.data, tags: zennTagSlugs(post.data.topics, defined) },
  }));
  const xArticles = publishedXArticles(new Date());
  const articles = sortPostsByPublishedAt([...posts, ...zennArticles, ...xArticles]);
  const { taggedPosts, tagGroups } = indexPostTags(articles, catalog.data.tags);
  const siteTags = tagGroups.map(({ tag }) => tag);
  return { posts: taggedPosts, tagGroups, siteTags };
}

export type BlogContent = Awaited<ReturnType<typeof getBlogContent>>;
