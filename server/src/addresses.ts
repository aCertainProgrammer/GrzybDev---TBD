import { normalizeTag, normalizeEvent } from './events.js';
import { hasCoordinates } from './geo.js';
import type { ActivityEvent, Coordinates, PlanRequest } from './types.js';

type Point = { lat: number; lng: number };
export type StreetAddress = { city: string; street: string; house: string };
export type GeocodeHit = StreetAddress & Point;
export type Geocoder = (address: StreetAddress) => Promise<GeocodeHit[]>;
const norm = (s: string) => normalizeTag(s).replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
const streetName = (s: string) => norm(s).replace(/^(?:ulica|ul)\s+/, '').replace(/^(?:aleja|al)\s+/, 'aleja ');
export const addressKey = (a: StreetAddress) => JSON.stringify([norm(a.city), streetName(a.street), norm(a.house)]);

// Accept a street and a building number in either order of city/street segments.
// A bare street address is scoped to the project's service city, Gdańsk.
export function streetAddress(value: unknown, cityHint?: string): StreetAddress | null {
  if (typeof value !== 'string') return null;
  if (cityHint !== undefined && typeof cityHint !== 'string') return null;
  const cleaned = value.replace(/\b\d{2}-\d{3}\b/g, '').trim();
  const parts = cleaned.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 1) {
    const suffix = /^(.+\s\d+[\p{L}]?(?:[/-]\d+[\p{L}]?)?)\s+([\p{L}][\p{L} .-]*)$/iu.exec(cleaned);
    if (suffix) parts.splice(0, 1, suffix[1]!, suffix[2]!);
  }
  if (!parts.length || parts.length > 2) return null;
  const streetPart = parts.find(p => /\s\d+[\p{L}]?(?:[/-]\d+[\p{L}]?)?$/iu.test(p));
  if (!streetPart) return null;
  const match = /^(.+?)\s+(\d+[\p{L}]?(?:[/-]\d+[\p{L}]?)?)$/iu.exec(streetPart)!;
  let street = match[1]!;
  let city = parts.find(p => p !== streetPart);
  const cityPrefix = /^(Gdańsk|Gdansk)\s+(.+)$/iu.exec(street);
  if (cityPrefix) {
    if (city && norm(city) !== norm(cityPrefix[1]!)) return null;
    city = cityPrefix[1]; street = cityPrefix[2]!;
  }
  if (city && cityHint && norm(city) !== norm(cityHint)) return null;
  if (!/\p{L}/u.test(street) || (city && !/^[\p{L} .-]+$/u.test(city))) return null;
  return { city: city || cityHint || 'Gdańsk', street, house: match[2]! };
}

