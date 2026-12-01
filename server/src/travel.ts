import type { PlannerOptions, TransitItem, TravelProvider } from './types.js';
import { distanceKm } from './geo.js';
import { formatTime, parseEventTime } from './time.js';

export function createWalkingProvider(options: PlannerOptions = {}): TravelProvider {
  const speed = options.walkingSpeedKmh ?? 4;
  const factor = options.walkingDetourFactor ?? 1.3;
  const max = options.maxWalkingMinutes ?? 60;
  const buffer = options.walkingBufferMinutes ?? 5;
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(factor) || factor < 1 ||
      !Number.isFinite(max) || max < 0 || !Number.isFinite(buffer) || buffer < 0) throw new RangeError('Nieprawidłowe parametry szacowania dojścia.');
  return ({ from, to, earliest_departure, arrive_by, accessibility_needs }) => {
    const km = distanceKm(from, to), earliest = parseEventTime(earliest_departure), latest = parseEventTime(arrive_by);
    if (km === null || earliest === null || latest === null) return null;
    // Same coordinates: no displacement. Other legs: conservative rough estimate, not a routing API.
    const actualSpeed = options.walkingSpeedKmh ?? (accessibility_needs.avoid_stairs || accessibility_needs.stroller_friendly ? 3 : speed);
    const minutes = km === 0 ? 0 : Math.ceil(km * factor / actualSpeed * 60 + buffer);
    if (minutes > max || latest - minutes < earliest) return null;
    return {
      type: 'transit', start_date_time: formatTime(latest - minutes), end_date_time: formatTime(latest),
      mode: 'walk', line: null, from_stop: from.name ?? from.address, to_stop: to.name ?? to.address,
      transfers: 0, duration_minutes: minutes, is_estimate: true, cost_pln: 0,
      step_free_access: null, stroller_friendly: null,
    };
  };
}

export function validLeg(leg: TransitItem | null, earliest: number, latest: number): leg is TransitItem {
  if (!leg || leg.type !== 'transit' || typeof leg.mode !== 'string' || !leg.mode.trim() || typeof leg.is_estimate !== 'boolean') return false;
  const start = parseEventTime(leg.start_date_time), end = parseEventTime(leg.end_date_time);
  return start !== null && end !== null && start >= earliest && end <= latest && end >= start && end - start === leg.duration_minutes &&
    (leg.transfers === null || (Number.isSafeInteger(leg.transfers) && leg.transfers >= 0));
}
