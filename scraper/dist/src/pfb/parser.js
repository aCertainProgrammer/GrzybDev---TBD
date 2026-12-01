import { createHash } from 'node:crypto';
import { addDays, clean, dateTime, dateTokens, elapsedMinutes, fold, inWindow, isDate, plusMinutes, timeRanges, timeValues, validTime } from '../dates.js';
import { PFB, pfbId, pfbUrl } from './dom.js';
const MONTHS = { sty: 'stycznia', lut: 'lutego', mar: 'marca', kwi: 'kwietnia', maj: 'maja', cze: 'czerwca', lip: 'lipca', sie: 'sierpnia', wrz: 'wrzesnia', paz: 'pazdziernika', lis: 'listopada', gru: 'grudnia' };
export function pfbDate(text) {
    const normalized = fold(clean(text)).replace(/\b(sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)\.?\b/g, m => MONTHS[m.replace('.', '')] ?? m);
    const tokens = dateTokens(normalized), first = tokens[0];
    if (!first)
        return null;
    const tail = normalized.slice(first.end, tokens[1]?.index ?? normalized.length);
    const range = timeRanges(tail)[0];
    const start = range?.start ?? timeValues(tail)[0] ?? null;
    let end = range?.end ?? null, endDate;
    if (tokens[1] && /(?:\bdo\b|[-\u2013\u2014])/.test(tail)) {
        if (tokens[1].date < first.date)
            return null;
        endDate = tokens[1].date;
        end = timeValues(normalized.slice(tokens[1].end))[0] ?? end;
    }
    else if (start && end && end < start)
        endDate = addDays(first.date, 1);
    return { date: first.date, start, end, ...(endDate && endDate !== first.date ? { endDate } : {}) };
}
export function cardPfbDate(card) {
    return pfbDate(card.dates) ?? pfbDate(card.dateBadge);
}
const HALLS = new Map([
    ['sala koncertowa', 'Sala Koncertowa'], ['sala kameralna', 'Sala Kameralna'],
    ['sala nad motlawa', 'Sala nad Mot\u0142aw\u0105'], ['sala biala', 'Sala Bia\u0142a'],
    ['sala debowa', 'Sala D\u0119bowa'],
]);
// These five named PFB halls occur in the supplied repertoire. The venue address
// must also be present in that page's contact block. A footer alone is NOT a venue.
function resolvePfbPlace(place, contacts) {
    if (!clean(place))
        return null;
    const room = HALLS.get(fold(clean(place)));
    const contact = contacts.find(t => /polska filharmonia baltycka/.test(fold(t)) &&
        /\bul\.\s*olowianka\s+1\b/.test(fold(t)) && /\b80-751\s+gdansk\b/.test(fold(t)));
    if (room && contact)
        return {
            location: { name: `${PFB.name} \u2014 ${room}`, address: 'ul. O\u0142owianka 1, 80-751 Gda\u0144sk', district: null, lat: null, lng: null },
            sources: ['pfb.named_hall', 'pfb.contact_block'], indoor: true,
        };
    // For other places require explicit city evidence IN the event location.
    const s = fold(place);
    if (!/\bgdansk(?:u|iem)?\b/.test(s) || /\b(?:sopot|sopocie|gdynia|gdyni|pruszcz)\b/.test(s))
        return null;
    return { location: { name: clean(place), address: null, district: null, lat: null, lng: null }, sources: ['event.explicit_city'], indoor: null };
}
export function pfbCancelled(title, price, description = '') {
    const heading = fold(clean(title)), status = fold(clean(price));
    return /(?:\(|\[|\s[-\u2013\u2014]\s)\s*odwol\w*\s*[)\]]?$/.test(heading) ||
        /^(?:wydarzenie\s+)?odwol\w*[.!]?$/.test(status) ||
        /^(?:uwaga[!:. ]+)?(?:wydarzenie|koncert|spektakl|warsztaty)\s+(?:(?:jest|zostal\w*)\s+)?odwol\w*\b/.test(fold(clean(description)));
}
function wholeDuration(text) {
    const m = /(?:^|\n)\s*czas trwania(?:\s+(?:wydarzenia|koncertu|warsztatow|spotkania|spektaklu))?\s*:\s*(?:(ok\.?|okolo|~)\s*)?(\d+(?:[.,]\d+)?)\s*(min(?:ut\w*)?\.?|h\b|godz\.?|godzin\w*)/i.exec(fold(text));
    if (!m)
        return null;
    let minutes = Number(m[2].replace(',', '.')) * (/^min/i.test(m[3]) ? 1 : 60);
    const after = fold(text).slice(m.index + m[0].length);
    if (!/^min/i.test(m[3])) {
        const extra = /^\s*(?:i\s*)?(\d+)\s*min/.exec(after);
        if (extra)
            minutes += Number(extra[1]);
    }
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 24 * 60)
        return null;
    return { minutes, approximate: !!m[1] };
}
function priceOf(value) {
    const text = clean(value), s = fold(text);
    if (!text)
        return { amount_pln: null, display: 'brak danych' };
    if (/^(?:wstep\s+)?(?:wolny|bezplatn\w*|darmow\w*)(?:[.!]|$)/.test(s))
        return { amount_pln: 0, display: 'Bezp\u0142atne' };
    const exact = /^(\d+(?:[,.]\d{1,2})?)\s*(?:zl|pln)$/.exec(s);
    return { amount_pln: exact ? Number(exact[1].replace(',', '.')) : null, display: text };
}
function prop(raw, label) {
    return clean(raw.properties.find(p => fold(clean(p.label)).replace(/:$/, '') === label)?.value);
}
function pfbCategory(title, categories) {
    const s = fold(`${title} ${categories}`);
    if (/warsztat/.test(s))
        return 'warsztaty';
    if (/\b(?:balet|ballet)\b/.test(s))
        return 'teatr';
    return 'muzyka';
}
/** Independent adapter: no changes to JZG/UG/PG parsing or global schema. */
export function parsePfbEvent(raw, url, card, settings) {
    const result = { events: [], rejected: [], notices: [], audits: [], outsideWindow: 0 };
    const id = pfbId(url), sourceUrl = pfbUrl(url), title = clean(raw.title || card?.title);
    const reject = (code, message) => result.rejected.push({ source_id: id ?? '', url, title, code, message, scope: 'event' });
    const notice = (code, message, extra = {}) => result.notices.push({ code, message, event_id: id ?? undefined, ...extra });
    if (!id || !sourceUrl) {
        reject('INVALID_SOURCE_URL', 'Expected a direct PFB repertoire URL.');
        return result;
    }
    if (raw.canonical && pfbId(raw.canonical) !== id) {
        reject('IDENTITY_MISMATCH', 'The canonical page is a different event.');
        return result;
    }
    if (card && pfbId(pfbUrl(card.href) ?? '') !== id) {
        reject('LISTING_IDENTITY_MISMATCH', 'Card and detail IDs differ.');
        return result;
    }
    if (!title) {
        reject('MISSING_TITLE', 'No title on the detail page or matching card.');
        return result;
    }
    const rawPrice = prop(raw, 'cena'), priceText = rawPrice || clean(card?.price);
    const description = raw.description || card?.description || '';
    if (pfbCancelled(raw.title, rawPrice, raw.description) ||
        (card && pfbCancelled(card.title, card.price, card.description))) {
        reject('EVENT_CANCELLED', 'Explicit cancellation of this occurrence; alternative times in prose are not new occurrences.');
        return result;
    }
    const detailDateText = prop(raw, 'data wydarzenia'), detailSlot = pfbDate(detailDateText), cardSlot = card ? cardPfbDate(card) : null;
    const descriptionDate = description.split('\n').find(line => /^(?:data wydarzenia|termin|kiedy)\s*:/i.test(fold(line)));
    let slot = detailSlot ?? cardSlot ?? (descriptionDate ? pfbDate(descriptionDate) : null);
    const dateSource = detailSlot ? 'sidebar' : cardSlot ? 'listing' : 'description';
    if (!slot) {
        reject('MISSING_DATE', 'No explicit event date; biography/program dates are not dates of the event.');
        return result;
    }
    slot = { ...slot };
    let timeSource = dateSource, endSource = slot.end ? dateSource : null;
    if (detailDateText && !detailSlot)
        notice('INVALID_STRUCTURED_DATE', 'Invalid date in the property table; used matching lower-priority evidence.');
    if (detailSlot && cardSlot) {
        if (detailSlot.date !== cardSlot.date || (detailSlot.start && cardSlot.start && detailSlot.start !== cardSlot.start)) {
            notice('DATE_TIME_CONFLICT', 'Property table wins over the listing; conflicting date/time is not combined.', { chosen: detailDateText, alternative: card?.dates });
        }
        else {
            // A card can fill time only on the same date and without conflicting starts.
            if (!slot.start && cardSlot.start) {
                slot.start = cardSlot.start;
                timeSource = 'listing';
            }
            if (!slot.end && cardSlot.end && slot.start === cardSlot.start && !slot.endDate) {
                slot.end = cardSlot.end;
                slot.endDate = cardSlot.endDate;
                endSource = 'listing';
            }
        }
    }
    // As in the previous adapters: out-of-window is a counter, NOT a rejection.
    if (!inWindow(slot.date, slot.endDate, settings.window)) {
        result.outsideWindow++;
        return result;
    }
    const detailPlace = prop(raw, 'miejsce'), place = detailPlace || clean(card?.place);
    const resolved = resolvePfbPlace(place, [...raw.venueContacts, ...(card?.venueContacts ?? [])]);
    if (!resolved) {
        reject(place ? 'LOCATION_UNCONFIRMED' : 'MISSING_LOCATION', 'No confirmed physical venue in Gdansk. A site footer alone is insufficient.');
        return result;
    }
    if (detailPlace && card?.place && fold(clean(detailPlace)) !== fold(clean(card.place))) {
        notice('LOCATION_CONFLICT', 'Property-table location wins over the matching card.', { chosen: detailPlace, alternative: card.place });
    }
    if (rawPrice && card?.price && fold(rawPrice) !== fold(clean(card.price)))
        notice('PRICE_CONFLICT', 'Property-table price wins.', { chosen: rawPrice, alternative: card.price });
    const categories = prop(raw, 'kategorie'), cost = priceOf(priceText), tags = ['filharmonia'];
    if (/warsztat/i.test(fold(title)))
        tags.push('warsztaty');
    if (/koncert edukacyjny/i.test(fold(categories)))
        tags.push('edukacja');
    if (/\b(?:dzieci|dziecka|maluszkow|uczniow)\b/.test(fold(description)))
        tags.push('dla dzieci');
    if (/\bsenior/.test(fold(`${title} ${description}`)))
        tags.push('seniorzy');
    if (/innych organizatorow/.test(fold(categories)) || /bilety u org/.test(fold(priceText)))
        tags.push('organizator zewn\u0119trzny');
    if (/wyprzedan|brak (?:wolnych )?biletow/.test(fold(priceText))) {
        tags.push('wyprzedane');
        notice('SOLD_OUT', 'Event retained with an explicit sold-out tag/price display; availability is not guaranteed.');
    }
    const registration = raw.registration || card?.registration || '';
    if (/nie akceptujemy|rejestracj.*(?:zakonczon|zamkniet)/.test(fold(registration))) {
        tags.push('rejestracja zako\u0144czona');
        notice('REGISTRATION_CLOSED', clean(registration));
    }
    const ticketScope = /jeden bilet normalny obejmuje[^.\n]*[.]?/i.exec(description)?.[0];
    if (ticketScope) {
        cost.display += ` \u2014 ${clean(ticketScope)}`;
        notice('TICKET_SCOPE', clean(ticketScope));
    }
    if (/prowizj.*operatora/.test(fold(description)))
        notice('BOOKING_FEE_UNQUANTIFIED', 'The page mentions an online booking fee without an amount; it was not added to the price.');
    const duration = wholeDuration(description);
    const isSpan = !!slot.endDate && slot.endDate > slot.date && (!slot.start || !slot.end || slot.endDate !== addDays(slot.date, 1) || slot.end >= slot.start);
    let durationMinutes = duration?.minutes ?? null;
    if (duration?.approximate && !isSpan) {
        tags.push('czas trwania orientacyjny');
        notice('APPROXIMATE_DURATION', `Source says approximately ${duration.minutes} minutes. No precise end time is derived.`);
    }
    if (!isSpan && slot.start && !slot.end && duration && !duration.approximate) {
        const end = plusMinutes(slot.date, slot.start, duration.minutes);
        if (end) {
            slot.end = end.time;
            slot.endDate = end.date === slot.date ? undefined : end.date;
            endSource = 'description.explicit_duration';
        }
        else
            notice('AMBIGUOUS_LOCAL_TIME', 'End time cannot safely be derived across a Warsaw clock change.');
    }
    if (!isSpan && slot.start && slot.end) {
        durationMinutes = elapsedMinutes(slot.date, slot.start, slot.endDate ?? slot.date, slot.end);
        if (duration && durationMinutes !== null && duration.minutes !== durationMinutes)
            notice('DURATION_CONFLICT', 'Explicit start/end times win over the described duration.');
    }
    const hash = createHash('sha256').update(`${id}|${slot.date}|${slot.start ?? '?'}|${slot.endDate ?? ''}|${place}`).digest('hex').slice(0, 20);
    const event = {
        id: `pfb_${id}_${hash}`, type: 'activity', title, category: pfbCategory(title, categories), tags,
        description: clean(description), event_date: slot.date,
        ...(isSpan ? { event_end_date: slot.endDate } : {}),
        start_date_time: isSpan ? null : dateTime(slot.date, slot.start),
        end_date_time: isSpan ? null : dateTime(slot.endDate ?? slot.date, slot.end),
        schedule_type: isSpan ? 'date_range' : slot.start ? 'fixed' : 'unknown',
        duration_minutes: isSpan ? null : durationMinutes, location: resolved.location,
        cost, is_indoor: resolved.indoor,
        accessibility: { step_free_access: null, elevator: null, accessible_toilet: null, induction_loop: null },
        source: { name: PFB.name, url: sourceUrl },
    };
    // Independent validator; the legacy JZG validator intentionally allows JZG URLs only.
    const errors = validatePfbEvent(event);
    if (errors.length) {
        reject('VALIDATION_FAILED', errors.join(', '));
        return result;
    }
    result.events.push(event);
    result.audits.push({ event_id: event.id, source_id: id, date_source: dateSource,
        start_source: isSpan ? 'unknown_daily_hours' : slot.start ? timeSource : 'unknown',
        end_source: isSpan ? null : endSource,
        location_sources: [detailPlace ? 'sidebar' : 'listing', ...resolved.sources],
        price_source: rawPrice ? 'sidebar' : card?.price ? 'listing' : 'unknown',
        ...(isSpan ? { boundary_start: dateTime(slot.date, slot.start), boundary_end: dateTime(slot.endDate, slot.end) } : {}),
    });
    return result;
}
export function validatePfbEvent(event) {
    const errors = [];
    if (!clean(event.title))
        errors.push('MISSING_TITLE');
    if (!pfbUrl(event.source.url))
        errors.push('INVALID_SOURCE_URL');
    if (!isDate(event.event_date) || event.event_end_date && (!isDate(event.event_end_date) || event.event_end_date < event.event_date))
        errors.push('INVALID_DATE');
    if (!event.location.name && !event.location.address)
        errors.push('MISSING_LOCATION');
    const datetime = (value) => {
        if (value === null)
            return null;
        const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})$/.exec(value);
        if (!m || !isDate(`${m[3]}-${m[2]}-${m[1]}`) || !validTime(m[4])) {
            errors.push('INVALID_DATETIME');
            return null;
        }
        return `${m[3]}-${m[2]}-${m[1]} ${m[4]}`;
    };
    const start = datetime(event.start_date_time), end = datetime(event.end_date_time);
    if (start && start.slice(0, 10) !== event.event_date)
        errors.push('DATE_MISMATCH');
    if (end && !start)
        errors.push('END_WITHOUT_START');
    if (start && end && end <= start)
        errors.push('NONPOSITIVE_DURATION');
    if (event.cost.amount_pln !== null && (!Number.isFinite(event.cost.amount_pln) || event.cost.amount_pln < 0))
        errors.push('INVALID_PRICE');
    return errors;
}
//# sourceMappingURL=parser.js.map