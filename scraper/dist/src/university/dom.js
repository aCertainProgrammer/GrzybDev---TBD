export const UNIVERSITIES = {
    ug: { url: 'https://ug.edu.pl/news/pl/events', origin: 'https://ug.edu.pl', name: 'Uniwersytet Gda\u0144ski' },
    pg: { url: 'https://pg.edu.pl/wydarzenia', origin: 'https://pg.edu.pl', name: 'Politechnika Gda\u0144ska' },
};
const UG_LIST = {
    cards: { select: '.view-id-wydarzenia .row.mx-0', many: true, fields: {
            href: { select: 'h3 a[href]', attr: 'href' }, title: { select: 'h3 a[href]' }, dates: { select: 'b.text-primary', lines: true },
            time: { select: '.never-hour-field' }, place: { select: '.mt-2 p' }, description: { select: 'h3 p' }, tags: { select: '.never-tags', many: true },
        } }, next: { select: '.view-id-wydarzenia a[rel="next"], .view-id-wydarzenia .pager__item--next a, .view-id-wydarzenia .pager__item a[title="Go to next page"]', attr: 'href', many: true },
    recognized: { select: '.view-id-wydarzenia', attr: 'class' },
};
const PG_LIST = {
    cards: { select: 'main .events-view-wrapper a.event', many: true, fields: {
            href: { attr: 'href' }, title: { select: 'h2' }, dates: { select: '.col-span-4 .text-heading-4' }, time: { select: '.time' },
            place: { select: '.event-location' }, description: { select: '.col-span-6 p' }, tags: { select: '.never-tags', many: true },
        } }, next: { select: 'main .pager__item--next a, main a[rel="next"]', attr: 'href', many: true }, recognized: { select: 'main .events-view-wrapper', attr: 'class' },
};
const UG_DETAIL = {
    title: { select: 'main .node-title' }, canonical: { select: 'link[rel="canonical"]', attr: 'href' },
    groups: { select: 'article.node--type-wydarzenie .field--name-field-data-wydarzenia > .field__item', many: true, fields: {
            text: {}, times: { select: 'time', many: true, fields: { iso: { attr: 'datetime' }, text: {} } },
        } }, headerDates: { select: '.never-dates', many: true, fields: { iso: {}, text: {} } }, headerDateText: { select: '.never-dates' }, headerTime: { select: '.never-time' },
    place: { select: 'article.node--type-wydarzenie .field--name-field-miejsce-wydarzenia' },
    description: { select: 'article.node--type-wydarzenie .field--name-field-body-paragraphs', lines: true },
    tags: { select: 'article.node--type-wydarzenie .field--name-field-tags a', many: true }, jsonLd: { select: 'script[type="application/ld+json"]', many: true },
};
const PG_DETAIL = {
    title: { select: 'main h1.page-header__title' }, canonical: { select: 'link[rel="canonical"]', attr: 'href' },
    groups: { select: '.never-groups', many: true, fields: { text: {}, times: { select: 'time', many: true, fields: { iso: { attr: 'datetime' }, text: {} } } } },
    headerDates: { select: 'main .page-header__event-date time', many: true, fields: { iso: { attr: 'datetime' }, text: {} } },
    headerDateText: { select: 'main .page-header__event-date' }, headerTime: { select: 'main .page-header__event-time' },
    place: { select: 'main .page-header__event-location' }, description: { select: 'main .event-page__wrapper', lines: true },
    tags: { select: 'main a[href*="event_categories="]', many: true }, jsonLd: { select: 'script[type="application/ld+json"]', many: true },
};
export function universityListing(extractor, html, source) { return extractor.extract(html, source === 'ug' ? UG_LIST : PG_LIST); }
export function universityDetail(extractor, html, source) { return extractor.extract(html, source === 'ug' ? UG_DETAIL : PG_DETAIL); }
export function universityId(url, source) {
    try {
        const u = new URL(url);
        if (u.origin !== UNIVERSITIES[source].origin || u.username || u.password || u.port)
            return null;
        return (source === 'ug' ? /^\/news\/pl\/event\/(\d+)\// : /^\/wydarzenia\/(\d+)-/).exec(u.pathname)?.[1] ?? null;
    }
    catch {
        return null;
    }
}
export function universityUrl(href, base, source) {
    try {
        const u = new URL(href, base);
        u.hash = '';
        return universityId(u.href, source) ? u.href : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=dom.js.map