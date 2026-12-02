import { normalizeTag } from './events.js';
import { addressKey, streetAddress } from './addresses.js';
import type { ActivityEvent } from './types.js';

const words = (s: string) => normalizeTag(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function offerIdentity(e: ActivityEvent) {
  const title = words(e.title);
  const labels = words([e.category,...e.tags].join(' '));
  const venue = words(e.location.name ?? '');
  const host = new URL(e.source.url).hostname.replace(/^www\./,'');
  const descriptors = labels + ' ' + title;
  const otherKind = /\b(koncert|warsztat\w*|wystaw\w*|spektakl)\b/.exec(title) ??
    /\b(koncert|warsztat\w*|wystaw\w*|spektakl)\b/.exec(words(e.category ?? ''));
  const escape = /\b(escape ?rooms?|escape ?time|pokoj zagadek|pokoje zagadek)\b/;
  const cinema = /\b(kino|cinema|seans(?:y)?|film(?:y)?)\b/;
  let kind = words(e.category ?? '') || 'activity';
  if (escape.test(kind)) kind = 'escape-room';
  else if (cinema.test(kind)) kind = 'cinema';
  else if (otherKind) kind = otherKind[1]!;
  else if (escape.test(descriptors)) kind = 'escape-room';
  else if (cinema.test(descriptors)) kind = 'cinema';
  else if (escape.test(venue) || host === 'escapetime.pl') kind = 'escape-room';
  else if (/\b(kino|helios|multikino|cinema city)\b/.test(venue) || host === 'helios.pl') kind = 'cinema';
  const a = streetAddress(e.location.address, e.location.city);
  const place = a ? addressKey(a) :
    venue || (e.location.lat !== null && e.location.lng !== null ? [e.location.lat,e.location.lng].join(',') : host);
  const fingerprint = JSON.stringify([title, kind, place]);
  return {kind, fingerprint};
}

// A feed record can connect a publisher's stable ID to a spelling shared by a different source.
// Build the equivalence classes before shortlisting so all schedules of the selected offer survive.
export function groupOffers<T extends { offer: string; fingerprint: string }>(candidates: Iterable<T>): T[][] {
  const parent = new Map<string,string>();
  function root(key: string) {
    let next = parent.get(key);
    while (next !== undefined && next !== key) {
      const grandparent = parent.get(next) ?? next;
      parent.set(key, grandparent);
      key = grandparent;
      next = parent.get(key);
    }
    return key;
  }
  const records = [...candidates];
  for (const c of records) {
    const id = root(c.offer), signature = root(c.fingerprint);
    if (id !== signature) parent.set(signature, id);
  }
  const groups = new Map<string,T[]>();
  for (const c of records) {
    const id = root(c.offer);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(c);
  }
  return [...groups.values()];
}

export function roundRobin<T>(pools: T[][], limit: number): T[] {
  const chosen: T[] = [];
  for (let i = 0; chosen.length < limit; i++) {
    const before = chosen.length;
    for (const pool of pools) {
      if (pool[i] !== undefined) chosen.push(pool[i]!);
      if (chosen.length >= limit) break;
    }
    if (chosen.length === before) break;
  }
  return chosen;
}
