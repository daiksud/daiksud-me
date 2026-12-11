import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createLogDay, eventDay } from './log-day.mjs';
import { loadKnownPaths } from './public-pages.mjs';
import { readR2Logs } from './r2-logs.mjs';

const dayMs = 86_400_000;
const tokyoOffsetMs = 9 * 3_600_000;
const dayInTokyo = (time) => new Date(time + tokyoOffsetMs).toISOString().slice(0, 10);
const midnight = (date) => Date.parse(`${date}T00:00:00+09:00`);

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(midnight(date)) && dayInTokyo(midnight(date)) === date;
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const positive = (value) => count(value) && value > 0;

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
      || !validDate(record.date) || record.date > yesterday || days.has(record.date)
      || !count(record.requests) || !count(record.responseBytes) || (Object.hasOwn(record, 'visits') && !count(record.visits))
      || (Object.hasOwn(record, 'navigation') && !validNavigation(record.navigation))) {
      throw new Error('Invalid or duplicate day in analytics archive');
    }
    // The legacy GraphQL visit metric cannot be reconstructed from these logs.
    const { visits, ...retained } = record;
    days.set(record.date, retained);
  }
  return days;
}

export async function collect({
  date, archivePath = 'public/_analytics', now = new Date(), readLogs = readR2Logs, knownPaths,
  firstFullDate = process.env.ANALYTICS_FIRST_FULL_DATE, warn = console.warn,
} = {}) {
  if (!validDate(firstFullDate)) throw new Error('Set ANALYTICS_FIRST_FULL_DATE to the first full Tokyo log date (YYYY-MM-DD)');
  const yesterday = dayInTokyo(now.getTime() - dayMs);
  // At 03:17 JST the oldest preceding day in a 14-day retention period is already partial.
  const oldest = dayInTokyo(now.getTime() - 13 * dayMs);
  const first = firstFullDate > oldest ? firstFullDate : oldest;
  if (date !== undefined && (!validDate(date) || date < first || date > yesterday)) {
    throw new Error('Expected a complete Tokyo log date within the last 13 days (YYYY-MM-DD)');
  }

  const original = await readFile(archivePath, 'utf8');
  const days = readDays(original, yesterday);

  if (first <= yesterday) {
    const paths = knownPaths ?? await loadKnownPaths();
    const observations = new Map();
    const last = midnight(date ?? yesterday);
    for (let start = midnight(date ?? first); start <= last; start += dayMs) {
      observations.set(dayInTokyo(start), createLogDay(paths));
    }
    await readLogs({
      onRow(stream, row) {
        observations.get(eventDay(row))?.add(stream, row);
      },
    });
    for (const [day, observation] of observations) {
      const result = observation.result();
      if (result) days.set(day, { date: day, ...result });
      else warn(`Skipping incomplete log data for ${day}`);
    }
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
