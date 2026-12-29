import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { site } from '../config/site';
import { getBlogContent } from '../lib/content';
import { postLink } from '../lib/posts';

export async function GET(context: APIContext) {
  const { posts } = await getBlogContent();
  return rss({
    title: site.name,
    description: site.description,
    site: context.site!,
    trailingSlash: false,
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>ja</language><atom:link href="${new URL('/rss.xml', context.site)}" rel="self" type="application/rss+xml" />`,
    items: posts.map(({ post, tags }) => ({
      categories: [...new Set(tags.map(({ slug }) => slug))],
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.publishedAt,
      link: postLink(post).href,
    })),
  });
}
