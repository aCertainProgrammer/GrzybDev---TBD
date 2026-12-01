import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { deduplicate } from '../parser.js';
import { inWindow } from '../dates.js';
import { boundedLimit, MAX_DETAILS_PER_URL, MAX_EVENTS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from '../limits.js';
import { blankPfbDetail, nextPfbPage, PFB, pfbDetail, pfbId, pfbListing, pfbUrl } from './dom.js';
import { cardPfbDate, parsePfbEvent, pfbCancelled } from './parser.js';
/** A separate runner keeps every previous adapter and its filtering unchanged. */
export async function collectPfb(options, extractor, client) {
    const maxEvents = boundedLimit(options.maxEvents, MAX_EVENTS_PER_URL, 1, MAX_EVENTS_PER_URL, 'maxEvents');
    const maxDetails = boundedLimit(options.maxDetails, MAX_DETAILS_PER_URL, 1, MAX_DETAILS_PER_URL, 'maxDetails');
    const started = new Date().toISOString(), notices = [], rejected = [], audits = [], events = [];
    const directory = options.offlineDir ? join(options.offlineDir, 'pfb') : null;
    if (!directory && !client)
        throw new Error('PFB_TRANSPORT_REQUIRED');
    const offlineFiles = directory ? new Set(await readdir(directory)) : new Set();
    const cards = new Map(), seenPages = new Set();
    const progress = options.onProgress ?? (() => { });
    let complete = true, fetchErrors = 0, detailRequests = 0, detailPages = 0, listingFallbacks = 0, outsideWindow = 0, processed = 0;
    let stopReason = 'completed', next = PFB.url;
    const accept = (r) => { events.push(...r.events); rejected.push(...r.rejected); notices.push(...r.notices); audits.push(...r.audits); outsideWindow += r.outsideWindow; };
    while (next) {
        if (seenPages.has(next)) {
            complete = false;
            notices.push({ code: 'PAGINATION_LOOP', message: next });
            break;
        }
        const offset = new URL(next).searchParams.get('start');
        const listingFile = offset && offset !== '0' ? `listing-start-${offset}.html` : 'listing.html';
        if (directory && !offlineFiles.has(listingFile) && seenPages.size) {
            complete = false;
            notices.push({ code: 'OFFLINE_LISTING_PARTIAL', message: `Saved repertoire has a next page (${next}); ${listingFile} is not supplied. No network used.` });
            break;
        }
        seenPages.add(next);
        progress({ stage: 'listing', completed: seenPages.size - 1, total: null, message: `PFB: ${next}` });
        let page;
        try {
            const response = directory ? { html: await readFile(join(directory, listingFile), 'utf8'), url: next } : await client.request(next);
            if (new URL(response.url).origin !== PFB.origin || new URL(response.url).pathname.replace(/\/$/, '') !== '/repertuar')
                throw new Error('LISTING_IDENTITY_MISMATCH');
            page = pfbListing(extractor, response.html);
            if (!page.recognized)
                throw new Error('LIST_LAYOUT_UNRECOGNIZED');
        }
        catch (error) {
            if (!cards.size)
                throw new Error(`PFB_LIST_FAILED: ${String(error)}`);
            complete = false;
            fetchErrors++;
            notices.push({ code: 'LIST_PAGE_FAILED', message: String(error) });
            break;
        }
        const batch = [];
        for (const card of page.cards) {
            const url = pfbUrl(card.href, next);
            if (!url) {
                complete = false;
                notices.push({ code: 'INVALID_CARD_URL', message: `Ignored non-event URL: ${card.href}` });
                continue;
            }
            const id = pfbId(url);
            if (!cards.has(id)) {
                const valid = { ...card, href: url };
                cards.set(id, valid);
                batch.push(valid);
            }
        }
        const following = nextPfbPage(page.pages, next);
        if (!following && page.pages.some(p => p.nextIcon)) {
            complete = false;
            notices.push({ code: 'PAGINATION_STOP', message: 'A next-page control has no safe forward repertoire URL.' });
        }
        if (seenPages.size > 1 && batch.length === 0) {
            complete = false;
            notices.push({ code: 'PAGINATION_STOP', message: 'The next page yielded no new event IDs.' });
            break;
        }
        for (const card of batch) {
            if (processed >= maxDetails) {
                complete = false;
                stopReason = 'detail_limit';
                break;
            }
            if (deduplicate(events).length >= maxEvents) {
                complete = false;
                stopReason = 'event_limit';
                break;
            }
            const id = pfbId(card.href), listed = cardPfbDate(card);
            if (listed && !inWindow(listed.date, listed.endDate, options.window)) {
                outsideWindow++;
                processed++;
                continue;
            }
            progress({ stage: 'details', completed: processed, total: cards.size, message: `PFB: ${card.title}`, events: deduplicate(events).length, errors: fetchErrors, fallbacks: listingFallbacks });
            // A cancellation on the matching card is already authoritative negative evidence.
            if (pfbCancelled(card.title, card.price, card.description)) {
                accept(parsePfbEvent(blankPfbDetail(), card.href, card, options));
                processed++;
                continue;
            }
            let raw;
            try {
                if (directory)
                    raw = pfbDetail(extractor, await readFile(join(directory, `${id}.html`), 'utf8'));
                else if (detailRequests < MAX_EVENT_PAGE_REQUESTS) {
                    detailRequests++;
                    const detail = await client.request(card.href);
                    if (pfbId(detail.url) !== id)
                        throw new Error('DETAIL_REDIRECT_IDENTITY_MISMATCH');
                    raw = pfbDetail(extractor, detail.html);
                }
                else {
                    complete = false;
                    stopReason = 'request_limit';
                    notices.push({ code: 'REQUEST_LIMIT', event_id: id, message: 'PFB event-page request budget exhausted.' });
                }
                if (raw && (!raw.recognized || (!raw.title && !raw.properties.length))) {
                    complete = false;
                    notices.push({ code: 'DETAIL_LAYOUT_UNRECOGNIZED', event_id: id, message: 'Using only matching repertoire card data.' });
                    raw = undefined;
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
                    rejected.push({ source_id: id, url: card.href, title: card.title, code: 'DETAIL_NOT_AVAILABLE', message: 'Listing fallback disabled.', scope: 'event' });
                    processed++;
                    continue;
                }
                listingFallbacks++;
                raw = blankPfbDetail();
                notices.push({ code: 'LISTING_ONLY', event_id: id, message: 'Only the matching card: no invented duration, price or room.' });
            }
            accept(parsePfbEvent(raw, card.href, card, options));
            processed++;
        }
        if (stopReason !== 'completed')
            break;
        if (deduplicate(events).length >= maxEvents && following) {
            complete = false;
            stopReason = 'event_limit';
            break;
        }
        if (processed >= maxDetails && following) {
            complete = false;
            stopReason = 'detail_limit';
            break;
        }
        if (seenPages.size >= MAX_DETAILS_PER_URL && following) {
            complete = false;
            notices.push({ code: 'PAGINATION_STOP', message: 'PFB listing-page budget exhausted.' });
            break;
        }
        next = following;
    }
    const all = deduplicate(events), unique = all.slice(0, maxEvents), ids = new Set(unique.map(e => e.id));
    if (all.length > unique.length) {
        complete = false;
        stopReason = 'event_limit';
    }
    progress({ stage: 'finalize', completed: 1, total: 1, message: `PFB: ${unique.length} rekordow`, events: unique.length, errors: fetchErrors, fallbacks: listingFallbacks });
    return { events: unique, rejected, report: {
            started_at: started, finished_at: new Date().toISOString(), mode: directory ? 'offline' : 'live', engine: extractor.engine, window: options.window, source: PFB.url,
            discovered: cards.size, source_events_processed: processed, source_events_unprocessed: cards.size - processed,
            detail_pages: detailPages, detail_requests: detailRequests, listing_fallbacks: listingFallbacks, hydration_requests: 0,
            fetch_errors: fetchErrors, outside_window: outsideWindow, events_total: unique.length, rejected_total: rejected.length, collection_complete: complete,
            limits: { max_events_per_url: maxEvents, max_details: maxDetails, max_event_page_requests: MAX_EVENT_PAGE_REQUESTS },
            event_limit_reached: unique.length >= maxEvents, events_omitted_by_limit: all.length - unique.length, stop_reason: stopReason,
            notices, audits: audits.filter(a => ids.has(a.event_id)),
        } };
}
//# sourceMappingURL=runner.js.map