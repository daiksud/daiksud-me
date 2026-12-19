import type { CollectionEntry } from 'astro:content';

export const cardSize = { width: 1200, height: 630 };

export function getOpenGraphImage(post?: CollectionEntry<'posts'>) {
  if (!post) {
    return {
      src: '/og-image.png',
      type: 'image/png',
      width: 1536,
      height: 864,
      alt: '暗い背景のターミナル風ウィンドウに青いカーソルと daiksud.me、つくる。学ぶ。書く。繰り返す。の文字を配置した画像。',
    };
  }

  const { ogImage, ogImageAlt, title } = post.data;
  if (ogImage === undefined) {
    return { src: `/og/${post.id}.png`, type: 'image/png', ...cardSize, alt: title };
  }

  const { src, format, width, height } = ogImage;
  if (!src || !['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(format)) {
    throw new Error(`Invalid ogImage for "${post.id}". Use a local JPEG, PNG, WebP or GIF file.`);
  }
  return { src, type: `image/${format === 'jpg' ? 'jpeg' : format}`, width, height, alt: ogImageAlt ?? title };
}
