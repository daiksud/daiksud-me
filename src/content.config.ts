import { readFile } from 'node:fs/promises';
import { defineCollection } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { parse } from 'yaml';
import { loadZennArticles } from './lib/zenn';

const articleDate = z.union([z.date(), z.string().pipe(z.coerce.date())]);

const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '*.{md,mdx}' }),
  schema: ({ image }) => z.object({
    title: z.string().trim().min(1),
    ogImage: image().optional(),
    ogImageAlt: z.string().trim().min(1).optional(),
    description: z.string().regex(/\S/, 'Article description must not be blank'),
    publishedAt: articleDate,
    updatedAt: articleDate.optional(),
    tags: z.array(z.string()).default([]),
  }),
});

const tags = defineCollection({
  loader: file('src/content/tags.yaml'),
  schema: z.object({
    tags: z.array(z.object({
      slug: z.string().regex(/^\S+$/, 'Tag slug must be non-empty and contain no whitespace'),
      tone: z.enum(['blue', 'purple', 'green', 'pink', 'yellow', 'orange', 'cyan', 'muted']),
    })).superRefine((definitions, context) => {
      const seen = new Set<string>();
      definitions.forEach((tag, index) => {
        if (seen.has(tag.slug)) {
          context.addIssue({
            code: 'custom',
            message: `Duplicate tag slug "${tag.slug}"`,
            path: [index, 'slug'],
          });
        }
        seen.add(tag.slug);
      });
    }),
  }),
});

const zenn = defineCollection({
  loader: loadZennArticles,
  schema: z.object({
    title: z.string(),
    description: z.string(),
    publishedAt: z.date(),
    topics: z.array(z.string()),
  }),
});

const x = defineCollection({
  loader: async () => {
    const path = 'src/content/x-articles.yaml';
    const source = await readFile(path, 'utf8');
    try {
      // Preserve long status IDs and ISO timestamps. A cleared file retracts all articles.
      const entries = parse(source, { intAsBigInt: true }) ?? {};
      return z.record(z.string(), z.looseObject({})).parse(entries);
    } catch (error) {
      throw new Error(`Invalid ${path}: ${error}`, { cause: error });
    }
  },
  schema: z.object({
    title: z.string().trim().min(1),
    description: z.string().trim().min(1),
    publishedAt: z.iso.datetime({ offset: true }).pipe(z.coerce.date()),
    tags: z.array(z.string()).default([]).transform((tags) => [...new Set([...tags, 'x'])]),
  }),
});

export const collections = { posts, tags, zenn, x };
