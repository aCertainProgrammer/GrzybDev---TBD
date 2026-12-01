import { HtmlExtractor } from '../dom.js';
import type { Query } from '../dom.js';

export const CINEMA = {
  origin: 'https://www.trojmiasto.pl',
  url: 'https://www.trojmiasto.pl/kino/',
  name: 'Trojmiasto.pl - repertuar kin',
} as const;
export interface RawCinemaLink { name: string; href: string; place: string; filmCount: string }
export interface RawProperty { label: string; value: string }
export interface RawHomeMovie {
  title: string; href: string; genres: string; production: string; description: string;
  topbar: string[]; age: string; fields: RawProperty[]; flags: string[];
}
export interface RawCinemaHome {
  canonical: string; recognized: string;
  groups: { name: string; cinemas: RawCinemaLink[] }[];
  movies: RawHomeMovie[];
}
export interface RawScreening { hour: string; href: string; labels: string[]; labelTitles: string[]; icons: string[]; classes: string }
export interface RawScheduledFilm {
  title: string; href: string; movieId: string; genres: string; production: string; flags: string[];
  rows: { date: string; weekday: string; screenings: RawScreening[] }[];
}
export interface RawCinemaPage {
  canonical: string; recognized: string; name: string; cinemaId: string;
  city: string; postcode: string; street: string; description: string;
  priceLinks: string[]; days: string[]; movies: RawScheduledFilm[];
}
export interface RawMoviePage {
  canonical: string; recognized: string; title: string; movieId: string; runtime: string;
  fields: RawProperty[]; flags: string[]; sections: { title: string; paragraphs: string[] }[];
}

