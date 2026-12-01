import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { createOtpTravelProvider } from '../dist/index.js';
import { loadEnv } from './env.mjs';

export function warsawToday(instant = new Date()) {
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric',
  }).formatToParts(instant).map(x => [x.type, x.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function dateFromArgs(args = []) {
  const at = args.indexOf('--date');
  const inValue = args.find(arg => arg.startsWith('--date='));
  if ((at !== -1 && inValue) || (at !== -1 && !args[at + 1])) {
    throw new TypeError('Use --date YYYY-MM-DD or --date=YYYY-MM-DD once.');
  }
  const date = at !== -1 ? args[at + 1] : inValue?.slice(7) ?? warsawToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new TypeError(`Invalid check date: ${date}. Expected YYYY-MM-DD.`);
  }
  return date;
}

export function assertFeedCoverage(date, metadata) {
  if (!metadata) return;
  const gtfsDate = date.replaceAll('-', '');
  if (metadata.service_start && gtfsDate < metadata.service_start || metadata.service_end && gtfsDate > metadata.service_end) {
    throw new RangeError(`GTFS feed service range ${metadata.service_start ?? '?'} - ${metadata.service_end ?? '?'} does not cover ${date}. Run npm run data:refresh then .\\start.cmd setup.`);
  }
}

export function assertLiveRoutes(result) {
  if (!result || !Array.isArray(result.modes) || !Array.isArray(result.options)) throw new TypeError('Invalid OTP routing result.');
  const failing = result.modes.filter(mode => mode.status === 'error');
  if (failing.length) throw new Error(`OTP query error for ${failing.map(x => x.mode).join(', ')}: ${(result.warnings ?? []).join('; ')}`);
  // The Gdansk sample journey must have a walk and a public transit option.
  // Unlike the previous checker, returning zero itineraries is a FAILURE.
  for (const required of ['walk', 'transit']) {
    const status = result.modes.find(x => x.mode === required);
    if (!status || status.status !== 'ok' || !result.options.some(x => x.mode_group === required)) {
      throw new Error(`No ${required} route for the tested day and points. This is not a verified working planner. Check GTFS coverage, graph build logs, and itinerary time window. OTP details: ${JSON.stringify(status?.codes ?? [])}`);
    }
  }
  if (!result.options.some(o => o.mode_group === 'transit' && Array.isArray(o.steps) && o.steps.some(s => s.mode === 'tram'))) {
    throw new Error('No confirmed TRAM leg in the smoke-test itinerary. The API may have returned only a bus route; inspect the loaded GTFS and test points.');
  }
  return true;
}

export async function runRoutingCheck({
  endpoint = process.env.OTP_URL ?? 'http://localhost:8080/otp/gtfs/v1',
  date = warsawToday(),
  fetchImpl = globalThis.fetch,
  provider,
  input,
  metadata,
  log = console.log,
} = {}) {
  assertFeedCoverage(date, metadata);
  const response = await fetchImpl(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ agencies { gtfsId name } routes { gtfsId mode } }' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`OTP health: HTTP ${response.status}`);
  const info = await response.json();
  if (info.errors?.length || !Array.isArray(info.data?.agencies) || !Array.isArray(info.data?.routes) ||
    info.data.agencies.length === 0 || info.data.routes.length === 0) {
    throw new Error(`OTP graph has no imported agencies/routes or schema error: ${JSON.stringify(info).slice(0, 1000)}`);
  }
  log(`OTP imported ${info.data.agencies.length} agency/agencies; ${info.data.routes.length} routes (tram: ${info.data.routes.filter(x => x.mode === 'TRAM').length}).`);
  const defaults = input ?? JSON.parse(await readFile(new URL('../examples/transport-request.json', import.meta.url), 'utf8'));
  const [year, month, day] = date.split('-');
  const query = { ...defaults, earliest_departure: `${day}.${month}.${year} 10:00`, arrive_by: `${day}.${month}.${year} 13:00` };
  const result = await (provider ?? createOtpTravelProvider({ endpoint }))(query);
  log(JSON.stringify({ date, modes: result.modes, options: result.options.map(o => ({
    mode: o.mode_group, minutes: o.duration_minutes, lines: o.steps.filter(s => s.line).map(s => s.line),
  })), warnings: result.warnings }, null, 2));
  assertLiveRoutes(result);
  log(`OK: OTP returned WALK and TRANSIT connections for ${date} between the test locations.`);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await loadEnv();
    const date = dateFromArgs(process.argv.slice(2));
    let metadata = null;
    try {
      const sources = JSON.parse(await readFile(new URL('../otp/data/sources.json', import.meta.url), 'utf8'));
      metadata = sources.gtfs?.metadata ?? null;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Cannot read GTFS metadata:', error.message);
    }
    if (metadata === null) console.warn('No GTFS service range metadata: test will check real route availability only.');
    await runRoutingCheck({ date, metadata });
  } catch (error) {
    console.error(inspect(error, { depth: 6, colors: false }));
    console.error('Routing validation FAILED. GraphQL readiness alone is not enough.');
    process.exitCode = 1;
  }
}
