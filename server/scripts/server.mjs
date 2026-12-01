import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlanAsync, createOtpTravelProvider, getTransportOptions, readEvents, RoutingUnavailableError, toPlanResponse } from '../dist/index.js';
import { loadEnv } from './env.mjs';

// The feed's service calendar bounds are not proof of daily service, but a
// date OUTSIDE them definitely cannot be served by its GTFS timetable.
export function dateOutsideGtfs(isoDate, metadata) {
  if (!metadata || typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const date = isoDate.replaceAll('-', '');
  return Boolean(metadata.service_start && date < metadata.service_start || metadata.service_end && date > metadata.service_end);
}
function travelDate(civil) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) /.exec(civil ?? '');
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}
function needsTransit(preferences) {
  return !Array.isArray(preferences?.modes) || preferences.modes.includes('transit');
}
export function createApiServer({ provider, events, allowedOrigin = 'http://localhost:4200', gtfsCoverage = null }) {
  const json = (res, status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(payload));
  };
  const body = async req => {
    let size = 0; const chunks = [];
    for await (const chunk of req) {
      size += chunk.length; if (size > 2_000_000) throw new RangeError('Request is too large'); chunks.push(chunk);
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('Expected JSON object');
    return parsed;
  };
  return createServer(async (req, res) => {
    if (req.headers.origin === allowedOrigin) {
      res.setHeader('access-control-allow-origin', allowedOrigin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && path === '/health') return json(res, 200, { status: 'ok', note: 'Backend only; run npm run routing:check to verify OTP.' });
      if (req.method === 'GET' && ['/','/demo.js','/demo.css','/example-request.json','/example-transport.json'].includes(path)) {
        const files = { '/': ['../public/index.html','text/html'], '/demo.js': ['../public/demo.js','text/javascript'],
          '/demo.css': ['../public/demo.css','text/css'], '/example-request.json': ['../examples/request.transport.json','application/json'],
          '/example-transport.json': ['../examples/transport-request.json','application/json'] };
        const [file, type] = files[path];
        const content = await readFile(new URL(file, import.meta.url));
        res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" });
        return res.end(content);
      }
      if (req.method === 'POST' && path === '/api/transport/options') {
        const input = await body(req);
        if (needsTransit(input.transport_preferences) && dateOutsideGtfs(travelDate(input.earliest_departure), gtfsCoverage)) {
          return json(res, 503, { error: 'GTFS_DATE_UNAVAILABLE', message: `No GTFS service data for ${travelDate(input.earliest_departure)}. Refresh GTFS and rebuild OTP.` });
        }
        const result = await getTransportOptions(input, provider);
        return json(res, result.status === 'unavailable' ? 503 : 200, result);
      }
      if (req.method === 'POST' && path === '/api/plan') {
        const input = await body(req), settings = input.planner_options ?? {};
        if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) throw new TypeError('Invalid planner_options');
        for (const flag of ['allow_unknown_transport_prices', 'require_verified_accessible_routes']) {
          if (settings[flag] !== undefined && typeof settings[flag] !== 'boolean') throw new TypeError(`Invalid ${flag}`);
        }
        if (needsTransit(input.user_context?.transport_preferences) && dateOutsideGtfs(input.user_context?.date, gtfsCoverage)) {
          return json(res, 503, { error: 'GTFS_DATE_UNAVAILABLE', message: `No GTFS service data for ${input.user_context.date}. Refresh GTFS and rebuild OTP.` });
        }
        const source = input.events === undefined ? events : readEvents(input.events);
        if (source.length > 200) throw new RangeError('At most 200 events per request in this demo server');
        const result = await buildPlanAsync({ user_context: input.user_context }, source, {
          travelProvider: provider, allowUnknownTransportPrices: settings.allow_unknown_transport_prices === true,
          requireVerifiedAccessibleRoutes: settings.require_verified_accessible_routes !== false,
        });
        for (const warning of result.routing?.warnings ?? []) {
          if (warning.startsWith('Candidate shortlist:')) console.warn('[planer/api]', warning);
        }
        return json(res, 200, toPlanResponse(result));
      }
      return json(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      const code = error instanceof RoutingUnavailableError ? 503 : error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError ? 400 : 500;
      if (code === 500 || code === 503) console.error('[planer/api]', error);
      return json(res, code, { error: code === 503 ? 'ROUTING_UNAVAILABLE' : code === 400 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR', message: code === 500 ? 'Unexpected server error' : error.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await loadEnv();
  const eventsPath = process.env.EVENTS_FILE ? resolve(process.env.EVENTS_FILE) : new URL('../data/events.json', import.meta.url);
  const events = readEvents(JSON.parse(await readFile(eventsPath, 'utf8')));
  console.log(`[planer] Loaded ${events.length} event records from ${String(eventsPath)}.`);
  if (events.length === 0) console.warn('[planer] No events in EVENTS_FILE. Add verified scraper events to obtain plans.');
  if (events.some(e => e?.source?.url === 'https://gak.gda.pl/wydarzenia/przyklad-1')) {
    console.warn('[planer] WARNING: the original example URL /przyklad-1 is present in the event file. Verify/rewrite it before showing plans as real.');
  }
  if (String(eventsPath).includes('examples/events.json') || String(eventsPath).includes('examples\\events.json')) {
    console.warn('[planer] WARNING: using example event. Its source URL was not independently verified. Not suitable as live event data.');
  }
  let gtfsCoverage = null;
  try {
    const sourceInfo = JSON.parse(await readFile(new URL('../otp/data/sources.json', import.meta.url), 'utf8'));
    gtfsCoverage = sourceInfo.gtfs?.metadata ?? null;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[planer] Could not inspect GTFS metadata:', error.message);
  }
  const provider = createOtpTravelProvider({ endpoint: process.env.OTP_URL });
  const server = createApiServer({ provider, events, gtfsCoverage, allowedOrigin: process.env.ALLOWED_ORIGIN });
  const port = Number(process.env.API_PORT ?? 3000), host = process.env.API_HOST ?? '127.0.0.1';
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid API_PORT');
  server.requestTimeout = 30_000;
  server.listen(port, host, () => console.log(`Planer: http://${host}:${port} | OTP: ${process.env.OTP_URL ?? 'http://localhost:8080/otp/gtfs/v1'}`));
}
