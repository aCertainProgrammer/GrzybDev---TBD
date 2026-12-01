// A civil minute is a calendar/clock value, encoded using UTC solely for arithmetic.
// No conversion to server timezone: both the request and scraper dates are Warsaw local times.
function civilMinute(y: number, m: number, d: number, h: number, min: number): number | null {
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59) return null;
  const date = new Date(Date.UTC(y, m - 1, d, h, min));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.getTime() / 60_000;
}

export function parseEventTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  return civilMinute(Number(match[3]), Number(match[2]), Number(match[1]), Number(match[4]), Number(match[5]));
}

export function parseRequestTime(date: string, time: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const clock = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match || !clock) return null;
  return civilMinute(Number(match[1]), Number(match[2]), Number(match[3]), Number(clock[1]), Number(clock[2]));
}

export function formatTime(minute: number): string {
  const date = new Date(minute * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}
