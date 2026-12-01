import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HtmlExtractor } from '../src/dom.js';
import { makeWindow } from '../src/dates.js';
import { PFB, pfbListing, pfbDetail, pfbId, pfbUrl, nextPfbPage, blankPfbDetail } from '../src/pfb/dom.js';
import { cardPfbDate, parsePfbEvent, pfbDate, validatePfbEvent } from '../src/pfb/parser.js';
import { collectPfb } from '../src/pfb/runner.js';
import { collectSources, parseSources, SOURCE_URLS } from '../src/multi-runner.js';
import { HttpClient } from '../src/http.js';
import { deduplicate } from '../src/parser.js';
import { MAX_EVENTS_PER_URL, MAX_DETAILS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from '../src/limits.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
// Parse each distinct HTML+selector plan with the real backend once. Subsequent
// runner cases receive fresh structured clones, not shared mutable test data.
class FixtureExtractor extends HtmlExtractor {
    results = new Map();
    extract(html, plan) {
        const key = JSON.stringify(plan) + html;
        if (!this.results.has(key))
            this.results.set(key, super.extract(html, plan));
        return structuredClone(this.results.get(key));
    }
}
const x = new FixtureExtractor((process.env.HTML_ENGINE ?? 'cheerio'));
const text = (id) => readFileSync(join(root, 'fixtures/pfb', `${id}.html`), 'utf8');
const listing = pfbListing(x, text('listing'));
const card = (id) => structuredClone(listing.cards.find(c => pfbId(pfbUrl(c.href) ?? '') === id));
const cached = new Map();
function raw(id) {
    if (!cached.has(id))
        cached.set(id, pfbDetail(x, text(id)));
    return structuredClone(cached.get(id));
}
const opts = { window: makeWindow('2026-12-01', 5), maxDetails: 200, maxEvents: 200,
    maxHydrationRequests: 200, includeSubevents: true, hydrateDates: true, listingFallback: true,
    venues: JSON.parse(readFileSync(join(root, 'config/venues.json'), 'utf8')), offlineDir: join(root, 'fixtures') };
const parse = (id, value = raw(id), c = card(id)) => parsePfbEvent(value, pfbUrl(card(id).href), c, opts);
function field(d, label, value) {
    const p = d.properties.find(p => p.label === label);
    if (p)
        p.value = value;
    else
        d.properties.push({ label, value });
}
// The nine real detail fixtures + repertoire are the regression contract.
test('PFB repertoire has 10 scoped cards, no ticket links or menu entries', () => {
    assert.equal(listing.cards.length, 10);
    assert.equal(listing.recognized, 'eb-events');
    assert.ok(listing.cards.every(c => c.title && c.place && c.dates && pfbUrl(c.href)));
    assert.equal(card('2061').place, 'Sala Kameralna');
    assert.equal(card('2090').place, 'Sala nad Mot\u0142aw\u0105');
    assert.equal(card('2107').price, '19 z\u0142');
});
test('PFB next page is the actual next timeline page, not the last page', () => {
    assert.equal(nextPfbPage(listing.pages, PFB.url), PFB.url + '?layout=timeline&start=10');
});
test('PFB numeric dates and source month abbreviations use local Warsaw wall time', () => {
    assert.deepEqual(pfbDate('wtorek, 1/12/2026, 11:15'), { date: '2026-12-01', start: '11:15', end: null });
    assert.deepEqual(pfbDate('01 Gru 2026'), { date: '2026-12-01', start: null, end: null });
    assert.equal(pfbDate('31/02/2026, 11:15'), null);
    assert.equal(pfbDate('1 grudnia, 11:15'), null);
    assert.equal(cardPfbDate(card('2060'))?.start, '09:15');
});
for (const id of ['2061', '2090', '2077', '2078', '2181', '1889', '2014', '2081']) {
    test(`PFB real detail ${id}: date, location and URL produce one valid occurrence`, () => {
        const result = parse(id);
        assert.equal(result.rejected.length, 0);
        assert.equal(result.events.length, 1);
        const e = result.events[0];
        assert.deepEqual(validatePfbEvent(e), []);
        assert.equal(pfbId(e.source.url), id);
        assert.match(e.location.address, /O\u0142owianka 1/);
        assert.equal(e.is_indoor, true);
        assert.equal(e.location.lat, null);
        assert.equal(e.location.lng, null);
        assert.ok(Object.values(e.accessibility).every(v => v === null));
    });
}
test('PFB cancellation at 09:15 is rejected, invitation to 11:15 does not clone a session', () => {
    const r = parse('2060');
    assert.equal(r.events.length, 0);
    assert.equal(r.rejected[0].code, 'EVENT_CANCELLED');
    const good = parse('2061');
    assert.equal(good.events[0].start_date_time, '01.12.2026 11:15');
});
test('PFB closed registration is NOT cancellation and NOT proof of sold-out tickets', () => {
    const r = parse('2061');
    assert.equal(r.events.length, 1);
    assert.ok(r.notices.some(n => n.code === 'REGISTRATION_CLOSED'));
    assert.ok(!r.notices.some(n => n.code === 'SOLD_OUT'));
    assert.equal(r.events[0].cost.amount_pln, 21);
});
test('PFB sold-out event is retained and explicitly marked, never zero-priced', () => {
    const r = parse('2014');
    const e = r.events[0];
    assert.equal(e.cost.amount_pln, null);
    assert.equal(e.cost.display, 'Wyprzedany');
    assert.ok(e.tags.includes('wyprzedane'));
    assert.ok(r.notices.some(n => n.code === 'SOLD_OUT'));
});
test('PFB tickets with an external organizer have unknown price and no external fetch requirement', () => {
    for (const id of ['2077', '2078', '2181', '1889']) {
        const e = parse(id).events[0];
        assert.equal(e.cost.amount_pln, null);
        assert.equal(e.cost.display, 'Bilety u org.');
        assert.equal(e.end_date_time, null);
        assert.equal(e.duration_minutes, null);
    }
});
test('PFB child-and-carer ticket qualification is preserved', () => {
    for (const id of ['2090', '2081']) {
        const r = parse(id);
        assert.equal(r.events[0].cost.amount_pln, 39);
        assert.match(r.events[0].cost.display, /jedno dziecko oraz jednego opiekuna/);
        assert.ok(r.notices.some(n => n.code === 'TICKET_SCOPE'));
    }
});
test('PFB approximate duration is retained but no precise end is invented', () => {
    const a = parse('2061'), b = parse('2090');
    assert.equal(a.events[0].duration_minutes, 50);
    assert.equal(b.events[0].duration_minutes, 45);
    assert.equal(a.events[0].end_date_time, null);
    assert.equal(b.events[0].end_date_time, null);
    assert.ok(a.notices.some(n => n.code === 'APPROXIMATE_DURATION'));
});
test('PFB exact whole-event duration can determine the end, but piece/program durations cannot', () => {
    const d = raw('2061');
    d.description = 'Czas trwania: 50 min.';
    const r = parse('2061', d);
    assert.equal(r.events[0].end_date_time, '01.12.2026 12:05');
    assert.equal(r.audits[0].end_source, 'description.explicit_duration');
    const concert = parse('2014');
    assert.equal(concert.events[0].duration_minutes, null);
    assert.equal(concert.events[0].end_date_time, null);
});
test('PFB exact hour-plus-minute duration works across midnight', () => {
    const d = raw('2061');
    field(d, 'Data wydarzenia', '1/12/2026, 23:30');
    d.description = 'Czas trwania: 1 godz. 30 min.';
    const e = parse('2061', d).events[0];
    assert.equal(e.end_date_time, '02.12.2026 01:00');
    assert.equal(e.duration_minutes, 90);
});
test('PFB property table has priority over the list and random description times', () => {
    const d = raw('2061'), c = card('2061');
    c.dates = '1/12/2026, 09:15';
    c.price = '0 z\u0142';
    c.place = 'Sala Koncertowa';
    d.description = 'Koncert o 21:00; biografia: 5/12/2026.';
    const r = parse('2061', d, c), e = r.events[0];
    assert.equal(e.start_date_time, '01.12.2026 11:15');
    assert.equal(e.cost.amount_pln, 21);
    assert.match(e.location.name, /Kameralna/);
    assert.equal(e.end_date_time, null);
    assert.ok(r.notices.some(n => n.code === 'DATE_TIME_CONFLICT'));
    assert.ok(r.notices.some(n => n.code === 'PRICE_CONFLICT'));
});
test('PFB differing card start cannot supply an incompatible end', () => {
    const c = card('2061');
    c.dates = '1/12/2026, 09:15-10:00';
    const e = parse('2061', raw('2061'), c).events[0];
    assert.equal(e.start_date_time, '01.12.2026 11:15');
    assert.equal(e.end_date_time, null);
});
test('PFB missing detail date/price/venue can be recovered only from its own card', () => {
    const d = raw('2090');
    d.properties = [];
    const r = parse('2090', d);
    assert.equal(r.rejected.length, 0);
    assert.equal(r.events[0].start_date_time, '01.12.2026 13:30');
    assert.equal(r.events[0].cost.amount_pln, 39);
    assert.equal(r.audits[0].date_source, 'listing');
    assert.equal(r.audits[0].price_source, 'listing');
});
test('PFB real senior card is sufficient without the absent detail fixture', () => {
    const r = parse('2107', blankPfbDetail());
    const e = r.events[0];
    assert.equal(e.start_date_time, '05.12.2026 11:00');
    assert.equal(e.cost.amount_pln, 19);
    assert.match(e.location.name, /D\u0119bowa/);
    assert.equal(e.end_date_time, null);
    assert.equal(e.duration_minutes, null);
});
test('PFB no date: rejected, not filled from publication text or current clock', () => {
    const d = raw('2061');
    d.properties = d.properties.filter(p => p.label !== 'Data wydarzenia');
    d.description = 'Urodzony 1/12/2004.';
    const r = parsePfbEvent(d, d.canonical, undefined, opts);
    assert.equal(r.rejected[0].code, 'MISSING_DATE');
});
test('PFB no venue: footer address alone is insufficient', () => {
    const d = raw('2061');
    d.properties = d.properties.filter(p => p.label !== 'Miejsce');
    const r = parsePfbEvent(d, d.canonical, undefined, opts);
    assert.equal(r.rejected[0].code, 'MISSING_LOCATION');
});
test('PFB named hall without its source contact block is not guessed', () => {
    const d = raw('2061');
    d.venueContacts = [];
    assert.equal(parsePfbEvent(d, d.canonical, undefined, opts).rejected[0].code, 'LOCATION_UNCONFIRMED');
});
test('PFB unknown and outside-city venues never inherit the PFB contact address', () => {
    for (const venue of ['Sala nieznana', 'Sopot, Sala Koncertowa', 'Gdynia, Sala Kameralna', 'Gdansk / Sopot, Sala']) {
        const d = raw('2061');
        field(d, 'Miejsce', venue);
        assert.equal(parse('2061', d).rejected[0].code, 'LOCATION_UNCONFIRMED');
    }
});
test('PFB explicit external Gdansk venue is kept, without the PFB address', () => {
    const d = raw('2061');
    field(d, 'Miejsce', 'Sala Testowa, Gdansk, Testowa 4');
    const e = parse('2061', d).events[0];
    assert.equal(e.location.address, null);
    assert.match(e.location.name, /Testowa/);
    assert.equal(e.is_indoor, null);
});
test('PFB identity and offsite URL checks forbid cross-event metadata', () => {
    assert.equal(parse('2061', raw('2090')).rejected[0].code, 'IDENTITY_MISMATCH');
    assert.equal(parse('2061', raw('2061'), card('2090')).rejected[0].code, 'LISTING_IDENTITY_MISMATCH');
    for (const bad of ['https://example.org/repertuar/2061-a', 'https://www.filharmonia.gda.pl.evil.test/repertuar/2061-a', 'https://x@www.filharmonia.gda.pl/repertuar/2061-a', 'https://www.filharmonia.gda.pl/repertuar/sala-biala/view-map', 'https://www.filharmonia.gda.pl/repertuar?task=register', 'javascript:alert(1)'])
        assert.equal(pfbUrl(bad), null);
});
test('PFB pagination ignores unsafe endpoints and backward offsets', () => {
    const link = (href) => ({ href, title: '', aria: '', nextIcon: 'icon-next' });
    assert.equal(nextPfbPage([link('https://evil.test/repertuar?start=10')], PFB.url), null);
    assert.equal(nextPfbPage([link('/repertuar?task=register&start=10')], PFB.url), null);
    assert.equal(nextPfbPage([link('/repertuar?start=10')], PFB.url + '?start=10'), null);
    assert.equal(nextPfbPage([link('/repertuar?layout=timeline&start=20')], PFB.url + '?start=10'), PFB.url + '?layout=timeline&start=20');
});
test('PFB missing optional fields remain null; unknown price is never free', () => {
    const d = raw('2061');
    d.properties = d.properties.filter(p => p.label !== 'Cena');
    d.description = '';
    const r = parsePfbEvent(d, d.canonical, undefined, opts);
    const e = r.events[0];
    assert.equal(e.cost.amount_pln, null);
    assert.equal(e.duration_minutes, null);
    assert.equal(e.end_date_time, null);
    assert.equal(e.location.district, null);
});
test('PFB genuine free price and minimum/range prices have distinct meanings', () => {
    for (const [price, amount] of [['Wst\u0119p wolny', 0], ['0 z\u0142', 0], ['21,50 z\u0142', 21.5], ['od 21 z\u0142', null], ['20-60 z\u0142', null]]) {
        const d = raw('2061');
        field(d, 'Cena', price);
        assert.equal(parse('2061', d).events[0].cost.amount_pln, amount);
    }
});
test('PFB same title in different time slots remains separate', () => {
    const d = raw('2061');
    field(d, 'Data wydarzenia', '1/12/2026, 14:15');
    assert.equal(deduplicate([...parse('2061').events, ...parse('2061', d).events]).length, 2);
});
test('PFB outside five-day window is counted, not rejected', () => {
    const d = raw('2061');
    field(d, 'Data wydarzenia', '6/12/2026, 11:15');
    const r = parse('2061', d);
    assert.equal(r.events.length, 0);
    assert.equal(r.rejected.length, 0);
    assert.equal(r.outsideWindow, 1);
});
// Full runner behavior with real snapshots and controlled HTTP responses.
let offline;
test('PFB complete supplied snapshot: 9 events, 1 cancellation, 1 listing fallback, explicit partial pagination', async () => {
    offline = await collectPfb(opts, x);
    assert.equal(offline.events.length, 9);
    assert.equal(offline.rejected.length, 1);
    assert.equal(offline.report.discovered, 10);
    assert.equal(offline.report.source_events_processed, 10);
    assert.equal(offline.report.source_events_unprocessed, 0);
    assert.equal(offline.report.detail_pages, 8);
    assert.equal(offline.report.listing_fallbacks, 1);
    assert.equal(offline.report.collection_complete, false);
    assert.ok(offline.report.notices.some(n => n.code === 'OFFLINE_LISTING_PARTIAL'));
    assert.equal(offline.report.detail_requests, 0);
});
test('PFB --no-listing-fallback does not fabricate the absent senior detail', async () => {
    const r = await collectPfb({ ...opts, listingFallback: false }, x);
    assert.equal(r.events.length, 8);
    assert.ok(r.rejected.some(r => r.source_id === '2107' && r.code === 'DETAIL_NOT_AVAILABLE'));
});
const live = (overrides = {}) => ({ ...opts, offlineDir: undefined, ...overrides });
function transport(calls, failDetails = false) {
    return { async request(url) {
            calls.push(url);
            assert.equal(new URL(url).origin, PFB.origin);
            if (new URL(url).searchParams.has('start'))
                return { html: '<div id="eb-events" class="eb-events-timeline"></div>', url, cached: false };
            const id = pfbId(url);
            if (id && failDetails)
                throw new Error('test failure');
            return { html: text(id ?? 'listing'), url, cached: false };
        } };
}
test('PFB event limit stops HTTP fetching and has an independent 200 budget', async () => {
    const calls = [], r = await collectPfb(live({ maxEvents: 2 }), x, transport(calls));
    assert.equal(r.events.length, 2);
    assert.equal(r.report.stop_reason, 'event_limit');
    assert.equal(r.report.detail_requests, 2);
    assert.equal(calls.length, 3);
    assert.ok(!calls.some(u => /2060-/.test(u)));
    assert.equal(r.report.collection_complete, false);
    assert.deepEqual([MAX_EVENTS_PER_URL, MAX_DETAILS_PER_URL, MAX_EVENT_PAGE_REQUESTS], [200, 200, 200]);
});
test('PFB card limit includes cancellations but not extra detail fetches', async () => {
    const calls = [], r = await collectPfb(live({ maxDetails: 2 }), x, transport(calls));
    assert.equal(r.events.length, 1);
    assert.equal(r.report.stop_reason, 'detail_limit');
    assert.equal(r.report.detail_requests, 1);
});
test('PFB date prefilter avoids downloading details and does not add rejections', async () => {
    const calls = [], r = await collectPfb(live({ window: makeWindow('2026-12-06', 1) }), x, transport(calls));
    assert.equal(r.events.length, 0);
    assert.equal(r.rejected.length, 0);
    assert.equal(r.report.outside_window, 10);
    assert.equal(r.report.detail_requests, 0);
    assert.equal(calls.length, 2);
});
test('PFB live pagination follows the source next link and never external ticket sellers', async () => {
    const calls = [], r = await collectPfb(live(), x, transport(calls));
    assert.equal(r.events.length, 9);
    assert.ok(calls.includes(PFB.url + '?layout=timeline&start=10'));
    assert.ok(calls.every(u => u.startsWith(PFB.origin + '/')));
});
test('PFB details unavailable: preserve card data and report fallback rather than silently dropping', async () => {
    const calls = [], r = await collectPfb(live({ maxEvents: 1 }), x, transport(calls, true));
    assert.equal(r.events.length, 1);
    assert.equal(r.report.fetch_errors, 1);
    assert.equal(r.report.listing_fallbacks, 1);
    assert.equal(r.events[0].duration_minutes, null);
    assert.ok(r.report.notices.some(n => n.code === 'DETAIL_FETCH_FAILED'));
});
test('PFB initial layout failure is fatal, not an apparently successful empty dataset', async () => {
    await assert.rejects(collectPfb(live(), x, { async request(url) { return { url, html: '<html>login</html>', cached: false }; } }), /LIST_LAYOUT_UNRECOGNIZED/);
});
test('PFB invalid limits fail before any network request', async () => {
    let calls = 0;
    const t = { async request() { calls++; throw new Error('Unexpected'); } };
    await assert.rejects(collectPfb(live({ maxEvents: 201 }), x, t), /maxEvents/);
    await assert.rejects(collectPfb(live({ maxDetails: 0 }), x, t), /maxDetails/);
    assert.equal(calls, 0);
});
test('PFB progress reports listing/details/finalize using the existing progress protocol', async () => {
    const stages = new Set();
    const calls = [];
    await collectPfb(live({ maxEvents: 1, onProgress: p => stages.add(p.stage) }), x, transport(calls));
    assert.deepEqual([...stages], ['listing', 'details', 'finalize']);
});
test('PFB is an opt-in source while old source selectors and URLs retain their meaning', () => {
    assert.deepEqual(parseSources('jzg,ug,pg'), ['jzg', 'ug', 'pg']);
    assert.deepEqual(parseSources('jzg,ug,pg,pfb'), ['jzg', 'ug', 'pg', 'pfb']);
    assert.equal(SOURCE_URLS.pfb, PFB.url);
    assert.throws(() => parseSources('gak'));
});
test('PFB HTTP uses its own robots, blocks ticket-host redirects and cross-source requests', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pfb-http-'));
    try {
        const calls = [];
        const fetcher = (async (url) => {
            calls.push(String(url));
            if (String(url).endsWith('/robots.txt'))
                return new Response('User-agent: *\nAllow: /');
            return new Response('', { status: 302, headers: { location: 'https://www.eventim.pl/buy' } });
        });
        const c = new HttpClient({ origin: PFB.origin, delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: dir, cacheHours: 0 }, fetcher);
        await assert.rejects(c.request(PFB.url), /URL_NOT_ALLOWED/);
        assert.equal(calls[0], PFB.origin + '/robots.txt');
        await assert.rejects(c.request('https://ug.edu.pl/news/pl/events'), /URL_NOT_ALLOWED/);
        assert.equal(calls.length, 2);
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
});
test('all old source events are byte-equivalent to the prior snapshot; adding PFB changes only PFB records', async () => {
    const expected = JSON.parse(readFileSync(join(root, 'data/events.offline.json'), 'utf8'));
    const old = await collectSources(['jzg', 'ug', 'pg'], opts, x);
    assert.deepEqual(old.events, expected);
    const pfb = offline ?? await collectPfb(opts, x);
    const combined = deduplicate([...old.events, ...pfb.events]);
    assert.deepEqual(combined.filter(e => !e.id.startsWith('pfb_')), expected);
    assert.equal(combined.length, expected.length + 9);
});
//# sourceMappingURL=pfb.test.js.map