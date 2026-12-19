import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { renderPostCard } from '../../lib/post-card';

export async function getStaticPaths() {
  const posts = await getCollection('posts', (post) => post.data.ogImage === undefined);
  return posts.map(({ id, data }) => ({
    params: { slug: id },
    props: { title: data.title },
  }));
}

export const GET: APIRoute<{ title: string }, { slug: string }> = async ({ params, props }) => {
  const png = await renderPostCard(params.slug, props.title);
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
