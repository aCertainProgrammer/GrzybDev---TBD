import type { ActivityEvent, ActivityItem, PlanRequest, PlannerResult, PlannerOptions, TransitItem, TravelPoint, TravelQuery, Weather } from './types.js';
import { distanceKm, hasCoordinates } from './geo.js';
import { moneyCents, normalizeEvent, normalizeTag } from './events.js';
import { formatTime, parseEventTime, parseRequestTime } from './time.js';
import { createWalkingProvider, validLeg } from './travel.js';
import type { AsyncPlannerOptions, TransportConnection, TransportOption } from './transport-types.js';
import { modeGroup, pointKey, rejectionReasons, contextPreferences, personalVehicleFare } from './transport-policy.js';
import { createAddressResolver, localize, normalizedFeed, resolveDay } from './addresses.js';
import { offerIdentity, groupOffers, roundRobin } from './offers.js';
import { pricingDaysAhead, venuePrice } from './venue-prices.js';
import { assertNoClockChange } from './zone.js';

type Candidate = { kind: string; offer: string; fingerprint: string; exhibition: boolean; visit: bigint; minimumCents: number; event: ActivityEvent; start: number; end: number; cents: number | null; distance: number | null; mask: bigint; baseScore: number };
type State = { visits: bigint; bikeAt: string | null; last: Candidate; previous: State | null; leg: TransitItem | null; minimumCost: number; cost: number; unknown: boolean; score: number; covered: bigint; count: number; travelMinutes: number; carAt: string | null; query: TravelQuery; alternatives: TransitItem[] };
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
  return bits(b.covered) - bits(a.covered) || b.score - a.score || Number(a.unknown) - Number(b.unknown) ||
    b.count - a.count || a.cost - b.cost || a.travelMinutes - b.travelMinutes;
}

