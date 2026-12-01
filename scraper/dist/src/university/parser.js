import { createHash } from 'node:crypto';
import { clean, fold, inWindow, isDate, dateTime, timeRanges, timeValues, elapsedMinutes, addDays, validTime } from '../dates.js';
import { resolveLocation } from '../location.js';
import { parsePrice } from '../price.js';
import { deduplicate } from '../parser.js';
import { UG_VENUES } from './venues.js';
import { UNIVERSITIES, universityId } from './dom.js';
import { normalizeHours, parseUniTime, sourceDates, slotsFromListing } from './dates.js';
const obj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null;
const str = (v) => typeof v === 'string' ? v : '';
const norm = (s) => fold(clean(s)).replace(/[^a-z0-9]/g, '');
function eventJson(raw) {
    const events = [];
    function visit(v) {
        if (Array.isArray(v)) {
            v.forEach(visit);
            return;
        }
        const o = obj(v);
        if (!o)
            return;
        if ((Array.isArray(o['@type']) ? o['@type'] : [o['@type']]).some(t => t === 'Event' || t === 'https://schema.org/Event'))
            events.push(o);
        if (o['@graph'])
            visit(o['@graph']);
    }
    for (const s of raw.jsonLd)
        try {
            visit(JSON.parse(s));
        }
        catch { /* broken metadata cannot break the visible event */ }
    return events.find(e => norm(str(e.name)) === norm(raw.title)) ?? (events.length === 1 && !raw.title ? events[0] : null);
}
function classify(title, tags) {
    const t = fold(`${title} ${tags.join(' ')}`);
    return (/warsztat/.test(t) ? 'warsztaty' : /konferencj|kongres/.test(t) ? 'konferencja' : /wystaw/.test(t) ? 'wystawa' : /seminarium|wyklad|nauk/.test(t) ? 'edukacja' : /koncert/.test(t) ? 'muzyka' : 'spotkanie');
}
function costFrom(description) {
    const f = fold(description);
    if (/\bwstep\s+(?:wolny|bezplatny)\b|\budzial(?:\s+w\s+wydarzeniu)?\s+(?:jest\s+)?bezplatny\b|\bbilet\s+(?:jest\s+)?(?:w\s+100%\s+)?darmowy\b/.test(f))
        return { amount_pln: 0, display: 'Bezp\u0142atne' };
    const line = description.split('\n').find(l => /^(?:cena|bilet(?:y)?|wstep)\s*:/i.test(fold(l)));
    return line ? parsePrice(line.replace(/^[^:]+:/, '')) : { amount_pln: null, display: 'brak danych' };
}
function pgPlace(raw) {
    if (clean(raw.place))
        return clean(raw.place);
    const lines = raw.description.split('\n').map(clean).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = /^(?:miejsce(?:\s+(?:warsztatow|wydarzenia|spotkania|konferencji))?|lokalizacja|adres)\s*:/i.exec(fold(line));
        if (m) {
            const value = clean(line.slice(m[0].length) || lines[i + 1]);
            if (value)
                return value;
        }
    }
    // The host university is not necessarily the venue. Use only a sentence explicitly
    // placing the main event; never a biography, registration deadline or welcome event.
    for (const line of lines) {
        const f = fold(line);
        if (/poprzedzi|powitaln|towarzysz|w drugim dniu|gala wreczenia|zgloszenia/.test(f))
            continue;
        if (!/zaplanowano|odbedzie|odpowiemy|spotkamy|zapraszamy.*(?:w|do)/.test(f))
            continue;
        const m = /\b(?:w|we)\s+((?:Europejskim Centrum|Kunszcie|Ratuszu|Muzeum|Gmachu|Bibliotece|Auli|Teatrze)[^\n]*?)(?=\s+podczas\b|[.!?]$|$)/iu.exec(line);
        if (m)
            return clean(m[1]).replace(/[.]$/, '');
    }
    return null;
}
function locationFrom(source, raw, card, json, settings, notices) {
    const jsonPlace = obj(json?.location), jsonAddress = obj(jsonPlace?.address);
    const jsonName = str(jsonPlace?.name), city = str(jsonAddress?.addressLocality), street = str(jsonAddress?.streetAddress);
    let place = clean(source === 'ug' ? raw.place || card?.place : pgPlace(raw) || card?.place) || null;
    const sources = [raw.place ? 'sidebar.location' : source === 'pg' && place ? 'description.explicit_location' : 'listing.location'];
    // For PG the supplied Event JSON-LD uses a generic campus address. Never copy
    // CollegeOrUniversity.geo or silently assign this campus to an off-campus event.
    if (source === 'pg' && !place && jsonPlace && city) {
        const genericCampus = norm(jsonName) === 'politechnikagdanska' && /narutowicza\s+11\/12/.test(fold(street));
        if (genericCampus)
            notices.push({ code: 'GENERIC_CAMPUS_LOCATION_IGNORED', message: 'Template campus address is not proof of the event venue; explicit place required.' });
        else {
            place = clean([jsonName, street, city].filter(Boolean).join(', '));
            sources[0] = 'event_jsonld.location';
        }
    }
    if (!place)
        return { location: { name: null, address: null, district: null, lat: null, lng: null }, accepted: false, reason: 'MISSING_LOCATION', sources };
    let cityConfirmed = false;
    if (source === 'ug') {
        const f = fold(place);
        for (const venue of UG_VENUES) {
            const escaped = venue.street.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (venue.institution.test(f) && new RegExp(`\\b${escaped}\\s+${venue.number}(?![\\d\\p{L}/])`, 'u').test(f)) {
                const initial = resolveLocation(place, null, { lat: null, lng: null }, settings.venues);
                if (initial.reason === 'OUTSIDE_GDANSK')
                    return initial;
                sources.push(`verified_venue_city:${venue.source}`);
                cityConfirmed = true;
                break;
            }
        }
    }
    const actualPlace = place;
    const campus = source === 'pg' && /gmach\s+glowny\s+(?:pg|politechniki\s+gdanskiej)\b/.test(fold(place));
    if (campus && fold(jsonName) === 'politechnika gdanska' && fold(city) === 'gdansk') {
        const initial = resolveLocation(place, null, { lat: null, lng: null }, settings.venues);
        if (initial.reason === 'OUTSIDE_GDANSK')
            return initial;
        cityConfirmed = true;
        sources.push('event_jsonld.address_for_explicit_pg_main_building');
    }
    else if (source === 'pg' && jsonName && place && norm(place) !== norm(jsonName)) {
        notices.push({ code: 'LOCATION_JSONLD_CONFLICT', message: 'Explicit event venue retained; generic JSON-LD campus location ignored.', chosen: place, alternative: [jsonName, street, city].join(', ') });
    }
    if (cityConfirmed && !/\bgdansk(?:u|iem)?\b/.test(fold(place)))
        place += ', Gda\u0144sk';
    const resolved = resolveLocation(place, null, { lat: null, lng: null }, settings.venues);
    resolved.sources = [...sources, ...resolved.sources];
    const streetIndex = /\bul\.\s*/i.exec(actualPlace)?.index;
    if (streetIndex !== undefined && streetIndex > 0) {
        resolved.location.name = clean(actualPlace.slice(0, streetIndex)).replace(/,\s*$/, '');
        resolved.location.address = place.slice(streetIndex);
    }
    if (campus && resolved.accepted) {
        resolved.location.name = actualPlace;
        resolved.location.address = street ? `${street}, ${city}` : null;
    }
    // Keep the address in the exact source's inflected form; no geocoding guesses.
    if (source === 'pg' && /\bprzy\s+/i.test(actualPlace)) {
        const [name, ...rest] = actualPlace.split(/,?\s+przy\s+/i);
        resolved.location.name = clean(name);
        resolved.location.address = rest.join(' przy ').replace(/\s+w Gda\u0144sku\b/i, ', Gda\u0144sk');
    }
    return resolved;
}
function slotsFromDetail(source, raw, card, json, notices) {
    const out = [];
    if (source === 'ug') {
        for (const group of raw.groups) {
            const ts = group.times.map(parseUniTime).filter((v) => v !== null);
            if (!ts.length)
                continue;
            const a = ts[0], b = ts[1];
            if (b && a.date !== b.date) {
                out.push({ date: a.date, endDate: b.date, start: null, end: null, range: true, dateSource: 'sidebar', timeSource: 'ug.range', boundaryStart: a.time, boundaryEnd: b.time });
            }
            else
                out.push({ date: a.date, start: a.time, end: b?.time ?? null, range: false, dateSource: 'sidebar', timeSource: 'ug.structured_time' });
            for (const t of group.times) {
                const fromIso = parseUniTime({ text: '', iso: t.iso }), shown = parseUniTime(t);
                if (fromIso && shown && (fromIso.date !== shown.date || fromIso.time !== shown.time))
                    notices.push({ code: 'TIME_ATTRIBUTE_CONFLICT', message: 'Visible structural time retained over conflicting datetime attribute.', chosen: t.text, alternative: t.iso });
            }
        }
    }
    else {
        let dates = raw.headerDates.map(t => isDate(t.iso) ? t.iso : parseUniTime(t)?.date).filter((d) => !!d);
        if (!dates.length)
            dates = sourceDates(raw.headerDateText);
        const hours = normalizeHours(raw.headerTime || card?.time || '');
        const range = timeRanges(hours)[0], start = range?.start ?? timeValues(hours)[0] ?? null, end = range?.end ?? null;
        if (dates.length > 1 && dates[0] !== dates[1])
            out.push({ date: dates[0], endDate: dates[1], start: null, end: null, range: true, dateSource: 'sidebar', timeSource: 'pg.header.range', boundaryStart: start, boundaryEnd: end });
        else if (dates[0])
            out.push({ date: dates[0], start, end, ...(start && end && end < start ? { endDate: addDays(dates[0], 1) } : {}), range: false, dateSource: 'sidebar', timeSource: raw.headerTime ? 'pg.header.time' : 'listing.time' });
        if (json && str(json.startDate).includes('T00:00') && dates.length)
            notices.push({ code: 'JSONLD_MIDNIGHT_IGNORED', message: 'PG template midnight is not a confirmed event hour; visible header/listing has priority.' });
    }
    if (out.length)
        return out;
    if (card) {
        const list = slotsFromListing(card.dates, card.time);
        if (list.length)
            return list;
    }
    if (json) {
        const date = str(json.startDate).slice(0, 10);
        if (isDate(date))
            return [{ date, start: null, end: null, range: false, dateSource: 'sidebar', timeSource: 'unknown_jsonld_time' }];
    }
    return [];
}
function validation(e, source) {
    const errors = [];
    if (!isDate(e.event_date) || e.event_end_date && (!isDate(e.event_end_date) || e.event_end_date < e.event_date))
        errors.push('INVALID_DATE');
    if (!e.title)
        errors.push('MISSING_TITLE');
    if (!e.location.name && !e.location.address)
        errors.push('MISSING_LOCATION');
    if (!universityId(e.source.url, source))
        errors.push('INVALID_SOURCE_URL');
    if (e.start_date_time && !validTime(e.start_date_time.slice(11)))
        errors.push('INVALID_TIME');
    if (e.end_date_time && (!e.start_date_time || e.duration_minutes === null || e.duration_minutes <= 0))
        errors.push('NONPOSITIVE_DURATION');
    return errors;
}
export function parseUniversityEvent(source, raw, url, card, settings) {
    const r = { events: [], audits: [], rejected: [], notices: [], outsideWindow: 0 };
    const id = universityId(url, source), title = clean(raw.title || card?.title);
    const reject = (code, message) => r.rejected.push({ source_id: id ?? '', url, title, code, message, scope: 'event' });
    if (!id) {
        reject('INVALID_SOURCE_URL', 'Unrecognized university detail URL');
        return r;
    }
    if (raw.canonical && universityId(raw.canonical, source) !== id) {
        reject('IDENTITY_MISMATCH', 'Returned detail canonical URL does not match event ID');
        return r;
    }
    if (!title) {
        reject('MISSING_TITLE', 'No detail or listing title');
        return r;
    }
    const json = eventJson(raw), slots = slotsFromDetail(source, raw, card, json, r.notices);
    if (!slots.length) {
        reject('MISSING_DATE', 'No structural, listing or Event JSON-LD date');
        return r;
    }
    const loc = locationFrom(source, raw, card, json, settings, r.notices);
    if (!loc.accepted) {
        reject(loc.reason, 'No confirmed physical venue in Gdansk; the university name or footer alone is not sufficient.');
        return r;
    }
    const description = raw.description || card?.description || '', cost = costFrom(description);
    for (const s of slots) {
        if (!inWindow(s.date, s.endDate, settings.window)) {
            r.outsideWindow++;
            continue;
        }
        const duration = !s.range && s.start && s.end ? elapsedMinutes(s.date, s.start, s.endDate ?? s.date, s.end) : null;
        const e = { id: `${source}_${id}_${createHash('sha256').update([s.date, s.endDate ?? '', s.start ?? '', title].join('|')).digest('hex').slice(0, 20)}`,
            type: 'activity', event_date: s.date, ...(s.endDate ? { event_end_date: s.endDate } : {}), start_date_time: s.range ? null : dateTime(s.date, s.start), end_date_time: s.range ? null : dateTime(s.endDate ?? s.date, s.end),
            schedule_type: s.range ? 'date_range' : s.start ? 'fixed' : 'unknown', duration_minutes: duration, title, category: classify(title, raw.tags), tags: raw.tags.map(t => clean(t).toLowerCase()), description: clean(description),
            location: loc.location, cost, is_indoor: null, accessibility: { step_free_access: null, elevator: null, accessible_toilet: null, induction_loop: null }, source: { name: UNIVERSITIES[source].name, url } };
        const errors = validation(e, source);
        if (errors.length) {
            reject(errors.join(','), 'Invalid university occurrence');
            continue;
        }
        r.events.push(e);
        r.audits.push({ event_id: e.id, source_id: id, date_source: s.dateSource, start_source: s.range ? 'unknown_daily_hours' : s.timeSource, end_source: s.end ? s.timeSource : null, location_sources: loc.sources, price_source: cost.amount_pln !== null ? 'description' : 'unknown',
            ...(s.range ? { boundary_start: dateTime(s.date, s.boundaryStart ?? null), boundary_end: dateTime(s.endDate ?? s.date, s.boundaryEnd ?? null) } : {}) });
        if (s.range)
            r.notices.push({ code: 'RANGE_NOT_DAILY_SESSIONS', event_id: id, message: 'Date-range retained once; no daily hours or daily sessions fabricated.' });
    }
    r.events = deduplicate(r.events);
    return r;
}
export function blankUniversityDetail() { return { title: '', canonical: '', groups: [], headerDates: [], headerDateText: '', headerTime: '', place: '', description: '', tags: [], jsonLd: [] }; }
//# sourceMappingURL=parser.js.map