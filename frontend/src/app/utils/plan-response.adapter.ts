import {
  BackendPlanResponse,
  BackendTimelineStep,
  PlanB,
  PlanResponse,
  TimelineStep,
} from '../models/plan.model';

function invalid(path: string): never {
  throw new Error(`Invalid backend plan: ${path}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(path);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string): string {
  return typeof value === 'string' ? value : invalid(path);
}

function nonEmpty(value: unknown, path: string): string {
  const result = text(value, path);
  return result.trim() ? result : invalid(path);
}

function numeric(value: unknown, path: string): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : invalid(path);
}

function count(value: unknown, path: string): number {
  const result = numeric(value, path);
  return Number.isInteger(result) && result >= 0 ? result : invalid(path);
}

function bool(value: unknown, path: string): boolean {
  return typeof value === 'boolean' ? value : invalid(path);
}

function nullable<T>(
  value: unknown, path: string, parse: (value: unknown, path: string) => T,
): T | null {
  return value === null ? null : parse(value, path);
}

function url(value: unknown, path: string): string {
  const result = nonEmpty(value, path);
  try {
    const parsed = new URL(result);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return result;
  } catch { /* Invalid URL; report the field below. */ }
  return invalid(path);
}

function dateTime(value: unknown, path: string): string {
  const result = text(value, path);
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) ((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(result);
  if (!match) return invalid(path);
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    return invalid(path);
  }
  // Preserve the server's wall-clock string; do not convert it to browser time.
  return result;
}

function parsePlanB(value: unknown, path: string): PlanB | null {
  if (value === undefined || value === null) return null;
  const p = record(value, path);
  return {
    title: nonEmpty(p['title'], `${path}.title`),
    reason: nullable(p['reason'], `${path}.reason`, text),
    location_name: nullable(p['location_name'], `${path}.location_name`, text),
    cost_display: nullable(p['cost_display'], `${path}.cost_display`, text),
    source_url: url(p['source_url'], `${path}.source_url`),
  };
}

function parseStep(value: unknown, index: number): BackendTimelineStep {
  const path = `timeline[${index}]`;
  const step = record(value, path);
  const base = {
    start_date_time: dateTime(step['start_date_time'], `${path}.start_date_time`),
    end_date_time: dateTime(step['end_date_time'], `${path}.end_date_time`),
  };
  switch (step['type']) {
    case 'break':
      return { ...base, type: 'break', note: nullable(step['note'], `${path}.note`, text) };
    case 'transit':
      return {
        ...base, type: 'transit',
        mode: nullable(step['mode'], `${path}.mode`, text),
        line: nullable(step['line'], `${path}.line`, text),
        from_stop: nullable(step['from_stop'], `${path}.from_stop`, text),
        to_stop: nullable(step['to_stop'], `${path}.to_stop`, text),
        transfers: nullable(step['transfers'], `${path}.transfers`, count),
        duration_minutes: nullable(step['duration_minutes'], `${path}.duration_minutes`, numeric),
      };
    case 'activity': {
      const l = record(step['location'], `${path}.location`);
      const c = record(step['cost'], `${path}.cost`);
      const a = record(step['accessibility'], `${path}.accessibility`);
      const s = record(step['source'], `${path}.source`);
      const lat = nullable(l['lat'], `${path}.location.lat`, numeric);
      const lng = nullable(l['lng'], `${path}.location.lng`, numeric);
      if (lat !== null && Math.abs(lat) > 90) invalid(`${path}.location.lat`);
      if (lng !== null && Math.abs(lng) > 180) invalid(`${path}.location.lng`);
      return {
        ...base, type: 'activity',
        title: nonEmpty(step['title'], `${path}.title`),
        category: nullable(step['category'], `${path}.category`, text),
        description: nullable(step['description'], `${path}.description`, text),
        location: {
          name: nullable(l['name'], `${path}.location.name`, text),
          address: nullable(l['address'], `${path}.location.address`, text),
          district: nullable(l['district'], `${path}.location.district`, text),
          lat, lng,
          distance_from_start_km: nullable(l['distance_from_start_km'], `${path}.location.distance_from_start_km`, numeric),
        },
        cost: {
          amount_pln: nullable(c['amount_pln'], `${path}.cost.amount_pln`, numeric),
          display: nullable(c['display'], `${path}.cost.display`, text),
        },
        is_indoor: nullable(step['is_indoor'], `${path}.is_indoor`, bool),
        accessibility: {
          step_free_access: nullable(a['step_free_access'], `${path}.accessibility.step_free_access`, bool),
          elevator: nullable(a['elevator'], `${path}.accessibility.elevator`, bool),
          accessible_toilet: nullable(a['accessible_toilet'], `${path}.accessibility.accessible_toilet`, bool),
          induction_loop: nullable(a['induction_loop'], `${path}.accessibility.induction_loop`, bool),
        },
        source: {
          name: nullable(s['name'], `${path}.source.name`, text),
          url: url(s['url'], `${path}.source.url`),
        },
        plan_b: parsePlanB(step['plan_b'], `${path}.plan_b`),
      };
    }
    default: return invalid(`${path}.type`);
  }
}

function parseResponse(value: unknown): BackendPlanResponse {
  const p = record(value, 'response');
  const w = record(p['weather'], 'weather');
  const s = record(p['summary'], 'summary');
  const timeline = p['timeline'];
  if (!Array.isArray(timeline)) return invalid('timeline');
  return {
    hash: nonEmpty(p['hash'], 'hash'),
    weather: {
      condition: nullable(w['condition'], 'weather.condition', text),
      temperature_c: nullable(w['temperature_c'], 'weather.temperature_c', numeric),
      description: nullable(w['description'], 'weather.description', text),
      indoor_recommended: nullable(w['indoor_recommended'], 'weather.indoor_recommended', bool),
    },
    summary: {
      estimated_cost_pln: nullable(s['estimated_cost_pln'], 'summary.estimated_cost_pln', numeric),
      has_unknown_prices: bool(s['has_unknown_prices'], 'summary.has_unknown_prices'),
      activities_count: count(s['activities_count'], 'summary.activities_count'),
      total_duration_minutes: count(s['total_duration_minutes'], 'summary.total_duration_minutes'),
    },
    timeline: timeline.map(parseStep),
  };
}

export function adaptPlanResponse(value: unknown): PlanResponse {
  const plan = parseResponse(value);
  const timeline: TimelineStep[] = plan.timeline.map((step, index) => {
    const base = {
      id: `${plan.hash}:step:${index + 1}`,
      start_time: step.start_date_time.slice(11),
      end_time: step.end_date_time.slice(11),
    };
    if (step.type === 'activity') {
      return { ...step, ...base, plan_b: step.plan_b ?? null };
    }
    return { ...step, ...base };
  });
  return { ...plan, timeline };
}
