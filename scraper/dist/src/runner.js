import { deduplicateDetailed } from "./dedupe.js";
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { BASE, discoverEndpoint, eventId, formFor, listingCount, mergeCards, parseListing } from './listing.js';
import { clean, inWindow, parseDateField } from './dates.js';
import { deduplicate, emptyDetail, parseEvent } from './parser.js';
import { boundedLimit, MAX_DETAILS_PER_URL, MAX_EVENTS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from './limits.js';
/** Dedicated JZG collector. Other sources are orchestrated separately. */
export async function collect(options, extractor, client) {
    const maxEvents = boundedLimit(options.maxEvents, MAX_EVENTS_PER_URL, 1, MAX_EVENTS_PER_URL, 'maxEvents');
    const maxDetails = boundedLimit(options.maxDetails, MAX_DETAILS_PER_URL, 1, MAX_DETAILS_PER_URL, 'maxDetails');
    const maxHydration = boundedLimit(options.maxHydrationRequests, MAX_EVENT_PAGE_REQUESTS, 0, MAX_EVENT_PAGE_REQUESTS, 'maxHydrationRequests');
    const started = new Date().toISOString();
    const notices = [], rejected = [], audits = [], events = [];
    let cards = [];
    let detailPages = 0, listingFallbacks = 0, hydrationRequests = 0, detailRequests = 0;
    let outsideWindow = 0, fetchErrors = 0, processed = 0, complete = true;
    let stopReason = 'completed';
    const progress = options.onProgress ?? (() => { });
    const candidates = () => deduplicate(events).filter(e => inWindow(e.event_date, e.event_end_date, options.window));
    const offlineDetails = new Map();
    progress({ stage: 'listing', completed: 0, total: null, message: 'Jestem z Gdanska: pobieranie listy' });
    if (options.offlineDir) {
        const files = await readdir(options.offlineDir);
        const listingName = files.includes('listing.html') ? 'listing.html' : 'Wydarzenia.html';
        const listingRaw = extractor.listing(await readFile(join(options.offlineDir, listingName), 'utf8'));
        cards = parseListing(listingRaw);
        const count = listingCount(listingRaw);
        complete = count === null || count <= cards.length;
        if (!complete)
            notices.push({ code: 'OFFLINE_LISTING_PARTIAL', message: `Saved listing has ${cards.length} cards; source counter says ${count}. Offline run is a snapshot, not a complete live scrape.` });
        const detailFiles = files.filter(f => f.endsWith('.html') && f !== listingName);
        for (const [index, file] of detailFiles.entries()) {
            progress({ stage: 'files', completed: index, total: detailFiles.length, message: `Indeks lokalnych plikow: ${file}` });
            // Fixtures named by event ID are loaded lazily, after the source-event limit.
            const numericId = /^(\d+)\.html$/i.exec(file)?.[1];
            if (numericId)
                offlineDetails.set(numericId, { file });
            else {
                const raw = extractor.detail(await readFile(join(options.offlineDir, file), 'utf8'));
                const id = eventId(raw.ogUrl) || raw.gadresId.replace(/\s/g, '');
                if (id)
                    offlineDetails.set(id, { file, raw, url: cards.find(c => c.id === id)?.url ?? raw.ogUrl });
            }
        }
        progress({ stage: 'files', completed: detailFiles.length, total: detailFiles.length, message: 'Indeks plikow gotowy' });
    }
    else {
        if (!client)
            throw new Error('HTTP client required for live collection.');
        const initial = await client.request(BASE);
        const raw = extractor.listing(initial.html);
        const endpoint = discoverEndpoint(raw, initial.url);
        let listingRaw = raw;
        if (endpoint) {
            const form = formFor(raw, options.window);
            try {
                progress({ stage: 'listing', completed: 0, total: null, message: 'Filtrowanie listy: wybrane 5 dni / zakres CLI' });
                const filter = new URL(endpoint);
                filter.search = 'ajax&trybSzukania&kodJezyka=pl';
                listingRaw = extractor.listing((await client.request(filter.href, 'POST', form)).html);
                if (!listingRaw.cards.length && listingCount(listingRaw) !== 0)
                    throw new Error('Filtered response has no recognized cards or explicit zero count.');
                const count = listingCount(listingRaw);
                // Never ask for all cards when the initial filtered page already meets our limit.
                if (parseListing(listingRaw).length < maxDetails && (count === null || count > listingRaw.cards.length)) {
                    progress({ stage: 'listing', completed: 0, total: null, message: `Pobieranie kolejnych kart; limit szczegolow ${maxDetails}` });
                    const all = new URL(endpoint);
                    all.search = 'ajax&pokazWszystkie&trybSzukania&kodJezyka=pl';
                    const expanded = extractor.listing((await client.request(all.href, 'POST', form)).html);
                    if (expanded.cards.length || listingCount(expanded) === 0)
                        listingRaw = expanded;
                    else
                        throw new Error('Show-more response is not a recognized listing.');
                }
            }
            catch (error) {
                complete = false;
                fetchErrors++;
                notices.push({ code: 'LIST_FILTER_FAILED', message: String(error) });
            }
        }
        else {
            complete = false;
            notices.push({ code: 'LIST_ENDPOINT_MISSING', message: 'Using initial HTML; public show-more endpoint was not found. No guessed endpoint used.' });
        }
        cards = parseListing(listingRaw, initial.url);
        const count = listingCount(listingRaw);
        if (count !== null && count > listingRaw.cards.length) {
            complete = false;
            notices.push({ code: 'LIST_INCOMPLETE', message: `HTML contains ${listingRaw.cards.length} cards of ${count} reported.` });
        }
        if (!cards.length && count !== 0)
            throw new Error('LIST_LAYOUT_UNRECOGNIZED: keeping previous output untouched.');
    }
    cards = mergeCards(cards);
    const discovered = cards.length;
    if (cards.length > maxDetails) {
        complete = false;
        stopReason = 'detail_limit';
        notices.push({ code: 'DETAIL_LIMIT', message: `Only ${maxDetails}/${cards.length} source events will be processed.` });
        cards = cards.slice(0, maxDetails);
    }
    progress({ stage: 'listing', completed: 1, total: 1, message: `Znaleziono ${discovered}; wybrano ${cards.length} kart` });
    const updateDetail = (message) => progress({ stage: 'details', completed: processed, total: cards.length, message,
        events: Math.min(maxEvents, candidates().length), errors: fetchErrors, fallbacks: listingFallbacks });
    updateDetail('Start pobierania szczegolow');
    for (const card of cards) {
        updateDetail(`Pobieranie: ${card.id} / ${card.title}`);
        try {
            let raw, url = card.url;
            try {
                if (options.offlineDir) {
                    const stored = offlineDetails.get(card.id);
                    if (stored) {
                        raw = stored.raw ?? extractor.detail(await readFile(join(options.offlineDir, stored.file), 'utf8'));
                        url = stored.url ?? url;
                    }
                }
                else if (detailRequests < MAX_EVENT_PAGE_REQUESTS) {
                    detailRequests++;
                    const response = await client.request(url);
                    url = response.url;
                    updateDetail(`Parsowanie: ${card.id} / ${response.cached ? 'cache' : 'HTTP'}`);
                    raw = extractor.detail(response.html);
                }
                else {
                    complete = false;
                    stopReason = 'request_limit';
                    notices.push({ code: 'REQUEST_LIMIT', event_id: card.id, message: `${MAX_EVENT_PAGE_REQUESTS} event-page requests reached (including date hydration). Listing fallback only; no further GET.` });
                }
                if (raw && !raw.title && !raw.sections.length) {
                    notices.push({ code: 'DETAIL_LAYOUT_UNRECOGNIZED', event_id: card.id, message: 'No recognized event content; using listing metadata only.' });
                    raw = undefined;
                    complete = false;
                }
                if (raw)
                    detailPages++;
            }
            catch (error) {
                notices.push({ code: 'DETAIL_FETCH_FAILED', event_id: card.id, message: String(error) });
                complete = false;
                fetchErrors++;
            }
            if (!raw) {
                if (!options.listingFallback) {
                    notices.push({ code: 'DETAIL_NOT_AVAILABLE', event_id: card.id, message: 'No detail; listing-only records disabled.' });
                    continue;
                }
                raw = emptyDetail();
                listingFallbacks++;
                notices.push({ code: 'LISTING_ONLY', event_id: card.id, message: 'Date/title/location recovered from this card only; other fields remain unknown.' });
                updateDetail(`Odzyskiwanie danych z listy: ${card.id}`);
            }
            const result = parseEvent(raw, url, card, options);
            if (options.hydrateDates && !options.offlineDir && hydrationRequests < maxHydration) {
                const dates = [...new Set(result.events.filter(e => e.schedule_type === 'availability' && !e.parent_id && e.start_date_time && !e.end_date_time).map(e => e.event_date))];
                for (const date of dates) {
                    if (hydrationRequests >= maxHydration || detailRequests >= MAX_EVENT_PAGE_REQUESTS) {
                        notices.push({ code: 'HYDRATION_LIMIT', event_id: card.id, message: 'Missing ends remain null after reaching the hydration/request budget.' });
                        break;
                    }
                    const target = new URL(url);
                    target.searchParams.set('dataFiltra', date);
                    if (target.href === url)
                        continue;
                    hydrationRequests++;
                    detailRequests++;
                    updateDetail(`Uzupelnianie godzin: ${card.id} / ${date} / zapytania ${detailRequests}/${MAX_EVENT_PAGE_REQUESTS}`);
                    try {
                        const page = await client.request(target.href), enriched = extractor.detail(page.html);
                        const section = enriched.sections.find(s => clean(s.label) === 'Data wydarzenia');
                        const main = parseDateField(section?.content ?? '', 'sidebar');
                        if (main.span || !main.sessions.some(s => s.date === date)) {
                            notices.push({ code: 'DATE_QUERY_NOT_HONORED', event_id: card.id, date, message: 'Returned sidebar does not match requested date; no hours copied.' });
                            continue;
                        }
                        const fresh = parseEvent(enriched, page.url, card, { ...options, includeSubevents: false });
                        const replacement = fresh.events.filter(e => e.event_date === date && !e.parent_id);
                        if (replacement.length) {
                            result.events = result.events.filter(e => e.event_date !== date || !!e.parent_id).concat(replacement);
                            result.audits.push(...fresh.audits.filter(a => replacement.some(e => e.id === a.event_id)));
                            result.notices.push(...fresh.notices);
                        }
                    }
                    catch (error) {
                        fetchErrors++;
                        notices.push({ code: 'DATE_ENRICHMENT_FAILED', event_id: card.id, date, message: String(error) });
                    }
                }
            }
            events.push(...result.events);
            rejected.push(...result.rejected);
            notices.push(...result.notices);
            audits.push(...result.audits);
            outsideWindow += result.outsideWindow;
        }
        finally {
            processed++;
            updateDetail(`Zakonczono: ${card.id}`);
        }
        // Limits count validated, deduplicated occurrences, not failed pages or duplicates.
        if (candidates().length >= maxEvents) {
            if (processed < discovered || candidates().length > maxEvents) {
                complete = false;
                stopReason = 'event_limit';
                notices.push({ code: 'EVENT_LIMIT_REACHED', message: `Stopped at ${maxEvents} result records for ${BASE}; remaining detail URLs were not fetched.` });
            }
            break;
        }
    }
    updateDetail(stopReason === 'completed' ? 'Wybrane podstrony przetworzone' : `Zatrzymano: ${stopReason}`);
    progress({ stage: 'finalize', completed: 0, total: 1, message: 'Deduplikacja, walidacja i limit wyniku' });
    const all = candidates(), unique = all.slice(0, maxEvents);
    for (const merge of deduplicateDetailed(events).merges)
        notices.push({ code: 'SEMANTIC_DUPLICATE', event_id: merge.kept_id, chosen: merge.kept_url, alternative: merge.removed_url, message: JSON.stringify(merge) });
    const ids = new Set(unique.map(e => e.id));
    const auditMap = new Map(audits.filter(a => ids.has(a.event_id)).map(a => [a.event_id, a]));
    if (rejected.filter(r => r.scope === 'event').length / Math.max(1, processed) > 0.05) {
        notices.push({ code: 'HIGH_REJECTION_RATE', message: 'More than 5% of processed source events rejected. Review rejection reasons / markup changes; never fabricate data to meet a target.' });
    }
    progress({ stage: 'finalize', completed: 1, total: 1, message: `Gotowe: ${unique.length} rekordow; odrzucono ${rejected.length}`, events: unique.length, errors: fetchErrors, fallbacks: listingFallbacks });
    return { events: unique, rejected, report: {
            started_at: started, finished_at: new Date().toISOString(), mode: options.offlineDir ? 'offline' : 'live', engine: extractor.engine,
            window: options.window, source: BASE, discovered, source_events_processed: processed, source_events_unprocessed: discovered - processed,
            detail_pages: detailPages, detail_requests: detailRequests, listing_fallbacks: listingFallbacks, hydration_requests: hydrationRequests,
            fetch_errors: fetchErrors, outside_window: outsideWindow, events_total: unique.length, rejected_total: rejected.length, collection_complete: complete,
            limits: { max_events_per_url: maxEvents, max_details: maxDetails, max_event_page_requests: MAX_EVENT_PAGE_REQUESTS },
            event_limit_reached: unique.length >= maxEvents, events_omitted_by_limit: all.length - unique.length, stop_reason: stopReason,
            notices, audits: [...auditMap.values()],
        } };
}
//# sourceMappingURL=runner.js.map