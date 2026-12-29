import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'astro/zod';
import { markdownToMdast, type MdastNode } from 'satteri';
import { parse } from 'yaml';

const publishedArticle = z.object({
  published_at: z.string().optional(),
  title: z.string().trim().min(1),
  topics: z.array(z.string()).default([]),
});

function publicationDate(value: string | undefined) {
  const match = value?.match(/^(\d{4}-\d{2}-\d{2})(?: ([01]\d|2[0-3]):([0-5]\d))?$/);
  if (match) {
    const [, day, hour = '00', minute = '00'] = match;
    const time = `${day}T${hour}:${minute}:00`;
    // Round-trip the local fields to reject dates normalized by Date, e.g. February 30.
    const local = new Date(`${time}Z`);
    if (Number.isFinite(local.getTime()) && local.toISOString().startsWith(time)) {
      return new Date(`${time}+09:00`);
    }
  }
  throw new Error('published_at must be YYYY-MM-DD or YYYY-MM-DD HH:mm (JST)');
}

// The parser normalizes escapes and indentation, so verify the original line.
function isEmbed(node: MdastNode, next: MdastNode | undefined, lines: string[]) {
  if (node.type !== 'link' || !node.position) return false;
  const { start, end } = node.position;
  const raw = lines[start.line - 1];
  if (start.line !== end.line || raw === undefined) return false;
  const hardBreak = next?.type === 'break' && next.position?.start.offset === end.offset;
  const line = hardBreak ? raw.slice(0, end.column - 1) : raw.trimEnd();
  return end.column === line.length + 1
    && /^ {0,3}@\[[a-zA-Z0-9_-]+\]\(.+\)$/.test(line);
}

function plainText(node: MdastNode, lines: string[]): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value;
  if (node.type === 'break') return '\n';
  if (node.type === 'paragraph') {
    let text = '';
    for (const [index, child] of node.children.entries()) {
      if (text.endsWith('@') && isEmbed(child, node.children[index + 1], lines)) {
        text = text.slice(0, -1);
      } else {
        text += plainText(child, lines);
      }
    }
    return text;
  }
  return 'children' in node ? node.children.map((child) => plainText(child, lines)).join('') : '';
}

const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });

function excerpt(nodes: MdastNode[], markdown: string) {
  const lines = markdown.split(/\r\n?|\n/);
  let text = '';
  for (const node of nodes) {
    if (node.type !== 'paragraph') continue;
    const paragraph = plainText(node, lines)
      .replace(/^[:]{3,}.*$/gm, '')
      .replace(/^https?:\/\/\S+[ \t]*$/gm, '')
      .replace(/\s+/g, ' ').trim();
    if (!paragraph) continue;
    text += text ? ' ' + paragraph : paragraph;

    // Shorter UTF-16 strings cannot exceed the grapheme limit.
    if (text.length <= 100) continue;
    let length = 0;
    for (const { index } of graphemes.segment(text)) {
      if (length === 100) return text.slice(0, index).trimEnd() + '…';
      length++;
    }
  }
  return text;
}

export function parseZennArticle(filename: string, markdown: string, now: Date) {
  try {
    const [header, ...body] = markdownToMdast(markdown).children;
    if (header?.type !== 'yaml') throw new Error('Missing YAML front matter');
    const metadata = parse(header.value);
    if (typeof metadata?.published !== 'boolean') throw new Error('published must be true or false');
    if (!metadata.published) return;
    const data = publishedArticle.parse(metadata);
    const publishedAt = publicationDate(data.published_at);
    if (publishedAt > now) return;
    const id = filename.slice(0, -3);
    if (!/^[a-z0-9_-]+$/.test(id)) throw new Error('Invalid Zenn article slug');
    return { id, title: data.title, publishedAt, topics: data.topics, description: excerpt(body, markdown) || data.title };
  } catch (error) {
    throw new Error(`daiksud/zenn/articles/${filename}: ${error}`, { cause: error });
  }
}

async function readArticles(directory: string) {
  const now = new Date();
  const articles = [];
  for (const file of await readdir(directory, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue;
    const markdown = await readFile(join(directory, file.name), 'utf8');
    const article = parseZennArticle(file.name, markdown, now);
    if (article) articles.push(article);
  }
  return articles;
}

export async function loadZennArticles() {
  if (process.env.ZENN_ARTICLES_DIR) return readArticles(process.env.ZENN_ARTICLES_DIR);

  // A single shallow clone keeps the list and all article contents at the same revision.
  const directory = await mkdtemp(join(tmpdir(), 'daiksud-zenn-'));
  try {
    await promisify(execFile)('git', [
      'clone', '--quiet', '--depth=1', '--branch=main', '--no-tags',
      'https://github.com/daiksud/zenn.git', directory,
    ], { timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    return await readArticles(join(directory, 'articles'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
