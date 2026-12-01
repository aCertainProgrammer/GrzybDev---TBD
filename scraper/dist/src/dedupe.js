import { clean, fold } from './dates.js';
const normalize = (s) => fold(clean(s)).replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
function sourceIdentity(e) {
    try {
        const u = new URL(e.source.url);
        return u.origin + u.pathname.replace(/\/$/, '');
    }
    catch {
        return e.source.url;
    }
}
function address(e) {
    // Preserve house numbers, slashes, floors and rooms; no fuzzy proximity matching.
    const a = fold(clean(e.location.address)).replace(/\bul\.(?=\s)/g, 'ulica ').replace(/^ulica\s+/, '').replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/');
    return a.replace(/\s*,\s*/g, ',').trim();
}
function samePlace(a, b) {
    const aa = address(a), ba = address(b);
    if (aa && ba && aa !== ba)
        return false;
    if (a.location.name && b.location.name && normalize(a.location.name) !== normalize(b.location.name))
        return false;
    if (a.location.district && b.location.district && normalize(a.location.district) !== normalize(b.location.district))
        return false;
    const gps = [a.location.lat, a.location.lng, b.location.lat, b.location.lng];
    if (gps.every(x => x !== null) && (Math.abs(a.location.lat - b.location.lat) > 0.00001 || Math.abs(a.location.lng - b.location.lng) > 0.00001))
        return false;
    if (aa && ba)
        return true;
    if (a.location.name && b.location.name)
        return true;
    return gps.every(x => x !== null);
}
function richness(e) {
    return Number(!!e.end_date_time) * 20 + Number(e.cost.amount_pln !== null) * 8 + Number(!!e.location.address) * 6 +
        Number(e.location.lat !== null && e.location.lng !== null) * 4 + Number(!!e.location.name) * 2 + Number(!!e.description);
}
export function deduplicateDetailed(events) {
    const buckets = new Map(), merges = [];
    for (const event of events) {
        const knownStart = !!event.start_date_time;
        const isJzg = (() => { try {
            return new URL(event.source.url).hostname === 'jestemzgdanska.pl';
        }
        catch {
            return false;
        } })();
        // Cross-ID semantic dedup is deliberately restricted to JZG and timed sessions.
        // Date-only listings, distinct child identities and different sources remain separate.
        const identity = isJzg && knownStart ? 'jzg-semantic' : sourceIdentity(event);
        const key = [identity, event.parent_id ?? 'parent', normalize(event.title), event.event_date, event.event_end_date ?? '', event.start_date_time ?? '?', event.schedule_type].join('|');
        const group = buckets.get(key) ?? [];
        const index = group.findIndex(old => samePlace(old, event) && !(old.end_date_time && event.end_date_time && old.end_date_time !== event.end_date_time));
        if (index < 0) {
            group.push(event);
            buckets.set(key, group);
            continue;
        }
        const old = group[index];
        const winner = richness(event) > richness(old) ? event : old, loser = winner === event ? old : event;
        group[index] = winner;
        if (winner.id !== loser.id || winner.source.url !== loser.source.url)
            merges.push({ kept_id: winner.id, removed_id: loser.id, kept_url: winner.source.url, removed_url: loser.source.url, reason: 'same_normalized_title_start_and_physical_place' });
    }
    const result = [...buckets.values()].flat().sort((a, b) => a.event_date.localeCompare(b.event_date) || (a.start_date_time?.slice(11) ?? '').localeCompare(b.start_date_time?.slice(11) ?? '') || a.title.localeCompare(b.title, 'pl'));
    return { events: result, merges };
}
//# sourceMappingURL=dedupe.js.map