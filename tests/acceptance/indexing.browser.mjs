import assert from 'node:assert/strict';

export function checkIndexingHeader(response) {
  const url = new URL(response.url());
  // The local fixture server does not apply Cloudflare's _headers rules.
  if (url.protocol !== 'https:') return;

  const robots = response.headers()['x-robots-tag'] ?? '';
  if (url.origin === 'https://daiksud.me') {
    assert.doesNotMatch(robots, /\b(?:noindex|none)\b/i, `Indexing blocked on production: ${url}`);
  } else {
    assert.match(robots, /\bnoindex\b/i, `Missing noindex on preview: ${url}`);
  }
}
