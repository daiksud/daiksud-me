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
