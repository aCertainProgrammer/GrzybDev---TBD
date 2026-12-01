import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HtmlExtractor } from '../src/dom.js';
import { universityListing, universityDetail, universityId, UNIVERSITIES } from '../src/university/dom.js';
import { blankUniversityDetail, parseUniversityEvent } from '../src/university/parser.js';
import { parseUniTime, slotsFromListing } from '../src/university/dates.js';
import { collectUniversity } from '../src/university/runner.js';
import { collectSources, parseSources } from '../src/multi-runner.js';
import { makeWindow } from '../src/dates.js';
import { HttpClient } from '../src/http.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const x = new HtmlExtractor((process.env.HTML_ENGINE ?? 'cheerio'));
const text = (source, id) => readFileSync(root + `fixtures/${source}/${id}.html`, 'utf8');
const listings = { ug: universityListing(x, text('ug', 'listing'), 'ug'), pg: universityListing(x, text('pg', 'listing'), 'pg') };
const cache = new Map();
function raw(source, id) { const key = source + id; if (!cache.has(key))
    cache.set(key, universityDetail(x, text(source, id), source)); return structuredClone(cache.get(key)); }
const card = (source, id) => listings[source].cards.find(c => universityId(new URL(c.href, UNIVERSITIES[source].url).href, source) === id);
const settings = { window: makeWindow('2026-11-01', 70), includeSubevents: true, venues: [] };
function parse(source, id) { const d = raw(source, id); return parseUniversityEvent(source, d, d.canonical, card(source, id), settings); }
test('UG listing: six cards from the event view, never menu or footer links', () => { assert.equal(listings.ug.cards.length, 6); assert.ok(listings.ug.cards.every(c => c.title && c.place)); });
test('PG listing: seven cards, dates and hour fields; categories filter is not an event', () => { assert.equal(listings.pg.cards.length, 7); assert.equal(card('pg', '4713').time, '16:00-19:00'); });
for (const id of ['10881', '10894', '11040', '11054', '11093', '11113'])
    test(`UG real fixture ${id} is parsed with an actual venue`, () => { const r = parse('ug', id); assert.equal(r.rejected.length, 0); assert.equal(r.events.length, id === '10894' ? 2 : 1); assert.ok(raw('ug', id).title); assert.ok(r.events.every(e => e.location.name || e.location.address)); });
for (const id of ['4674', '4675', '4713', '4731', '4735', '4736'])
    test(`PG real fixture ${id} keeps visible hours and actual location`, () => { const r = parse('pg', id); assert.equal(r.rejected.length, 0); assert.equal(r.events.length, 1); assert.ok(r.events.every(e => !e.start_date_time?.endsWith('00:00'))); });
