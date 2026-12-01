import type { ActivityEvent, ActivityItem, PlanRequest, PlannerResult, PlannerOptions, TransitItem, TravelPoint, TravelQuery, Weather } from './types.js';
import { distanceKm } from './geo.js';
import { moneyCents, normalizeEvent, normalizeTag } from './events.js';
import { formatTime, parseEventTime, parseRequestTime } from './time.js';
import { createWalkingProvider, validLeg } from './travel.js';
import type { AsyncPlannerOptions, TransportConnection, TransportOption } from './transport-types.js';
import { modeGroup, pointKey, rejectionReasons, validatePreferences } from './transport-policy.js';
import { assertNoClockChange } from './zone.js';

type Candidate = { event: ActivityEvent; start: number; end: number; cents: number | null; distance: number | null; mask: bigint; baseScore: number };
type State = { last: Candidate; previous: State | null; leg: TransitItem; cost: number; unknown: boolean; score: number; covered: bigint; count: number; travelMinutes: number; carAt: string | null; query: TravelQuery; alternatives: TransitItem[] };
const NO_WEATHER: Weather = { condition: null, temperature_c: null, description: 'brak danych', indoor_recommended: null };
const bits = (n: bigint): number => { let count = 0; while (n) { n &= n - 1n; count++; } return count; };
const normalizeStrings = (tags: string[]): string[] => [...new Set(tags.filter(t => typeof t === 'string').map(normalizeTag).filter(Boolean))];

// A deterministic ID for UI state/cache, not a cryptographic token.
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
function planHash(value: unknown): string {
  let h = 0x811c9dc5;
  for (const char of stableStringify(value)) { h ^= char.codePointAt(0)!; h = Math.imul(h, 0x01000193); }
  return `pln_${(h >>> 0).toString(16).padStart(8, '0')}`;
}
function compare(a: State, b: State): number {
  return b.score - a.score || Number(a.unknown) - Number(b.unknown) || b.count - a.count || a.cost - b.cost || a.travelMinutes - b.travelMinutes;
}

// Keep diverse budget alternatives. With the same last event + covered interests,
// a state with no higher cost and no lower score dominates a more expensive one.
function prune(states: State[], width: number): State[] {
  states.sort(compare);
  const frontier = new Map<string, number>();
  const survivors: State[] = [];
  for (const s of states) {
    const key = `${s.covered}:${s.unknown}:${s.carAt}`;
    const minCost = frontier.get(key);
    if (minCost !== undefined && minCost <= s.cost) continue;
    frontier.set(key, s.cost);
    survivors.push(s);
  }
  if (survivors.length <= width) return survivors;
  if (width <= 3) return survivors.slice(0, width);
  // Reserve some slots for cheap partial plans so later paid activities remain possible.
  const ranked = survivors.slice(0, Math.ceil(width * 0.75));
  const selected = new Set(ranked);
  for (const s of [...survivors].sort((a, b) => a.cost - b.cost || compare(a, b))) {
    if (!selected.has(s)) { ranked.push(s); selected.add(s); }
    if (ranked.length === width) break;
  }
  return ranked.sort(compare);
}

