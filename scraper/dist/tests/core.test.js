import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, makeWindow, isDate, parseDateField, plusMinutes, programDates, uniqueSessions } from '../src/dates.js';
import { durationFromDescription, nestedProgram, openingFor, openingHours } from '../src/schedule.js';
import { parsePrice, priceFrom } from '../src/price.js';
import { allowed, robotRules, retryDelay, HttpClient } from '../src/http.js';
import { emptyDetail } from '../src/parser.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('five calendar days include today and pass year boundary', () => { assert.deepEqual(makeWindow('2026-12-01', 5), { from: '2026-12-01', to: '2026-12-05' }); assert.equal(addDays('2026-12-30', 4), '2027-01-03'); });
test('invalid dates and fractional windows rejected', () => { assert.equal(isDate('2026-02-30'), false); assert.equal(isDate('2024-02-29'), true); assert.throws(() => makeWindow('2026-12-01', 2.5)); });
test('sidebar midnight explicitly written stays midnight', () => { assert.equal(parseDateField('1 grudnia 2026 Godzina: 00:00', 'sidebar').sessions[0].start, '00:00'); });
test('overnight range has next end date', () => { const s = parseDateField('1 grudnia 2026 Godzina: 23:00 do 01:00', 'sidebar').sessions[0]; assert.equal(s.endDate, '2026-12-02'); });
test('minutes addition crosses midnight in Warsaw, independently of host TZ', () => assert.deepEqual(plusMinutes('2026-12-31', '23:30', 90), { date: '2027-01-01', time: '01:00' }));
test('DST spring skips nonexistent 02:xx', () => assert.deepEqual(plusMinutes('2026-03-29', '01:30', 60), { date: '2026-03-29', time: '03:30' }));
test('DST ambiguous/nonexistent starts are not guessed', () => { assert.equal(plusMinutes('2026-03-29', '02:30', 60), null); assert.equal(plusMinutes('2026-10-25', '02:30', 60), null); });
test('all Polish named date groups preserve pairing', () => { assert.deepEqual(programDates('5, 6 i 12 grudnia', 2026), ['2026-12-05', '2026-12-06', '2026-12-12']); assert.deepEqual(programDates('8-10 grudnia', 2026), ['2026-12-08', '2026-12-09', '2026-12-10']); });
test('multiple months and invalid month days', () => { assert.deepEqual(programDates('28 i 29 listopada oraz 5 i 6 grudnia', 2026), ['2026-11-28', '2026-11-29', '2026-12-05', '2026-12-06']); assert.deepEqual(programDates('31 lutego', 2026), []); });
test('duplicates by normalized date/start prefer explicit end', () => { const a = parseDateField('1 grudnia 2026 godz. 09:00', 'sidebar').sessions[0]; const b = { ...a, end: '10:00' }; assert.equal(uniqueSessions([a, b, a]).length, 1); assert.equal(uniqueSessions([a, b])[0].end, '10:00'); });
test('duration of a round is not event duration', () => { assert.equal(durationFromDescription('czas trwania ka\u017cdej rundy: 30 minut'), null); assert.equal(durationFromDescription('Czas trwania show: 70 minut'), 70); });
test('approximate duration is not treated as exact', () => assert.equal(durationFromDescription('Czas trwania: oko\u0142o 70 minut'), null));
test('weekly rules and a New Year exception', () => { const s = openingHours('Godziny otwarcia:\nponiedzialek-czwartek: 11:00-20:00\npiatek-sobota: 10:00-21:00\nniedziela: 10:00-20:00\n24 grudnia: nieczynne\n1 stycznia: 13:00-21:00'); assert.equal(openingFor(s, '2026-12-04').ranges[0].start, '10:00'); assert.equal(openingFor(s, '2026-12-24').closed, true); assert.equal(openingFor(s, '2027-01-01').ranges[0].start, '13:00'); });
test('nonparsable child is isolated while valid child remains', () => { const r = nestedProgram('W programie:\nDobra atrakcja - 5 grudnia, godz. 12:00\nZla atrakcja - 31 lutego, godz. 10:00', 2026); assert.equal(r.children.length, 1); assert.equal(r.unparsed.length, 1); });
test('price: lower bounds/ranges retained without exact amount', () => { assert.equal(parsePrice('od 89 zl / 90 minut osoba').amount_pln, null); assert.equal(parsePrice('20-40 zl').amount_pln, null); });
test('price: dedicated bare numeric, decimal and standard ticket', () => { assert.equal(parsePrice('77,00', true).amount_pln, 77); assert.equal(parsePrice('25,50 zl').amount_pln, 25.5); assert.equal(parsePrice('15 zl normalny / 10 zl ulgowy').amount_pln, 15); });
test('price: sidebar free always beats a description price', () => { const raw = emptyDetail(); raw.sections = [{ label: 'Wstep Bezplatny', content: '' }]; raw.description = 'Cena: 99 zl'; assert.equal(priceFrom(raw).cost.amount_pln, 0); });
test('price: sidebar exact amount beats description', () => { const raw = emptyDetail(); raw.sections = [{ label: 'Wstep Platny', content: '24 zl' }]; raw.description = 'Cena: 10 zl'; assert.equal(priceFrom(raw).cost.amount_pln, 24); });
test('price: multiline description price fills paid-but-unknown sidebar', () => { const raw = emptyDetail(); raw.sections = [{ label: 'Wstep Platny', content: 'Kup bilet' }]; raw.description = 'Cena:\nod 89 zl / 90 minut osoba'; assert.match(priceFrom(raw).cost.display, /89/); });
test('robots longest match and agent specificity', () => { const a = robotRules('User-agent: *\nDisallow: /private\nAllow: /private/public\n'); assert.equal(allowed(a.rules, 'https://jestemzgdanska.pl/private/x'), false); assert.equal(allowed(a.rules, 'https://jestemzgdanska.pl/private/public/x'), true); const b = robotRules('User-agent: *\nDisallow: /\nUser-agent: GdanskNaDzisScraper\nDisallow: /admin\nCrawl-delay: 2'); assert.equal(allowed(b.rules, 'https://jestemzgdanska.pl/events'), true); assert.equal(b.delay, 2000); });
test('robots end anchor and wildcard', () => { const p = robotRules('User-agent: *\nDisallow: /*.pdf$'); assert.equal(allowed(p.rules, 'https://jestemzgdanska.pl/a.pdf'), false); assert.equal(allowed(p.rules, 'https://jestemzgdanska.pl/a.pdf?x'), true); });
test('Retry-After seconds and HTTP date', () => { assert.equal(retryDelay('2', 0, 0), 2000); assert.equal(retryDelay('Thu, 01 Jan 1970 00:00:05 GMT', 0, 0), 5000); });
test('HTTP: form POST, session cookies, success GET cache', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jzg-test-'));
    const calls = [];
    const mocked = (async (input, init) => { const url = String(input); calls.push({ url, init }); if (url.endsWith('/robots.txt'))
        return new Response('User-agent: *\nAllow: /', { headers: { 'content-type': 'text/plain' } }); if (url.endsWith('/pl/wydarzenia'))
        return new Response('<html>index</html>', { headers: { 'content-type': 'text/html', 'set-cookie': 'SID=abc; Path=/; Secure' } }); return new Response('<article>fragment</article>', { headers: { 'content-type': 'text/html' } }); });
    try {
        const client = new HttpClient({ delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: dir, cacheHours: 1 }, mocked);
        await client.request('https://jestemzgdanska.pl/pl/wydarzenia');
        await client.request('https://jestemzgdanska.pl/pl/n-filtruj-wydarzenia', 'POST', new URLSearchParams({ iDataOd: '2026-12-01' }));
        assert.equal(calls[2].init.headers.Cookie, 'SID=abc');
        assert.equal(calls[2].init.method, 'POST');
        assert.match(String(calls[2].init.body), /iDataOd=2026-12-01/);
        assert.equal((await client.request('https://jestemzgdanska.pl/pl/wydarzenia')).cached, true);
        assert.equal(calls.length, 3);
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
});
test('HTTP: 403 never bypassed or retried', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jzg-test-'));
    let count = 0;
    const mocked = (async (input) => { count++; return String(input).endsWith('/robots.txt') ? new Response('User-agent: *\nAllow: /') : new Response('blocked', { status: 403 }); });
    try {
        const c = new HttpClient({ delayMs: 0, timeoutMs: 1000, retries: 2, cacheDir: dir, cacheHours: 0 }, mocked);
        await assert.rejects(c.request('https://jestemzgdanska.pl/pl/wydarzenia'), /HTTP_403/);
        assert.equal(count, 2);
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
});
test('HTTP: external hosts and private addresses cannot be fetched', async () => { const c = new HttpClient({ delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: '/unused', cacheHours: 0 }, (async () => { throw new Error('must not fetch'); })); await assert.rejects(c.request('https://127.0.0.1/x'), /URL_NOT_ALLOWED/); await assert.rejects(c.request('http://jestemzgdanska.pl/x'), /URL_NOT_ALLOWED/); });
test('comma-separated sidebar start times are separate sessions, not a duration', () => { const r = parseDateField('1 grudnia 2026 Godzina: 09:00, 11:00, 17:00', 'sidebar'); assert.equal(r.sessions.length, 3); assert.ok(r.sessions.every(s => s.end === null)); });
//# sourceMappingURL=core.test.js.map