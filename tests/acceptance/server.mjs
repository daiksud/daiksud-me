import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

const mediaTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.xml': 'application/rss+xml; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif',
};

export async function serveBuild(directory = 'dist') {
  const root = resolve(directory);
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const target = resolve(root, `.${pathname}`);
      if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error('Outside dist');
      let file = target;
      let body;
      try {
        body = await readFile(file);
      } catch (error) {
        if (error.code !== 'EISDIR') throw error;
        file = resolve(target, 'index.html');
        body = await readFile(file);
      }
      const type = mediaTypes[extname(file).toLowerCase()] ?? 'application/octet-stream';
      response.setHeader('Content-Type', type);
      response.end(body);
    } catch {
      try {
        const body = await readFile(resolve(root, '404.html'));
        response.writeHead(404, { 'Content-Type': mediaTypes['.html'] }).end(body);
      } catch {
        response.writeHead(404).end();
      }
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
