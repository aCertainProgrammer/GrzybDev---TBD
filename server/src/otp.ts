import type { TravelPoint, TravelQuery } from './types.js';
import type { AsyncTravelProvider, OtpProviderOptions, RoutePlace, RouteStep, RoutingResult, TransportMode, TransportOption } from './transport-types.js';
import { requestedModes, validCoordinates, pointKey } from './transport-policy.js';
import { assertNoClockChange, instantIso, instantToCivil, parseInstant, warsawInstant } from './zone.js';
import { parseEventTime } from './time.js';
import { moneyCents } from './events.js';

/** Verified against the upstream OTP 2.8.1 GTFS GraphQL schema.
 * No deprecated REST /plan endpoint or legacy GraphQL plan() operation. */
export const OTP_QUERY = `
query ConnectionOptions(
  $origin: PlanLabeledLocationInput!, $destination: PlanLabeledLocationInput!,
  $dateTime: PlanDateTimeInput!, $modes: PlanModesInput!,
  $preferences: PlanPreferencesInput!, $first: Int!, $searchWindow: Duration!
) {
  planConnection(origin: $origin, destination: $destination, dateTime: $dateTime,
    modes: $modes, preferences: $preferences, first: $first, searchWindow: $searchWindow) {
    routingErrors { code }
    edges { node {
      start end duration numberOfTransfers walkDistance walkTime
      legs {
        mode transitLeg distance headsign interlineWithPreviousLeg
        start { scheduledTime estimated { time } }
        end { scheduledTime estimated { time } }
        route { gtfsId shortName longName }
        trip { gtfsId wheelchairAccessible }
        agency { gtfsId name url }
        from { name lat lon stop { gtfsId name wheelchairBoarding } }
        to { name lat lon stop { gtfsId name wheelchairBoarding } }
        legGeometry { points }
      }
    } }
  }
}`;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const text = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v : null;
const number = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const nonNegative = (v: unknown): number | null => { const n = number(v); return n !== null && n >= 0 ? n : null; };
const wheelchair = (v: unknown): boolean | null => v === 'POSSIBLE' ? true : v === 'NOT_POSSIBLE' ? false : null;

function idFor(value: unknown): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(value)) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193); }
  return `route_${(h >>> 0).toString(16).padStart(8, '0')}`;
}
function place(value: unknown): RoutePlace {
  const p = obj(value), stop = obj(p.stop);
  return { name: text(stop.name) ?? text(p.name), lat: number(p.lat), lng: number(p.lon),
    stop_id: text(stop.gtfsId), wheelchair_boarding: wheelchair(stop.wheelchairBoarding) };
}
function effectiveTime(value: unknown): number | null {
  const time = obj(value);
  return parseInstant(obj(time.estimated).time) ?? parseInstant(time.scheduledTime);
}

