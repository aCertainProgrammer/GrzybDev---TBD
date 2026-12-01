import { clean, parseDateField, uniqueSessions } from "./dates.js";
import { districtFromTags } from "./location.js";
export const BASE = "https://jestemzgdanska.pl/pl/wydarzenia";
export function eventId(url) {
    try {
        return /-(\d+)\/?$/.exec(new URL(url, BASE).pathname)?.[1] ?? null;
    }
    catch {
        return null;
    }
}
export function eventUrl(href, base = BASE) {
    if (!href || /\s/.test(href))
        return null;
    try {
        const u = new URL(href, base);
        u.hash = "";
        if (u.protocol !== "https:" || u.hostname !== "jestemzgdanska.pl" || !u.pathname.startsWith("/pl/wydarzenia/") || !eventId(u.href))
            return null;
        return u.href;
    }
    catch {
        return null;
    }
}
export function parseListing(raw, base = BASE) {
    const result = [];
    for (const card of raw.cards) {
        const url = eventUrl(card.href, base);
        if (!url)
            continue;
        const aria = /^Wydarzenie:\s*([\s\S]+?),\s*Kiedy\?\s*(.*?),\s*Gdzie\?\s*([\s\S]*)$/.exec(clean(card.aria));
        const title = clean(aria?.[1] ?? card.title);
        if (!title)
            continue;
        const dates = parseDateField(aria?.[2] ?? card.datebox, "listing").sessions;
        for (const d of dates)
            if (d.start === "00:00") {
                d.start = null;
                d.end = null;
                d.timeSource = "listing_midnight_unspecified";
            }
        result.push({ id: eventId(url), url, title, place: clean(card.place || aria?.[3]) || null, tags: card.tags.map(clean).filter(Boolean), amenities: card.amenities,
            description: clean(card.description), occurrences: dates, district: districtFromTags(card.tags) });
    }
    return mergeCards(result);
}
export function mergeCards(cards) {
    const map = new Map();
    for (const c of cards) {
        const prev = map.get(c.id);
        if (!prev)
            map.set(c.id, { ...c, occurrences: [...c.occurrences] });
        else {
            prev.occurrences = uniqueSessions([...prev.occurrences, ...c.occurrences]);
            prev.tags = [...new Set([...prev.tags, ...c.tags])];
            prev.district ??= c.district;
            prev.place ??= c.place;
            prev.amenities = [...new Set([...prev.amenities, ...c.amenities])];
        }
    }
    return [...map.values()];
}
export function formFor(raw, window) {
    const form = new URLSearchParams();
    for (const i of raw.inputs) {
        if (i.name && !i.disabled && !/^(checkbox|radio|submit|button)$/i.test(i.type))
            form.set(i.name, i.value);
    }
    for (const s of raw.selects)
        if (s.name)
            form.set(s.name, s.value);
    form.set("iDataOd", window.from);
    form.set("iDataDo", window.to);
    form.set("iSzukanaFraza", "");
    return form;
}
export function discoverEndpoint(raw, base = BASE) {
    // Extract only the public $.post endpoint actually present in source HTML.
    for (const script of raw.scripts) {
        const m = /\$\.post\(\s*['"]([^'"]*n-filtruj-wydarzenia\?[^'"]*)/.exec(script);
        if (m) {
            const u = new URL(m[1], raw.base || base);
            if (u.origin !== new URL(BASE).origin)
                return null;
            u.search = "";
            return u.href;
        }
    }
    return null;
}
export function listingCount(raw) {
    const m = /kryteria:\s*(\d+)/i.exec(raw.countText);
    return m ? Number(m[1]) : null;
}
//# sourceMappingURL=listing.js.map