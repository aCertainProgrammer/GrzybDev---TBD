import type { PlanRequest, TransitItem, TravelPoint, TravelQuery } from './types.js';
import type { TransportMode, TransportOption, TransportPreferences } from './transport-types.js';
import { moneyCents } from './events.js';
import { parseEventTime } from './time.js';
import { validLeg } from './travel.js';

export function validatePreferences(p: TransportPreferences = {}): void {
  const modes = ['walk', 'transit', 'car', 'bicycle'];
  const transit = ['TRAM', 'BUS', 'RAIL', 'SUBWAY', 'FERRY', 'TROLLEYBUS'];
  if (typeof p !== 'object' || p === null || Array.isArray(p)) throw new TypeError('Invalid transport_preferences');
  if (p.modes !== undefined && (!Array.isArray(p.modes) || !p.modes.length || p.modes.some(m => !modes.includes(m)))) throw new TypeError('Invalid transport modes');
  for (const field of ['has_transit_pass', 'has_bike_or_scooter'] as const) {
    if (p[field] !== undefined && typeof p[field] !== 'boolean') throw new TypeError('Invalid ' + field);
  }
  if (p.car_available !== undefined && typeof p.car_available !== 'boolean') throw new TypeError('Invalid car_available');
  if (p.max_walk_minutes !== undefined && (!Number.isFinite(p.max_walk_minutes) || p.max_walk_minutes < 0)) throw new TypeError('Invalid max_walk_minutes');
  if (p.max_transfers !== undefined && (!Number.isSafeInteger(p.max_transfers) || p.max_transfers < 0)) throw new TypeError('Invalid max_transfers');
  if (p.transit_modes !== undefined && (!Array.isArray(p.transit_modes) || !p.transit_modes.length || p.transit_modes.some(m => !transit.includes(m)))) throw new TypeError('Invalid transit_modes');
  if (p.transit_pass_agency_ids !== undefined && (!Array.isArray(p.transit_pass_agency_ids) || p.transit_pass_agency_ids.some(id => typeof id !== 'string' || !id.trim()))) throw new TypeError('Invalid transit_pass_agency_ids');
}
export function contextPreferences(ctx: PlanRequest['user_context']): TransportPreferences {
  validatePreferences(ctx.transport_preferences);
  const prefs = { ...ctx.transport_preferences };
  for (const field of ['car_available', 'has_bike_or_scooter', 'has_transit_pass'] as const) {
    if (ctx[field] === undefined) continue;
    if (typeof ctx[field] !== 'boolean') throw new TypeError('Invalid ' + field);
    prefs[field] = ctx[field];
  }
  return prefs;
}
export function personalVehicleFare<T extends TransitItem>(leg: T): T {
  const group = modeGroup(leg);
  if (group !== 'car' && group !== 'bicycle') return leg;
  return { ...leg, cost_pln: 0, ...('cost_basis' in leg ? {
    cost_basis: group === 'car' ? 'personal_car' : 'personal_bicycle', cost_is_estimate: false } : {}) };
}
export function requestedModes(p: TransportPreferences = {}): TransportMode[] {
  validatePreferences(p);
  const selected = new Set<TransportMode>(p.modes ?? ['walk', 'transit']);
  if (!p.modes && p.car_available) selected.add('car');
  if (!p.modes && p.has_bike_or_scooter) selected.add('bicycle');
  if (!p.car_available) selected.delete('car');
  if (!p.has_bike_or_scooter) selected.delete('bicycle');
  return [...selected];
}
export function modeGroup(leg: TransitItem): TransportMode {
  if ('mode_group' in leg) return (leg as TransportOption).mode_group;
  if (leg.mode === 'bicycle') return 'bicycle';
  return leg.mode === 'car' ? 'car' : leg.mode === 'walk' ? 'walk' : 'transit';
}
export function pointKey(point: TravelPoint): string | null {
  return typeof point.lat === 'number' && typeof point.lng === 'number' && Number.isFinite(point.lat) && Number.isFinite(point.lng)
    ? `${point.lat},${point.lng}` : null;
}
export function validCoordinates(point: TravelPoint): boolean {
  return pointKey(point) !== null && Math.abs(point.lat!) <= 90 && Math.abs(point.lng!) <= 180;
}
export interface EligibilityContext {
  budgetCents: number;
  allowUnknown: boolean;
  verifyAccessibility: boolean;
  bikeAt: string | null;
  carAt: string | null;
}
/** Machine-readable reasons can be translated by the frontend. */
export function rejectionReasons(leg: TransitItem, q: TravelQuery, ctx: EligibilityContext): string[] {
  const reasons: string[] = [];
  const earliest = parseEventTime(q.earliest_departure), latest = parseEventTime(q.arrive_by);
  if (earliest === null || latest === null || !validLeg(leg, earliest, latest)) reasons.push('outside_time_window');
  const needs = q.accessibility_needs;
  const prefs = q.transport_preferences;
  const group = modeGroup(leg);
  if (leg.duration_minutes > 0 && prefs && !requestedModes(prefs).includes(group)) reasons.push('mode_not_allowed');
  if (group === 'car' && (prefs?.car_available !== true || ctx.carAt === null || ctx.carAt !== pointKey(q.from))) reasons.push('car_not_at_origin');
  if (group === 'bicycle' && (!prefs?.has_bike_or_scooter || ctx.bikeAt === null || ctx.bikeAt !== pointKey(q.from))) reasons.push('bike_not_at_origin');
  const maxTransfers = needs.avoid_transfers ? 0 : prefs?.max_transfers;
  if (maxTransfers !== undefined && (leg.transfers === null || leg.transfers > maxTransfers)) reasons.push('too_many_transfers');
  if ('walking_minutes' in leg && (leg as TransportOption).walking_minutes > (prefs?.max_walk_minutes ?? 60)) reasons.push('too_much_walking');
  if (leg.duration_minutes > 0) {
    if ((needs.avoid_stairs || needs.stroller_friendly) && leg.step_free_access === false) reasons.push('route_has_barriers');
    if (needs.stroller_friendly && leg.stroller_friendly === false) reasons.push('not_stroller_friendly');
    if (ctx.verifyAccessibility && ((needs.avoid_stairs || needs.stroller_friendly) && leg.step_free_access !== true || needs.stroller_friendly && leg.stroller_friendly !== true)) reasons.push('accessibility_unverified');
  }
  const cents = moneyCents(leg.cost_pln);
  if (cents === null && !ctx.allowUnknown) reasons.push('unknown_price');
  if (cents !== null && cents > ctx.budgetCents) reasons.push('over_budget');
  return [...new Set(reasons)];
}
