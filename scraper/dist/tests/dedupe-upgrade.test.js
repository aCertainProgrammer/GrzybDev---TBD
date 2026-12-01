import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deduplicateDetailed } from '../src/dedupe.js';
import { parseEvent } from '../src/parser.js';
import { parseListing } from '../src/listing.js';
import { HtmlExtractor } from '../src/dom.js';
import { makeWindow } from '../src/dates.js';
import { MAX_EVENTS_PER_URL, MAX_DETAILS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from '../src/limits.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');
const original = JSON.parse(read('fixtures/jzg-output-regression.json'));
const duplicate = () => { const a = structuredClone(original.find(e => e.title === 'Eleni')); const b = structuredClone(a); b.id = 'jzg_other'; b.source.url = 'https://jestemzgdanska.pl/pl/wydarzenia/eleni-777777'; return [a, b]; };
test('all three hard limits are 200', () => { assert.equal(MAX_EVENTS_PER_URL, 200); assert.equal(MAX_DETAILS_PER_URL, 200); assert.equal(MAX_EVENT_PAGE_REQUESTS, 200); });
test('user JSON: 157 -> 151, six semantic duplicates; retained records unchanged', () => { const r = deduplicateDetailed(original); assert.equal(original.length, 157); assert.equal(r.events.length, 151); assert.equal(r.merges.length, 6); for (const e of r.events)
    assert.deepEqual(e, original.find(o => o.id === e.id)); assert.equal(r.events.filter(e => e.title.startsWith('Warsztaty ceramiczne')).length, 25); });
test('different source IDs but exact same occurrence merge', () => { const es = duplicate(); assert.equal(deduplicateDetailed([...es]).events.length, 1); });
test('another start hour does not merge', () => { const [a, b] = duplicate(); b.start_date_time = '02.12.2026 20:00'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('unknown time is not proof of cross-ID duplication', () => { const [a, b] = duplicate(); a.start_date_time = b.start_date_time = null; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('other street, room or GPS does not merge', () => { const [a, b] = duplicate(); b.location.address = 'Other 42, Gdansk'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); b.location = structuredClone(a.location); b.location.name = 'Different hall'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('different end times are preserved for review rather than silently reconciled', () => { const [a, b] = duplicate(); a.end_date_time = '02.12.2026 20:00'; b.end_date_time = '02.12.2026 21:00'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('known end prefers richer original record without mixing conflicting fields', () => { const [a, b] = duplicate(); b.end_date_time = '02.12.2026 20:00'; assert.equal(deduplicateDetailed([a, b]).events[0].id, b.id); });
test('parent and child do not merge', () => { const [a, b] = duplicate(); b.parent_id = 'jzg_parent'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('different calendar days do not merge', () => { const [a, b] = duplicate(); b.event_date = '2026-12-03'; b.start_date_time = '03.12.2026 19:00'; assert.equal(deduplicateDetailed([a, b]).events.length, 2); });
test('all 65 parsed JZG fixture records equal the pre-upgrade snapshot field for field', () => {
    const x = new HtmlExtractor((process.env.HTML_ENGINE ?? 'cheerio')), cards = parseListing(x.listing(read('fixtures/listing.html')));
    const golden = JSON.parse(read('fixtures/jzg-parser-baseline.json'));
    const settings = { window: makeWindow('2026-12-01', 5), includeSubevents: true, venues: JSON.parse(read('config/venues.json')) };
    for (const [id, expected] of Object.entries(golden)) {
        const card = cards.find(c => c.id === id);
        assert.deepEqual(parseEvent(x.detail(read(`fixtures/${id}.html`)), card.url, card, settings).events, expected);
    }
});
//# sourceMappingURL=dedupe-upgrade.test.js.map