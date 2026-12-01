import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPlanAsync, createOtpTravelProvider, hasCoordinates, normalizeEvent, readEvents, RoutingUnavailableError, toPlanResponse } from '../dist/index.js';
import { loadEnv } from './env.mjs';

// A GTFS calendar range can disprove coverage, not prove that a trip runs on a day.
export function dateOutsideGtfs(isoDate, metadata) {
  if (!metadata || typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const date = isoDate.replaceAll('-', '');
  return Boolean((metadata.service_start && date < metadata.service_start) ||
    (metadata.service_end && date > metadata.service_end));
}
function needsTransit(preferences) {
  return !Array.isArray(preferences?.modes) || preferences.modes.includes('transit');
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

// Accept exact, unambiguous venue names or addresses from the current export.
function resolveStart(location, records) {
  if (!location || typeof location.query !== 'string' || !location.query.trim()) {
    throw new TypeError('Podaj punkt startowy.');
  }
  if (location.lat != null || location.lng != null) {
    if (!hasCoordinates(location)) throw new TypeError('Nieprawidłowe współrzędne punktu startowego.');
    return location;
  }
  const key = value => typeof value === 'string' ? value.trim().toLocaleLowerCase('pl-PL').replace(/\s+/g, ' ') : '';
  const query = key(location.query);
  if (query === 'zaspa') return { ...location, lat: 54.3912, lng: 18.6041 };
  const pair = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(query);
  if (pair) {
    const point = { ...location, lat: Number(pair[1]), lng: Number(pair[2]) };
    return hasCoordinates(point) ? point : null;
  }
  const points = new Map();
  for (const record of records) {
    const point = record?.location;
    if (point && hasCoordinates(point) && (key(point.name) === query || key(point.address) === query)) {
      points.set(`${point.lat},${point.lng}`, { ...location, lat: point.lat, lng: point.lng });
    }
  }
  return points.size === 1 ? points.values().next().value : null;
}

export function createApiServer({ provider, events, loadEvents, allowedOrigin = 'http://localhost:4200', gtfsCoverage = null }) {
  if (typeof provider !== 'function') throw new TypeError('A routing provider is required.');
  if (typeof loadEvents !== 'function' && !Array.isArray(events)) throw new TypeError('An event feed is required.');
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
      const settings = input.planner_options ?? {};
      if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
        throw new TypeError('Invalid planner_options.');
      }
      for (const flag of ['allow_unknown_event_prices', 'allow_unknown_transport_prices', 'require_verified_accessible_routes']) {
        if (settings[flag] !== undefined && typeof settings[flag] !== 'boolean') {
          throw new TypeError(`Invalid ${flag}.`);
        }
      }
      let records;
      try {
        records = loadEvents ? await loadEvents() : events;
      } catch (error) {
        console.error('[planer/api] EVENTS_FILE:', error.message);
        return responseJson(res, 503, { error: 'NO_EVENTS_LOADED', message: 'Nie udało się odczytać eksportu scrapera.' });
      }
      const validatedEvents = records.map(normalizeEvent).filter(Boolean);
      if (!validatedEvents.length) {
        return responseJson(res, 503, { error: 'NO_EVENTS_LOADED', message: 'Eksport nie zawiera wydarzeń z kompletnym terminem.' });
      }
      const origin = resolveStart(input.user_context.start_location, records);
      if (!origin) {
        return responseJson(res, 400, { error: 'UNKNOWN_START_LOCATION', message: 'Nie można jednoznacznie ustalić punktu startowego. Podaj współrzędne.' });
      }
      input.user_context.start_location = origin;
      const context = input.user_context;
      if (needsTransit(context.transport_preferences) && dateOutsideGtfs(context.date, gtfsCoverage)) {
        const prefs = context.transport_preferences ?? {};
        const car = context.car_available ?? prefs.car_available;
        const bicycle = context.has_bike_or_scooter ?? prefs.has_bike_or_scooter;
        const modes = prefs.modes ?? ['walk', 'transit', ...(car ? ['car'] : []), ...(bicycle ? ['bicycle'] : [])];
        const alternatives = Array.isArray(modes) ? modes.filter(mode => mode !== 'transit') : [];
        if (!alternatives.length || !(car && alternatives.includes('car') || bicycle && alternatives.includes('bicycle'))) {
          return responseJson(res, 503, { error: 'GTFS_DATE_UNAVAILABLE', message: 'Brak rozkładu komunikacji dla wybranej daty.' });
        }
        context.transport_preferences = { ...prefs, modes: alternatives };
      }
      const result = await buildPlanAsync({ user_context: input.user_context }, validatedEvents, {
        travelProvider: provider,
        allowUnknownPrices: settings.allow_unknown_event_prices === true,
        allowUnknownTransportPrices: settings.allow_unknown_transport_prices === true,
        requireVerifiedAccessibleRoutes: settings.require_verified_accessible_routes !== false,
      });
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
        error: code === 503 ? 'ROUTING_UNAVAILABLE' : code === 400 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR',
        message: code === 500 ? 'Unexpected server error' : error.message,
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await loadEnv();
  const root = fileURLToPath(new URL('../', import.meta.url));
  const eventsPath = resolve(root, process.env.EVENTS_FILE || '../scraper/data/events.json');
  const loadEvents = async () => readEvents(JSON.parse(await readFile(eventsPath, 'utf8')));
  console.log(`[planer] EVENTS_FILE: ${eventsPath}`);
  let gtfsCoverage = null;
  try {
    const sourceInfo = JSON.parse(await readFile(new URL('../otp/data/sources.json', import.meta.url), 'utf8'));
    gtfsCoverage = sourceInfo.gtfs?.metadata ?? null;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[planer] Could not inspect GTFS metadata:', error.message);
  }
  const rate = process.env.CAR_COST_PLN_PER_KM?.trim();
  const carRate = rate ? Number(rate) : null;
  if (carRate !== null && (!Number.isFinite(carRate) || carRate <= 0)) throw new RangeError('Invalid CAR_COST_PLN_PER_KM');
  const provider = process.env.OTP_ENABLED === 'true' ? createOtpTravelProvider({
    endpoint: process.env.OTP_URL,
    fareResolver: async route => {
      if (route.mode_group !== 'car' || carRate === null || route.distance_meters === null) return null;
      return { amount_pln: Math.ceil(route.distance_meters * carRate / 10) / 100, is_estimate: true };
    },
  }) : async () => {
    throw new RoutingUnavailableError('Routing OTP jest wyłączony.');
  };
  const server = createApiServer({ provider, loadEvents, gtfsCoverage, allowedOrigin: process.env.ALLOWED_ORIGIN });
  const port = Number(process.env.API_PORT ?? 3000), host = process.env.API_HOST ?? '127.0.0.1';
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid API_PORT');
  server.requestTimeout = 30_000;
  server.listen(port, host, () => console.log(`REST JSON: POST http://${host}:${port}/api/plan`));
}
