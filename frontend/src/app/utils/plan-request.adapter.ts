import { BackendPlanRequest, PlanRequest, TransportMode } from '../models/plan.model';

export type StartLocation = PlanRequest['user_context']['start_location'];

export function parseCoordinates(value: string): { lat: number; lng: number } | null {
  const pair = /^([+-]?\d+(?:\.\d+)?)\s*[,;]\s*([+-]?\d+(?:\.\d+)?)$/.exec(value.trim());
  if (!pair) return null;
  const lat = Number(pair[1]), lng = Number(pair[2]);
  return validCoordinates(lat, lng) ? { lat, lng } : null;
}

function validCoordinates(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

// Map coordinates are the source of truth; a verified district name may label the point.
export function mapStartLocation(lat: unknown, lng: unknown, name?: string): StartLocation | null {
  if (!validCoordinates(lat, lng)) return null;
  const latitude = Number((lat as number).toFixed(6));
  const longitude = Number((lng as number).toFixed(6));
  return { query: name?.trim() || `${latitude}, ${longitude}`, lat: latitude, lng: longitude };
}

// No district-to-coordinate lookup based on README examples.
export function resolveStartLocation(location: StartLocation): StartLocation | null {
  const query = location.query.trim();
  if (!query) return null;
  if (validCoordinates(location.lat, location.lng)) return { ...location, query };
  const pair = parseCoordinates(query);
  return pair ? { query, ...pair } : null;
}

export function preparePlanRequest(request: PlanRequest): PlanRequest | null {
  const result = structuredClone(request);
  const c = result.user_context;
  const origin = resolveStartLocation(c.start_location);
  if (!origin) return null;
  c.start_location = origin;
  const modes: TransportMode[] = c.transport_preferences?.modes?.includes('transit') === false ? ['walk'] : ['walk', 'transit'];
  if (c.car_available) modes.push('car');
  c.transport_preferences = { modes, car_available: c.car_available, ...(c.accessibility_needs.avoid_transfers ? { max_transfers: 0 } : {}) };
  c['scooter/bike available'] = c.has_bike_or_scooter;
  return result;
}

// Wire format: README fields plus the actual server's documented transport extension.
// Local UI aliases never leak into the request body.
export function toBackendRequest(request: PlanRequest): BackendPlanRequest {
  const prepared = preparePlanRequest(request);
  if (!prepared) throw new Error('Missing or invalid start coordinates');
  const c = prepared.user_context;
  return {
    ...(prepared.planner_options?.allow_unknown_transport_prices && c.budget_pln > 0 ? {
      planner_options: { allow_unknown_transport_prices: true },
    } : {}),
    user_context: {
      language: c.language,
      start_location: { ...c.start_location },
      date: c.date,
      time_window: { ...c.time_window },
      budget_pln: c.budget_pln,
      tags: [...c.tags],
      accessibility_needs: { ...c.accessibility_needs },
      indoor_only: c.indoor_only,
      car_available: c.car_available,
      'scooter/bike available': c.has_bike_or_scooter,
      transport_preferences: c.transport_preferences!,
    },
  };
}