const HOME: Record<string, Query> = {
  canonical: { select: 'link[rel="canonical"]', attr: 'href' },
  recognized: { select: '.favCinemas', attr: 'class' },
  groups: { select: '.favCinemas .favCinemasGroup', many: true, fields: {
    name: { select: '.favCinemasGroup__title' },
    cinemas: { select: '.favCinemasItem', many: true, fields: {
      name: { select: 'a.favCinemasItem__content--name' },
      href: { select: 'a.favCinemasItem__content--name', attr: 'href' },
      place: { select: '.favCinemasItem__content--place' },
      filmCount: { select: '.favCinemasItem__filmsCounter--film' },
    } },
  } },
  // Already in this same response; no crawl of the site's all-films catalogue.
  movies: { select: '.movieList article.movieListItem', many: true, fields: {
    title: { select: 'a.movieListItemDesc__title' }, href: { select: 'a.movieListItemDesc__title', attr: 'href' },
    genres: { select: '.movieListItemDesc__gatProd--gat' }, production: { select: '.movieListItemDesc__gatProd--prod' },
    description: { select: '.tooltip__item--cinemas p' }, topbar: { select: '.tooltip__topbar--item', many: true },
    age: { select: '.tooltip__topbar--age' },
    fields: { select: '.tooltipInfo__item', many: true, fields: { label: { select: '.tooltipInfo__category' }, value: { select: '.tooltipInfo__content' } } },
    flags: { select: '.movieListItemLink__topInfo [title]', attr: 'title', many: true },
  } },
};
const CINEMA_PAGE: Record<string, Query> = {
  canonical: { select: 'link[rel="canonical"]', attr: 'href' },
  recognized: { select: '#schedule_list_box.scheduleList--movie-date', attr: 'id' },
  name: { select: '.repertuar__content .objectName h1' }, cinemaId: { select: '.repertuar__content input[name="cinema"]', attr: 'value' },
  city: { select: '.repertuar__content .objectAddress__city' },
  postcode: { select: '.repertuar__content .objectAddress__postCode' },
  street: { select: '.repertuar__content .objectAddress__street' },
  description: { select: '.cinemaDescription', lines: true },
  priceLinks: { select: '.cinemaDescription strong a[href]', attr: 'href', many: true },
  days: { select: '.searchForm--repertuar input[name="days[]"]', attr: 'value', many: true },
  movies: { select: '#schedule_list_box.scheduleList--movie-date > article.scheduleList__item', many: true, fields: {
    title: { select: 'a.scheduleMovieInfo__title' }, href: { select: 'a.scheduleMovieInfo__title', attr: 'href' },
    movieId: { select: '.movieListItemLink[data-schedule-fil-id]', attr: 'data-schedule-fil-id' },
    genres: { select: '.scheduleMovieInfo__gat' }, production: { select: '.scheduleMovieInfo__prod' },
    flags: { select: '.movieListItemLink__topInfo [title]', attr: 'title', many: true },
    rows: { select: '.scheduleSeance__row', many: true, fields: {
      date: { select: '.scheduleSeance__month' }, weekday: { select: '.scheduleSeance__day' },
      screenings: { select: '.scheduleSeanceList__item', many: true, fields: {
        hour: { select: '.scheduleSeanceList__hour' }, href: { select: '.scheduleSeanceList__hour', attr: 'href' },
        labels: { select: '.scheduleSeanceList__item--param', many: true },
        labelTitles: { select: '.scheduleSeanceList__item--param[title]', attr: 'title', many: true },
        icons: { select: '.scheduleSeanceList__item--params [title]', attr: 'title', many: true },
        classes: { attr: 'class' },
      } },
    } },
  } },
};
const MOVIE: Record<string, Query> = {
  canonical: { select: 'link[rel="canonical"]', attr: 'href' }, recognized: { select: '.movieInfo', attr: 'class' },
  title: { select: 'h1.movieInfo__title' }, movieId: { select: '.movieInfo .movieListItemLink', attr: 'data-schedule-fil-id' },
  runtime: { select: '.movieContent__item:has(> .trm-clock) > span:not(.trm-clock)' },
  fields: { select: '.movieContent > .movieContent__item:has(.movieContent__item--left)', many: true, fields: {
    label: { select: '.movieContent__item--left' }, value: { select: '.movieContent__item--right' },
  } },
  flags: { select: '.movieInfo .movieListItemLink__topInfo [title]', attr: 'title', many: true },
  sections: { select: '.main__content--kino section.movieInfoBox', many: true, fields: {
    title: { select: 'h3.heading' }, paragraphs: { select: '.movieInfoBox__content > p', many: true },
  } },
};
export const cinemaHome = (x: HtmlExtractor, html: string): RawCinemaHome => x.extract(html, HOME) as RawCinemaHome;
export const cinemaPage = (x: HtmlExtractor, html: string): RawCinemaPage => x.extract(html, CINEMA_PAGE) as RawCinemaPage;
export const moviePage = (x: HtmlExtractor, html: string): RawMoviePage => x.extract(html, MOVIE) as RawMoviePage;

/** Internal crawl URLs are always same-origin and have a known object/film ID. */
export function cinemaUrl(href: string, type: 'cinema' | 'movie'): string | null {
  if (!href.trim()) return null;
  try {
    const u = new URL(href, CINEMA.url);
    if (u.origin !== CINEMA.origin || u.port || u.username || u.password) return null;
    const pattern = type === 'cinema' ? /^\/kino\/[^/]+-o\d+\.html$/ : /^\/kino\/[^/]+-f\d+\.html$/;
    if (!pattern.test(u.pathname)) return null;
    u.search = ''; u.hash = ''; return u.href;
  } catch { return null; }
}
export function cinemaId(url: string, type: 'cinema' | 'movie'): string | null {
  const valid = cinemaUrl(url, type);
  return valid ? new RegExp(`-${type === 'cinema' ? 'o' : 'f'}(\\d+)\\.html$`).exec(new URL(valid).pathname)?.[1] ?? null : null;
}
/** Ticket/price URLs are kept as source data only. They are NEVER fetched. */
export function externalLink(href: string): string | null {
  if (!href.trim() || href.trim() === '#') return null;
  try { const u = new URL(href, CINEMA.url); return /^(https?:)$/.test(u.protocol) && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
