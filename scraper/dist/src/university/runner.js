import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deduplicate } from '../parser.js';
import { inWindow } from '../dates.js';
import { boundedLimit, MAX_DETAILS_PER_URL, MAX_EVENTS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from '../limits.js';
import { UNIVERSITIES, universityListing, universityDetail, universityUrl, universityId } from './dom.js';
import { blankUniversityDetail, parseUniversityEvent } from './parser.js';
import { slotsFromListing } from './dates.js';
export async function collectUniversity(source, options, extractor, client) {
    const maxEvents = boundedLimit(options.maxEvents, MAX_EVENTS_PER_URL, 1, MAX_EVENTS_PER_URL, 'maxEvents');
    const maxDetails = boundedLimit(options.maxDetails, MAX_DETAILS_PER_URL, 1, MAX_DETAILS_PER_URL, 'maxDetails');
    const started = new Date().toISOString(), base = UNIVERSITIES[source].url;
    const notices = [], rejected = [], audits = [], events = [];
    const cards = new Map();
    const seenPages = new Set();
    const progress = options.onProgress ?? (() => { });
    let complete = true, fetchErrors = 0, detailRequests = 0, detailPages = 0, listingFallbacks = 0, outsideWindow = 0, processed = 0;
    let stopReason = 'completed';
    let next = base;
    const directory = options.offlineDir ? join(options.offlineDir, source) : null;
    while (next) {
        if (seenPages.has(next)) {
            complete = false;
            notices.push({ code: 'PAGINATION_LOOP', message: next });
            break;
        }
        seenPages.add(next);
        progress({ stage: 'listing', completed: seenPages.size - 1, total: null, message: `${source.toUpperCase()}: ${next}` });
        try {
            const html = directory ? await readFile(join(directory, 'listing.html'), 'utf8') : (await client.request(next)).html;
            const list = universityListing(extractor, html, source);
            if (!list.recognized)
                throw new Error('LIST_LAYOUT_UNRECOGNIZED');
            const before = cards.size;
            for (const card of list.cards) {
                const url = universityUrl(card.href, next, source);
                if (!url)
                    continue;
                const id = universityId(url, source);
                if (!cards.has(id))
                    cards.set(id, { ...card, href: url });
            }
            const candidate = list.next.map(h => { try {
                return new URL(h, next).href;
            }
            catch {
                return '';
            } }).find(u => { try {
                const x = new URL(u), b = new URL(base);
                return x.origin === b.origin && x.pathname.replace(/\/$/, '') === b.pathname;
            }
            catch {
                return false;
            } }) ?? null;
            if (directory) {
                if (candidate) {
                    complete = false;
                    notices.push({ code: 'OFFLINE_LISTING_PARTIAL', message: 'Saved university listing has a next page; offline mode never fetches it.' });
                }
                break;
            }
            if (cards.size >= maxDetails) {
                if (candidate) {
                    complete = false;
                    stopReason = 'detail_limit';
                }
                break;
            }
            if (seenPages.size >= MAX_DETAILS_PER_URL || (candidate && cards.size === before)) {
                complete = false;
                notices.push({ code: 'PAGINATION_STOP', message: 'Reached page limit or a page yielded no new IDs.' });
                break;
            }
            next = candidate;
        }
        catch (error) {
            if (!cards.size)
                throw new Error(`${source.toUpperCase()}_LIST_FAILED: ${String(error)}`);
            complete = false;
            fetchErrors++;
            notices.push({ code: 'LIST_PAGE_FAILED', message: String(error) });
            break;
        }
    }
    const discovered = cards.size, selected = [...cards.values()].slice(0, maxDetails);
    if (discovered > selected.length) {
        complete = false;
        stopReason = 'detail_limit';
    }
    progress({ stage: 'listing', completed: 1, total: 1, message: `${source.toUpperCase()}: ${discovered} kart` });
    for (const card of selected) {
        const id = universityId(card.href, source);
        const listed = slotsFromListing(card.dates, card.time);
        if (listed.length && listed.every(s => !inWindow(s.date, s.endDate, options.window))) {
            outsideWindow += listed.length;
            processed++;
            continue;
        }
        progress({ stage: 'details', completed: processed, total: selected.length, message: `${source.toUpperCase()}: ${card.title}`, events: deduplicate(events).length, errors: fetchErrors, fallbacks: listingFallbacks });
        let raw;
        try {
            if (directory)
                raw = universityDetail(extractor, await readFile(join(directory, `${id}.html`), 'utf8'), source);
            else if (detailRequests < MAX_EVENT_PAGE_REQUESTS) {
                detailRequests++;
                const page = await client.request(card.href);
                raw = universityDetail(extractor, page.html, source);
            }
            else {
                complete = false;
                stopReason = 'request_limit';
                notices.push({ code: 'REQUEST_LIMIT', event_id: id, message: 'Source event-page request budget exhausted.' });
            }
            if (raw && !raw.title && !raw.groups.length && !raw.headerDates.length) {
                notices.push({ code: 'DETAIL_LAYOUT_UNRECOGNIZED', event_id: id, message: 'Using matching listing only.' });
                raw = undefined;
                complete = false;
            }
            if (raw)
                detailPages++;
        }
        catch (error) {
            complete = false;
            fetchErrors++;
            notices.push({ code: 'DETAIL_FETCH_FAILED', event_id: id, message: String(error) });
        }
        if (!raw) {
            if (!options.listingFallback) {
                processed++;
                rejected.push({ source_id: id, url: card.href, title: card.title, code: 'DETAIL_NOT_AVAILABLE', message: 'Listing fallback disabled.', scope: 'event' });
                continue;
            }
            listingFallbacks++;
            raw = blankUniversityDetail();
            notices.push({ code: 'LISTING_ONLY', event_id: id, message: 'Only matching card evidence; no invented campus location.' });
        }
        const result = parseUniversityEvent(source, raw, card.href, card, options);
        events.push(...result.events);
        rejected.push(...result.rejected);
        notices.push(...result.notices);
        audits.push(...result.audits);
        outsideWindow += result.outsideWindow;
        processed++;
        if (deduplicate(events).length >= maxEvents) {
            if (processed < discovered || deduplicate(events).length > maxEvents) {
                complete = false;
                stopReason = 'event_limit';
            }
            break;
        }
    }
    const all = deduplicate(events), unique = all.slice(0, maxEvents), ids = new Set(unique.map(e => e.id));
    progress({ stage: 'finalize', completed: 1, total: 1, message: `${source.toUpperCase()}: ${unique.length} rekordow`, events: unique.length, errors: fetchErrors, fallbacks: listingFallbacks });
    return { events: unique, rejected, report: { started_at: started, finished_at: new Date().toISOString(), mode: directory ? 'offline' : 'live', engine: extractor.engine, window: options.window, source: base,
            discovered, source_events_processed: processed, source_events_unprocessed: discovered - processed, detail_pages: detailPages, detail_requests: detailRequests, listing_fallbacks: listingFallbacks, hydration_requests: 0, fetch_errors: fetchErrors, outside_window: outsideWindow,
            events_total: unique.length, rejected_total: rejected.length, collection_complete: complete, limits: { max_events_per_url: maxEvents, max_details: maxDetails, max_event_page_requests: MAX_EVENT_PAGE_REQUESTS }, event_limit_reached: unique.length >= maxEvents, events_omitted_by_limit: all.length - unique.length, stop_reason: stopReason,
            notices, audits: audits.filter(a => ids.has(a.event_id)) } };
}
//# sourceMappingURL=runner.js.map