const eventFields = ['clientIP', 'clientRequestPath', 'clientRequestReferer'];
const filterFields = [
  'datetime', 'clientRequestHTTPHost', 'requestSource', 'clientRequestHTTPMethodName',
  'edgeResponseStatus', 'edgeResponseContentTypeName',
];

const eventQuery = `query PageRequests($zoneTag: string!, $start: Time!, $end: Time!, $limit: uint64!) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    httpRequestsAdaptive(limit: $limit, filter: {
      datetime_geq: $start
      datetime_lt: $end
      clientRequestHTTPHost: "daiksud.me"
      requestSource: "eyeball"
      clientRequestHTTPMethodName: "GET"
      edgeResponseStatus: 200
      edgeResponseContentTypeName: "html"
    }) { clientIP clientRequestPath clientRequestReferer }
  } }
}`;

export function validateEventSettings(settings) {
  if (settings?.enabled !== true || !Array.isArray(settings.availableFields)) {
    throw new Error('Cloudflare HTTP request events are unavailable');
  }
  for (const field of [...eventFields, ...filterFields]) {
    if (!settings.availableFields.includes(field)) throw new Error(`Cloudflare HTTP request events do not expose ${field}`);
  }
  const { maxPageSize, maxDuration, notOlderThan } = settings;
  if (![maxPageSize, maxDuration, notOlderThan].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('Invalid Cloudflare HTTP request event limits');
  }
  return { maxPageSize, maxDuration, notOlderThan };
}

export async function collectEvents({ queryZone, limits, start, end, add }) {
  if (![start, end].every((value) => Number.isSafeInteger(value) && value % 1000 === 0) || start >= end) {
    throw new Error('Expected an event interval with whole-second boundaries');
  }

  async function collectWindow(from, to) {
    const zone = await queryZone(eventQuery, {
      start: new Date(from).toISOString(), end: new Date(to).toISOString(), limit: limits.maxPageSize,
    });
    const rows = zone?.httpRequestsAdaptive;
    if (!Array.isArray(rows) || rows.length > limits.maxPageSize) throw new Error('Incomplete Cloudflare HTTP event response');

    // A full page can hide further requests at the same timestamp. Only consume complete intervals.
    if (rows.length === limits.maxPageSize) {
      const halfSeconds = Math.floor((to - from) / 2000);
      if (halfSeconds === 0) throw new Error('Cloudflare HTTP events reached the page limit within one second');
      const middle = from + halfSeconds * 1000;
      await collectWindow(from, middle);
      await collectWindow(middle, to);
      return;
    }

    if (!rows.every((row) => typeof row?.clientIP === 'string' && typeof row.clientRequestPath === 'string'
      && (row.clientRequestReferer === null || typeof row.clientRequestReferer === 'string'))) {
      throw new Error('Incomplete fields in Cloudflare HTTP event response');
    }
    for (const row of rows) add(row);
  }

  const maxWindow = limits.maxDuration * 1000;
  for (let from = start; from < end; from += maxWindow) {
    await collectWindow(from, Math.min(from + maxWindow, end));
  }
}
