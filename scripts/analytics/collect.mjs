import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';

const dayMs = 86_400_000;
const tokyoOffsetMs = 9 * 3_600_000;
const dayInTokyo = (time) => new Date(time + tokyoOffsetMs).toISOString().slice(0, 10);
const midnight = (date) => Date.parse(`${date}T00:00:00+09:00`);

const settingsQuery = `query Settings($zoneTag: string!) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    settings { httpRequestsAdaptiveGroups { enabled notOlderThan maxDuration } }
  } }
}`;

const trafficQuery = `query DailyTraffic($zoneTag: string!, $start: Time!, $end: Time!) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    httpRequestsAdaptiveGroups(limit: 1, filter: {
      datetime_geq: $start
      datetime_lt: $end
      clientRequestHTTPHost: "daiksud.me"
      requestSource: "eyeball"
    }) { count sum { visits edgeResponseBytes } }
  } }
}`;

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(midnight(date)) && dayInTokyo(midnight(date)) === date;
}

function validCounts({ requests, visits, responseBytes }) {
  return [requests, visits, responseBytes].every((value) => Number.isSafeInteger(value) && value >= 0);
}

function trafficForDay(date, groups) {
  if (!Array.isArray(groups) || groups.length > 1) throw new Error(`Invalid traffic data for ${date}`);
  if (!groups.length) return { date, requests: 0, visits: 0, responseBytes: 0 };
  const group = groups[0];
  const record = { date, requests: group?.count, visits: group?.sum?.visits, responseBytes: group?.sum?.edgeResponseBytes };
  if (!validCounts(record)) throw new Error(`Invalid traffic counts for ${date}`);
  return record;
}

export async function collect({
  date, archivePath = 'public/_analytics', now = new Date(), fetchImpl = fetch,
  token = process.env.CLOUDFLARE_ANALYTICS_TOKEN, zoneId = process.env.CLOUDFLARE_ZONE_ID,
} = {}) {
  if (!token || !zoneId) throw new Error('CLOUDFLARE_ANALYTICS_TOKEN and CLOUDFLARE_ZONE_ID are required');
  const yesterday = dayInTokyo(now.getTime() - dayMs);
  const target = date ?? yesterday;
  if (!validDate(target) || target > yesterday) throw new Error('Expected a completed Tokyo date in YYYY-MM-DD format');

  const original = await readFile(archivePath, 'utf8');
  const archive = JSON.parse(original);
  if (archive?.timezone !== 'Asia/Tokyo' || !Array.isArray(archive.days)) throw new Error('Invalid analytics archive');
  const days = new Map();
  for (const record of archive.days) {
    if (!validDate(record?.date) || record.date > yesterday || !validCounts(record) || days.has(record.date)) {
      throw new Error('Invalid or duplicate day in analytics archive');
    }
    days.set(record.date, record);
  }

  async function queryZone(query, variables = {}) {
    const response = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { zoneTag: zoneId, ...variables } }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Cloudflare Analytics returned HTTP ${response.status}`);
    const { data, errors } = await response.json();
    if (errors != null && !Array.isArray(errors)) throw new Error('Invalid Cloudflare error response');
    if (errors?.length) throw new Error(`Cloudflare Analytics: ${errors.map((error) => error.message).join(', ')}`);
    const zones = data?.viewer?.zones;
    if (!Array.isArray(zones) || zones.length !== 1 || !zones[0]) throw new Error('Cloudflare did not return the requested zone');
    return zones[0];
  }

  const { settings } = await queryZone(settingsQuery);
  const limits = settings?.httpRequestsAdaptiveGroups;
  if (limits?.enabled !== true || !Number.isSafeInteger(limits.notOlderThan) || limits.notOlderThan <= 0
    || !Number.isSafeInteger(limits.maxDuration) || limits.maxDuration < dayMs / 1000) {
    throw new Error('Cloudflare did not grant a full day of HTTP traffic analytics');
  }
  const oldest = now.getTime() - limits.notOlderThan * 1000;
  if (midnight(target) < oldest) throw new Error(`${target} is outside the Cloudflare retention window`);

  // A manual run selects one day. Scheduled runs also repair holes since the archive began.
  const first = date ?? [...days.keys()].sort()[0] ?? target;
  const startDay = Math.max(midnight(first), midnight(dayInTokyo(oldest)));
  for (let start = startDay; start <= midnight(target); start += dayMs) {
    const day = dayInTokyo(start);
    if (start < oldest || (day !== target && days.has(day))) continue;
    const zone = await queryZone(trafficQuery, {
      start: new Date(start).toISOString(), end: new Date(start + dayMs).toISOString(),
    });
    days.set(day, trafficForDay(day, zone.httpRequestsAdaptiveGroups));
  }

  const sorted = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const contents = JSON.stringify({ timezone: 'Asia/Tokyo', days: sorted }, null, 2) + '\n';
  if (contents !== original) {
    const temp = `${archivePath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, contents);
      await rename(temp, archivePath);
    } finally {
      await rm(temp, { force: true });
    }
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length > 3) throw new Error('Usage: node scripts/analytics/collect.mjs [YYYY-MM-DD]');
    await collect({ date: process.argv[2] });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
