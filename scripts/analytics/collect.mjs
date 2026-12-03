import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createNavigation } from './navigation.mjs';
import { loadKnownPaths } from './public-pages.mjs';
import { collectEvents, validateEventSettings } from './request-events.mjs';

const dayMs = 86_400_000;
const tokyoOffsetMs = 9 * 3_600_000;
const dayInTokyo = (time) => new Date(time + tokyoOffsetMs).toISOString().slice(0, 10);
const midnight = (date) => Date.parse(`${date}T00:00:00+09:00`);

const settingsQuery = `query Settings($zoneTag: string!) {
  viewer { zones(filter: { zoneTag: $zoneTag }) {
    settings {
      httpRequestsAdaptiveGroups { enabled notOlderThan maxDuration }
      httpRequestsAdaptive { enabled availableFields maxPageSize notOlderThan maxDuration }
    }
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

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const positive = (value) => count(value) && value > 0;

function validCounts({ requests, visits, responseBytes }) {
  return [requests, visits, responseBytes].every(count);
}

function onlyKeys(object, keys) {
  return object !== null && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every((key) => keys.includes(key));
}

function publicPath(path) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('//')
    && !/[?#\\\s\u0000-\u001f\u007f]/u.test(path);
}

function validNavigation(nav) {
  return onlyKeys(nav, ['observedUniqueIps', 'pages', 'transitions']) && count(nav.observedUniqueIps)
    && Array.isArray(nav.pages) && nav.pages.every((page) =>
      onlyKeys(page, ['path', 'observedUniqueIps']) && publicPath(page.path)
      && positive(page.observedUniqueIps) && page.observedUniqueIps <= nav.observedUniqueIps)
    && Array.isArray(nav.transitions) && nav.transitions.every((edge) =>
      onlyKeys(edge, ['from', 'to', 'count']) && publicPath(edge.from) && publicPath(edge.to)
      && edge.from !== edge.to && positive(edge.count));
}

function readDays(original, yesterday) {
  let archive;
  try {
    archive = JSON.parse(original);
  } catch {
    throw new Error('Invalid JSON in analytics archive');
  }
  if (!onlyKeys(archive, ['timezone', 'days']) || archive.timezone !== 'Asia/Tokyo' || !Array.isArray(archive.days)) {
    throw new Error('Invalid analytics archive');
  }
  const days = new Map();
  for (const record of archive.days) {
    if (!onlyKeys(record, ['date', 'requests', 'visits', 'responseBytes', 'navigation'])
      || !validDate(record.date) || record.date > yesterday || !validCounts(record) || days.has(record.date)
      || (Object.hasOwn(record, 'navigation') && !validNavigation(record.navigation))) {
      throw new Error('Invalid or duplicate day in analytics archive');
    }
    days.set(record.date, record);
  }
  return days;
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
  date, archivePath = 'public/_analytics', now = new Date(), fetchImpl = fetch, knownPaths,
  token = process.env.CLOUDFLARE_ANALYTICS_TOKEN, zoneId = process.env.CLOUDFLARE_ZONE_ID,
} = {}) {
  if (!token || !zoneId) throw new Error('CLOUDFLARE_ANALYTICS_TOKEN and CLOUDFLARE_ZONE_ID are required');
  const yesterday = dayInTokyo(now.getTime() - dayMs);
  const target = date ?? yesterday;
  if (!validDate(target) || target > yesterday) throw new Error('Expected a completed Tokyo date in YYYY-MM-DD format');

  const original = await readFile(archivePath, 'utf8');
  const days = readDays(original, yesterday);

  async function queryZone(query, variables = {}) {
    let response;
    try {
      response = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { zoneTag: zoneId, ...variables } }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error('Cloudflare Analytics request failed');
    }
    if (!response.ok) throw new Error(`Cloudflare Analytics returned HTTP ${response.status}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Invalid JSON in Cloudflare response');
    }
    const { data, errors } = payload ?? {};
    if (errors != null && !Array.isArray(errors)) throw new Error('Invalid Cloudflare error response');
    if (errors?.length) throw new Error('Cloudflare Analytics GraphQL query failed');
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
  const eventLimits = validateEventSettings(settings.httpRequestsAdaptive);
  const trafficOldest = now.getTime() - limits.notOlderThan * 1000;
  const eventOldest = now.getTime() - eventLimits.notOlderThan * 1000;
  const targetStart = midnight(target);
  const trafficExpired = targetStart < trafficOldest;
  const eventsExpired = targetStart < eventOldest;
  // A historical refresh can use retained totals or events independently. A
  // new day needs totals, and a scheduled run must complete yesterday's data.
  if ((trafficExpired && (!days.has(target) || eventsExpired)) || (!date && (trafficExpired || eventsExpired))) {
    throw new Error(`${target} is outside the Cloudflare retention window for a complete day`);
  }

  // A manual run selects one day. Scheduled runs also repair holes since the archive began.
  const first = date ?? [...days.keys()].sort()[0] ?? target;
  const startDay = Math.max(midnight(first), midnight(dayInTokyo(Math.min(trafficOldest, eventOldest))));
  for (let start = startDay; start <= targetStart; start += dayMs) {
    const day = dayInTokyo(start);
    const existing = days.get(day);
    let record = existing;
    if (start >= trafficOldest && (!existing || day === target)) {
      const zone = await queryZone(trafficQuery, {
        start: new Date(start).toISOString(), end: new Date(start + dayMs).toISOString(),
      });
      record = trafficForDay(day, zone.httpRequestsAdaptiveGroups);
      if (existing?.navigation) record.navigation = existing.navigation;
    }
    if (!record) continue;
    if (start >= eventOldest && (!record.navigation || day === target)) {
      knownPaths ??= await loadKnownPaths();
      const navigation = createNavigation(knownPaths);
      await collectEvents({ queryZone, limits: eventLimits, start, end: start + dayMs, add: navigation.add });
      record.navigation = navigation.result();
    }
    days.set(day, record);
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