function* planSearch(request: PlanRequest, events: readonly unknown[], options: PlannerOptions = {}): Generator<TravelQuery, PlannerResult, TransitItem[]> {
  const ctx = request?.user_context;
  if (!ctx || !ctx.start_location || typeof ctx.start_location.query !== 'string' || !ctx.time_window || !ctx.accessibility_needs || !Array.isArray(ctx.tags) ||
      typeof ctx.date !== 'string' || typeof ctx.time_window.start !== 'string' || typeof ctx.time_window.end !== 'string' ||
      typeof ctx.indoor_only !== 'boolean' || !['avoid_stairs', 'avoid_transfers', 'stroller_friendly', 'induction_loop'].every(k => typeof ctx.accessibility_needs[k as keyof typeof ctx.accessibility_needs] === 'boolean')) {
    throw new TypeError('Nieprawidłowy user_context.');
  }
  if (!Array.isArray(events)) throw new TypeError('Wydarzenia muszą być tablicą.');
  const start = parseRequestTime(ctx.date, ctx.time_window.start), end = parseRequestTime(ctx.date, ctx.time_window.end);
  if (start === null || end === null || end <= start) throw new RangeError('Nieprawidłowe okno czasu (wymagany jeden dzień, start < end).');
  const validatedBudget = moneyCents(ctx.budget_pln);
  if (validatedBudget === null) throw new RangeError('budget_pln musi być nieujemną kwotą z dokładnością do grosza.');
  const budget: number = validatedBudget;
  const width = options.beamWidth ?? 32;
  if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('beamWidth musi być dodatnią liczbą całkowitą.');
  const maxCandidates = options.maxCandidateEvents ?? 24;
  const maxPrevious = options.maxPreviousConnections ?? 2;
  if (!Number.isSafeInteger(maxCandidates) || maxCandidates < 1 || !Number.isSafeInteger(maxPrevious) || maxPrevious < 0) {
    throw new RangeError('maxCandidateEvents must be positive and maxPreviousConnections nonnegative integers.');
  }
  const allowUnknown = options.allowUnknownPrices === true && budget > 0;
  validatePreferences(ctx.transport_preferences);
  const allowUnknownTransport = (options.allowUnknownTransportPrices ?? options.allowUnknownPrices) === true && budget > 0;
  const buffer = options.arrivalBufferMinutes ?? 0;
  if (!Number.isSafeInteger(buffer) || buffer < 0) throw new RangeError('Invalid arrivalBufferMinutes');
  const interests = normalizeStrings(ctx.tags);
  const needs = ctx.accessibility_needs;
  const origin: TravelPoint = { name: ctx.start_location.query, address: null, lat: ctx.start_location.lat, lng: ctx.start_location.lng };
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  for (const raw of events) {
    const event = normalizeEvent(raw);
    if (!event) continue;
    const s = parseEventTime(event.start_date_time)!, e = parseEventTime(event.end_date_time)!;
    if (s < start || e > end) continue;
    const price = moneyCents(event.cost.amount_pln);
    if (price === null ? !allowUnknown : price > budget) continue;
    if (ctx.indoor_only && event.is_indoor !== true) continue;
    // Elevator alone does not prove a step-free entrance. Stroller support uses
    // step_free_access as a proxy because the source schema has no separate flag.
    if ((needs.avoid_stairs || needs.stroller_friendly) && event.accessibility.step_free_access !== true) continue;
    if (needs.induction_loop && event.accessibility.induction_loop !== true) continue;
    const availableTags = new Set(normalizeStrings([...event.tags, ...(event.category ? [event.category] : [])]));
    let mask = 0n;
    interests.forEach((tag, i) => { if (availableTags.has(tag)) mask |= 1n << BigInt(i); });
    if (interests.length && mask === 0n) continue;
    const distance = distanceKm(origin, event.location);
    const key = stableStringify([event.title, event.start_date_time, event.end_date_time, event.location.address, event.location.name, event.source.url]);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ event, start: s, end: e, cents: price, distance, mask,
      baseScore: 10 + bits(mask) * 3 + Math.min(e - s, 180) * 0.02 - (distance === null ? 1 : Math.min(distance, 30) * 0.12) });
  }
  // The number of all possible chronological connections is quadratic. OTP would
  // otherwise be asked thousands of times for ordinary event feeds (and /api/plan
  // would fail with HTTP 400 at the network-query limit). Select a diversified
  // shortlist: ranking within each hour, round-robin across available hours.
  const originalCount = candidates.length;
  if (candidates.length > maxCandidates) {
    const buckets = new Map<number, Candidate[]>();
    for (const candidate of candidates) {
      const hour = Math.floor((candidate.start - start) / 60);
      if (!buckets.has(hour)) buckets.set(hour, []);
      buckets.get(hour)!.push(candidate);
    }
    const hours = [...buckets.keys()].sort((a, b) => a - b);
    for (const bucket of buckets.values()) bucket.sort((a, b) => b.baseScore - a.baseScore || a.start - b.start || a.event.source.url.localeCompare(b.event.source.url));
    const selected: Candidate[] = [];
    for (let cursor = 0; selected.length < maxCandidates; cursor++) {
      let added = 0;
      for (const hour of hours) {
        const candidate = buckets.get(hour)![cursor];
        if (candidate) { selected.push(candidate); added++; }
        if (selected.length >= maxCandidates) break;
      }
      if (!added) break;
    }
    candidates.splice(0, candidates.length, ...selected);
  }
  candidates.sort((a, b) => a.start - b.start || a.end - b.end || a.event.title.localeCompare(b.event.title, 'pl') || a.event.source.url.localeCompare(b.event.source.url));

  function* connections(from: TravelPoint, to: TravelPoint, earliest: number, latest: number): Generator<TravelQuery, { query: TravelQuery; all: TransitItem[]; eligible: TransitItem[] }, TransitItem[]> {
    // No artificial arrival buffer is needed when no displacement is required.
    const samePoint = pointKey(from) !== null && pointKey(from) === pointKey(to);
    const deadline = latest - (samePoint ? 0 : buffer);
    const query: TravelQuery = { from, to, earliest_departure: formatTime(earliest), arrive_by: formatTime(deadline), accessibility_needs: needs,
      ...(ctx.transport_preferences ? { transport_preferences: ctx.transport_preferences } : {}) };
    if (earliest > deadline) return { query, all: [], eligible: [] };
    const supplied = yield query;
    if (!Array.isArray(supplied)) throw new TypeError('Travel provider must return an array');
    const all = supplied.filter(leg => validLeg(leg, earliest, deadline)).map(leg => ({ ...leg,
      cost_pln: moneyCents(leg.cost_pln) === null ? null : leg.cost_pln,
      step_free_access: leg.step_free_access ?? null, stroller_friendly: leg.stroller_friendly ?? null }));
    // Car position is checked for each state in extend(), not once per graph edge.
    const eligible = all.filter(leg => {
      if (leg.duration_minutes === 0 && (leg.cost_pln !== 0 || leg.transfers !== 0)) return false;
      return rejectionReasons(leg, query, { budgetCents: budget, allowUnknown: allowUnknownTransport,
        verifyAccessibility: options.requireVerifiedAccessibleRoutes === true, carAt: pointKey(from) }).length === 0;
    });
    return { query, all, eligible };
  }

  function extend(prev: State | null, candidate: Candidate, leg: TransitItem, query: TravelQuery, alternatives: TransitItem[]): State | null {
    const carAt = prev ? prev.carAt : ctx.transport_preferences?.car_available === true ? pointKey(origin) : null;
    if (modeGroup(leg) === 'car' && (carAt === null || carAt !== pointKey(query.from))) return null;
    const routeCost = moneyCents(leg.cost_pln);
    const cost = (prev?.cost ?? 0) + (candidate.cents ?? 0) + (routeCost ?? 0);
    if (!Number.isSafeInteger(cost) || cost > budget) return null;
    const unknown = candidate.cents === null || routeCost === null;
    const alreadyCovered = prev?.covered ?? 0n;
    const addedCost = (candidate.cents ?? 0) + (routeCost ?? 0);
    const score = (prev?.score ?? 0) + candidate.baseScore + bits(candidate.mask & ~alreadyCovered) * 5 -
      leg.duration_minutes * 0.09 - (budget ? 2 * addedCost / budget : 0) - (unknown ? 6 : 0);
    return { last: candidate, previous: prev, leg, cost, unknown: (prev?.unknown ?? false) || unknown,
      score, covered: alreadyCovered | candidate.mask, count: (prev?.count ?? 0) + 1,
      travelMinutes: (prev?.travelMinutes ?? 0) + leg.duration_minutes,
      carAt: modeGroup(leg) === 'car' ? pointKey(query.to) : carAt, query, alternatives };
  }

  // Directed acyclic graph: each edge represents a feasible trip to a later event.
  // Retain a beam of partial schedules per final activity, not just one greedy choice.
  const endingAt: State[][] = [];
  let best: State | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const next = candidates[i]!;
    const states: State[] = [];
    const initial = yield* connections(origin, next.event.location, start, next.start);
    for (const leg of initial.eligible) {
      const state = extend(null, next, leg, initial.query, initial.all); if (state) states.push(state);
    }
    // Nearby-in-time predecessors are examined first. The cap bounds network
    // calls without changing event times, prices, or accessibility information.
    const predecessors = Array.from({ length: i }, (_, j) => j)
      .filter(j => endingAt[j]!.length > 0 && candidates[j]!.end <= next.start)
      .sort((a, b) => candidates[b]!.end - candidates[a]!.end ||
        (distanceKm(candidates[a]!.event.location, next.event.location) ?? Infinity) -
        (distanceKm(candidates[b]!.event.location, next.event.location) ?? Infinity) || a - b)
      .slice(0, maxPrevious).sort((a, b) => a - b);
    for (const j of predecessors) {
      const previous = candidates[j]!;
      const alternatives = endingAt[j]!;
      const routes = yield* connections(previous.event.location, next.event.location, previous.end, next.start);
      for (const leg of routes.eligible) {
        for (const prev of alternatives) { const state = extend(prev, next, leg, routes.query, routes.all); if (state) states.push(state); }
      }
    }
    const retained = prune(states, width);
    endingAt.push(retained);
    const localBest = retained[0];
    if (localBest && (!best || compare(localBest, best) < 0)) best = localBest;
  }

  const timeline: PlannerResult['timeline'] = [];
  const path: State[] = [];
  for (let state = best; state; state = state.previous) path.push(state);
  path.reverse();
  let cursor = start;
  const addBreak = (until: number) => {
    if (until > cursor) timeline.push({ type: 'break', start_date_time: formatTime(cursor), end_date_time: formatTime(until), note: 'Czas wolny / przerwa na odpoczynek.' });
    cursor = until;
  };
  for (const state of path) {
    const { leg, last } = state;
    if (leg.duration_minutes > 0) {
      addBreak(parseEventTime(leg.start_date_time)!);
      timeline.push(leg);
      cursor = parseEventTime(leg.end_date_time)!;
    }
    addBreak(last.start);
    const { tags: _tags, location, ...event } = last.event;
    const activity: ActivityItem = { ...event, location: { ...location, distance_from_start_km: last.distance === null ? null : Math.round(last.distance * 10) / 10 } };
    timeline.push(activity);
    cursor = last.end;
  }
  if (path.length) addBreak(end);
  const transportConnections: TransportConnection[] = [];
  if (options.includeTransportOptions) for (let i = 0; i < path.length; i++) {
    const state = path[i]!;
    const selected = state.leg as TransportOption;
    if (!selected.id) continue; // Legacy synchronous providers have no route details.
    const carAt = state.previous ? state.previous.carAt : ctx.transport_preferences?.car_available === true ? pointKey(origin) : null;
    const replacementBudget = budget - ((best?.cost ?? 0) - (moneyCents(selected.cost_pln) ?? 0));
    transportConnections.push({
      id: `connection_${i}`, from_activity_index: i === 0 ? null : i - 1, to_activity_index: i,
      from: state.query.from, to: state.query.to, earliest_departure: state.query.earliest_departure,
      arrive_by: state.query.arrive_by, selected_option_id: selected.id,
      options: state.alternatives.filter((leg): leg is TransportOption => 'id' in leg).map(leg => {
        const reasons = rejectionReasons(leg, state.query, { budgetCents: Math.max(0, replacementBudget),
          allowUnknown: allowUnknownTransport, verifyAccessibility: options.requireVerifiedAccessibleRoutes === true, carAt });
        return { ...leg, selectable: reasons.length === 0, rejection_reasons: reasons,
          requires_replan: leg.id !== selected.id };
      }),
    });
  }
  const response = {
    ...(options.includeTransportOptions ? { transport_connections: transportConnections } : {}),
    ...(originalCount > maxCandidates ? { routing: { provider: 'candidate-shortlist', queries: 0,
      warnings: [`Candidate shortlist: ${maxCandidates}/${originalCount} matching events considered. Adjust maxCandidateEvents if needed.`] } } : {}),
    weather: options.weather ?? { ...NO_WEATHER },
    summary: {
      estimated_cost_pln: (best?.cost ?? 0) / 100,
      has_unknown_prices: best?.unknown ?? false,
      activities_count: path.length,
      total_duration_minutes: path.length ? end - start : 0,
    },
    timeline,
  };
  return { hash: planHash({ request, ...response }), ...response };
}


