import { glob } from 'node:fs/promises';

// Astro builds each published page as an index.html under its canonical path.
export async function loadKnownPaths(buildDirectory = 'dist') {
  const paths = new Set();
  for await (const file of glob('**/index.html', { cwd: buildDirectory })) {
    const segments = file.split('/').slice(0, -1);
    const path = '/' + segments.map(encodeURIComponent).join('/');
    if (path !== '/404') paths.add(path);
  }
  if (!paths.has('/')) throw new Error('Build the site before collecting page analytics');
  return paths;
}
