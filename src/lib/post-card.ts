import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { site } from '../config/site';
import { cardSize } from './open-graph';

// Use the bundled font even on build hosts without a system Fontconfig setup.
process.env.FONTCONFIG_FILE ??= resolve('src/fonts.conf');
const fontfile = fileURLToPath(import.meta.resolve(
  '@expo-google-fonts/zen-kaku-gothic-new/900Black/ZenKakuGothicNew_900Black.ttf',
));

const frame = Buffer.from(`<svg width="${cardSize.width}" height="${cardSize.height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="backdrop" x2="1" y2="1">
      <stop stop-color="#23315a"/><stop offset=".5" stop-color="#111629"/><stop offset="1" stop-color="#302950"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#backdrop)"/>
  <rect x="40" y="40" width="1120" height="550" rx="22" fill="#101426" stroke="#5667b8" stroke-width="3"/>
  <path d="M40 120H1160" stroke="#394774" stroke-width="2"/>
  <circle cx="90" cy="80" r="11" fill="#f7768e"/>
  <circle cx="127" cy="80" r="11" fill="#e0af68"/>
  <circle cx="164" cy="80" r="11" fill="#9ece6a"/>
</svg>`);

function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const words = new Intl.Segmenter('ja', { granularity: 'word' });
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });

function wrapTitle(title: string) {
  const lines = title
    .replace(/。([」』）】”’]*)[ \t　]*(?:\r?\n)?/g, '。$1\n')
    .trimEnd()
    .replace(/\s+(?=[〜～])/g, '\n');
  // Keep words together without separating kana from their combining marks.
  return Array.from(words.segment(lines), ({ segment, isWordLike }) =>
    isWordLike ? Array.from(graphemes.segment(segment), (part) => part.segment).join('\u2060') : segment,
  ).join('');
}

async function label(text: string, size: number, maxHeight: number, wrap = false) {
  const { data, info } = await sharp({
    text: {
      text, fontfile, font: `Zen Kaku Gothic New Black ${size}`, rgba: true,
      width: 1024, wrap: wrap ? 'word-char' : 'none', spacing: 16,
    },
  }).resize({ width: 1024, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  return { input: data, raw: { width, height, channels } };
}

async function renderBackground() {
  const brand = await label(`<span foreground="#c0caf5">${escapeText(site.name)}</span>`, 32, 36);
  return sharp(frame).composite([
    { ...brand, left: 1112 - brand.raw.width, top: 80 - Math.round(brand.raw.height / 2) },
  ]).ensureAlpha().raw().toBuffer();
}

let background: ReturnType<typeof renderBackground> | undefined;

export async function renderPostCard(slug: string, title: string) {
  background ??= renderBackground();
  const pixels = await background;
  const command = await label(
    `<span foreground="#9ece6a">❯</span>  <span foreground="#7dcfff">cat</span>  <span foreground="#a9b1d6">${escapeText(slug)}.md</span>`,
    32, 40,
  );
  const heading = await label(`<span foreground="#edf1ff">${escapeText(wrapTitle(title))}</span>`, 64, 300, true);
  const top = Math.round(355 - (command.raw.height + 42 + heading.raw.height) / 2);
  return sharp(pixels, { raw: { ...cardSize, channels: 4 } }).composite([
    { ...command, left: 88, top },
    { ...heading, left: 88, top: top + command.raw.height + 42 },
  ]).png({ compressionLevel: 7 }).toBuffer();
}
