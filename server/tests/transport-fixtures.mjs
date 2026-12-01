// ALL route names, operators, times and prices in this file are SYNTHETIC TEST DATA.
// This is not a real Gdansk timetable and is never loaded by the application.
import { readFileSync } from 'node:fs';
import { parseEventTime, formatTime } from '../dist/time.js';
import { warsawInstant } from '../dist/zone.js';

export const sourceRequest = JSON.parse(readFileSync(new URL('../examples/request.json', import.meta.url), 'utf8'));
export const sourceEvent = JSON.parse(readFileSync(new URL('./fixtures/source-event.json', import.meta.url), 'utf8'));
export const needs = { avoid_stairs: false, avoid_transfers: false, stroller_friendly: false, induction_loop: false };
export const origin = { name: 'TEST origin', address: null, lat: 54.3912, lng: 18.6041 };
export const destination = { name: 'TEST destination', address: null, lat: 54.3541, lng: 18.6512 };
export const q = (extra = {}) => ({ from: { ...origin }, to: { ...destination }, earliest_departure: '01.12.2026 14:00',
  arrive_by: '01.12.2026 15:27', accessibility_needs: { ...needs }, transport_preferences: { modes: ['walk', 'transit', 'car'], car_available: true }, ...extra });
const iso = time => `2026-12-01T${time.length === 5 ? time + ':00' : time}+01:00`;
const place = (name, id = null) => ({ name, lat: 54.36, lon: 18.63, stop: id ? { gtfsId: `TEST:${id}`, name, wheelchairBoarding: 'POSSIBLE' } : null });
export function rawLeg(mode, start, end, extra = {}) {
  const ride = !['WALK','CAR'].includes(mode);
  return { mode, transitLeg: ride, distance: 500, headsign: ride ? 'TEST direction' : null, interlineWithPreviousLeg: false,
    start: { scheduledTime: iso(start), estimated: null }, end: { scheduledTime: iso(end), estimated: null },
    route: ride ? { gtfsId: 'TEST:route', shortName: 'TEST-8', longName: 'TEST line' } : null,
    trip: ride ? { gtfsId: 'TEST:trip', wheelchairAccessible: 'POSSIBLE' } : null,
    agency: ride ? { gtfsId: 'TEST:agency', name: 'TEST agency', url: 'https://example.invalid' } : null,
    from: place('TEST A', ride ? 'A' : null), to: place('TEST B', ride ? 'B' : null),
    legGeometry: { points: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }, ...extra };
}
export function itinerary(mode, extra = {}) {
  const legs = mode === 'walk' ? [rawLeg('WALK','14:30','15:20')] : mode === 'car' ? [rawLeg('CAR','15:05','15:20')]
    : [rawLeg('WALK','14:50','14:55'), rawLeg('TRAM','15:00','15:15'), rawLeg('WALK','15:15','15:20')];
  return { start: legs[0].start.scheduledTime, end: legs.at(-1).end.scheduledTime, duration: mode === 'walk' ? 3000 : mode === 'car' ? 900 : 1800,
    numberOfTransfers: 0, walkDistance: 500, walkTime: 600, legs, ...extra };
}
export const response = (nodes, codes = []) => new Response(JSON.stringify({ data: { planConnection: {
  routingErrors: codes.map(code => ({ code })), edges: nodes.map(node => ({ node })) } } }), { status: 200 });
export function mockFetch(custom) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({ url, ...body });
    const mode = body.variables.modes.transitOnly ? 'transit' : body.variables.modes.direct[0].toLowerCase();
    return custom ? custom(mode, body, init) : response([itinerary(mode)]);
  };
  return { fetch, calls };
}
export function event(title, start, end, extra = {}) {
  return { ...structuredClone(sourceEvent), title, start_date_time: `01.12.2026 ${start}`, end_date_time: `01.12.2026 ${end}`,
    location: { ...sourceEvent.location, lat: 54.35, lng: 18.65 },
    source: { name: 'TEST', url: `https://example.invalid/${encodeURIComponent(title)}` }, ...extra };
}
export const request = extra => ({ user_context: { ...structuredClone(sourceRequest.user_context), transport_preferences: { modes: ['walk', 'transit', 'car'], car_available: true }, ...extra } });
export const activities = plan => plan.timeline.filter(x => x.type === 'activity');
/** Algorithm-only route factory, not a mock of real street geography. */
export function option(query, mode, cost = 0, duration = 10, extra = {}) {
  const end = query.arrive_by, start = formatTime(parseEventTime(end) - duration);
  return { type: 'transit', id: `TEST-${mode}-${query.from.name}-${query.to.name}-${end}`, mode: mode === 'transit' ? 'tram' : mode,
    mode_group: mode, start_date_time: start, end_date_time: end,
    departure_time: new Date(warsawInstant(start)).toISOString(), arrival_time: new Date(warsawInstant(end)).toISOString(),
    duration_minutes: duration, duration_seconds: duration * 60, walking_minutes: mode === 'walk' ? duration : 2,
    distance_meters: 1000, line: mode === 'transit' ? 'TEST-8' : null, from_stop: 'TEST A', to_stop: 'TEST B', transfers: 0,
    cost_pln: cost, is_estimate: mode !== 'transit', step_free_access: null, stroller_friendly: null,
    provider: 'opentripplanner', cost_basis: cost === null ? 'unknown' : 'resolver', cost_is_estimate: false,
    realtime: false, accessibility_requested: false, warnings: [], attribution: [], steps: [], ...extra };
}
export const routes = options => ({ options, modes: ['walk','transit','car'].map(mode => ({ mode, status: options.some(o => o.mode_group === mode) ? 'ok' : 'no_route', codes: [] })), warnings: [] });