/** Decode OTP's polyline (precision 5) into GeoJSON coordinates [longitude, latitude]. */
export function decodePolyline(encoded: string): [number, number][] {
  let index = 0, lat = 0, lng = 0;
  const coordinates: [number, number][] = [];
  const delta = (): number => {
    let value = 0, factor = 1, chunks = 0, byte: number;
    do {
      if (index >= encoded.length || chunks++ > 6) throw new RangeError('Malformed encoded polyline');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new RangeError('Malformed encoded polyline');
      value += (byte & 31) * factor;
      factor *= 32;
    } while (byte >= 32);
    return value % 2 ? -(Math.floor(value / 2) + 1) : value / 2;
  };
  while (index < encoded.length) {
    lat += delta(); lng += delta();
    if (Math.abs(lat) > 9_000_000 || Math.abs(lng) > 18_000_000) throw new RangeError('Invalid polyline coordinates');
    coordinates.push([lng / 100_000, lat / 100_000]);
  }
  return coordinates;
}
function geometry(value: unknown): RouteStep['geometry'] {
  const encoded = text(obj(value).points);
  if (!encoded) return null;
  try { const points = decodePolyline(encoded); return points.length > 1 ? { type: 'LineString', coordinates: points } : null; }
  catch { return null; }
}
function waiting(from: RoutePlace, start: number, end: number): RouteStep {
  return { mode: 'wait', start_time: instantIso(start), end_time: instantIso(end),
    duration_seconds: (end - start) / 1000, distance_meters: 0, from, to: from,
    line: null, direction: null, route_id: null, trip_id: null, agency_id: null, agency_name: null, agency_url: null,
    stay_on_vehicle: false, vehicle_wheelchair_accessible: null, realtime: false, geometry: null };
}
function normalizeItinerary(value: unknown, mode: TransportMode, q: TravelQuery): TransportOption | null {
  const itinerary = obj(value);
  if (!Array.isArray(itinerary.legs) || !itinerary.legs.length) throw new TypeError('OTP itinerary has no legs');
  const steps: RouteStep[] = [];
  let previousEnd: number | null = null;
  for (const raw of itinerary.legs) {
    const leg = obj(raw), route = obj(leg.route), trip = obj(leg.trip), agency = obj(leg.agency);
    const start = effectiveTime(leg.start), end = effectiveTime(leg.end), rawMode = text(leg.mode);
    if (start === null || end === null || end < start || !rawMode || previousEnd !== null && start < previousEnd) throw new TypeError('Malformed OTP leg times');
    const from = place(leg.from), to = place(leg.to);
    if (previousEnd !== null && start > previousEnd) steps.push(waiting(from, previousEnd, start));
    steps.push({ mode: rawMode.toLowerCase(), start_time: instantIso(start), end_time: instantIso(end), duration_seconds: (end - start) / 1000,
      distance_meters: nonNegative(leg.distance), from, to, line: text(route.shortName) ?? text(route.longName),
      direction: text(leg.headsign), route_id: text(route.gtfsId), trip_id: text(trip.gtfsId),
      agency_id: text(agency.gtfsId), agency_name: text(agency.name), agency_url: text(agency.url),
      stay_on_vehicle: leg.interlineWithPreviousLeg === true, vehicle_wheelchair_accessible: wheelchair(trip.wheelchairAccessible),
      realtime: obj(leg.start).estimated != null || obj(leg.end).estimated != null, geometry: geometry(leg.legGeometry) });
    previousEnd = end;
  }
  if ((mode === 'car' || mode === 'bicycle') &&
      (!steps.some(s => s.mode === mode) || steps.some(s => ![mode, 'walk', 'wait'].includes(s.mode)))) return null;
  const first = steps[0]!, last = steps[steps.length - 1]!;
  const departure = parseInstant(first.start_time)!, arrival = parseInstant(last.end_time)!;
  const earliest = warsawInstant(q.earliest_departure), latest = warsawInstant(q.arrive_by);
  if (departure < earliest || arrival > latest) return null;
  const rides = steps.filter(s => s.mode !== 'walk' && s.mode !== 'wait' && s.mode !== 'car' && s.mode !== 'bicycle');
  if (mode === 'transit' && rides.length === 0 || mode === 'walk' && steps.some(s => s.mode !== 'walk' && s.mode !== 'wait')) return null;
  const transfers = number(itinerary.numberOfTransfers);
  if (transfers === null || !Number.isSafeInteger(transfers) || transfers < 0) throw new TypeError('Missing OTP transfer count');
  const accessRequested = q.accessibility_needs.avoid_stairs || q.accessibility_needs.stroller_friendly;
  const hasBarrier = rides.some(s => s.vehicle_wheelchair_accessible === false || s.from.wheelchair_boarding === false || s.to.wheelchair_boarding === false);
  // Wheelchair routing is a preference, not proof of an accessible door-to-door route.
  const stepFree = hasBarrier ? false : null;
  const startCivil = instantToCivil(departure, 'floor'), endCivil = instantToCivil(arrival, 'ceil');
  const allDistancesKnown = steps.every(s => s.distance_meters !== null);
  const warnings: string[] = [];
  if (mode === 'car') warnings.push('Czas jazdy jest szacunkiem bez korkow. Przejazd wlasnym autem ma koszt 0 zl w budzecie planu.');
  if (mode === 'walk') warnings.push('Czas przejscia jest szacunkiem po sieci drog i sciezek OSM.');
  if (rides.length && !rides.every(s => s.realtime)) warnings.push('Co najmniej jeden odcinek korzysta z rozkladu, bez potwierdzenia opoznien na zywo.');
  if (accessRequested) warnings.push('Dostepnosc calej trasy pozostaje niezweryfikowana; preferencja wheelchair nie stanowi gwarancji.');
  const output: TransportOption = {
    type: 'transit', id: idFor([mode, q.from, q.to, steps.map(s => [s.mode, s.start_time, s.end_time, s.route_id, s.trip_id])]),
    start_date_time: startCivil, end_date_time: endCivil, mode: mode === 'transit' && rides.length === 1 ? rides[0]!.mode : mode,
    mode_group: mode, line: rides.length === 1 ? rides[0]!.line : null,
    from_stop: rides[0]?.from.name ?? first.from.name, to_stop: rides[rides.length - 1]?.to.name ?? last.to.name,
    transfers, duration_minutes: parseEventTime(endCivil)! - parseEventTime(startCivil)!,
    departure_time: first.start_time, arrival_time: last.end_time, duration_seconds: (arrival - departure) / 1000,
    distance_meters: allDistancesKnown ? Math.round(steps.reduce((n, s) => n + s.distance_meters!, 0)) : null,
    walking_minutes: steps.filter(s => s.mode === 'walk').reduce((n, s) => n + s.duration_seconds / 60, 0),
    is_estimate: mode !== 'transit', cost_pln: mode === 'transit' ? null : 0,
    cost_basis: mode === 'walk' ? 'walking' : mode === 'bicycle' ? 'personal_bicycle' : mode === 'car' ? 'personal_car' : 'unknown', cost_is_estimate: false,
    step_free_access: stepFree, stroller_friendly: hasBarrier ? false : null,
    steps, provider: 'opentripplanner', realtime: rides.some(s => s.realtime), accessibility_requested: accessRequested,
    warnings, attribution: ['OpenStreetMap contributors (ODbL 1.0)', ...(rides.length ? ['ZTM Gdansk / Otwarty Gdansk (CC BY)'] : [])],
  };
  return output;
}

