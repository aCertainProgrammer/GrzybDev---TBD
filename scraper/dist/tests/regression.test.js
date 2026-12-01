import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HtmlExtractor } from "../src/dom.js";
import { parseListing, eventId, eventUrl, discoverEndpoint, formFor, listingCount } from "../src/listing.js";
import { parseEvent, validateEvent, emptyDetail } from "../src/parser.js";
import { makeWindow } from "../src/dates.js";
import { GDANSK_DISTRICTS, districtFromTags } from "../src/location.js";
import { buildSchedule } from "../src/schedule.js";
const root = fileURLToPath(new URL('../../', import.meta.url));
const extractor = new HtmlExtractor((process.env.HTML_ENGINE ?? 'cheerio'));
const html = (file) => readFileSync(root + 'fixtures/' + file, 'utf8');
const rawListing = extractor.listing(html('listing.html'));
const cards = parseListing(rawListing);
const settings = { window: makeWindow('2026-12-01', 5), includeSubevents: true, venues: JSON.parse(readFileSync(root + 'config/venues.json', 'utf8')) };
const raws = new Map();
function raw(id) { if (!raws.has(id))
    raws.set(id, extractor.detail(html(id + '.html'))); return structuredClone(raws.get(id)); }
function result(id, config = settings) { const c = cards.find(c => c.id === id); return parseEvent(raw(id), c.url, c, config); }
const cases = [['157994468', 25], ['150547727', 3], ['168431702', 5], ['167696105', 5], ['168619245', 5], ['168528770', 1], ['168597900', 10], ['167647169', 5], ['163842625', 1], ['168017699', 5]];
for (const [id, count] of cases)
    test(`real fixture ${id}: ${count} valid records`, () => {
        const r = result(id);
        assert.equal(r.events.length, count);
        assert.equal(r.rejected.length, 0);
        for (const e of r.events) {
            assert.deepEqual(validateEvent(e), []);
            assert.ok(e.location.address || e.location.name || e.location.lat !== null);
            assert.ok(e.event_date);
        }
    });
test('all ten fixtures produce 65 unique IDs', () => { const events = cases.flatMap(([id]) => result(id).events); assert.equal(events.length, 65); assert.equal(new Set(events.map(e => e.id)).size, 65); });
test('listing: 21 cards, 470 is reported not fabricated as loaded count', () => { assert.equal(cards.length, 21); assert.equal(listingCount(rawListing), 470); });
test('listing: explicit public POST endpoint, serialized date filters', () => { assert.equal(discoverEndpoint(rawListing), 'https://jestemzgdanska.pl/pl/n-filtruj-wydarzenia'); const form = formFor(rawListing, settings.window); assert.equal(form.get('iDataOd'), '2026-12-01'); assert.equal(form.get('iDataDo'), '2026-12-05'); assert.equal(form.get('iTylkoBezplatne'), null); });
test('all 35 hardcoded districts accept compact/accentless tags', () => { assert.equal(GDANSK_DISTRICTS.length, 35); for (const d of GDANSK_DISTRICTS)
    assert.equal(districtFromTags([d]), d); assert.equal(districtFromTags(['aniolki']), 'Anio\u0142ki'); assert.equal(districtFromTags(['SRODMIESCIE']), '\u015ar\u00f3dmie\u015bcie'); assert.equal(districtFromTags(['Wrzeszczdolny']), 'Wrzeszcz Dolny'); });
