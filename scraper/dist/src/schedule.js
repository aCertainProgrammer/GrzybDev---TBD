import { addDays, clean, dateTokens, fold, minutesBetween, parseDateField, plusMinutes, programDates, timeRanges, timeValues, uniqueSessions, weekday } from "./dates.js";
export function durationFromDescription(text) {
    const s = fold(text);
    // Reject durations of a round, interval, break or a supporting activity.
    const m = /(?:^|\n)\s*czas trwania(?:\s+(?:show|wydarzenia|spektaklu|koncertu|filmu|wycieczki))?\s*:\s*(\d{1,3})\s*(minut\w*|min\.?|godzin\w*|godz\.?|h)\b/im.exec(s);
    if (m) {
        const value = +m[1] * (/^(godz|h)/.test(m[2]) ? 60 : 1);
        return value > 0 && value <= 1440 ? value : null;
    }
    for (const [word, n] of [["poltoragodzinn", 90], ["dwugodzinn", 120], ["trzygodzinn", 180], ["jednogodzinn", 60]]) {
        if (new RegExp(`\\b${word}[a-z]*\\s+(?:wycieczk|spektakl|koncert|widowisk)[a-z]*`).test(s))
            return n;
    }
    return null;
}
export function dailyRanges(text) {
    const s = fold(text);
    const m = /godziny\s+(?:warsztatow|zajec|seansow|sesji)\s*[-\u2013\u2014:]?\s*codziennie\s*:\s*([\s\S]*?)(?=\n\s*(?:lokalizacja|zapisy|cena|miejsce|uwaga)\s*:|$)/i.exec(s);
    return m ? timeRanges(m[1]) : [];
}
const weekdays = { poniedzialek: 1, wtorek: 2, sroda: 3, czwartek: 4, piatek: 5, sobota: 6, niedziela: 7 };
export function openingHours(text) {
    const result = { weekdays: new Map(), exceptions: [] };
    const lines = fold(text).split('\n');
    let active = false;
    for (const line of lines) {
        if (/godziny otwarcia\s*:/.test(line)) {
            active = true;
            continue;
        }
        if (!active)
            continue;
        const ranges = timeRanges(line);
        const names = [...line.matchAll(/poniedzialek|wtorek|sroda|czwartek|piatek|sobota|niedziela/g)].map(m => weekdays[m[0]]);
        if (names.length) {
            const days = names.length === 2 && /[-\u2013\u2014]/.test(line.split(':')[0] ?? '') ? Array.from({ length: ((names[1] - names[0] + 7) % 7) + 1 }, (_, i) => (names[0] + i - 1) % 7 + 1) : names;
            if (ranges.length)
                for (const d of days)
                    result.weekdays.set(d, ranges);
            continue;
        }
        const dates = dateTokens(line, 2000);
        if (dates.length === 1 && (ranges.length || /nieczynne|zamkniete/.test(line))) {
            const d = dates[0].date;
            result.exceptions.push({ day: +d.slice(8), month: +d.slice(5, 7), closed: /nieczynne|zamkniete/.test(line), ranges });
        }
    }
    return result;
}
export function openingFor(schedule, date) {
    const x = schedule.exceptions.find(r => r.day === +date.slice(8) && r.month === +date.slice(5, 7));
    if (x)
        return { closed: x.closed, ranges: x.ranges };
    const r = schedule.weekdays.get(weekday(date));
    return r ? { closed: false, ranges: r } : null;
}
export function buildSchedule(raw, listing) {
    const notices = [];
    const section = raw.sections.find(s => fold(clean(s.label)).replace(/:$/, '') === 'data wydarzenia');
    let main = parseDateField(section?.content ?? '', "sidebar");
    const extra = raw.nextDates.flatMap(t => parseDateField(t, "sidebar").sessions);
    let sessions = uniqueSessions([...main.sessions, ...extra]);
    let span = main.span;
    if (sessions.length === 0 && !span && listing?.occurrences.length) {
        sessions = listing.occurrences.map(s => ({ ...s }));
        notices.push({ code: "DATES_FROM_LISTING", message: "No usable sidebar dates; using the matching listing card." });
    }
    // The description only supplies dates when both structured sources lack them.
    if (!sessions.length && !span) {
        const labeled = raw.description.split('\n').filter(l => /^(?:kiedy|termin|data wydarzenia)\s*:/i.test(fold(l)));
        for (const l of labeled) {
            const p = parseDateField(l, "description");
            sessions.push(...p.sessions);
            span ??= p.span;
        }
        const rangeLine = raw.description.split('\n').find(l => /^czas trwania\s*:/i.test(fold(l)) && dateTokens(l).length === 2);
        if (!sessions.length && !span && rangeLine) {
            const d = dateTokens(rangeLine);
            if (d[1].date >= d[0].date)
                span = { from: d[0].date, to: d[1].date, start: null, end: null, source: "description" };
        }
    }
    const description = raw.description;
    const duration = durationFromDescription(description);
    const daily = dailyRanges(description), opening = openingHours(description);
    const hasProgram = /w programie\s*:/i.test(description) && /[-\u2013\u2014]\s*\d/.test(description);
    let kind = span ? "date_range" : "fixed";
    const exhibition = /wystaw/.test(fold(`${raw.title} ${(listing?.tags ?? []).join(' ')}`));
    const available = exhibition || opening.weekdays.size > 0 || hasProgram || sessions.some(s => s.start && s.end && duration && minutesBetween(s.start, s.end) > duration);
    if (!span && available)
        kind = "availability";
    const filled = [];
    for (const s0 of sessions) {
        const s = { ...s0 };
        const listTimes = listing?.occurrences.filter(l => l.date === s.date && l.start) ?? [];
        // Listing fills an unspecified time only for the SAME date and a unique time.
        if (!s.start && new Set(listTimes.map(l => l.start)).size === 1) {
            s.start = listTimes[0].start;
            s.timeSource = "listing";
        }
        if (!s.start && daily.length) {
            for (const range of daily)
                filled.push({ ...s, ...range, endDate: range.end < range.start ? addDays(s.date, 1) : undefined, timeSource: "description.daily", endSource: "description.daily" });
            continue;
        }
        const rule = openingFor(opening, s.date);
        if (rule) {
            if (rule.closed) {
                if (s.source === "sidebar" || s.source === "listing")
                    notices.push({ code: "SCHEDULE_CONFLICT", date: s.date, message: "Description says closed; structured date retained by priority rule.", chosen: `${s.start ?? '?'}-${s.end ?? '?'}`, alternative: "closed" });
                else
                    continue;
            }
            else {
                const matching = rule.ranges.find(r => r.start === s.start);
                if (!s.start && rule.ranges.length) {
                    for (const r of rule.ranges)
                        filled.push({ ...s, ...r, timeSource: "description.weekly", endSource: "description.weekly" });
                    continue;
                }
                if (s.start && !matching)
                    notices.push({ code: "SCHEDULE_CONFLICT", date: s.date, message: "Structured time takes precedence; incompatible description end was not merged.", chosen: `${s.start}-${s.end ?? '?'}`, alternative: rule.ranges.map(r => `${r.start}-${r.end}`).join(',') });
                else if (matching && s.end && matching.end !== s.end)
                    notices.push({ code: "SCHEDULE_CONFLICT", date: s.date, message: "Sidebar closing time takes precedence.", chosen: s.end, alternative: matching.end });
                else if (matching && !s.end) {
                    s.end = matching.end;
                    s.endSource = "description.weekly";
                    if (s.end < s.start)
                        s.endDate = addDays(s.date, 1);
                }
            }
        }
        // Exact duration can derive the end of a FIXED session, never opening hours.
        if (kind === "fixed" && s.start && !s.end && duration) {
            const end = plusMinutes(s.date, s.start, duration);
            if (end) {
                s.end = end.time;
                s.endDate = end.date;
                s.endSource = "description.duration";
            }
            else
                notices.push({ code: "AMBIGUOUS_LOCAL_TIME", date: s.date, message: "Could not derive an end across a timezone ambiguity." });
        }
        filled.push(s);
    }
    // Registration / check-in / first-round hours are not extra sessions.
    if (sessions.length && /(?:start pierwszej rundy|potwierdzenie obecnosci)/i.test(fold(description)))
        notices.push({ code: "PROGRAM_TIMES_NOT_SESSIONS", message: "Registration/round times retained in description, not used to overwrite sidebar." });
    if (!span && filled.every(s => s.start === null))
        kind = "unknown";
    return { sessions: uniqueSessions(filled), span, kind, duration, notices };
}
export function nestedProgram(text, anchorYear) {
    const idx = fold(text).indexOf("w programie:");
    if (idx < 0)
        return { children: [], unparsed: [] };
    const children = [], unparsed = [];
    for (const original of text.slice(idx + "w programie:".length).split('\n')) {
        const line = clean(original);
        if (!line)
            continue;
        const m = /^(.+?)\s+[-\u2013\u2014]\s+(\d[\s\S]*)$/.exec(line);
        if (!m)
            continue;
        const dates = programDates(m[2], anchorYear);
        const timeLabel = /(?:w\s+)?godz(?:inach|\.)?\s*:?|o\s+godz\./i.exec(m[2]);
        const scope = timeLabel ? m[2].slice(timeLabel.index + timeLabel[0].length) : "";
        const ranges = timeRanges(scope), times = timeValues(scope);
        if (!dates.length) {
            unparsed.push(line);
            continue;
        }
        const slots = ranges.length ? ranges : times.length ? times.map(start => ({ start, end: null })) : [{ start: null, end: null }];
        children.push({ title: m[1], description: line, kind: ranges.length ? "availability" : times.length ? "fixed" : "unknown", sessions: dates.flatMap(date => slots.map(slot => ({ date, ...slot, source: "description", timeSource: "description.program", endSource: slot.end ? "description.program" : undefined, ...(slot.start && slot.end && slot.end < slot.start ? { endDate: addDays(date, 1) } : {}) }))) });
    }
    return { children, unparsed };
}
//# sourceMappingURL=schedule.js.map