/** Backward-compatible synchronous API. No network calls are made here. */
export function buildPlan(request: PlanRequest, events: readonly unknown[], options: PlannerOptions = {}): PlannerResult {
  const provider = options.travelProvider ?? createWalkingProvider(options);
  const search = planSearch(request, events, options);
  let step = search.next();
  while (!step.done) {
    const routes = options.travelOptionsProvider ? options.travelOptionsProvider(step.value) : (() => {
      const leg = provider(step.value as TravelQuery); return leg ? [leg] : [];
    })();
    step = search.next(routes);
  }
  return step.value;
}

export class RoutingUnavailableError extends Error {
  constructor(message: string) { super(message); this.name = 'RoutingUnavailableError'; }
}

/** Same search and filtering as buildPlan(), now with asynchronous route alternatives.
 * Queries are made once per reachable graph edge, not once per beam state.
 * The provider parallelizes modes and caches/deduplicates in-flight HTTP requests. */
export async function buildPlanAsync(request: PlanRequest, events: readonly unknown[], options: AsyncPlannerOptions): Promise<PlannerResult> {
  if (!options || typeof options.travelProvider !== 'function') throw new TypeError('An async travelProvider is required');
  const { travelProvider, ...rest } = options;
  const maxQueries = options.maxRoutingQueries ?? 1000;
  if (!Number.isSafeInteger(maxQueries) || maxQueries < 1) throw new RangeError('Invalid maxRoutingQueries');
  const search = planSearch(request, events, { ...rest, arrivalBufferMinutes: rest.arrivalBufferMinutes ?? 3, requireVerifiedAccessibleRoutes: rest.requireVerifiedAccessibleRoutes ?? true, includeTransportOptions: true });
  // next() validates the request even when there are no candidate events.
  let step = search.next();
  const ctx = request.user_context;
  const [year, month, day] = ctx.date.split('-');
  assertNoClockChange(`${day}.${month}.${year} ${ctx.time_window.start}`, `${day}.${month}.${year} ${ctx.time_window.end}`);
  const warnings = new Set<string>();
  let queries = 0;
  while (!step.done) {
    if (++queries > maxQueries) throw new RangeError('Too many routing queries. Narrow the event set or raise maxRoutingQueries explicitly.');
    const result = await travelProvider(step.value);
    const errors = result.modes.filter(mode => mode.status === 'error');
    for (const warning of result.warnings) warnings.add(warning);
    if (errors.length && options.failOnRoutingError !== false) {
      throw new RoutingUnavailableError(`Routing unavailable for: ${errors.map(x => x.mode).join(', ')}. ${result.warnings.join('; ')}`);
    }
    step = search.next(result.options);
  }
  const estimatedCosts = step.value.timeline.some(item => item.type === 'transit' && 'cost_is_estimate' in item && item.cost_is_estimate === true);
  return { ...step.value, summary: { ...step.value.summary, has_estimated_transport_costs: estimatedCosts,
    budget_confirmed: !step.value.summary.has_unknown_prices && !estimatedCosts },
    routing: { provider: 'opentripplanner', warnings: [...new Set([...(step.value.routing?.warnings ?? []), ...warnings])], queries } };
}
