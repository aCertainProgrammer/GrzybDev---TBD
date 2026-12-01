/** Hard safety ceilings for the each enabled listing/source URL. */
export const MAX_EVENTS_PER_URL = Number.MAX_SAFE_INTEGER; // No output-record cap; HTTP requests remain bounded at 200.
export const MAX_DETAILS_PER_URL = 200;
export const MAX_EVENT_PAGE_REQUESTS = 200;

export function boundedLimit(value: number | undefined, fallback: number, min: number, max: number, name: string): number {
  const result = value ?? fallback;
  if (!Number.isInteger(result) || result < min || result > max) {
    throw new Error(`${name}: expected an integer ${min}..${max}, got ${result}`);
  }
  return result;
}
