import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HtmlExtractor } from '../src/dom.js';
import { collect } from '../src/runner.js';
import { makeWindow } from '../src/dates.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const extractor = new HtmlExtractor((process.env.HTML_ENGINE ?? 'cheerio'));
const options = { window: makeWindow('2026-12-01', 5), includeSubevents: false, venues: [], maxEvents: 30, maxDetails: 30, hydrateDates: false, listingFallback: true, maxHydrationRequests: 10 };
const card = (extra = '') => `<article class="postbox-2__item"><h3 class="postbox-2__title"><a href="https://jestemzgdanska.pl/pl/wydarzenia/test-123?dataFiltra=2026-12-01" aria-label="Wydarzenie: Wystawa testowa, Kiedy? 2026-12-01 12:00, Gdzie? Testowa 1">Wystawa testowa</a></h3><div class="tagcloud"><a>Srodmiescie</a></div>${extra}</article>`;
const initial = `<html><form id="fFiltry"><input name="iDataOd"><input name="iDataDo"></form><div id="lista-wydarzen-kontener"><div aria-live="assertive">Liczba wydarzen spelniajacych kryteria: 2.</div>${card()}</div><script>$.post('n-filtruj-wydarzenia?ajax&trybSzukania&kodJezyka=' + 'pl', {});</script></html>`;
const detail = (date, end) => `<html><article><h2 class="postbox__title">Wystawa testowa</h2><div class="postbox__text">Wystawa sztuki</div></article><aside><h3 class="sidebar__widget-title">Data wydarzenia</h3><div class="sidebar__widget-content"><p>${date} Godzina: 12:00 ${end ? 'do ' + end : ''}</p></div><ul id="listaDat"><li><h6>2026-12-02 12:00</h6></li></ul><a href="https://www.google.pl/maps/search/Testowa">Testowa 1</a></aside></html>`;
test('live pipeline uses POST filter/show-all then detail, with mock transport', async () => {
    const calls = [];
    const client = { async request(url, method = 'GET', body) {
            calls.push({ url, method, body: body?.toString() ?? '' });
            const html = url.includes('n-filtruj-wydarzenia') ? `<div aria-live="assertive">Liczba wydarzen spelniajacych kryteria: ${url.includes('pokazWszystkie') ? 1 : 2}.</div>${card()}` : url.includes('test-123') ? detail('1 grudnia 2026', '18:00') : initial;
            return { html, url, cached: false };
        } };
    const result = await collect(options, extractor, client);
    assert.equal(result.events.length, 2);
    assert.ok(calls.some(c => c.method === 'POST' && c.url.includes('pokazWszystkie')));
    assert.ok(calls.filter(c => c.method === 'POST').every(c => c.body.includes('iDataDo=2026-12-05')));
    assert.equal(result.report.collection_complete, true);
});
test('day hydration only fills from a matching returned sidebar date', async () => {
    const client = { async request(url) { return { url, cached: false, html: url.includes('test-123') ? detail(url.includes('dataFiltra=2026-12-02') ? '2 grudnia 2026' : '1 grudnia 2026', '18:00') : initial }; } };
    const r = await collect({ ...options, hydrateDates: true }, extractor, client);
    assert.equal(r.events.find(e => e.event_date === '2026-12-02').end_date_time, '02.12.2026 18:00');
});
test('day hydration never copies Dec 1 closing time to Dec 2 if server ignores filter', async () => {
    const client = { async request(url) { return { url, cached: false, html: url.includes('test-123') ? detail('1 grudnia 2026', '18:00') : initial }; } };
    const r = await collect({ ...options, hydrateDates: true }, extractor, client);
    assert.equal(r.events.find(e => e.event_date === '2026-12-02').end_date_time, null);
    assert.ok(r.report.notices.some(n => n.code === 'DATE_QUERY_NOT_HONORED'));
});
test('failed detail still recovers this card date and address, without fabricating end', async () => {
    const client = { async request(url) { if (url.includes('test-123'))
            throw new Error('HTTP_503'); return { url, cached: false, html: initial }; } };
    const r = await collect(options, extractor, client);
    assert.equal(r.report.listing_fallbacks, 1);
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].location.address, 'Testowa 1');
    assert.equal(r.events[0].end_date_time, null);
});
test('real offline pipeline respects new result limit and stops fetching', async () => {
    const venues = JSON.parse(readFileSync(root + 'config/venues.json', 'utf8'));
    const r = await collect({ ...options, includeSubevents: true, venues, offlineDir: root + 'fixtures', listingFallback: true }, extractor);
    assert.equal(r.report.discovered, 21);
    assert.ok(r.report.detail_pages < 10);
    assert.ok(r.report.source_events_processed < 21);
    assert.equal(r.events.length, 30);
    assert.equal(r.report.stop_reason, 'event_limit');
    assert.equal(r.rejected.length, 0);
    assert.equal(r.report.collection_complete, false);
});
//# sourceMappingURL=runner.test.js.map