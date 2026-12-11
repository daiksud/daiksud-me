import { createHmac, randomBytes } from 'node:crypto';
import { isIP, SocketAddress } from 'node:net';

const origin = 'https://daiksud.me';

function normalizedIP(value) {
  const family = typeof value === 'string' && !value.includes('%') && isIP(value);
  if (!family) throw new Error('Invalid client IP for a published page');
  // Use one representation for compressed IPv6 and for IPv4-mapped IPv6 addresses.
  const address = new SocketAddress({ address: value, family: family === 4 ? 'ipv4' : 'ipv6' });
  return address.address.replace(/^::ffff:(?=\d+\.)/, '');
}

function byPath([a], [b]) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

export function createNavigation(knownPaths) {
  const key = randomBytes(32);
  const ips = new Set();
  const ipsByPage = new Map();
  const edges = new Map();
  let summary;

  return {
    add(row) {
      if (summary) throw new Error('Navigation aggregation is complete');
      if (typeof row?.clientRequestPath !== 'string') throw new Error('Missing request path');
      const path = row.clientRequestPath.split(/[?#]/, 1)[0];
      if (!path.startsWith('/') || path.startsWith('//') || !knownPaths.has(path)) return;

      const referer = row.clientRequestReferer;
      if (referer !== null && typeof referer !== 'string') throw new Error('Missing or invalid request referer');
      const digest = createHmac('sha256', key).update(normalizedIP(row.clientIP)).digest('hex');
      ips.add(digest);
      if (!ipsByPage.has(path)) ipsByPage.set(path, new Set());
      ipsByPage.get(path).add(digest);

      const previous = referer && /^https:\/\//i.test(referer) && URL.parse(referer);
      if (previous?.origin !== origin || previous.username || previous.password) return;
      const from = previous.pathname;
      if (from === path || !knownPaths.has(from)) return;
      if (!edges.has(from)) edges.set(from, new Map());
      const destinations = edges.get(from);
      destinations.set(path, (destinations.get(path) ?? 0) + 1);
    },

    result() {
      if (summary) return summary;
      const pages = [...ipsByPage].sort(byPath)
        .map(([path, visitors]) => ({ path, observedUniqueIps: visitors.size }));
      const transitions = [];
      for (const [from, destinations] of [...edges].sort(byPath)) {
        for (const [to, count] of [...destinations].sort(byPath)) transitions.push({ from, to, count });
      }
      summary = { observedUniqueIps: ips.size, pages, transitions };
      key.fill(0);
      ips.clear();
      ipsByPage.clear();
      edges.clear();
      return summary;
    },
  };
}
