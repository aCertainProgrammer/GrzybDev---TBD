import { deduplicateDetailed } from "./dedupe.js";
import { createHash } from "node:crypto";
import { clean, dateTime, fold, inWindow, isDate, elapsedMinutes, validTime } from "./dates.js";
import { eventId, eventUrl } from "./listing.js";
import { coordinates, districtFromTags, resolveLocation } from "./location.js";
import { priceFrom } from "./price.js";
import { buildSchedule, nestedProgram } from "./schedule.js";
const hash = (value) => createHash("sha256").update(value).digest("hex").slice(0, 20);
export function emptyDetail() { return { title: "", description: "", sections: [], nextDates: [], place: "", tags: [], amenities: [], scripts: [], ogUrl: "", gadresId: "" }; }
function classify(title, tags, description) {
    const primary = fold(`${title} ${tags.join(' ')}`), secondary = fold(description.slice(0, 900));
    const rules = [[/wystaw|wernisaz|gcsw/, "wystawa"], [/warsztat|ceramiczn/, "warsztaty"], [/koncert|jazz|piano|chopin|muzycz/, "muzyka"], [/film|kino|seans/, "film"], [/teatr|spektakl/, "teatr"], [/biegan|trening|mecz|sport/, "sport"], [/pokemon|plansz|spotkan/, "spotkanie"], [/jarmark|swieta|swiatecz|mikolaj/, "rozrywka"]];
    return rules.find(([r]) => r.test(primary))?.[1] ?? rules.find(([r]) => r.test(secondary))?.[1] ?? "inne";
}
function normalizedTags(raw, card) {
    const tags = [...(card?.tags ?? []), ...raw.tags].map(t => clean(t).toLowerCase());
    const hints = fold([...raw.amenities, ...(card?.amenities ?? [])].join(' '));
    if (/fa-family|dedykowane dla rodzin|wydarzenie dla rodzin/.test(hints))
        tags.push("rodzinne");
    if (/fa-child|dedykowane dla dzieci/.test(hints))
        tags.push("dla dzieci");
    if (/fa-user-graduate|dla doroslych/.test(hints))
        tags.push("dla doros\u0142ych");
    if (/wheelchair|niepelnosprawn/.test(hints))
        tags.push("udogodnienia - zakres nieznany");
    return [...new Set(tags.filter(Boolean))];
}
function indoor(raw, card) {
    const hints = fold([...raw.amenities, ...(card?.amenities ?? [])].join(' '));
    // fa-home is the portal's explicit "Dostepne zadaszenie" flag.
    if (/fa-home|fa-house|pod dachem|zadaszenie/.test(hints))
        return true;
    if (/na swiezym powietrzu|pod golym niebem/.test(hints))
        return false;
    return null;
}
export function validateEvent(e) {
    const errors = [];
    if (!clean(e.title))
        errors.push("MISSING_TITLE");
    if (!isDate(e.event_date) || e.event_end_date && (!isDate(e.event_end_date) || e.event_end_date < e.event_date))
        errors.push("INVALID_DATE");
    if (!e.location.name && !e.location.address && !(e.location.lat !== null && e.location.lng !== null))
        errors.push("MISSING_LOCATION");
    if (!eventUrl(e.source.url))
        errors.push("INVALID_SOURCE_URL");
    const parse = (v) => {
        if (v === null)
            return null;
        const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2})$/.exec(v);
        if (!m || !isDate(`${m[3]}-${m[2]}-${m[1]}`) || !validTime(m[4])) {
            errors.push("INVALID_DATETIME");
            return null;
        }
        return `${m[3]}-${m[2]}-${m[1]} ${m[4]}`;
    };
    const start = parse(e.start_date_time), end = parse(e.end_date_time);
    if (start && start.slice(0, 10) !== e.event_date)
        errors.push("DATE_MISMATCH");
    if (end && !start)
        errors.push("END_WITHOUT_START");
    if (start && end && end <= start)
        errors.push("NONPOSITIVE_DURATION");
    if (e.cost.amount_pln !== null && (!Number.isFinite(e.cost.amount_pln) || e.cost.amount_pln < 0))
        errors.push("INVALID_PRICE");
    return errors;
}
export function parseEvent(raw, url, card, settings) {
    const result = { events: [], rejected: [], notices: [], audits: [], outsideWindow: 0 };
    const id = eventId(url), title = clean(raw.title || card?.title), sourceUrl = eventUrl(url);
    const reject = (code, message, scope = "event", otherTitle = title) => result.rejected.push({ source_id: id ?? "", url, title: otherTitle, code, message, scope });
    if (!id || !sourceUrl) {
        reject("INVALID_SOURCE_URL", "No valid direct source URL.");
        return result;
    }
    if (!title) {
        reject("MISSING_TITLE", "No title in detail or matching listing card.");
        return result;
    }
    const explicitId = raw.gadresId.replace(/\s/g, '');
    if (explicitId && explicitId !== id) {
        reject("IDENTITY_MISMATCH", "Detail page belongs to a different source event.");
        return result;
    }
    if (card && card.id !== id) {
        reject("LISTING_IDENTITY_MISMATCH", "Listing metadata does not match detail ID.");
        return result;
    }
    const labeledPlace = raw.description.split('\n').find(l => /^(?:lokalizacja|miejsce|gdzie|adres)\s*:/i.test(fold(l)))?.replace(/^[^:]+:/, '').trim();
    const place = clean(raw.place || card?.place || labeledPlace) || null;
    const district = districtFromTags(raw.tags) ?? card?.district ?? null;
    const loc = resolveLocation(place, district, coordinates(raw.scripts, id), settings.venues);
    if (!loc.accepted) {
        reject(loc.reason, "No usable physical location in confirmed Gdansk after merging sidebar/listing/venue registry.");
        return result;
    }
    const schedule = buildSchedule(raw, card);
    result.notices.push(...schedule.notices.filter(n => !n.date || inWindow(n.date, undefined, settings.window)).map(n => ({ ...n, event_id: id })));
    if (!schedule.sessions.length && !schedule.span) {
        reject("MISSING_DATE", "No valid date in sidebar, listing or labelled description.");
        return result;
    }
    if (raw.place && card?.place && clean(raw.place) !== clean(card.place))
        result.notices.push({ code: "LOCATION_CONFLICT", event_id: id, message: "Detail location kept over listing.", chosen: raw.place, alternative: card.place });
    const price = priceFrom(raw), tags = normalizedTags(raw, card);
    const base = { type: "activity", title, category: classify(title, tags, raw.description || card?.description || ''), tags,
        description: clean(raw.description || card?.description), location: loc.location, cost: price.cost, is_indoor: indoor(raw, card),
        accessibility: { step_free_access: null, elevator: null, accessible_toilet: null, induction_loop: null },
        source: { name: "Jestem z Gda\u0144ska", url: sourceUrl } };
    const locSources = [raw.place ? "sidebar" : card?.place ? "listing" : "description.location", ...loc.sources];
    function insert(session, kind, child, duration = schedule.duration) {
        if (!inWindow(session.date, session.endDate, settings.window)) {
            result.outsideWindow++;
            return;
        }
        const group = child ? hash(child.title) : "parent";
        const e = { ...base, id: `jzg_${id}_${hash(`${group}|${session.date}|${session.start ?? "?"}|${place}`)}`,
            event_date: session.date, start_date_time: dateTime(session.date, session.start), end_date_time: dateTime(session.endDate ?? session.date, session.end),
            schedule_type: kind, duration_minutes: kind === "fixed" && session.start && session.end ? elapsedMinutes(session.date, session.start, session.endDate ?? session.date, session.end) : duration,
            ...(child ? { title: `${title} - ${child.title}`, description: child.description, parent_id: `jzg_${id}`, is_indoor: /przed wejsciem|na zewnatrz|na swiezym powietrzu/.test(fold(child.description)) ? false : base.is_indoor, category: classify(child.title, tags, child.description) } : {}) };
        const errors = validateEvent(e);
        if (errors.length) {
            reject(errors.join(','), "Event validation failed.", child ? "subevent" : "event", e.title);
            return;
        }
        result.events.push(e);
        result.audits.push({ event_id: e.id, source_id: id, date_source: session.source, start_source: session.start ? session.timeSource : "unknown", end_source: session.end ? session.endSource ?? session.source : null, location_sources: locSources, price_source: price.source });
    }
    if (schedule.span) {
        const span = schedule.span;
        if (inWindow(span.from, span.to, settings.window)) {
            const e = { ...base, id: `jzg_${id}_${hash(`range|${span.from}|${span.to}|${place}`)}`, event_date: span.from, event_end_date: span.to,
                start_date_time: null, end_date_time: null, schedule_type: "date_range", duration_minutes: null };
            const errors = validateEvent(e);
            if (errors.length)
                reject(errors.join(','), "Range failed validation.");
            else {
                result.events.push(e);
                result.audits.push({ event_id: e.id, source_id: id, date_source: span.source, start_source: "unknown_daily_hours", end_source: null, location_sources: locSources, price_source: price.source,
                    boundary_start: dateTime(span.from, span.start), boundary_end: dateTime(span.to, span.end) });
                result.notices.push({ code: "RANGE_NOT_DAILY_SESSIONS", event_id: id, message: "One date-range record retained; daily opening hours were not invented." });
            }
        }
        else
            result.outsideWindow++;
    }
    else
        for (const s of schedule.sessions)
            insert(s, schedule.kind);
    if (settings.includeSubevents) {
        const years = [...new Set([...(schedule.span ? [schedule.span.from, schedule.span.to] : []), ...schedule.sessions.map(s => s.date)].map(d => +d.slice(0, 4)))];
        if (years.length === 1) {
            const nested = nestedProgram(raw.description, years[0]);
            for (const line of nested.unparsed)
                reject("UNPARSEABLE_SUBEVENT", "Could not determine child dates; parent retained.", "subevent", line);
            for (const child of nested.children)
                for (const s of child.sessions)
                    insert(s, child.kind, child, null);
        }
        else if (/w programie\s*:/i.test(raw.description))
            result.notices.push({ code: "SUBEVENT_YEAR_AMBIGUOUS", event_id: id, message: "Unqualified child years are ambiguous across year boundaries; parent retained." });
    }
    result.events = deduplicate(result.events);
    return result;
}
export function deduplicate(events) { return deduplicateDetailed(events).events; }
//# sourceMappingURL=parser.js.map