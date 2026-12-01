import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HtmlExtractor } from '../src/dom.js';
import { collect } from '../src/runner.js';
import { BASE, eventId } from '../src/listing.js';
import { emptyDetail } from '../src/parser.js';
import { makeWindow } from '../src/dates.js';
import { boundedLimit } from '../src/limits.js';
import type { RawListing, RawDetail } from '../src/types.js';
import type { Transport } from '../src/http.js';
import type { ProgressUpdate } from '../src/progress.js';

// A deterministic extractor for orchestration tests; real HTML parsing is covered
// separately by regression.test.ts and runner.test.ts with the actual fixtures.
class RawExtractor extends HtmlExtractor {
  constructor() { super('python'); }
  override listing(html: string): RawListing { return JSON.parse(html) as RawListing; }
  override detail(html: string): RawDetail { return JSON.parse(html) as RawDetail; }
}
const extractor = new RawExtractor();
const opts = { window: makeWindow('2026-12-01', 5), includeSubevents: true, venues: [], maxEvents: 30, maxDetails: 30, hydrateDates: false, listingFallback: true, maxHydrationRequests: 30 };
const urlFor = (id: number) => `https://jestemzgdanska.pl/pl/wydarzenia/test-${id}?dataFiltra=2026-12-01`;
function listing(count: number, reported = count): RawListing {
  return {
    cards: Array.from({ length: count }, (_, n) => ({
      href: urlFor(n + 100), aria: `Wydarzenie: Koncert ${n}, Kiedy? 2026-12-01 12:00, Gdzie? Testowa ${n + 1}`,
      title: `Koncert ${n}`, datebox: '', place: `Testowa ${n + 1}`, tags: ['Srodmiescie'], amenities: [], description: '', classes: '',
    })), scripts: ["$.post('n-filtruj-wydarzenia?ajax', {});"], countText: `Liczba wydarzen spelniajacych kryteria: ${reported}.`,
    base: '', inputs: [], selects: [],
  };
}
function detail(url: string): RawDetail {
  return { ...emptyDetail(), title: `Koncert ${eventId(url)}`, gadresId: eventId(url)!, ogUrl: url,
    sections: [{ label: 'Data wydarzenia', content: '1 grudnia 2026 Godzina: 12:00 do 13:00' }] };
}
function transport(raw: RawListing, build = detail) {
  const calls: string[] = [];
  const client: Transport = { async request(url) {
    calls.push(url);
    return { url, cached: false, html: JSON.stringify(url.includes('/test-') ? build(url) : raw) };
  } };
  return { calls, client };
}

