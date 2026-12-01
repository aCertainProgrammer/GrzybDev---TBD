import { formatTime, parseEventTime } from './time.js';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
function parts(epoch: number): Record<string, number> {
  const result: Record<string, number> = {};
  for (const p of formatter.formatToParts(new Date(epoch))) {
    if (p.type !== 'literal') result[p.type] = Number(p.value);
  }
  return result;
}
function localEpoch(epoch: number): number {
  const p = parts(epoch);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}
/** Civil Warsaw time -> instant. Reject ambiguous/nonexistent DST times. */
export function warsawInstant(value: string): number {
  const civil = parseEventTime(value);
  if (civil === null) throw new RangeError(`Invalid Warsaw time: ${value}`);
  const wall = civil * 60_000;
  const candidates = new Set<number>();
  for (const hours of [-24, -12, 0, 12, 24]) {
    const sample = wall + hours * 3_600_000;
    const offset = localEpoch(sample) - sample;
    const instant = wall - offset;
    if (localEpoch(instant) === wall) candidates.add(instant);
  }
  if (candidates.size !== 1) throw new RangeError(`Ambiguous or nonexistent Warsaw time: ${value}`);
  return [...candidates][0]!;
}
export function instantIso(epoch: number): string {
  if (!Number.isFinite(epoch)) throw new RangeError('Invalid instant');
  return new Date(epoch).toISOString();
}
export function parseInstant(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : null;
}
/** Round outwards when adapting second-precision API times to the minute contract. */
export function instantToCivil(epoch: number, rounding: 'floor' | 'ceil' = 'floor'): string {
  const rounded = Math[rounding](epoch / 60_000) * 60_000;
  return formatTime(localEpoch(rounded) / 60_000);
}
export function assertNoClockChange(start: string, end: string): void {
  const a = warsawInstant(start), b = warsawInstant(end);
  const civilMinutes = parseEventTime(end)! - parseEventTime(start)!;
  if ((b - a) / 60_000 !== civilMinutes) {
    throw new RangeError('A plan spanning a DST clock change is not supported by the minute-based API.');
  }
}
