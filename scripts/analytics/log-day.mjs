import { createHmac, randomBytes } from 'node:crypto';
import { createNavigation } from './navigation.mjs';

const rfc3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

export function eventDay(row) {
  const timestamp = row?.EdgeStartTimestamp;
  if (typeof timestamp === 'string' && rfc3339.test(timestamp)) {
    try {
      // Fractions below a nanosecond cannot change the day. Keep the original for replay detection.
      const instant = Temporal.Instant.from(timestamp.replace(/(\.\d{9})\d+/, '$1'));
      return instant.toZonedDateTimeISO('Asia/Tokyo').toPlainDate().toString();
    } catch {
      // Parsing errors can include the original field in their messages.
    }
  }
  throw new Error('Invalid Logpush event timestamp');
}

export function createLogDay(knownPaths) {
  const navigation = createNavigation(knownPaths);
  const traffic = new Map();
  const pages = new Map();
  const expectedPages = new Set();
  const replayKey = randomBytes(32);
  let date;
  let responseBytes = 0;
  let summary;

  // Retain only a keyed digest of the selected fields to compare redeliveries.
  function isReplay(seen, id, fields) {
    const signature = createHmac('sha256', replayKey).update(JSON.stringify(fields)).digest('base64');
    if (seen.has(id)) {
      if (seen.get(id) !== signature) throw new Error('Conflicting Logpush records for the same request');
      return true;
    }
    seen.set(id, signature);
    return false;
  }

  return {
    add(stream, row) {
      if (summary) throw new Error('Daily log aggregation is complete');
      const day = eventDay(row);
      date ??= day;
      if (day !== date) throw new Error('Logpush records belong to different Tokyo dates');
      if (typeof row.RayID !== 'string' || !row.RayID.trim()) throw new Error('Missing Logpush request ID');
      const id = row.EdgeStartTimestamp + ' ' + row.RayID;

      if (stream === 'traffic') {
        const { EdgeResponseBytes: bytes, ClientRequestMethod: method, EdgeResponseStatus: status,
          EdgeResponseContentType: type } = row;
        if (!Number.isSafeInteger(bytes) || bytes < 0 || typeof method !== 'string'
          || !Number.isSafeInteger(status) || status < 0 || typeof type !== 'string') {
          throw new Error('Invalid Logpush traffic fields');
        }
        if (isReplay(traffic, id, [bytes, method, status, type])) return;
        responseBytes += bytes;
        if (!Number.isSafeInteger(responseBytes)) throw new Error('Daily byte count exceeds the supported range');
        if (method === 'GET' && status === 200 && (type === 'text/html' || type.startsWith('text/html;'))) {
          expectedPages.add(id);
        }
      } else if (stream === 'pages') {
        const { ClientIP: clientIP, ClientRequestPath: clientRequestPath, ClientRequestReferer: clientRequestReferer } = row;
        if (typeof clientIP !== 'string' || typeof clientRequestPath !== 'string'
          || (clientRequestReferer !== null && typeof clientRequestReferer !== 'string')) {
          throw new Error('Invalid Logpush page fields');
        }
        if (!isReplay(pages, id, [clientIP, clientRequestPath, clientRequestReferer])) {
          navigation.add({ clientIP, clientRequestPath, clientRequestReferer });
        }
      } else {
        throw new Error('Unexpected Logpush stream');
      }
    },

    result() {
      if (summary) return summary;
      if (traffic.size === 0 || pages.size !== expectedPages.size) return null;
      for (const id of expectedPages) {
        if (!pages.has(id)) return null;
      }
      summary = { requests: traffic.size, responseBytes, navigation: navigation.result() };
      replayKey.fill(0);
      pages.clear();
      traffic.clear();
      expectedPages.clear();
      return summary;
    },
  };
}
