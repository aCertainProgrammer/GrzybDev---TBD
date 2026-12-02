import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAddressResolver, configuredGeocoder, contextPreferences, requestedModes, buildPlanAsync, createOtpTravelProvider, normalizeEvent, readEvents, RoutingUnavailableError, toPlanResponse } from '../dist/index.js';
import { loadEnv } from './env.mjs';

// A GTFS calendar range can disprove coverage, not prove that a trip runs on a day.
export function dateOutsideGtfs(isoDate, metadata) {
  if (!metadata || typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const date = isoDate.replaceAll('-', '');
  return Boolean((metadata.service_start && date < metadata.service_start) ||
    (metadata.service_end && date > metadata.service_end));
}
function responseJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}
async function readJsonBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw new RangeError('Request is too large (max 2 MB).');
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected JSON object with user_context.');
  }
  return value;
}

/** One public HTTP endpoint: POST /api/plan. No HTML, demo UI, or separate transport API.
 * Passing an empty feed is an operational error, not a successful empty itinerary.
 * A nonempty feed with no matching events can still legitimately return an empty plan. */
export function createApiServer({ provider, events, allowedOrigin = 'http://localhost:4200', gtfsCoverage = null, geocoder }) {
  if (typeof provider !== 'function') throw new TypeError('A routing provider is required.');
  if (!Array.isArray(events)) throw new TypeError('Events must be an array.');
  const validatedEvents = events.map(normalizeEvent).filter(Boolean);
  const addressResolver = createAddressResolver(validatedEvents, geocoder);
  if (validatedEvents.length !== events.length) {
    console.warn(`[planer/api] Skipped ${events.length - validatedEvents.length} invalid event records.`);
  }
  return createServer(async (req, res) => {
    let path;
    try {
      path = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return responseJson(res, 400, { error: 'INVALID_REQUEST', message: 'Invalid URL.' });
    }
    if (path !== '/api/plan') {
      return responseJson(res, 404, { error: 'NOT_FOUND', message: 'Only POST /api/plan is available.' });
    }
    if (req.headers.origin === allowedOrigin) {
      res.setHeader('access-control-allow-origin', allowedOrigin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'cache-control': 'no-store' });
      return res.end();
    }
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST, OPTIONS');
      return responseJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Use POST /api/plan.' });
    }
    try {
      const input = await readJsonBody(req);
      // Events must originate from the configured scraper feed, not client JSON.
      // Unexpected fields are rejected instead of silently ignored.
      const unexpected = Object.keys(input).filter(key => !['user_context', 'planner_options'].includes(key));
      if (unexpected.length) throw new TypeError(`Unexpected request field(s): ${unexpected.join(', ')}.`);
      if (!input.user_context || typeof input.user_context !== 'object' || Array.isArray(input.user_context)) {
        throw new TypeError('Missing or invalid user_context.');
      }
      // Both request and response retain the user's existing JSON contract.
      // Retain the former optional flags for backwards compatibility, but never
      // expose transport internals or demo controls to the browser.
      const settings = input.planner_options ?? {};
      if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
        throw new TypeError('Invalid planner_options.');
      }
      for (const flag of ['allow_unknown_transport_prices', 'require_verified_accessible_routes']) {
        if (settings[flag] !== undefined && typeof settings[flag] !== 'boolean') {
          throw new TypeError(`Invalid ${flag}.`);
        }
      }
      if (validatedEvents.length === 0) {
        console.error('[planer/api] No valid events configured. Check EVENTS_FILE in .env.');
        return responseJson(res, 503, {
          error: 'NO_EVENTS_LOADED',
          message: 'Brak wydarzeń w EVENTS_FILE. Wskaż plik JSON ze scrapera albo uruchom .\\start.cmd demo do testów.',
        });
      }
      let ctx = input.user_context;
      const prefs = contextPreferences(ctx);
      const modes = requestedModes(prefs);
      const unavailableTransit = modes.includes('transit') && dateOutsideGtfs(ctx.date, gtfsCoverage);
      if (unavailableTransit) {
        const available = modes.filter(mode => mode !== 'transit');
        if (!available.length) return responseJson(res, 503, {
          error:'GTFS_DATE_UNAVAILABLE', message:`No GTFS service data for ${ctx.date}.`,
        });
        ctx = {...ctx, transport_preferences:{...prefs, modes:available}};
      }
      const result = await buildPlanAsync({ user_context:ctx }, validatedEvents, {
        addressResolver,
        travelProvider: provider,
        allowUnknownTransportPrices: settings.allow_unknown_transport_prices,
        requireVerifiedAccessibleRoutes: settings.require_verified_accessible_routes !== false,
      });
      if (unavailableTransit && result.routing?.queries && !result.summary.activities_count) {
        return responseJson(res, 503, {error:'GTFS_DATE_UNAVAILABLE',
          message:`No feasible alternative to unavailable transit service on ${ctx.date}.`});
      }
      for (const warning of result.routing?.warnings ?? []) {
        if (warning.startsWith('Candidate shortlist:')) console.warn('[planer/api]', warning);
      }
      if (result.summary.activities_count === 0) {
        console.warn(`[planer/api] No matching feasible plan for ${input.user_context.date};` +
          ` loaded=${validatedEvents.length}, tags=${JSON.stringify(input.user_context.tags)}, budget=${input.user_context.budget_pln}.`);
      }
      return responseJson(res, 200, toPlanResponse(result));
    } catch (error) {
      const code = error instanceof RoutingUnavailableError ? 503 :
        error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError ? 400 : 500;
      if (code === 500 || code === 503) console.error('[planer/api]', error);
      return responseJson(res, code, {
        error: error instanceof RoutingUnavailableError ? error.code : code === 400 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR',
        message: code === 500 ? 'Unexpected server error' : error.message,
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await loadEnv();
  const eventsPath = process.env.EVENTS_FILE ? resolve(process.env.EVENTS_FILE) : new URL('../data/events.json', import.meta.url);
  const events = readEvents(JSON.parse(await readFile(eventsPath, 'utf8')));
  console.log(`[planer] Loaded ${events.length} event records from ${String(eventsPath)}.`);
  if (!events.length) console.warn('[planer] EMPTY EVENT FEED: POST /api/plan will return 503 NO_EVENTS_LOADED.');
  const usingDemo = events.some(e => String(e?.source?.name ?? '').includes('FIKCYJNE')) ||
    String(eventsPath).replaceAll('\\', '/').endsWith('examples/events.json');
  if (usingDemo) {
    console.warn('[planer] TEST DATA ONLY: EVENTS_FILE contains DEMO events, NOT real activities. Never use for public recommendations.');
  }
  if (events.some(e => e?.source?.url === 'https://gak.gda.pl/wydarzenia/przyklad-1')) {
    console.warn('[planer] Unverified example source URL /przyklad-1 detected.');
  }
  let gtfsCoverage = null;
  try {
    const sourceInfo = JSON.parse(await readFile(new URL('../otp/data/sources.json', import.meta.url), 'utf8'));
    gtfsCoverage = sourceInfo.gtfs?.metadata ?? null;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[planer] Could not inspect GTFS metadata:', error.message);
  }
  const provider = createOtpTravelProvider({ endpoint: process.env.OTP_URL,
    localTransitAgencyIds:process.env.LOCAL_TRANSIT_AGENCY_IDS?.split(',').map(s=>s.trim()).filter(Boolean) });
  const geocoder = configuredGeocoder(process.env.GEOCODER_URL);
  const server = createApiServer({ provider, events, gtfsCoverage, geocoder, allowedOrigin: process.env.ALLOWED_ORIGIN });
  const port = Number(process.env.API_PORT ?? 3000), host = process.env.API_HOST ?? '127.0.0.1';
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid API_PORT');
  server.requestTimeout = 30_000;
  server.listen(port, host, () => console.log(`REST JSON: POST http://${host}:${port}/api/plan | OTP: ${process.env.OTP_URL ?? 'http://localhost:8080/otp/gtfs/v1'}`));
}
