import { PlanRequest, PlanResponse } from '../models/plan.model';
import { adaptPlanResponse } from './plan-response.adapter';

export const PLAN_SESSION_KEY = 'grzybdev.last-plan.v1';
export const PLAN_SESSION_MAX_AGE = 12 * 60 * 60 * 1000;

export type PlanSessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface PlanSession {
  request: PlanRequest;
  plan: PlanResponse;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function time(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function coordinate(value: unknown, limit: number): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit);
}

function parseRequest(value: unknown): PlanRequest | null {
  if (!record(value) || !record(value['user_context'])) return null;
  const c = value['user_context'];
  const language = c['language'];
  const location = c['start_location'];
  const window = c['time_window'];
  const budget = c['budget_pln'];
  const tags = c['tags'];
  const needs = c['accessibility_needs'];
  const indoor = c['indoor_only'];
  if ((language !== 'pl' && language !== 'en' && language !== 'ua') ||
      !record(location) || !record(window) || !record(needs) ||
      typeof location['query'] !== 'string' || !location['query'].trim() ||
      !coordinate(location['lat'], 90) || !coordinate(location['lng'], 180) ||
      !date(c['date']) || !time(window['start']) || !time(window['end']) ||
      window['start'] >= window['end'] || typeof budget !== 'number' ||
      !Number.isFinite(budget) || budget < 0 || !Array.isArray(tags) ||
      !tags.every((tag: unknown): tag is string => typeof tag === 'string') ||
      typeof indoor !== 'boolean' || typeof needs['avoid_stairs'] !== 'boolean' ||
      typeof needs['avoid_transfers'] !== 'boolean' || typeof needs['stroller_friendly'] !== 'boolean' ||
      typeof needs['induction_loop'] !== 'boolean') return null;
  const options = value['planner_options'];
  if (options !== undefined && (!record(options) ||
      typeof options['allow_unknown_event_prices'] !== 'boolean' ||
      typeof options['allow_unknown_transport_prices'] !== 'boolean')) return null;
  const transport = c['transport_preferences'];
  if (transport !== undefined && (!record(transport) || !Array.isArray(transport['modes']) ||
      !transport['modes'].length || !transport['modes'].every(m => m === 'walk' || m === 'transit' || m === 'car') ||
      typeof transport['car_available'] !== 'boolean' || (transport['max_transfers'] !== undefined &&
      (typeof transport['max_transfers'] !== 'number' || !Number.isSafeInteger(transport['max_transfers']) || transport['max_transfers'] < 0)))) return null;
  return { ...(options ? { planner_options: {
    allow_unknown_event_prices: options['allow_unknown_event_prices'] as boolean,
    allow_unknown_transport_prices: options['allow_unknown_transport_prices'] as boolean,
  } } : {}), user_context: {
    language,
    start_location: { query: location['query'], lat: location['lat'], lng: location['lng'] },
    date: c['date'], time_window: { start: window['start'], end: window['end'] },
    car_available: c['car_available'] === true,
    has_transit_pass: c['has_transit_pass'] === true,
    has_bike_or_scooter: c['has_bike_or_scooter'] === true,
    ...(typeof c['scooter/bike available'] === 'boolean' ? { 'scooter/bike available': c['scooter/bike available'] } : {}),
    ...(transport ? { transport_preferences: {
      modes: [...transport['modes'] as NonNullable<PlanRequest['user_context']['transport_preferences']>['modes']],
      car_available: transport['car_available'] as boolean,
      ...(typeof transport['max_transfers'] === 'number' ? { max_transfers: transport['max_transfers'] } : {}),
    } } : {}),
    budget_pln: budget, tags: [...tags], indoor_only: indoor,
    accessibility_needs: {
      avoid_stairs: needs['avoid_stairs'], avoid_transfers: needs['avoid_transfers'],
      stroller_friendly: needs['stroller_friendly'], induction_loop: needs['induction_loop'],
    },
  } };
}

function sameTags(a: readonly string[], b: readonly string[]): boolean {
  const x = new Set(a), y = new Set(b);
  return x.size === y.size && [...x].every(tag => y.has(tag));
}

export function clearPlanSession(storage: PlanSessionStorage | null): void {
  try { storage?.removeItem(PLAN_SESSION_KEY); } catch { /* Storage may be disabled. */ }
}

export function readPlanSession(
  storage: PlanSessionStorage | null,
  interests: readonly string[] | null,
  now = Date.now(),
): PlanSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAN_SESSION_KEY);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (interests === null || !record(value) || value['version'] !== 1 ||
        typeof value['savedAt'] !== 'number' || !Number.isFinite(value['savedAt']) ||
        value['savedAt'] > now || now - value['savedAt'] >= PLAN_SESSION_MAX_AGE) {
      clearPlanSession(storage);
      return null;
    }
    const request = parseRequest(value['request']);
    if (!request || (request.user_context.tags.length > 0 && !sameTags(request.user_context.tags, interests))) {
      clearPlanSession(storage);
      return null;
    }
    // Real plans retain the original date fields. Reuse the API validator on reload.
    return { request, plan: adaptPlanResponse(value['plan']) };
  } catch {
    clearPlanSession(storage);
    return null;
  }
}

export function writePlanSession(
  storage: PlanSessionStorage | null, session: PlanSession, now = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PLAN_SESSION_KEY, JSON.stringify({ version: 1, savedAt: now, ...session }));
    return true;
  } catch {
    // Do not restore an older plan after a failed overwrite, if removal is possible.
    clearPlanSession(storage);
    return false;
  }
}
