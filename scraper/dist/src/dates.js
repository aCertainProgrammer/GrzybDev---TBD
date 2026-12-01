export const ZONE = "Europe/Warsaw";
export const clean = (s) => (s ?? "").replace(/[\u00a0\u202f\u200b]/g, " ").replace(/\s+/g, " ").trim();
export const fold = (s) => s.toLowerCase().replace(/\u0142/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const pad = (n) => String(n).padStart(2, "0");
const months = {
    stycznia: 1, styczen: 1, lutego: 2, luty: 2, marca: 3, marzec: 3, kwietnia: 4, kwiecien: 4, maja: 5, maj: 5,
    czerwca: 6, czerwiec: 6, lipca: 7, lipiec: 7, sierpnia: 8, sierpien: 8, wrzesnia: 9, wrzesien: 9,
    pazdziernika: 10, pazdziernik: 10, listopada: 11, listopad: 11, grudnia: 12, grudzien: 12,
};
export const MONTH_PATTERN = Object.keys(months).join("|");
export function isoDate(y, m, d) {
    if (![y, m, d].every(Number.isInteger) || y < 1900 || y > 2200)
        return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}
export function isDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return !!m && isoDate(Number(m[1]), Number(m[2]), Number(m[3])) === s;
}
export function addDays(s, days) {
    if (!isDate(s))
        throw new Error(`Invalid date: ${s}`);
    const d = new Date(`${s}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
export function todayWarsaw() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
}
export function makeWindow(from = todayWarsaw(), days = 5) {
    if (!Number.isInteger(days) || days < 1 || days > 90)
        throw new Error("--days must be an integer in 1..90");
    return { from, to: addDays(from, days - 1) };
}
export function inWindow(from, to, window) { return from <= window.to && (to ?? from) >= window.from; }
export function weekday(date) { return new Date(`${date}T12:00:00Z`).getUTCDay() || 7; }
export function dateTime(date, time) {
    if (!time)
        return null;
    return `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)} ${time}`;
}
export function validTime(t) { return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t); }
export function timeValues(text) {
    return [...text.matchAll(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g)].map(m => `${pad(Number(m[1]))}:${m[2]}`);
}
export function minutesBetween(start, end) { const n = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); return (n(end) - n(start) + 1440) % 1440; }
export function dateTokens(input, anchorYear) {
    const s = fold(input);
    const found = [];
    const patterns = [/\b(20\d{2})-(\d{2})-(\d{2})\b/g, /\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/g,
        new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_PATTERN})(?:\\s+(20\\d{2}))?\\b`, "g")];
    patterns.forEach((re, kind) => {
        for (const m of s.matchAll(re)) {
            const date = kind === 0 ? isoDate(+m[1], +m[2], +m[3]) : kind === 1 ? isoDate(+m[3], +m[2], +m[1]) : isoDate(Number(m[3] ?? anchorYear), months[m[2]], +m[1]);
            if (date)
                found.push({ date, index: m.index, end: m.index + m[0].length });
        }
    });
    return found.sort((a, b) => a.index - b.index).filter((t, i, arr) => !arr.slice(0, i).some(p => p.index === t.index));
}
export function parseDateField(text, source) {
    const dates = dateTokens(text);
    if (!dates.length)
        return { sessions: [], span: null };
    const first = dates[0];
    if (dates.length === 2 && /\bdo\s*:/i.test(text.slice(first.end, dates[1].index))) {
        const last = dates[1];
        if (last.date < first.date)
            return { sessions: [], span: null };
        const start = timeValues(text.slice(first.end, last.index))[0] ?? null;
        const end = timeValues(text.slice(last.end))[0] ?? null;
        if (last.date !== first.date)
            return { sessions: [], span: { from: first.date, to: last.date, start, end, source } };
        return { sessions: [{ date: first.date, start, end, source, timeSource: source, endSource: end ? source : undefined }], span: null };
    }
    const sessions = dates.flatMap((d, i) => {
        const field = text.slice(d.end, dates[i + 1]?.index ?? text.length);
        const ranges = timeRanges(field), times = timeValues(field);
        const slots = ranges.length ? ranges : times.length ? times.map(start => ({ start, end: null })) : [{ start: null, end: null }];
        return slots.map(({ start, end }) => ({ date: d.date, start, end, ...(start && end && end < start ? { endDate: addDays(d.date, 1) } : {}), source, timeSource: source, endSource: end ? source : undefined }));
    });
    return { sessions, span: null };
}
export function uniqueSessions(sessions) {
    const map = new Map();
    for (const s of sessions) {
        const key = `${s.date}|${s.start ?? "?"}`;
        const old = map.get(key);
        if (!old || (!old.end && s.end))
            map.set(key, s);
    }
    // Date-only evidence is redundant when a concrete session on that date exists.
    return [...map.values()].filter(s => s.start !== null || ![...map.values()].some(t => t.date === s.date && t.start !== null)).sort((a, b) => `${a.date} ${a.start ?? ""}`.localeCompare(`${b.date} ${b.start ?? ""}`));
}
export function timeRanges(text) {
    const re = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)\s*(?:[-\u2013\u2014]|do)\s*([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g;
    return [...text.matchAll(re)].map(m => ({ start: `${pad(+m[1])}:${m[2]}`, end: `${pad(+m[3])}:${m[4]}` })).filter(t => t.start !== t.end);
}
// Wall-clock arithmetic resolves Europe/Warsaw offsets with Intl; never uses host TZ.
// Ambiguous / nonexistent local times are not guessed when deriving an end time.
function localParts(ms) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
export function localInstant(date, time) {
    if (!isDate(date) || !validTime(time))
        return null;
    const wall = Date.parse(`${date}T${time}:00Z`);
    const candidates = [0, 60, 120, 180].map(offset => wall - offset * 60000).filter(ms => localParts(ms) === `${date} ${time}`);
    return candidates.length === 1 ? candidates[0] : null;
}
export function elapsedMinutes(date, start, endDate, end) {
    const a = localInstant(date, start), b = localInstant(endDate, end);
    return a !== null && b !== null && b > a ? (b - a) / 60000 : null;
}
export function plusMinutes(date, time, minutes) {
    if (!Number.isInteger(minutes) || minutes <= 0)
        return null;
    const instant = localInstant(date, time);
    if (instant === null)
        return null;
    const result = localParts(instant + minutes * 60000);
    return { date: result.slice(0, 10), time: result.slice(11) };
}
// Enumerations in a child program: "5, 6 i 12 grudnia" / "8-12 grudnia".
// The year must come from explicit parent date evidence, not the current clock.
export function programDates(text, anchorYear) {
    const s = fold(text), result = [];
    const re = new RegExp(`((?:\\d{1,2}\\s*(?:(?:,|i|oraz|[-\u2013\u2014])\\s*)?)+)\\s+(${MONTH_PATTERN})(?:\\s+(20\\d{2}))?\\b`, "g");
    for (const m of s.matchAll(re)) {
        const month = months[m[2]], year = Number(m[3] ?? anchorYear), days = m[1].trim();
        if (/^\d{1,2}\s*[-\u2013\u2014]\s*\d{1,2}$/.test(days)) {
            const [a, b] = days.match(/\d+/g).map(Number);
            if (b < a || b - a > 30)
                continue;
            for (let d = a; d <= b; d++) {
                const iso = isoDate(year, month, d);
                if (iso)
                    result.push(iso);
            }
        }
        else
            for (const n of days.match(/\d+/g) ?? []) {
                const iso = isoDate(year, month, +n);
                if (iso)
                    result.push(iso);
            }
    }
    return [...new Set(result)];
}
//# sourceMappingURL=dates.js.map