export function validateTravelQuery(q: TravelQuery): void {
  if (!q || !q.from || !q.to || !q.accessibility_needs) throw new TypeError('Missing route origin, destination or accessibility_needs');
  for (const key of ['avoid_stairs', 'avoid_transfers', 'stroller_friendly', 'induction_loop'] as const) {
    if (typeof q.accessibility_needs[key] !== 'boolean') throw new TypeError(`Invalid accessibility_needs.${key}`);
  }
  requestedModes(q.transport_preferences);
  assertNoClockChange(q.earliest_departure, q.arrive_by);
  if (warsawInstant(q.arrive_by) < warsawInstant(q.earliest_departure)) throw new RangeError('Invalid travel time window');
}
function zeroOption(q: TravelQuery): TransportOption {
  const date = instantIso(warsawInstant(q.earliest_departure));
  return { type: 'transit', id: idFor(['same-location', q.from, date]), mode: 'walk', mode_group: 'walk',
    start_date_time: q.earliest_departure, end_date_time: q.earliest_departure, departure_time: date, arrival_time: date,
    line: null, from_stop: q.from.name, to_stop: q.to.name, transfers: 0, duration_minutes: 0, duration_seconds: 0,
    distance_meters: 0, walking_minutes: 0, is_estimate: false, cost_pln: 0, cost_basis: 'walking', cost_is_estimate: false,
    step_free_access: null, stroller_friendly: null, steps: [], provider: 'opentripplanner', realtime: false,
    accessibility_requested: false, warnings: ['Punkty maja identyczne wspolrzedne; przemieszczanie wewnatrz budynku nie jest modelowane.'], attribution: [] };
}

function location(point: TravelPoint): Obj {
  return { label: point.name ?? point.address ?? undefined, location: { coordinate: { latitude: point.lat, longitude: point.lng } } };
}
function positiveInteger(value: number, name: string, maximum = 100_000): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) throw new RangeError(`Invalid ${name}`);
  return value;
}