test('UG duplicate class attributes tolerated; title can be read without a listing fallback', () => { const d = raw('ug', '11054'); const r = parseUniversityEvent('ug', d, d.canonical, undefined, settings); assert.equal(r.events[0].title, d.title); assert.ok(d.title.startsWith('Skill Sprint')); });
test('UG UTC attributes normalize to Warsaw only when visible time is missing', () => { assert.deepEqual(parseUniTime({ iso: '2026-12-02T09:00:00Z', text: '' }), { date: '2026-12-02', time: '10:00' }); assert.deepEqual(parseUniTime({ iso: '2026-07-02T08:00:00Z', text: '' }), { date: '2026-07-02', time: '10:00' }); });
test('UG visible structural time wins over an inconsistent UTC attribute', () => { const d = raw('ug', '11054'); d.groups[0].times[0].iso = '2026-12-02T07:00:00Z'; const r = parseUniversityEvent('ug', d, d.canonical, undefined, settings); assert.equal(r.events[0].start_date_time, '02.12.2026 10:00'); assert.ok(r.notices.some(n => n.code === 'TIME_ATTRIBUTE_CONFLICT')); });
test('UG MUG has two discrete dates, never a November-December continuous event', () => { const r = parse('ug', '10894'); assert.deepEqual(r.events.map(e => e.event_date), ['2026-11-25', '2026-12-16']); assert.ok(r.events.every(e => !e.event_end_date && e.end_date_time === null)); });
test('UG exhibition overlaps the five-day window but never gets invented daily hours', () => { const d = raw('ug', '10881'); const r = parseUniversityEvent('ug', d, d.canonical, undefined, { ...settings, window: makeWindow('2026-12-01', 5) }); assert.equal(r.events.length, 1); assert.equal(r.events[0].schedule_type, 'date_range'); assert.equal(r.events[0].event_end_date, '2026-12-14'); assert.equal(r.events[0].start_date_time, null); });
test('UG dates of publication and historic past talks are not dates of the event', () => { const r = parse('ug', '10894'); assert.ok(!r.events.some(e => e.event_date.startsWith('2026-10'))); });
test('UG free ticket is free; open lecture does not itself imply free entry', () => { assert.equal(parse('ug', '11054').events[0].cost.amount_pln, 0); assert.equal(parse('ug', '11040').events[0].cost.amount_pln, null); });
test('PG conference venue is Kunszt Wodny, not the generic JSON-LD campus', () => { const e = parse('pg', '4674').events[0]; assert.match(e.location.name, /Kunszcie/); assert.match(e.location.address, /Rakowym 11/); assert.ok(!e.location.address.includes('Narutowicza')); assert.equal(e.location.lat, null); });
test('PG congress uses ECS and 09:00-16:35 from dot-formatted header', () => { const e = parse('pg', '4675').events[0]; assert.match(e.location.name, /Solidarno/); assert.equal(e.location.address, null); assert.equal(e.start_date_time, '07.12.2026 09:00'); assert.equal(e.end_date_time, '07.12.2026 16:35'); assert.equal(e.duration_minutes, 455); });
test('PG range does not turn welcome reception/deadline/gala hours into main occurrences', () => { const r = parse('pg', '4674'); assert.equal(r.events.length, 1); assert.equal(r.events[0].event_date, '2026-12-03'); assert.equal(r.events[0].event_end_date, '2026-12-04'); assert.equal(r.events[0].start_date_time, null); assert.equal(r.audits[0].boundary_start, '03.12.2026 09:00'); });
test('PG retains room 205 and does not use university-wide geo coordinates', () => { const e = parse('pg', '4713').events[0]; assert.match(e.location.name, /205/); assert.match(e.location.address, /Narutowicza 11\/12/); assert.equal(e.location.lat, null); assert.equal(e.cost.amount_pln, null); });
test('missing physical venue is rejected even on a university website', () => { const d = raw('ug', '11054'); d.place = ''; const r = parseUniversityEvent('ug', d, d.canonical, undefined, settings); assert.equal(r.events.length, 0); assert.equal(r.rejected[0].code, 'MISSING_LOCATION'); });
test('UG listing fallback preserves confirmed date/place without guessing end', () => { const c = card('ug', '11054'); const r = parseUniversityEvent('ug', blankUniversityDetail(), new URL(c.href, UNIVERSITIES.ug.url).href, c, settings); assert.equal(r.events[0].start_date_time, '02.12.2026 10:00'); assert.equal(r.events[0].end_date_time, null); });
test('PG listing without detail venue is rejected; footer campus is never borrowed', () => { const c = card('pg', '4713'); const r = parseUniversityEvent('pg', blankUniversityDetail(), new URL(c.href, UNIVERSITIES.pg.url).href, c, settings); assert.equal(r.rejected[0].code, 'MISSING_LOCATION'); });
test('university HTML with no dates is rejected', () => { const d = blankUniversityDetail(); d.title = 'Test'; d.place = 'Gdansk, Testowa 1'; assert.equal(parseUniversityEvent('ug', d, 'https://ug.edu.pl/news/pl/event/100/test', undefined, settings).rejected[0].code, 'MISSING_DATE'); });
test('explicit Sopot rejected despite UG identity and a known street', () => { const d = raw('ug', '11054'); d.place = 'Uniwersytet Gdanski, Sopot, Armii Krajowej 1'; assert.equal(parseUniversityEvent('ug', d, d.canonical, undefined, settings).rejected[0].code, 'OUTSIDE_GDANSK'); });
test('different canonical event ID is rejected', () => { const d = raw('pg', '4713'); assert.equal(parseUniversityEvent('pg', d, 'https://pg.edu.pl/wydarzenia/1234-test', undefined, settings).rejected[0].code, 'IDENTITY_MISMATCH'); });
test('abbreviated UG listing range has two dates and MUG enumeration has two slots', () => { assert.equal(slotsFromListing('05 lis - 14 gru 2026', '')[0].date, '2026-11-05'); assert.equal(slotsFromListing('25 lis 2026 17:30, 16 gru 2026 17:30', '').length, 2); });
const opts = { ...settings, window: makeWindow('2026-12-01', 5), maxDetails: 200, maxEvents: 200, maxHydrationRequests: 200, hydrateDates: false, listingFallback: true, offlineDir: root + 'fixtures' };
test('offline five days: UG yields three, PG two; later December dates are filtered', async () => { const a = await collectUniversity('ug', opts, x), b = await collectUniversity('pg', opts, x); assert.equal(a.events.length, 3); assert.equal(b.events.length, 2); assert.equal(a.rejected.length + b.rejected.length, 0); });
test('source selectors reject GAK and accept legacy alias', () => { assert.deepEqual(parseSources('jestemzgdanska,ug,pg'), ['jzg', 'ug', 'pg']); assert.throws(() => parseSources('jzg,gak')); });
test('a failed source does not erase the successful source data', async () => {
    const t = { async request(url) { if (url.includes('ug.edu.pl'))
            throw new Error('test network down'); const id = universityId(url, 'pg'); return { url, cached: false, html: text('pg', id ?? 'listing') }; } };
    const r = await collectSources(['ug', 'pg'], { ...opts, offlineDir: undefined }, x, () => t);
    assert.equal(r.events.length, 2);
    assert.equal(r.report.sources_failed, 1);
    assert.equal(r.report.sources[0].status, 'failed');
});
test('all source failures throw instead of publishing an empty replacement', async () => { const t = { async request() { throw new Error('down'); } }; await assert.rejects(collectSources(['ug', 'pg'], { ...opts, offlineDir: undefined }, x, () => t), /ALL_SOURCES_FAILED/); });
test('HTTP new origins are opt-in, cookies and robots stay source-scoped', async () => {
    const calls = [];
    const fetcher = (async (url) => { calls.push(String(url)); return new Response(String(url).endsWith('/robots.txt') ? 'User-agent: *\nAllow: /' : '<html/>'); });
    const c = new HttpClient({ origin: 'https://pg.edu.pl', delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: root + 'data/test-cache', cacheHours: 0 }, fetcher);
    await c.request('https://pg.edu.pl/wydarzenia');
    assert.equal(calls[0], 'https://pg.edu.pl/robots.txt');
    await assert.rejects(c.request('https://ug.edu.pl/news/pl/events'), /URL_NOT_ALLOWED/);
    await assert.rejects(c.request('https://gak.gda.pl/'), /URL_NOT_ALLOWED/);
});
test('PG generic campus JSON-LD is not a fallback for an unspecified event venue', () => { const d = raw('pg', '4713'); d.description = 'Warsztaty - miejsce zostanie podane pozniej.'; const r = parseUniversityEvent('pg', d, d.canonical, undefined, settings); assert.equal(r.events.length, 0); assert.equal(r.rejected[0].code, 'MISSING_LOCATION'); assert.ok(r.notices.some(n => n.code === 'GENERIC_CAMPUS_LOCATION_IGNORED')); });
test('PG non-generic Event location may safely fill an absent description location', () => { const d = raw('pg', '4713'); d.description = 'Warsztaty.'; d.jsonLd = [JSON.stringify({ '@type': 'Event', name: d.title, startDate: '2026-12-03', location: { name: 'Muzeum testowe', address: { streetAddress: 'Testowa 1', addressLocality: 'Gdansk' } } })]; const r = parseUniversityEvent('pg', d, d.canonical, undefined, settings); assert.equal(r.events.length, 1); assert.match(r.events[0].location.address ?? r.events[0].location.name, /Testowa 1/); });
//# sourceMappingURL=universities.test.js.map