// Keep diverse budget alternatives. With the same last event + covered interests,
// a state with no higher cost and no lower score dominates a more expensive one.
function prune(states: State[], width: number): State[] {
  states.sort(compare);
  const frontier = new Map<string, number>();
  const survivors: State[] = [];
  for (const s of states) {
    const key = `${s.visits}:${s.covered}:${s.unknown}:${s.carAt}:${s.bikeAt}`;
    const minCost = frontier.get(key);
    if (minCost !== undefined && minCost <= s.minimumCost) continue;
    frontier.set(key, s.minimumCost);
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

function interestMask(event: ActivityEvent, interests: string[]): bigint {
  const labels = [...event.tags, event.category ?? ''];
  const availableTags = new Set(normalizeStrings(labels.flatMap(label => [label, ...label.split(/[,;|/]/)])));
  // Unlabelled records can still identify an interest by its full name in the title.
  const titleWords = normalizeTag(event.title).match(/[\p{L}\p{N}]+/gu) ?? [];
  const title = ` ${titleWords.join(' ')} `;
  let mask = 0n;
  interests.forEach((tag, i) => {
    if (availableTags.has(tag) || (!availableTags.size && title.includes(` ${tag} `))) mask |= 1n << BigInt(i);
  });
  return mask;
}

function* planSearch(request: PlanRequest, events: readonly unknown[], options: PlannerOptions = {}): Generator<TravelQuery, PlannerResult, TransitItem[] | null> {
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
  const allowUnknown = options.allowUnknownPrices !== false;
  const prefs = contextPreferences(ctx);
  const acceptUnpricedTravel = options.allowUnknownTransportPrices ?? options.allowUnknownPrices ?? true;
  const allowUnknownTransport = acceptUnpricedTravel && budget > 0;
  const buffer = options.arrivalBufferMinutes ?? 0;
  if (!Number.isSafeInteger(buffer) || buffer < 0) throw new RangeError('Invalid arrivalBufferMinutes');
  const lead = pricingDaysAhead(ctx);
  const interests = normalizeStrings(ctx.tags);
  const needs = ctx.accessibility_needs;
  const allowUnverifiedJourney = acceptUnpricedTravel && !needs.avoid_transfers &&
    prefs?.max_transfers === undefined && prefs?.max_walk_minutes === undefined &&
    !(options.requireVerifiedAccessibleRoutes && (needs.avoid_stairs || needs.stroller_friendly)) &&
    !prefs?.modes?.every(mode => mode === 'car' || mode === 'bicycle');
  const origin: TravelPoint = { name: ctx.start_location.query, address: null, lat: ctx.start_location.lat, lng: ctx.start_location.lng };
  const byIdentity = new Map<string, Candidate>();
  for (const raw of events) {
    const event = normalizeEvent(raw);
    if (!event) continue;
    const s = parseEventTime(event.start_date_time)!, e = parseEventTime(event.end_date_time)!;
    const exhibition = normalizeTag(event.category ?? '') === 'wystawa' && e - s >= 120 &&
      !/wernisaz|finisaz|oprowadz|warsztat|spotkanie/.test(normalizeTag(event.title));
    if (exhibition ? Math.min(e, end) - Math.max(s, start) < 60 : s < start || e > end) continue;
    const quote = venuePrice(event, ctx, s, lead);
    if (quote) event.cost = quote.cost;
    const price = moneyCents(event.cost.amount_pln);
    const minimumCents = price ?? moneyCents(quote?.minimumPln) ?? 0;
    if (minimumCents > budget) continue;
    if (price === null && !allowUnknown) continue;
    if (ctx.indoor_only && event.is_indoor !== true) continue;
    // Elevator alone does not prove a step-free entrance. Stroller support uses
    // step_free_access as a proxy because the source schema has no separate flag.
    if ((needs.avoid_stairs || needs.stroller_friendly) && event.accessibility.step_free_access !== true) continue;
    if (needs.induction_loop && event.accessibility.induction_loop !== true) continue;
    const mask = interestMask(event, interests);
    if (interests.length && mask === 0n) continue;
    const distance = distanceKm(origin, event.location);
    const identity = offerIdentity(event);
    const stableId = event.activity_id ? 'activity:' + event.activity_id :
      event.id ? JSON.stringify([new URL(event.source.url).hostname, event.id]) : null;
    const offer = stableId ?? identity.fingerprint;
    const key = stableStringify([offer, identity.fingerprint, s, e, event.location.address, event.location.lat, event.location.lng]);
    // Rank missing metadata before shortlisting as well as during itinerary search.
    const completenessPenalty = (price === null ? 3 : 0) + (hasCoordinates(event.location) ? 0 : 4);
    const baseScore = 10 + bits(mask) * 3 + Math.min(exhibition ? 60 : e - s, 180) * 0.02 -
      Math.min(distance ?? 0, 30) * 0.12 - completenessPenalty;
    const previous = byIdentity.get(key);
    if (!previous || baseScore > previous.baseScore) {
      byIdentity.set(key, { visit:0n, kind:identity.kind, offer, fingerprint:identity.fingerprint, exhibition, minimumCents, event,
        start:s, end:e, cents:price, distance, mask, baseScore });
    }
  }
  // Limit distinct offers before expanding visits. Keep all schedules for selected offers.
  const offers = groupOffers(byIdentity.values());
  const originalCount = offers.length;
  const rank = (a: Candidate, b: Candidate) => b.baseScore - a.baseScore || a.start - b.start ||
    a.event.source.url.localeCompare(b.event.source.url);
  const groups = offers.map(group => group.sort(rank)).sort((a,b) => rank(a[0]!, b[0]!));
  const kinds = new Map<string, Candidate[][]>();
  for (const group of groups) {
    const kind = group[0]!.kind;
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind)!.push(group);
  }
  const pools = [...kinds.values()].map(groupsOfKind => {
    const hours = new Map<number, Candidate[][]>();
    for (const group of groupsOfKind) {
      const hour = Math.floor(group[0]!.start / 60);
      if (!hours.has(hour)) hours.set(hour, []);
      hours.get(hour)!.push(group);
    }
    return roundRobin([...hours.values()], maxCandidates);
  });
  const selected = roundRobin(pools, maxCandidates);
  const candidates: Candidate[] = [];
  // Two shared bits enforce daily cinema and escape-room limits. Each distinct offer has its own bit.
  for (const [index, group] of selected.entries()) for (const candidate of group) {
    const family = candidate.kind === 'cinema' ? 1n : candidate.kind === 'escape-room' ? 2n : 0n;
    candidate.visit = family | (1n << BigInt(index + 2));
    if (!candidate.exhibition) { candidates.push(candidate); continue; }
    for (let slot = Math.max(start, candidate.start); slot + 60 <= Math.min(end, candidate.end); slot += 60) {
      candidates.push({ ...candidate, start: slot, end: slot + 60, event: {
        ...candidate.event, start_date_time: formatTime(slot), end_date_time: formatTime(slot + 60),
      } });
    }
  }
  candidates.sort((a, b) => a.start - b.start || a.end - b.end || a.event.title.localeCompare(b.event.title, 'pl') || a.event.source.url.localeCompare(b.event.source.url));

  function* connections(from: TravelPoint, to: TravelPoint, earliest: number, latest: number): Generator<TravelQuery, { query: TravelQuery; all: TransitItem[]; eligible: (TransitItem | null)[] }, TransitItem[] | null> {
    // No artificial arrival buffer is needed when no displacement is required.
    const samePoint = pointKey(from) !== null && pointKey(from) === pointKey(to);
    const deadline = latest - (samePoint ? 0 : buffer);
    const query: TravelQuery = { from, to, earliest_departure: formatTime(earliest), arrive_by: formatTime(deadline), accessibility_needs: needs,
      transport_preferences: prefs };
    if (earliest > deadline) return { query, all: [], eligible: [] };
    const supplied = yield query;
    if (supplied === null) return { query, all: [], eligible: [] };
    if (!Array.isArray(supplied)) throw new TypeError('Travel provider must return an array');
    const all = supplied.filter(leg => validLeg(leg, earliest, deadline)).map(personalVehicleFare).map(leg => ({ ...leg,
      cost_pln: moneyCents(leg.cost_pln) === null ? null : leg.cost_pln,
      step_free_access: leg.step_free_access ?? null, stroller_friendly: leg.stroller_friendly ?? null }));
    // Car position is checked for each state in extend(), not once per graph edge.
    const eligible: (TransitItem | null)[] = all.filter(leg => {
      if (leg.duration_minutes === 0 && (leg.cost_pln !== 0 || leg.transfers !== 0)) return false;
      return rejectionReasons(leg, query, { budgetCents: budget, allowUnknown: allowUnknownTransport,
        verifyAccessibility: options.requireVerifiedAccessibleRoutes === true, carAt: pointKey(from), bikeAt: pointKey(from) }).length === 0;
    });
    // An unresolved journey is a suggestion with an explicit gap in the timeline.
    // Never use it to replace a rejected route or to promise a requested route constraint.
    if (allowUnverifiedJourney && !supplied.length && earliest < deadline && (!hasCoordinates(from) || !hasCoordinates(to))) {
      eligible.push(null);
    }
    return { query, all, eligible };
  }

  function extend(prev: State | null, candidate: Candidate, leg: TransitItem | null, query: TravelQuery, alternatives: TransitItem[]): State | null {
    const carAt = prev ? prev.carAt : prefs.car_available === true ? pointKey(origin) : null;
    const visits = prev?.visits ?? 0n;
    if (visits & candidate.visit) return null;
    const bikeAt = prev ? prev.bikeAt : prefs.has_bike_or_scooter ? pointKey(origin) : null;
    const cycling = leg !== null && modeGroup(leg) === 'bicycle';
    if (cycling && (bikeAt === null || bikeAt !== pointKey(query.from))) return null;
    const driving = leg !== null && modeGroup(leg) === 'car';
    if (driving && (carAt === null || carAt !== pointKey(query.from))) return null;
    const routeCost = moneyCents(leg?.cost_pln);
    const cost = (prev?.cost ?? 0) + (candidate.cents ?? 0) + (routeCost ?? 0);
    const minimumCost = (prev?.minimumCost ?? 0) + candidate.minimumCents + (routeCost ?? 0);
    if (!Number.isSafeInteger(minimumCost) || minimumCost > budget) return null;
    const unknown = candidate.cents === null || routeCost === null;
    const alreadyCovered = prev?.covered ?? 0n;
    const addedCost = (candidate.cents ?? 0) + (routeCost ?? 0);
    const idle = prev ? Math.max(0, candidate.start - prev.last.end - (leg?.duration_minutes ?? 0)) : 0;
    const score = (prev?.score ?? 0) + candidate.baseScore + bits(candidate.mask & ~alreadyCovered) * 5 -
      (leg ? leg.duration_minutes * 0.09 : 5) - Math.min(idle, 240) * 0.015 - (budget ? 2 * addedCost / budget : 0) - (leg && routeCost === null ? 4 : 0);
    return { minimumCost, visits: visits | candidate.visit, bikeAt: cycling ? pointKey(query.to) : leg ? bikeAt : null, last: candidate, previous: prev, leg, cost, unknown: (prev?.unknown ?? false) || unknown,
      score, covered: alreadyCovered | candidate.mask, count: (prev?.count ?? 0) + 1,
      travelMinutes: (prev?.travelMinutes ?? 0) + (leg?.duration_minutes ?? 0),
      carAt: driving ? pointKey(query.to) : leg ? carAt : null, query, alternatives };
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
      .filter(j => endingAt[j]!.some(state => !(state.visits & next.visit)) && candidates[j]!.end <= next.start)
      .sort((a, b) => bits(endingAt[b]![0]!.covered | next.mask) - bits(endingAt[a]![0]!.covered | next.mask) || candidates[b]!.end - candidates[a]!.end ||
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
  const first = path[0];
  const planStart = first?.leg ? (first.leg.duration_minutes ? parseEventTime(first.leg.start_date_time)! : first.last.start) : start;
  let cursor = planStart;
  const addBreak = (until: number, note = 'Czas wolny / przerwa na odpoczynek.') => {
    if (until > cursor) timeline.push({ type: 'break', start_date_time: formatTime(cursor), end_date_time: formatTime(until), note });
    cursor = until;
  };
  for (const state of path) {
    const { leg, last } = state;
    if (leg && leg.duration_minutes > 0) {
      addBreak(parseEventTime(leg.start_date_time)!);
      timeline.push(leg);
      cursor = parseEventTime(leg.end_date_time)!;
    }
    addBreak(last.start, leg ? undefined : 'Dojazd do sprawdzenia. Brak współrzędnych do wyznaczenia trasy, czasu i kosztu przejazdu.');
    const { tags: _tags, activity_id: _activityId, id: _sourceId, location: internalLocation, ...event } = last.event;
    const {city: _city, ...location} = internalLocation;
    const activity: ActivityItem = { ...event, location: { ...location, distance_from_start_km: last.distance === null ? null : Math.round(last.distance * 10) / 10 } };
    timeline.push(activity);
    cursor = last.end;
  }
  const transportConnections: TransportConnection[] = [];
  if (options.includeTransportOptions) for (let i = 0; i < path.length; i++) {
    const state = path[i]!;
    const selected = state.leg as TransportOption | null;
    if (!selected?.id) continue; // Legacy synchronous providers have no route details.
    const carAt = state.previous ? state.previous.carAt : prefs.car_available === true ? pointKey(origin) : null;
    const bikeAt = state.previous ? state.previous.bikeAt : prefs.has_bike_or_scooter ? pointKey(origin) : null;
    const replacementBudget = budget - ((best?.minimumCost ?? 0) - (moneyCents(selected.cost_pln) ?? 0));
    transportConnections.push({
      id: `connection_${i}`, from_activity_index: i === 0 ? null : i - 1, to_activity_index: i,
      from: state.query.from, to: state.query.to, earliest_departure: state.query.earliest_departure,
      arrive_by: state.query.arrive_by, selected_option_id: selected.id,
      options: state.alternatives.filter((leg): leg is TransportOption => 'id' in leg).map(leg => {
        const reasons = rejectionReasons(leg, state.query, { budgetCents: Math.max(0, replacementBudget),
          allowUnknown: allowUnknownTransport, verifyAccessibility: options.requireVerifiedAccessibleRoutes === true, carAt, bikeAt });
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
      total_duration_minutes: cursor - planStart,
    },
    timeline,
  };
  return { hash: planHash({ request, ...response }), ...response };
}


/** Backward-compatible synchronous API. No network calls are made here. */
export function buildPlan(request: PlanRequest, events: readonly unknown[], options: PlannerOptions = {}): PlannerResult {
  if (!Array.isArray(events)) throw new TypeError('Wydarzenia muszą być tablicą.');
  const feed = normalizedFeed(events);
  const resolver = createAddressResolver(feed);
  const start = request?.user_context?.start_location;
  if (start && !hasCoordinates(start)) request = {...request, user_context:{...request.user_context,
    start_location:localize(start,resolver.lookupLocal(start.query, start.city))}};
  for (const e of feed) if (!hasCoordinates(e.location)) e.location = localize(e.location, resolver.lookupLocal(e.location.address, e.location.city));
  const provider = options.travelProvider ?? createWalkingProvider(options);
  const search = planSearch(request, feed, options);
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
  constructor(message: string, readonly code: 'ROUTING_UNAVAILABLE' | 'GTFS_DATE_UNAVAILABLE' = 'ROUTING_UNAVAILABLE') {
    super(message); this.name = 'RoutingUnavailableError';
  }
}

/** Same search and filtering as buildPlan(), now with asynchronous route alternatives.
 * Queries are made once per reachable graph edge, not once per beam state.
 * The provider parallelizes modes and caches/deduplicates in-flight HTTP requests. */
export async function buildPlanAsync(request: PlanRequest, events: readonly unknown[], options: AsyncPlannerOptions): Promise<PlannerResult> {
  if (!options || typeof options.travelProvider !== 'function') throw new TypeError('An async travelProvider is required');
  const { travelProvider, addressResolver, ...rest } = options;
  const maxQueries = options.maxRoutingQueries ?? 1000;
  if (!Number.isSafeInteger(maxQueries) || maxQueries < 1) throw new RangeError('Invalid maxRoutingQueries');
  const settings = { ...rest, arrivalBufferMinutes: rest.arrivalBufferMinutes ?? 3,
    requireVerifiedAccessibleRoutes: rest.requireVerifiedAccessibleRoutes ?? true, includeTransportOptions:true };
  // Validate request and dates before touching external services.
  planSearch(request, [], settings).next();
  if (!Array.isArray(events)) throw new TypeError('Wydarzenia muszą być tablicą.');
  const ctx = request.user_context;
  const date = ctx.date.split('-').reverse().join('.');
  assertNoClockChange(date + ' ' + ctx.time_window.start, date + ' ' + ctx.time_window.end);
  const feed = normalizedFeed(events);
  const interests = normalizeStrings(ctx.tags);
  const windowEnd = parseRequestTime(ctx.date, ctx.time_window.end)!;
  const windowStart = parseRequestTime(ctx.date, ctx.time_window.start)!;
  const day = feed.filter(e => parseEventTime(e.start_date_time)! < windowEnd &&
    parseEventTime(e.end_date_time)! > windowStart &&
    (!interests.length || interestMask(e, interests) !== 0n));
  const prepared = await resolveDay(request, day, addressResolver ?? createAddressResolver(feed));
  const search = planSearch(prepared.request, prepared.events, settings);
  let step = search.next();
  let outage: RoutingUnavailableError | null = null;
  const warnings = new Set<string>();
  let queries = 0;
  while (!step.done) {
    if (++queries > maxQueries) throw new RangeError('Too many routing queries. Narrow the event set or raise maxRoutingQueries explicitly.');
    let result;
    try { result = await travelProvider(step.value); }
    catch (error) {
      outage = new RoutingUnavailableError('Routing provider failed: ' + String(error));
      warnings.add(outage.message);
      if (options.failOnRoutingError === true) throw outage;
      step = search.next(null);
      continue;
    }
    const outsideService = result.modes.some(m => m.mode === 'transit' && m.status !== 'ok' && m.codes.includes('OUTSIDE_SERVICE_PERIOD'));
    const errors = result.modes.filter(mode => mode.status === 'error');
    for (const warning of result.warnings) warnings.add(warning);
    if (outsideService || errors.length) {
      outage = outsideService && !errors.length
        ? new RoutingUnavailableError('Date outside transit service period.', 'GTFS_DATE_UNAVAILABLE')
        : new RoutingUnavailableError('Routing unavailable for: ' + errors.map(x => x.mode).join(', '));
      if (options.failOnRoutingError === true) throw outage;
    }
    step = search.next((outsideService || errors.length) && !result.options.length ? null : result.options);
  }
  if (outage && !step.value.summary.activities_count && options.failOnRoutingError !== false) throw outage;
  const estimatedCosts = step.value.timeline.some(item => item.type === 'transit' && 'cost_is_estimate' in item && item.cost_is_estimate === true);
  return { ...step.value, summary: { ...step.value.summary, has_estimated_transport_costs: estimatedCosts,
    budget_confirmed: !step.value.summary.has_unknown_prices && !estimatedCosts },
    routing: { provider: 'opentripplanner', warnings: [...new Set([...(step.value.routing?.warnings ?? []), ...warnings])], queries } };
}
