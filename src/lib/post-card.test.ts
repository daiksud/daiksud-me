import { expect, it } from 'vitest';
import { renderPostCard } from './post-card';

it('renders the same title with composed and combining dakuten', async () => {
  const composed = await renderPostCard('guide', 'ガイド');
  const decomposed = await renderPostCard('guide', 'カ\u3099イド');
  const unvoiced = await renderPostCard('guide', 'カイド');
  expect(composed.equals(unvoiced)).toBe(false);
  expect(composed.equals(decomposed)).toBe(true);
});

it('wraps after a closing Japanese quote without indenting the next line', async () => {
  const expected = await renderPostCard('quote', '「できた。」\nその先へ');
  for (const separator of ['', ' ', '　']) {
    const card = await renderPostCard('quote', `「できた。」${separator}その先へ`);
    expect(card.equals(expected)).toBe(true);
  }
});

it('renders markup-like article text literally in both the title and file name', async () => {
  const card = await renderPostCard('a&b', '型 <T> & "引用"');
  const otherTitle = await renderPostCard('a&b', '型 & "引用"');
  const otherSlug = await renderPostCard('ab', '型 <T> & "引用"');
  expect(card.equals(otherTitle)).toBe(false);
  expect(card.equals(otherSlug)).toBe(false);
});
