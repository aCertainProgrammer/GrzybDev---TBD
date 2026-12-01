import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TerminalProgress, safeProgressText } from '../src/progress.js';
import { HttpClient } from '../src/http.js';
const update = { stage: 'details', completed: 3, total: 10, message: 'Test', events: 4, errors: 1, fallbacks: 1 };
function capture(isTTY = false) {
    const lines = [];
    return { lines, stream: { isTTY, columns: 300, write: (s) => lines.push(s) } };
}
test('progress: plain output has counts and statistics but no ANSI', () => {
    const c = capture(), p = new TerminalProgress({ stream: c.stream, mode: 'plain', refreshMs: 0 });
    p.update(update);
    p.close('Done');
    assert.match(c.lines.join(''), /3\/10 30%/);
    assert.match(c.lines.join(''), /eventy 4 \| bledy 1 \| z listy 1/);
    assert.doesNotMatch(c.lines.join(''), /\x1b|\r/);
});
test('progress: auto uses ANSI only on an actual TTY', () => {
    const c = capture(true), p = new TerminalProgress({ stream: c.stream, refreshMs: 0 });
    p.update(update);
    p.close();
    assert.match(c.lines[0], /^\r\x1b\[2K/);
    assert.equal(c.lines.at(-1), '\n');
});
test('progress: off is silent, including close/status', () => {
    const c = capture(true), p = new TerminalProgress({ stream: c.stream, mode: 'off', refreshMs: 0 });
    p.update(update);
    p.status('HTTP');
    p.close('Done');
    assert.deepEqual(c.lines, []);
});
test('progress: non-TTY auto is line-based and suppresses identical updates', () => {
    const c = capture(), p = new TerminalProgress({ stream: c.stream, refreshMs: 0 });
    p.update(update);
    p.update(update);
    assert.equal(c.lines.length, 1);
    p.status('Retry');
    p.status('Retry');
    assert.equal(c.lines.length, 2);
    p.close();
    p.update({ ...update, completed: 4 });
    p.close();
    assert.equal(c.lines.length, 2);
});
test('progress: unknown/zero totals never produce NaN or Infinity', () => {
    const c = capture(), p = new TerminalProgress({ stream: c.stream, refreshMs: 0 });
    p.update({ stage: 'listing', completed: 0, total: null, message: 'Loading' });
    p.update({ stage: 'details', completed: 0, total: 0, message: 'Empty' });
    p.close();
    assert.doesNotMatch(c.lines.join(''), /NaN|Infinity|100%/);
});
test('progress: hostile text cannot inject ANSI or extra log lines', () => {
    assert.equal(safeProgressText('Title\x1b[2J\n\rNext\x00'), 'Title Next');
    const c = capture(), p = new TerminalProgress({ stream: c.stream, refreshMs: 0 });
    p.update({ ...update, message: '\x1b[31mRED\nFAKE' });
    p.close();
    assert.doesNotMatch(c.lines.join(''), /\x1b/);
    assert.equal(c.lines.join('').split('\n').length, 2);
});
test('HTTP: GAK, UG and subdomains are rejected before any fetch', async () => {
    let calls = 0;
    const c = new HttpClient({ delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: '/unused', cacheHours: 0 }, (async () => { calls++; throw new Error('must never fetch'); }));
    for (const url of ['https://gak.gda.pl/', 'https://ug.edu.pl/news/pl/events', 'https://news.ug.edu.pl/', 'https://jestemzgdanska.pl.evil.test/']) {
        await assert.rejects(c.request(url), /URL_NOT_ALLOWED/);
    }
    assert.equal(calls, 0);
});
test('HTTP: redirect to GAK is rejected without following it', async () => {
    const urls = [];
    const c = new HttpClient({ delayMs: 0, timeoutMs: 1000, retries: 0, cacheDir: '/unused', cacheHours: 0 }, (async (input) => {
        const url = String(input);
        urls.push(url);
        if (url.endsWith('robots.txt'))
            return new Response('User-agent: *\nAllow: /');
        return new Response('', { status: 302, headers: { location: 'https://gak.gda.pl/events/' } });
    }));
    await assert.rejects(c.request('https://jestemzgdanska.pl/pl/wydarzenia'), /URL_NOT_ALLOWED/);
    assert.equal(urls.length, 2);
    assert.ok(urls.every(u => new URL(u).hostname === 'jestemzgdanska.pl'));
});
test('HTTP: progress reports throttling retry and cache hits', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jzg-progress-'));
    const statuses = [];
    let pages = 0;
    const c = new HttpClient({ delayMs: 1, timeoutMs: 1000, retries: 1, cacheDir: dir, cacheHours: 1, onStatus: s => statuses.push(s) }, (async (input) => {
        if (String(input).endsWith('robots.txt'))
            return new Response('User-agent: *\nAllow: /');
        pages++;
        if (pages === 1)
            return new Response('busy', { status: 429, headers: { 'Retry-After': '0' } });
        return new Response('<html>ok</html>', { headers: { 'content-type': 'text/html' } });
    }));
    try {
        await c.request('https://jestemzgdanska.pl/pl/wydarzenia');
        const cached = await c.request('https://jestemzgdanska.pl/pl/wydarzenia');
        assert.equal(cached.cached, true);
        assert.ok(statuses.some(s => s.includes('ponowienie')));
        assert.ok(statuses.some(s => s.startsWith('Cache:')));
        assert.ok(statuses.some(s => s.startsWith('GET ')));
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
});
//# sourceMappingURL=progress.test.js.map