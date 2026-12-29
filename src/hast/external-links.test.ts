import { markdownToHast } from 'satteri';
import { expect, it } from 'vitest';
import { hastExternalLinks } from './external-links';

function linkProperties(source: string) {
  const tree = markdownToHast(source, { features: { rawHtml: true }, hastPlugins: [hastExternalLinks] });
  const paragraph = tree.type === 'root' && tree.children[0];
  const link = paragraph && paragraph.type === 'element' && paragraph.children[0];
  if (!link || link.type !== 'element' || link.tagName !== 'a') throw new Error('Expected a link');
  return link.properties;
}

it.each(['//example.org/path', 'HTTP://example.org', 'https://example.org'])(
  'opens %s in a separate tab without an opener',
  (href) => {
    expect(linkProperties(`[source](${href})`)).toMatchObject({ href, target: '_blank', rel: ['noopener'] });
  },
);

it.each(['/posts', '#section', '../profile', 'mailto:hello@example.org'])(
  'keeps navigation unchanged for %s',
  (href) => {
    const link = linkProperties(`[source](${href})`);
    expect(link.href).toBe(href);
    expect(link.target).toBeUndefined();
    expect(link.rel).toBeUndefined();
  },
);

it('keeps author link relations while removing conflicting or duplicate opener tokens', () => {
  const link = linkProperties('<a href="https://example.org" rel="nofollow Opener sponsored NoOpener">source</a>');
  expect(link.rel).toEqual(expect.arrayContaining(['nofollow', 'sponsored', 'noopener']));
  expect(link.rel).toHaveLength(3);
});
