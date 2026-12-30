import { z } from 'astro/zod';
import { parse } from 'yaml';
import source from '../content/x-articles.yaml?raw';

const articles = z.record(z.string().regex(/^[1-9]\d*$/, 'Invalid X status ID'), z.object({
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  publishedAt: z.iso.datetime({ offset: true }).pipe(z.coerce.date()),
  tags: z.array(z.string()).default([]).transform((tags) => [...new Set([...tags, 'x'])]),
}));

function readArticles() {
  try {
    // Keep 19-digit status IDs intact and treat a cleared file as an empty list.
    const entries = articles.parse(parse(source, { intAsBigInt: true }) ?? {});
    return Object.entries(entries).map(([id, data]) => ({ id, data, collection: 'x' as const }));
  } catch (error) {
    throw new Error(`Invalid src/content/x-articles.yaml: ${error}`, { cause: error });
  }
}

const entries = readArticles();

export function publishedXArticles(now: Date) {
  return entries.filter(({ data }) => data.publishedAt <= now);
}
