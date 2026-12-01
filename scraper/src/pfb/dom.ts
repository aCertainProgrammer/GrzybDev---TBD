import { HtmlExtractor } from '../dom.js';
import type { Query } from '../dom.js';

export const PFB = {
  origin: 'https://www.filharmonia.gda.pl',
  url: 'https://www.filharmonia.gda.pl/repertuar',
  name: 'Polska Filharmonia Ba\u0142tycka im. F. Chopina w Gda\u0144sku',
} as const;
export interface PfbCard {
  href: string; title: string; dates: string; dateBadge: string;
  place: string; price: string; description: string; registration: string;
  venueContacts?: string[];
}
export interface PfbLink { href: string; title: string; aria: string; nextIcon: string }
export interface PfbListing { cards: PfbCard[]; pages: PfbLink[]; recognized: string; venueContacts: string[] }
export interface PfbProperty { label: string; value: string }
export interface PfbDetail {
  title: string; canonical: string; recognized: string; description: string;
  properties: PfbProperty[]; registration: string; venueContacts: string[];
}

// Only the Event Booking component is an event source, never navigation/footer links.
const LIST: Record<string, Query> = {
  recognized: { select: '#eb-events.eb-events-timeline', attr: 'id' },
  cards: { select: '#eb-events .eb-event-container', many: true, fields: {
    href: { select: 'h2 a.eb-event-title', attr: 'href' },
    title: { select: 'h2 a.eb-event-title' },
    dates: { select: '.eb-event-date-info' },
    dateBadge: { select: '.eb-event-date' },
    // :has() is supported by both installed selector backends. Scope to this card.
    place: { select: '.eb-event-information div.clearfix:has(> i.fa-map-marker)' },
    price: { select: '.eb-individual-price' },
    description: { select: '.eb-description-details', lines: true },
    registration: { select: '.eb-notice-message' },
  } },
  pages: { select: '.pagination a[href]', many: true, fields: {
    href: { attr: 'href' }, title: { attr: 'title' }, aria: { attr: 'aria-label' },
    nextIcon: { select: '.icon-next', attr: 'class' },
  } },
  venueContacts: { select: '#sp-bottom1 .custom p', many: true, lines: true },
};
const DETAIL: Record<string, Query> = {
  recognized: { select: '#eb-event-page', attr: 'id' },
  title: { select: '#eb-event-page h1.eb-page-heading' },
  canonical: { select: 'link[rel="canonical"]', attr: 'href' },
  // The broader .eb-description includes the property table; do not use it.
  description: { select: '#eb-event-page .eb-description-details', lines: true },
  properties: { select: '#eb-event-page .eb-event-property', many: true, fields: {
    label: { select: '.eb-event-property-label' },
    value: { select: '.eb-event-property-value' },
  } },
  registration: { select: '#eb-event-page .eb-notice-message' },
  venueContacts: { select: '#sp-bottom1 .custom p', many: true, lines: true },
};
export function pfbListing(extractor: HtmlExtractor, html: string): PfbListing {
  const raw = extractor.extract(html, LIST) as PfbListing;
  raw.cards = raw.cards.map(card => ({ ...card, venueContacts: raw.venueContacts }));
  return raw;
}
export function pfbDetail(extractor: HtmlExtractor, html: string): PfbDetail {
  return extractor.extract(html, DETAIL) as PfbDetail;
}
export function blankPfbDetail(): PfbDetail {
  return { title: '', canonical: '', recognized: '', description: '', properties: [], registration: '', venueContacts: [] };
}
export function pfbId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.origin !== PFB.origin || u.username || u.password || u.port) return null;
    return /^\/repertuar\/(\d+)-[^/]+\/?$/.exec(u.pathname)?.[1] ?? null;
  } catch { return null; }
}
export function pfbUrl(href: string, base: string = PFB.url): string | null {
  if (!href.trim()) return null;
  try {
    const u = new URL(href, base);
    if (!pfbId(u.href)) return null;
    u.hash = ''; u.search = '';
    return u.href;
  } catch { return null; }
}

/** Use only pagination URLs actually present in the page, not guessed endpoints. */
export function nextPfbPage(pages: PfbLink[], current: string): string | null {
  const here = new URL(current), offset = Number(here.searchParams.get('start') ?? 0);
  const candidates = pages.flatMap(link => {
    try {
      const u = new URL(link.href, here);
      if (u.origin !== PFB.origin || u.username || u.password || u.port ||
          u.pathname.replace(/\/$/, '') !== '/repertuar') return [];
      if ([...u.searchParams.keys()].some(k => !['start', 'layout', 'limit'].includes(k))) return [];
      if (u.searchParams.has('layout') && u.searchParams.get('layout') !== 'timeline') return [];
      const start = u.searchParams.get('start');
      if (!start || !/^\d+$/.test(start) || !Number.isSafeInteger(Number(start)) || Number(start) <= offset) return [];
      u.hash = '';
      return [{ url: u.href, start: Number(start), isNext: !!link.nextIcon || /^next$/i.test(link.title) || /^nast.pny/i.test(link.title) }];
    } catch { return []; }
  });
  candidates.sort((a, b) => Number(b.isNext) - Number(a.isNext) || a.start - b.start);
  return candidates[0]?.url ?? null;
}