test('limit: 100 source events yield only 30 records and 30 detail requests', async () => {
  const t = transport(listing(100)), progress: ProgressUpdate[] = [];
  const r = await collect({ ...opts, onProgress: p => progress.push(p) }, extractor, t.client);
  assert.equal(r.events.length, 30); assert.equal(r.report.detail_requests, 30);
  assert.equal(r.report.source_events_processed, 30); assert.equal(r.report.source_events_unprocessed, 70);
  assert.equal(r.report.stop_reason, 'event_limit'); assert.equal(r.report.collection_complete, false);
  assert.equal(t.calls.filter(u => u.includes('/test-')).length, 30);
  assert.ok(!t.calls.some(u => u.includes('pokazWszystkie')));
  assert.ok(progress.some(p => p.stage === 'details' && p.completed === 30));
});
test('limit: 40 sessions from a single detail are deduplicated then cut to 30', async () => {
  const t = transport(listing(10), url => ({ ...detail(url),
    sections: [{ label: 'Data wydarzenia', content: '1 grudnia 2026 Godzina: 12:00' }],
    nextDates: Array.from({ length: 40 }, (_, n) => `2026-12-01 12:${String(n).padStart(2, '0')}`),
  }));
  const r = await collect(opts, extractor, t.client);
  assert.equal(r.events.length, 30); assert.equal(r.report.detail_requests, 1);
  assert.equal(r.report.events_omitted_by_limit, 10); assert.equal(r.report.source_events_unprocessed, 9);
  assert.equal(r.report.audits.length, 30); assert.equal(r.rejected.length, 0);
  assert.equal(r.events.at(-1)!.start_date_time, '01.12.2026 12:29');
});
test('limit: duplicate sessions do not exhaust the record quota', async () => {
  const t = transport(listing(2), url => ({ ...detail(url), nextDates: Array(50).fill('2026-12-01 12:00') as string[] }));
  const r = await collect(opts, extractor, t.client);
  assert.equal(r.events.length, 2); assert.equal(r.report.detail_requests, 2); assert.equal(r.report.event_limit_reached, false);
});
test('limit: rejected records do not exhaust the result quota', async () => {
  const t = transport(listing(5), url => eventId(url) === '100' ? { ...detail(url), gadresId: 'wrong' } : detail(url));
  const r = await collect({ ...opts, maxEvents: 2 }, extractor, t.client);
  assert.equal(r.events.length, 2); assert.equal(r.report.detail_requests, 3); assert.equal(r.rejected.length, 1);
});
test('limit: failed HTTP pages still advance progress and can recover the card', async () => {
  const raw = listing(10), states: ProgressUpdate[] = [];
  const client: Transport = { async request(url) {
    if (url.includes('/test-')) throw new Error('HTTP_503');
    return { url, cached: false, html: JSON.stringify(raw) };
  } };
  const r = await collect({ ...opts, maxEvents: 3, onProgress: p => states.push(p) }, extractor, client);
  assert.equal(r.events.length, 3); assert.equal(r.report.fetch_errors, 3); assert.equal(r.report.listing_fallbacks, 3);
  assert.ok(states.some(s => s.stage === 'details' && s.completed === 3 && s.errors === 3));
});
test('limit: hydration and main detail fetches share a hard 200-request budget', async () => {
  const t = transport(listing(200), url => ({ ...detail(url), title: `Wystawa ${eventId(url)}`,
    sections: [{ label: 'Data wydarzenia', content: '2 grudnia 2026 Godzina: 12:00' }],
  }));
  const r = await collect({ ...opts, maxEvents: 200, maxDetails: 200, maxHydrationRequests: 200, hydrateDates: true }, extractor, t.client);
  assert.equal(r.report.detail_requests, 200); assert.ok(r.report.hydration_requests > 0);
  assert.ok(r.report.listing_fallbacks > 0); assert.ok(r.events.length <= 200);
  assert.equal(t.calls.filter(u => u.includes('/test-')).length, 200);
});
test('limit: --max-details lower than 30 is applied before detail I/O', async () => {
  const t = transport(listing(50));
  const r = await collect({ ...opts, maxDetails: 3 }, extractor, t.client);
  assert.equal(r.report.detail_pages, 3); assert.equal(r.events.length, 3); assert.equal(r.report.stop_reason, 'detail_limit');
});
test('limit: invalid library options fail before any transport call', async () => {
  const t = transport(listing(2));
  await assert.rejects(collect({ ...opts, maxEvents: 201 }, extractor, t.client), /maxEvents/);
  await assert.rejects(collect({ ...opts, maxDetails: 201 }, extractor, t.client), /maxDetails/);
  await assert.rejects(collect({ ...opts, maxHydrationRequests: 201 }, extractor, t.client), /maxHydrationRequests/);
  assert.equal(t.calls.length, 0);
  assert.throws(() => boundedLimit(1.5, 30, 1, 30, 'test'));
});
test('limit: no GAK/UG source appears in transport calls or exported records', async () => {
  const raw = listing(2); raw.cards[0]!.href = 'https://gak.gda.pl/test-100'; raw.cards[1]!.href = 'https://ug.edu.pl/news/pl/event/test-101';
  // Include one real JZG card so an unrecognized listing is not mistaken for zero.
  raw.cards.push(listing(1).cards[0]!);
  const t = transport(raw);
  const r = await collect(opts, extractor, t.client);
  assert.equal(r.events.length, 1); assert.ok(t.calls.every(u => new URL(u).hostname === new URL(BASE).hostname));
  assert.ok(r.events.every(e => new URL(e.source.url).hostname === 'jestemzgdanska.pl'));
});

test('limit: new default allows 200 records, details and no more event pages',async()=>{const t=transport(listing(250));const r=await collect({...opts,maxEvents:undefined,maxDetails:200,maxHydrationRequests:200},extractor,t.client);assert.equal(r.events.length,200);assert.equal(r.report.detail_requests,200);assert.equal(r.report.limits.max_events_per_url,200);assert.equal(r.report.source_events_unprocessed,50);});
