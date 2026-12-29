import type { CollectionEntry } from 'astro:content';
import { expect, it } from 'vitest';
import { getOpenGraphImage } from './open-graph';

type Post = CollectionEntry<'posts'>;

function post(data: Partial<Post['data']> = {}): Post {
  return {
    id: 'field-notes',
    collection: 'posts',
    data: { title: '観察記録', description: '夏の植物', publishedAt: new Date('2026-07-01'), tags: [], ...data },
  };
}

it.each([
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
] as const)('reports the original %s image with a matching MIME type', async (format, type) => {
  const src = `/_astro/cover.${format}`;
  const ogImage = { src, format, width: 640, height: 360 };
  expect(await getOpenGraphImage(post({ ogImage, ogImageAlt: 'ひまわり' }))).toEqual({
    src, type, width: 640, height: 360, alt: 'ひまわり',
  });
});

it('uses the title whenever the corresponding custom image or its description is missing', async () => {
  const ogImage = { src: '/leaf.webp', format: 'webp', width: 400, height: 300 } as const;
  expect(await getOpenGraphImage(post({ ogImage }))).toMatchObject({ src: '/leaf.webp', alt: '観察記録' });
  expect(await getOpenGraphImage(post({ ogImageAlt: '削除した写真' }))).toMatchObject({
    src: '/og/field-notes.png', alt: '観察記録',
  });
});

it('identifies both the article and the unsupported format in a build failure', async () => {
  const ogImage = { src: '/diagram.svg', format: 'svg', width: 800, height: 600 } as const;
  await expect(getOpenGraphImage(post({ ogImage }))).rejects.toThrow(/field-notes.*svg/);
});

it('identifies the article when the claimed PNG cannot be decoded', async () => {
  const ogImage = {
    src: '/cover.png', format: 'png', width: 640, height: 480, fsPath: 'package.json',
  } as const;
  await expect(getOpenGraphImage(post({ ogImage }))).rejects.toMatchObject({
    message: expect.stringContaining('field-notes'), cause: expect.any(Error),
  });
});
