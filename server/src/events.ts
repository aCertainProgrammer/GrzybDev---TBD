import type { ActivityEvent } from './types.js';
import { parseEventTime } from './time.js';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;
const flag = (value: unknown): boolean | null => typeof value === 'boolean' ? value : null;
const coordinate = (value: unknown, limit: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit ? value : null;

export function normalizeTag(value: string): string {
  return value.toLocaleLowerCase('pl-PL').replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ');
}

export function moneyCents(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const cents = Math.round(value * 100);
  // Reject malformed sub-grosz prices instead of silently rounding them to zero.
  return Number.isSafeInteger(cents) && Math.abs(value * 100 - cents) < 1e-6 ? cents : null;
}

export function normalizeEvent(raw: unknown): ActivityEvent | null {
  const e = record(raw), location = record(e.location), cost = record(e.cost), a = record(e.accessibility), source = record(e.source);
  const title = text(e.title), start = text(e.start_date_time), end = text(e.end_date_time), url = text(source.url);
  if (e.type !== 'activity' || !title || !start || !end || !url) return null;
  const startMinute = parseEventTime(start), endMinute = parseEventTime(end);
  if (startMinute === null || endMinute === null || endMinute <= startMinute) return null;
  try { if (!['http:', 'https:'].includes(new URL(url).protocol)) return null; } catch { return null; }
  const cents = moneyCents(cost.amount_pln);
  const id = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : text(v);
  const activityId = id(e.activity_id);
  const publisherId = id(e.id) ?? id(e.event_id) ?? id(source.event_id);
  return {
    ...(activityId ? {activity_id:activityId} : {}),
    ...(publisherId ? {id:publisherId} : {}),
    type: 'activity', start_date_time: start, end_date_time: end, title,
    category: text(e.category), tags: Array.isArray(e.tags) ? e.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()) : [],
    description: text(e.description),
    location: { ...(text(location.city) ? {city:text(location.city)!} : {}), name: text(location.name), address: text(location.address), district: text(location.district),
      lat: coordinate(location.lat, 90), lng: coordinate(location.lng, 180) },
    cost: { amount_pln: cents === null ? null : cents / 100,
      display: cents === null ? 'Cena nieznana' : text(cost.display) ?? (cents === 0 ? 'Bezpłatne' : `${cents / 100} zł`) },
    is_indoor: flag(e.is_indoor),
    accessibility: { step_free_access: flag(a.step_free_access), elevator: flag(a.elevator),
      accessible_toilet: flag(a.accessible_toilet), induction_loop: flag(a.induction_loop) },
    source: { name: text(source.name), url },
  };
}

/** Accepts an array or a JSON envelope; does not guess how to repair invalid JSON. */
export function readEvents(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const obj = record(data);
  if (Array.isArray(obj.events)) return obj.events;
  if (Array.isArray(obj.Events)) return obj.Events;
  if (obj.type === 'activity') return [obj];
  throw new TypeError('Oczekiwano tablicy wydarzeń lub obiektu { events: [...] }.');
}
