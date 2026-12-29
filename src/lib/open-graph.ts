import type { CollectionEntry } from 'astro:content';
import sharp from 'sharp';

export const cardSize = { width: 1200, height: 630 };

export async function getOpenGraphImage(post?: CollectionEntry<'posts'>) {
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
    throw new Error(`Invalid ogImage for "${post.id}" (format: ${format ?? 'unknown'}). Use a local JPEG, PNG, WebP or GIF file.`);
  }
  // Astro reads PNG dimensions before EXIF rotation. Keep the original file and
  // report the size browsers display, using the local path on imported assets.
  let size = { width, height };
  if (format === 'png' && 'fsPath' in ogImage && typeof ogImage.fsPath === 'string') {
    try {
      size = (await sharp(ogImage.fsPath).metadata()).autoOrient;
    } catch (cause) {
      throw new Error(`Cannot read ogImage for "${post.id}".`, { cause });
    }
  }
  return { src, type: `image/${format === 'jpg' ? 'jpeg' : format}`, ...size, alt: ogImageAlt ?? title };
}