export function nominatimGeocoder(endpoint: string, fetchFn: typeof fetch = fetch): Geocoder {
  const base = new URL(endpoint);
  return async address => {
    const url = new URL(base);
    for (const [k,v] of Object.entries({ street: address.house + ' ' + address.street, city: address.city,
      countrycodes: 'pl', format: 'jsonv2', addressdetails: '1', limit: '10' })) url.searchParams.set(k,v);
    const res = await fetchFn(url, { signal: AbortSignal.timeout(2500), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('Geocoder HTTP ' + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('Invalid geocoder response');
    return rows.flatMap(row => {
      const a = row?.address;
      if (!a || a.country_code !== 'pl' || !a.road || !a.house_number || !(a.city || a.town || a.village)) return [];
      if (row.lat == null || row.lon == null || String(row.lat).trim() === '' || String(row.lon).trim() === '') return [];
      return [{ city: a.city || a.town || a.village, street: a.road, house: a.house_number, lat: Number(row.lat), lng: Number(row.lon) }];
    });
  };
}

/** Default Polish address service; GetAddress with srid=4326 returns x=longitude and y=latitude.
 * Spec: https://services.gugik.gov.pl/uug/opis.html */
export function gugikGeocoder(fetchFn: typeof fetch = fetch): Geocoder {
  return async address => {
    const url = new URL('https://services.gugik.gov.pl/uug/');
    url.searchParams.set('request', 'GetAddress');
    url.searchParams.set('srid', '4326');
    url.searchParams.set('address', `${address.city}, ${streetName(address.street)} ${address.house}`);
    const res = await fetchFn(url, { signal: AbortSignal.timeout(6000), headers: {accept:'application/json'} });
    if (!res.ok) throw new Error('GUGiK HTTP ' + res.status);
    const data = await res.json();
    if (data?.type !== 'address' || !data.results || typeof data.results !== 'object') return [];
    return Object.values(data.results).flatMap(value => {
      if (!value || typeof value !== 'object') return [];
      const row = value as Record<string, unknown>;
      if (typeof row.city !== 'string' || typeof row.street !== 'string' || typeof row.number !== 'string' ||
          !coordinateText(row.x) || !coordinateText(row.y)) return [];
      return [{city:row.city, street:row.street, house:row.number, lat:Number(row.y), lng:Number(row.x)}];
    });
  };
}
function coordinateText(value: unknown): boolean {
  return typeof value === 'number' || typeof value === 'string' && value.trim().length > 0;
}

export function configuredGeocoder(url?: string): Geocoder | undefined {
  if (url === 'off') return undefined;
  return url ? nominatimGeocoder(url) : gugikGeocoder();
}

function uniquePoint(points: Point[]): Point | null {
  const first = points[0];
  return first && points.every(p => p.lat === first.lat && p.lng === first.lng) ? {lat:first.lat, lng:first.lng} : null;
}

export function createAddressResolver(events: readonly ActivityEvent[], geocode?: Geocoder) {
  const local = new Map<string, Point | null>();
  for (const e of events) {
    const a = streetAddress(e.location.address, e.location.city);
    if (!a || !hasCoordinates(e.location)) continue;
    const key = addressKey(a), p = {lat:e.location.lat, lng:e.location.lng};
    const old = local.get(key);
    local.set(key, old === undefined ? p : old && uniquePoint([old,p]));
  }
  const cache = new Map<string, { expires: number; point: Point | null }>();
  const inflight = new Map<string, Promise<Point | null>>();
  function lookupLocal(value: unknown, city?: string) {
    const a = streetAddress(value, city);
    return a ? local.get(addressKey(a)) ?? null : null;
  }
  async function resolve(value: unknown, city?: string, startBy = Infinity): Promise<Point | null> {
    const a = streetAddress(value, city);
    if (!a) return null;
    const key = addressKey(a);
    if (local.has(key) || !geocode) return local.get(key) ?? null;
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.point;
    const existing = inflight.get(key);
    if (existing) return existing;
    if (Date.now() > startBy) return null;
    function remember(point: Point | null, ttl: number) {
      cache.delete(key);
      if (cache.size >= 10000) cache.delete(cache.keys().next().value!);
      cache.set(key, {point, expires:Date.now() + ttl});
      return point;
    }
    const promise = Promise.resolve().then(() => geocode(a)).then(rows => {
      const point = uniquePoint(rows.filter(row => hasCoordinates(row) && addressKey(row) === key));
      return remember(point, point ? 86400000 : 300000);
    }).catch(() => remember(null, 10000)).finally(() => inflight.delete(key));
    inflight.set(key,promise);
    return promise;
  }
  return { lookupLocal, resolve };
}
export type AddressResolver = ReturnType<typeof createAddressResolver>;
export function normalizedFeed(raw: readonly unknown[]) {
  return raw.map(normalizeEvent).filter((e): e is ActivityEvent => e !== null);
}
export function localize<T extends Coordinates>(location: T, point: Point | null): T {
  if (!point || hasCoordinates(location)) return location;
  for (const axis of ['lat', 'lng'] as const) {
    const value = location[axis];
    if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= (axis === 'lat' ? 90 : 180) &&
        value !== point[axis]) return location;
  }
  return { ...location, ...point };
}

export async function resolveDay(request: PlanRequest, dayEvents: ActivityEvent[], resolver: AddressResolver) {
  if (!dayEvents.length) return { request, events:dayEvents };
  const startBy = Date.now() + 7000;
  const origin = request.user_context.start_location;
  const start = hasCoordinates(origin) ? origin : localize(origin, await resolver.resolve(origin.query, origin.city, startBy));
  const result = dayEvents.slice();
  let next = 0;
  async function worker() {
    while (next < result.length) {
      const index = next++, e = result[index]!;
      if (hasCoordinates(e.location)) continue;
      const location = localize(e.location, await resolver.resolve(e.location.address, e.location.city, startBy));
      if (location !== e.location) result[index] = {...e, location};
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, result.length) }, worker));
  return { request:{...request,user_context:{...request.user_context,start_location:start}}, events:result };
}