test('main page restores Aniolki and Srodmiescie without leaking other tags', () => { assert.equal(cards.find(c => c.id === '168497461').district, 'Anio\u0142ki'); assert.equal(cards.find(c => c.id === '157994468').district, '\u015ar\u00f3dmie\u015bcie'); assert.equal(cards.find(c => c.id === '167647169').district, null); });
test('full title is taken from aria-label, not truncated visible text', () => { const c = cards.find(c => c.id === '168528770'); assert.match(c.title, /13\/15$/); assert.ok(!c.title.endsWith('...')); });
test('00:00 in a listing does not invent midnight', () => { const c = cards.find(c => c.id === '157994468'); assert.equal(c.occurrences[0].start, null); });
test('URL dataFiltra is NOT a date source', () => { const c = cards.find(c => c.id === '167647169'); assert.equal(c.occurrences[0].date, '2026-12-02'); });
test('slashes, punctuation and malformed og URL cannot corrupt source URL', () => { assert.equal(eventId(cards[0].url), '168528770'); assert.equal(eventUrl('https://jestemzgdanska.pl/pl/wydarzenia/abc   -123'), null); const e = result('167696105').events[0]; assert.ok(!e.source.url.includes('%20')); assert.equal(eventId(e.source.url), '167696105'); });
test('ceramics: daily hours from description only fill missing sidebar times', () => { const r = result('157994468'); assert.deepEqual(r.events.slice(0, 5).map(e => e.start_date_time?.slice(11)), ['10:30', '12:30', '14:30', '16:30', '18:30']); assert.equal(r.events[0].cost.amount_pln, null); assert.match(r.events[0].cost.display, /89/); assert.equal(r.events[0].duration_minutes, 90); });
test('scientists: three paired sessions, 70 minutes, no Cartesian product', () => { const es = result('150547727').events; assert.deepEqual(es.map(e => e.end_date_time?.slice(11)), ['10:10', '12:10', '18:10']); });
test('elves: 120-minute visit is not a nine-hour stay or a made-up 11:00 finish', () => { const es = result('168431702').events; assert.equal(es[0].cost.amount_pln, 77); assert.equal(es[0].schedule_type, 'availability'); assert.equal(es[0].duration_minutes, 120); assert.equal(es[0].end_date_time, '01.12.2026 18:00'); assert.equal(es[1].end_date_time, null); });
test('exhibition: Monday is absent and inauguration 18:00 is not opening time', () => { const c = cards.find(c => c.id === '167696105'); const s = buildSchedule(raw(c.id), c); assert.ok(!s.sessions.some(x => x.date === '2026-12-07')); assert.ok(s.sessions.every(x => x.start === '12:00')); });
test('jarmark: SIDEBAR beats weekly description, no 07:00-20:00 hybrids', () => { const r = result('168619245'); assert.equal(r.events[0].start_date_time, '01.12.2026 07:00'); assert.equal(r.events[0].end_date_time, '01.12.2026 23:00'); assert.equal(r.events[1].end_date_time, null); assert.equal(r.notices.filter(n => n.code === 'SCHEDULE_CONFLICT').length, 5); });
test('jarmark: closure conflict is reported, not silently replacing sidebar', () => { const r = result('168619245', { ...settings, window: makeWindow('2026-12-24', 1) }); assert.equal(r.events.length, 1); assert.ok(r.notices.some(n => n.alternative === 'closed')); });
test('Trzaska: one overlapping date range, not five invented daily sessions', () => { const r = result('168528770'); const e = r.events[0]; assert.equal(e.event_date, '2026-11-27'); assert.equal(e.event_end_date, '2027-03-14'); assert.equal(e.start_date_time, null); assert.equal(e.schedule_type, 'date_range'); assert.equal(e.cost.amount_pln, 15); assert.equal(r.audits[0].boundary_start, '27.11.2026 12:00'); });
test('Hala: five parent records + five child records; parent keeps 13:00', () => { const es = result('168597900').events; assert.equal(es.filter(e => e.parent_id).length, 5); assert.equal(es.filter(e => !e.parent_id).length, 5); assert.equal(es.find(e => !e.parent_id).start_date_time, '01.12.2026 13:00'); assert.equal(es.find(e => e.title.includes('Kula') && e.parent_id).is_indoor, false); });
test('children can be disabled without losing parent data', () => assert.equal(result('168597900', { ...settings, includeSubevents: false }).events.length, 5));
test('movie: duplicate DOM dates become exactly five distinct sessions', () => { assert.equal(raw('167647169').nextDates.length, 16); assert.deepEqual(result('167647169').events.map(e => e.start_date_time?.slice(11)), ['16:30', '12:00', '16:00', '14:45', '16:45']); });
test('league: 17:00-20:00 and 24 zl, never registration at 10:00 or 30-minute round', () => { const e = result('163842625').events[0]; assert.equal(e.start_date_time, '01.12.2026 17:00'); assert.equal(e.end_date_time, '01.12.2026 20:00'); assert.equal(e.duration_minutes, 180); assert.equal(e.cost.amount_pln, 24); });
test('jazz: duplicate slots removed without inventing closing time', () => { assert.equal(raw('168017699').nextDates.length, 51); assert.ok(result('168017699').events.every(e => e.end_date_time === null)); });
test('map: only event-bound coordinates, no global map center fallback', () => { assert.equal(result('150547727').events[0].location.lat, 54.35519328); assert.equal(result('157994468').events[0].location.lat, null); });
test('generic wheelchair icon does not imply a lift/toilet/step-free entrance', () => { assert.deepEqual(result('168619245').events[0].accessibility, { step_free_access: null, elevator: null, accessible_toilet: null, induction_loop: null }); });
test('missing dates rejected even when URL has a dataFiltra parameter', () => { const r = emptyDetail(); r.title = 'Test'; r.place = 'Gdansk, Testowa 1'; assert.equal(parseEvent(r, 'https://jestemzgdanska.pl/pl/wydarzenia/test-123?dataFiltra=2026-12-01', undefined, settings).rejected[0].code, 'MISSING_DATE'); });
test('missing location cannot be replaced with just a district', () => { const c = structuredClone(cards.find(c => c.id === '168497461')); c.place = null; assert.equal(parseEvent(emptyDetail(), c.url, c, settings).rejected[0].code, 'MISSING_LOCATION'); });
test('listing-only fallback retains known date and physical place', () => { const c = cards.find(c => c.id === '168497461'); const r = parseEvent(emptyDetail(), c.url, c, settings); assert.equal(r.events.length, 1); assert.equal(r.events[0].start_date_time, null); assert.equal(r.events[0].location.district, 'Anio\u0142ki'); });
test('known venue registry supplies proven city, not a guessed GPS city rectangle', () => { const e = result('167647169').events[0]; assert.match(e.location.address, /Lektykarska/); assert.ok(result('167647169').audits[0].location_sources.some(s => s.startsWith('venue_registry:'))); });
test('explicit Sopot overrides a misleading Srodmiescie tag', () => { const c = cards.find(c => c.id === '157994468'); const r = raw(c.id); r.place = 'Sopot, Testowa 1'; assert.equal(parseEvent(r, c.url, c, settings).rejected[0].code, 'OUTSIDE_GDANSK'); });
test('fallback section links do not leak latest unrelated event dates', () => assert.ok(!result('150547727').events.some(e => e.title.includes('Happysad') || e.event_date === '2027-02-20')));
test('incorrect listing ID is never merged', () => { const c = cards.find(c => c.id === '157994468'); assert.equal(parseEvent(raw('150547727'), c.url, c, settings).rejected[0].code, 'IDENTITY_MISMATCH'); });
//# sourceMappingURL=regression.test.js.map