import type { ActivityItem, BreakItem, PlannerResult, PlanResponse, PlanTransitItem, TransitItem } from './types.js';
import type { RouteStep } from './transport-types.js';
import { formatTime, parseEventTime } from './time.js';
import { instantToCivil, parseInstant } from './zone.js';

type PublicTimeline = PlanResponse['timeline'];

// Always project nested objects explicitly. Spreading an internal object would
// expose routing metadata again when a provider adds a field in the future.
function activity(item: ActivityItem): ActivityItem {
  return {
    type: 'activity',
    start_date_time: item.start_date_time,
    end_date_time: item.end_date_time,
    title: item.title,
    category: item.category ?? null,
    description: item.description ?? null,
    location: {
      name: item.location.name ?? null,
      address: item.location.address ?? null,
      district: item.location.district ?? null,
      lat: item.location.lat ?? null,
      lng: item.location.lng ?? null,
      distance_from_start_km: item.location.distance_from_start_km ?? null,
    },
    cost: { amount_pln: item.cost.amount_pln ?? null, display: item.cost.display },
    is_indoor: item.is_indoor ?? null,
    accessibility: {
      step_free_access: item.accessibility.step_free_access ?? null,
      elevator: item.accessibility.elevator ?? null,
      accessible_toilet: item.accessibility.accessible_toilet ?? null,
      induction_loop: item.accessibility.induction_loop ?? null,
    },
    source: { name: item.source.name ?? null, url: item.source.url },
  };
}

function rest(item: BreakItem): BreakItem {
  return {
    type: 'break', start_date_time: item.start_date_time,
    end_date_time: item.end_date_time, note: item.note,
  };
}

function transit(item: TransitItem): PlanTransitItem {
  return {
    type: 'transit',
    start_date_time: item.start_date_time,
    end_date_time: item.end_date_time,
    mode: item.mode,
    line: item.line ?? null,
    from_stop: item.from_stop ?? null,
    to_stop: item.to_stop ?? null,
    transfers: item.transfers ?? null,
    duration_minutes: item.duration_minutes,
  };
}

function invalidSteps(): never {
  // Internal provider/adapter error, not a bad HTTP request from the user.
  throw new Error('Invalid internal transport steps; cannot serialize a reliable timeline.');
}

/** The original contract has no steps[]. Expose individual rides/walks as
 * transit rows and waiting as breaks, so each tram keeps its own line and times.
 * Internal boundaries are floored together, final arrival is rounded up. This
 * preserves ordering and avoids independently-rounded, overlapping rows. A
 * sub-minute leg may have duration_minutes=0; it is retained, never hidden. */
function journey(item: TransitItem): PublicTimeline {
  if (!('steps' in item)) return [transit(item)];
  if (!Array.isArray(item.steps)) return invalidSteps();
  if (item.steps.length === 0) return [transit(item)];
  const steps = item.steps as RouteStep[];
  const start = parseEventTime(item.start_date_time), end = parseEventTime(item.end_date_time);
  if (start === null || end === null || end < start) return invalidSteps();

  const output: PublicTimeline = [];
  let cursor = start;
  let previousInstant: number | null = null;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (!step || typeof step.mode !== 'string' || !step.mode || !step.from || !step.to) return invalidSteps();
    const from = parseInstant(step.start_time), to = parseInstant(step.end_time);
    if (from === null || to === null || to < from || previousInstant !== null && from < previousInstant) return invalidSteps();
    const a = parseEventTime(instantToCivil(from, 'floor'))!;
    const b = parseEventTime(instantToCivil(to, i === steps.length - 1 ? 'ceil' : 'floor'))!;
    if (a < cursor || b < a || b > end || i === 0 && a !== start || i === steps.length - 1 && b !== end) return invalidSteps();
    if (a > cursor) {
      output.push({ type: 'break', start_date_time: formatTime(cursor), end_date_time: formatTime(a),
        note: `Oczekiwanie na polaczenie: ${step.from.name ?? 'brak danych'}.` });
    }
    if (step.mode === 'wait') {
      if (b > a) output.push({ type: 'break', start_date_time: formatTime(a), end_date_time: formatTime(b),
        note: `Oczekiwanie na polaczenie: ${step.from.name ?? 'brak danych'}.` });
    } else {
      output.push({
        type: 'transit', start_date_time: formatTime(a), end_date_time: formatTime(b),
        mode: step.mode, line: step.line ?? null,
        from_stop: step.from.name ?? null, to_stop: step.to.name ?? null,
        // A single vehicle/walk leg contains no transfers. The full journey's transfer count is internal; the public
        // contract has only this leg-level transfers field.
        transfers: 0, duration_minutes: b - a,
      });
    }
    previousInstant = to;
    cursor = b;
  }
  return output;
}

/** Public contract adapter used by HTTP and both CLI entrypoints.
 * It does not invent weather, prices, accessibility, routes or events.
 * The result is a detached, field-by-field projection, not the internal object. */
export function toPlanResponse(result: PlannerResult): PlanResponse {
  const timeline: PublicTimeline = [];
  for (const item of result.timeline) {
    switch (item.type) {
      case 'activity': timeline.push(activity(item)); break;
      case 'break': timeline.push(rest(item)); break;
      case 'transit': timeline.push(...journey(item)); break;
      default: throw new Error('Unsupported internal timeline item.');
    }
  }
  return {
    hash: result.hash,
    weather: {
      condition: result.weather.condition ?? null,
      temperature_c: result.weather.temperature_c ?? null,
      description: result.weather.description,
      indoor_recommended: result.weather.indoor_recommended ?? null,
    },
    summary: {
      estimated_cost_pln: result.summary.estimated_cost_pln,
      has_unknown_prices: result.summary.has_unknown_prices,
      activities_count: result.summary.activities_count,
      total_duration_minutes: result.summary.total_duration_minutes,
    },
    timeline,
  };
}