/** All routing modes use a self-hosted, free OTP API. No API keys or paid fallback. */
export function createOtpTravelProvider(config: OtpProviderOptions = {}): AsyncTravelProvider & { clearCache(): void } {
  const endpoint = config.endpoint ?? 'http://localhost:8080/otp/gtfs/v1';
  if (!/^https?:\/\//.test(endpoint)) throw new TypeError('OTP endpoint must be HTTP(S)');
  const fetchFn = config.fetch ?? globalThis.fetch;
  if (!fetchFn) throw new TypeError('A fetch implementation is required');
  const timeout = positiveInteger(config.timeoutMs ?? 12_000, 'timeoutMs', 300_000);
  const cacheTtl = config.cacheTtlMs ?? 30_000;
  if (!Number.isFinite(cacheTtl) || cacheTtl < 0) throw new RangeError('Invalid cacheTtlMs');
  const maxCache = positiveInteger(config.maxCacheEntries ?? 500, 'maxCacheEntries');
  const first = positiveInteger(config.itinerariesPerMode ?? 5, 'itinerariesPerMode', 20);
  const window = positiveInteger(config.searchWindowMinutes ?? 90, 'searchWindowMinutes', 1440);
  const now = config.now ?? Date.now;
  const cache = new Map<string, { expires: number; value: RoutingResult }>();
  const inflight = new Map<string, Promise<RoutingResult>>();

  async function loadMode(q: TravelQuery, mode: TransportMode): Promise<{ options: TransportOption[]; codes: string[] }> {
    const modes = mode === 'transit'
      ? { transitOnly: true, transit: { access: ['WALK'], egress: ['WALK'], transfer: ['WALK'],
        ...(q.transport_preferences?.transit_modes ? { transit: q.transport_preferences.transit_modes.map(m => ({ mode: m })) } : {}) } }
      : { directOnly: true, direct: [mode.toUpperCase()] };
    const accessible = q.accessibility_needs.avoid_stairs || q.accessibility_needs.stroller_friendly;
    const variables = { origin: location(q.from), destination: location(q.to),
      dateTime: { latestArrival: instantIso(warsawInstant(q.arrive_by)) }, modes,
      preferences: { accessibility: { wheelchair: { enabled: accessible } } }, first,
      searchWindow: `PT${Math.max(1, Math.min(window, (warsawInstant(q.arrive_by) - warsawInstant(q.earliest_departure)) / 60_000))}M` };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetchFn(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', 'accept-language': 'pl' },
        body: JSON.stringify({ query: OTP_QUERY, variables }), signal: controller.signal });
      if (!response.ok) throw new Error(`OTP HTTP ${response.status}`);
      const body = obj(await response.json());
      if (Array.isArray(body.errors) && body.errors.length) throw new Error(`OTP GraphQL: ${body.errors.map(e => text(obj(e).message) ?? 'error').join('; ')}`);
      const connection = obj(obj(body.data).planConnection);
      if (!Array.isArray(connection.edges)) throw new TypeError('Malformed OTP planConnection response');
      const options: TransportOption[] = [];
      for (const edge of connection.edges) {
        const route = normalizeItinerary(obj(edge).node, mode, q);
        if (!route) continue;
        const rides = route.steps.filter(s => s.mode !== 'walk' && s.mode !== 'wait' && s.mode !== 'car' && s.mode !== 'bicycle');
        const prefs = q.transport_preferences;
        const localRide = (s: RouteStep) => (config.localTransitAgencyIds ?? ['ZTM:0']).includes(s.agency_id ?? '') &&
          (s.mode === 'tram' || s.mode === 'bus');
        const covered = (s: RouteStep) => prefs?.has_transit_pass !== false &&
          (prefs?.transit_pass_agency_ids !== undefined
            ? prefs.transit_pass_agency_ids.includes(s.agency_id ?? '')
            : prefs?.has_transit_pass === true && localRide(s));
        if (mode === 'transit' && rides.length && rides.every(covered)) {
          route.cost_pln = 0; route.cost_basis = 'existing_pass';
          route.warnings.push('Koszt przyrostowy 0 zl na podstawie zadeklarowanego waznego biletu dla wskazanych operatorow.');
        } else if (route.cost_pln === null && config.fareResolver) {
          const fare = await config.fareResolver(structuredClone(route), structuredClone(q));
          if (fare !== null) {
            if (moneyCents(fare.amount_pln) === null || typeof fare.is_estimate !== 'boolean') throw new TypeError('Invalid fareResolver result');
            route.cost_pln = fare.amount_pln; route.cost_basis = 'resolver'; route.cost_is_estimate = fare.is_estimate;
            if (fare.is_estimate) route.warnings.push('Cena transportu jest szacunkiem, nie gwarantowana oplata.');
          }
        }
        if (mode === 'transit' && route.cost_pln === null && rides.length && rides.every(s => covered(s) || localRide(s))) {
          const unpaid = rides.filter(s => !covered(s));
          const span = Date.parse(unpaid.at(-1)!.end_time) - Date.parse(unpaid[0]!.start_time);
          const singles = unpaid.filter((s, i) => i === 0 || !s.stay_on_vehicle).length * 480;
          route.cost_pln = Math.min(singles, span <= 75 * 60_000 ? 600 : Infinity, 2200) / 100;
          route.cost_basis = 'single_ticket';
        }
        if (route.cost_pln === null) route.warnings.push('Cena transportu: brak danych. Nie jest to darmowy przejazd.');
        options.push(route);
      }
      const codes = Array.isArray(connection.routingErrors) ? connection.routingErrors.map(e => text(obj(e).code)).filter((x): x is string => x !== null) : [];
      return { options, codes };
    } finally { clearTimeout(timer); }
  }

  async function load(q: TravelQuery): Promise<RoutingResult> {
    const modes = requestedModes(q.transport_preferences);
    if (!validCoordinates(q.from) || !validCoordinates(q.to)) return {
      options: [], modes: modes.map(mode => ({ mode, status: 'no_route', codes: ['MISSING_OR_INVALID_COORDINATES'] })),
      warnings: ['Brak poprawnych wspolrzednych. Adapter nie zgaduje polozenia i nie geokoduje nazw.'] };
    if (pointKey(q.from) === pointKey(q.to)) return { options: [zeroOption(q)], modes: modes.map(mode => ({ mode, status: 'ok', codes: [] })), warnings: [] };
    const results = await Promise.all(modes.map(async mode => {
      try { return { mode, result: await loadMode(q, mode), error: null }; }
      catch (error) { return { mode, result: null, error: error instanceof Error ? error.message : String(error) }; }
    }));
    const options = results.flatMap(r => r.result?.options ?? []);
    const unique = [...new Map(options.map(route => [route.id, route])).values()];
    unique.sort((a, b) => a.duration_seconds - b.duration_seconds || (a.cost_pln ?? Infinity) - (b.cost_pln ?? Infinity) || a.id.localeCompare(b.id));
    return { options: unique,
      modes: results.map(r => ({ mode: r.mode, status: r.error ? 'error' : r.result!.options.length ? 'ok' : 'no_route', codes: r.error ? ['PROVIDER_ERROR'] : r.result!.codes })),
      warnings: results.flatMap(r => r.error ? [`${r.mode}: ${r.error}`] : r.result!.codes.map(code => `${r.mode}: ${code}`)) };
  }
  const provider: AsyncTravelProvider = async input => {
    validateTravelQuery(input);
    const q = structuredClone(input), key = JSON.stringify(q);
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return structuredClone(cached.value);
    cache.delete(key);
    let promise = inflight.get(key);
    if (!promise) {
      promise = load(q).then(result => {
        // Never cache provider failures; retrying may recover from a transient outage.
        if (cacheTtl > 0 && result.modes.every(m => m.status !== 'error')) {
          while (cache.size >= maxCache) cache.delete(cache.keys().next().value!);
          cache.set(key, { value: result, expires: now() + cacheTtl });
        }
        return result;
      }).finally(() => inflight.delete(key));
      inflight.set(key, promise);
    }
    return structuredClone(await promise);
  };
  return Object.assign(provider, { clearCache: () => cache.clear() });
}
