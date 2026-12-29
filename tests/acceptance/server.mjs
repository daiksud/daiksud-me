import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

const mediaTypes = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.xml': 'application/rss+xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif',
};

export async function serveBuild(directory = 'dist') {
  const root = resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const target = resolve(root, `.${pathname}`);
      if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error('Outside dist');
      const file = (await stat(target)).isDirectory() ? resolve(target, 'index.html') : target;
      const type = mediaTypes[extname(file).toLowerCase()] ?? 'application/octet-stream';
      response.setHeader('Content-Type', type);
      const body = await readFile(file);
      response.end(body);
    } catch {
      try {
        const body = await readFile(resolve(root, '404.html'));
        response.writeHead(404, { 'Content-Type': 'text/html' }).end(body);
      } catch {
        response.writeHead(404).end();
      }
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
