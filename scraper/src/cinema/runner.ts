import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { clean, fold, inWindow, dateTime, plusMinutes } from '../dates.js';
import { HtmlExtractor } from '../dom.js';
import { deduplicate } from '../parser.js';
import { boundedLimit, MAX_EVENTS_PER_URL, MAX_DETAILS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from '../limits.js';
import type { RunOptions, RunOutput } from '../runner.js';
import type { Transport } from '../http.js';
import type { Audit, Event, Notice, Rejected, Location } from '../types.js';
import { CINEMA, cinemaHome, cinemaPage, moviePage, cinemaId, cinemaUrl, externalLink } from './dom.js';
import type { RawCinemaPage, RawScheduledFilm } from './dom.js';
import { discoverCinemas, cinemaLocation, homeMovie, fromSchedule, enrichMovie, screeningDate, screeningTime } from './model.js';
import type { CinemaEntry, MovieMetadata } from './model.js';

interface Slot { date: string; time: string; labels: string[]; ticket_url: string | null }
export interface CinemaCatalog {
  scope: string;
  cinemas: (CinemaEntry & {location?: Location; visible_films?: number; explicit_days?: string[]; price_links?: string[]})[];
  movies: MovieMetadata[];
  screenings: { event_id: string; cinema_id: string; movie_id: string; date: string; time: string; labels: string[]; ticket_url: string | null }[];
  cinema_pages: number;
  movie_pages: number;
  outside_gdansk: number;
  unavailable_cinema_pages: number;
}
export interface CinemaOutput extends RunOutput { report: RunOutput['report'] & { cinema_catalog: CinemaCatalog } }

function labels(values: string[]): string[] {
  const map = new Map<string,string>();
  for (const value of values) { const s = clean(value); if (s && !map.has(fold(s))) map.set(fold(s),s); }
  return [...map.values()].sort((a,b) => a.localeCompare(b,'pl'));
}
function description(meta: MovieMetadata, slot: Slot): string {
  return [meta.description,
    meta.genres.length ? `Gatunek: ${meta.genres.join(', ')}.` : '',
    meta.production ? `Produkcja: ${meta.production}.` : '',
    meta.director ? `Reżyseria: ${meta.director}.` : '',
    meta.screenplay ? `Scenariusz: ${meta.screenplay}.` : '',
    meta.age_min !== null ? `Od lat: ${meta.age_min}.` : '',
    meta.runtime_minutes !== null ? `Czas trwania filmu: ${meta.runtime_minutes} min. Wyliczony koniec nie uwzględnia reklam ani zwiastunów.` : '',
    slot.labels.length ? `Wersja seansu: ${slot.labels.join(', ')}.` : '',
    `Film: ${meta.url}`, slot.ticket_url ? `Bilet: ${slot.ticket_url}` : '',
  ].filter(Boolean).join(' ');
}
function toEvent(cinema: CinemaEntry, location: Location, scheduled: RawScheduledFilm, meta: MovieMetadata, slot: Slot): Event {
  const suffix = slot.labels.length ? ` (${slot.labels.join(', ')})` : '';
  const title = (clean(scheduled.title) || meta.title) + suffix;
  const key = `${cinema.id}|${meta.id}|${slot.date}|${slot.time}|${slot.labels.map(fold).join('|')}`;
  const id = 'kino_' + createHash('sha256').update(key).digest('hex').slice(0,24);
  const end = meta.runtime_minutes !== null ? plusMinutes(slot.date,slot.time,meta.runtime_minutes) : null;
  const tags = ['kino','film',...meta.genres,...slot.labels.map(s => s.toLowerCase())];
  if (meta.flags.some(f => fold(f) === 'dla dzieci')) tags.push('dla dzieci');
  if (meta.age_min !== null) tags.push(`od ${meta.age_min} lat`);
  // Main and film pages can contain other venues/screenings. Only this cinema's
  // schedule determines date, location and language/format for this occurrence.
  return {
    id,type:'activity',event_date:slot.date,start_date_time:dateTime(slot.date,slot.time),
    end_date_time:end ? dateTime(end.date,end.time) : null,schedule_type:'fixed',duration_minutes:meta.runtime_minutes,
    title,category:'film',tags:[...new Set(tags)],description:description(meta,slot),location:{...location},
    cost:{amount_pln:null,display:'brak danych'},is_indoor:fold(cinema.group) === 'plenerowe' ? false : true,
    accessibility:{step_free_access:null,elevator:null,accessible_toilet:null,induction_loop:null},
    source:{name:CINEMA.name,url:cinema.url},
  };
}

/** First page of every eligible cinema only. Movie metadata is shared by ID. */
export async function collectCinema(options: RunOptions, extractor: HtmlExtractor, client?: Transport): Promise<CinemaOutput> {
  const maxEvents = boundedLimit(options.maxEvents,MAX_EVENTS_PER_URL,1,MAX_EVENTS_PER_URL,'maxEvents');
  const maxDetails = boundedLimit(options.maxDetails,MAX_DETAILS_PER_URL,1,MAX_DETAILS_PER_URL,'maxDetails');
  const started = new Date().toISOString();
  const progress = options.onProgress ?? (() => {});
  const events: Event[] = [], notices: Notice[] = [], rejected: Rejected[] = [], audits: Audit[] = [];
  let requests = 0, processed = 0, discovered = 0, outsideWindow = 0, fetchErrors = 0, fallbacks = 0, omittedByLimit = 0;
  const retainedIds = new Set<string>();
  let complete = true, stopReason: RunOutput['report']['stop_reason'] = 'completed';
  const folder = options.offlineDir ? join(options.offlineDir,'cinema') : null;
  const files = folder ? new Set(await readdir(folder)) : new Set<string>();
  if (!folder && !client) throw new Error('CINEMA_TRANSPORT_REQUIRED');
  const notice = (code: string, message: string, id?: string) => notices.push({code,message,event_id:id});
  const reject = (id: string, url: string, title: string, code: string, message: string) => rejected.push({source_id:id,url,title,code,message,scope:'event'});
  progress({stage:'listing',completed:0,total:null,message:'Kino: lista kin z Trojmiasto.pl'});
  const homeResponse = folder ? {html:await readFile(join(folder,'listing.html'),'utf8'),url:CINEMA.url} : await client!.request(CINEMA.url);
  if (new URL(homeResponse.url).origin !== CINEMA.origin || new URL(homeResponse.url).pathname.replace(/\/$/,'') !== '/kino') throw new Error('CINEMA_HOME_IDENTITY_MISMATCH');
  const home = cinemaHome(extractor,homeResponse.html);
  if (!home.recognized || !home.groups.length) throw new Error('CINEMA_HOME_LAYOUT_UNRECOGNIZED');
  const catalog: CinemaCatalog = {
    scope:'Gdansk; cinema first pages only; dates from the cinema schedule; movie pages are metadata enrichment, never extra showtimes',
    cinemas:discoverCinemas(home),movies:[],screenings:[],cinema_pages:0,movie_pages:0,outside_gdansk:0,unavailable_cinema_pages:0,
  };
  if (!catalog.cinemas.length) throw new Error('CINEMA_HOME_NO_VALID_CINEMA_LINKS');
  const homeMovies = new Map(home.movies.map(homeMovie).filter((m): m is MovieMetadata => m !== null).map(m => [m.id,m]));
  // A null cache entry remembers a failed detail request. Never retry for each showing.
  const movieCache = new Map<string,MovieMetadata | null>();
  const usedMovies = new Map<string,MovieMetadata>();
  const candidateCount = catalog.cinemas.filter(c => c.status !== 'outside_gdansk').length;
  let cinemaProcessed = 0;
  for (const entry of catalog.cinemas) {
    if (entry.status === 'outside_gdansk') { catalog.outside_gdansk++; continue; }
    if (events.length >= maxEvents || processed >= maxDetails) { complete = false; stopReason = events.length >= maxEvents ? 'event_limit' : 'detail_limit'; break; }
    progress({stage:'details',completed:cinemaProcessed,total:candidateCount,message:`Kino: ${entry.name}`,events:events.length,errors:fetchErrors,fallbacks});
    cinemaProcessed++;
    if (folder && !files.has(`cinema-${entry.id}.html`)) {
      entry.status = 'offline_page_missing'; catalog.unavailable_cinema_pages++; complete = false;
      notice('OFFLINE_CINEMA_UNAVAILABLE',`No saved cinema-${entry.id}.html; no network request and no guessed screenings.`,entry.id); continue;
    }
    let raw: RawCinemaPage;
    try {
      if (!folder && requests >= MAX_EVENT_PAGE_REQUESTS) { entry.status = 'request_limit'; complete = false; stopReason = 'request_limit'; break; }
      if (!folder) requests++;
      const page = folder ? {html:await readFile(join(folder,`cinema-${entry.id}.html`),'utf8'),url:entry.url} : await client!.request(entry.url);
      if (cinemaId(page.url,'cinema') !== entry.id) throw new Error('CINEMA_RESPONSE_IDENTITY_MISMATCH');
      raw = cinemaPage(extractor,page.html);
      if (raw.canonical && cinemaId(raw.canonical,'cinema') !== entry.id || raw.cinemaId && raw.cinemaId !== entry.id) throw new Error('CINEMA_IDENTITY_MISMATCH');
      if (!raw.recognized) throw new Error('CINEMA_SCHEDULE_UNRECOGNIZED');
      catalog.cinema_pages++;
    } catch (error) {
      entry.status = 'fetch_or_parse_failed'; catalog.unavailable_cinema_pages++; fetchErrors++; complete = false;
      notice('CINEMA_PAGE_FAILED',String(error),entry.id); continue;
    }
    entry.name = clean(raw.name) || entry.name;
    const location = cinemaLocation(raw,entry);
    if (!location) {
      entry.status = 'location_unconfirmed';
      reject(entry.id,entry.url,entry.name,'CINEMA_LOCATION_UNCONFIRMED','No explicit Gdansk city evidence for this cinema; map coordinates and venue adjectives are not geocoding.');
      continue;
    }
    entry.city = clean(raw.city) || entry.city;
    entry.location = location; entry.visible_films = raw.movies.length; entry.explicit_days = [...new Set(raw.days)];
    entry.price_links = raw.priceLinks.map(externalLink).filter((u):u is string => u !== null);
    entry.status = 'parsed';
    discovered += raw.movies.length;
    if (entry.reported_films !== null && entry.reported_films > raw.movies.length) notice('FIRST_PAGE_ONLY',`Home reports ${entry.reported_films} films; cinema page contains ${raw.movies.length}. No film pagination requested.`,entry.id);
    for (const scheduled of raw.movies) {
      if (events.length >= maxEvents || processed >= maxDetails) { complete = false; stopReason = events.length >= maxEvents ? 'event_limit' : 'detail_limit'; entry.status = 'limited'; break; }
      processed++;
      const url = cinemaUrl(scheduled.href,'movie'), id = url && cinemaId(url,'movie');
      if (!url || !id || scheduled.movieId && scheduled.movieId !== id) { reject(entry.id,entry.url,scheduled.title,'INVALID_MOVIE_LINK','Unrecognized or mismatched film ID on the cinema card.'); continue; }
      const slots = new Map<string,Slot>();
      for (const row of scheduled.rows) {
        const date = screeningDate(row.date,raw.days);
        if (!date) { reject(id,entry.url,scheduled.title,'UNRESOLVED_SCREENING_DATE',`Cannot match row '${row.date}' to a unique ISO day from the cinema page.`); continue; }
        for (const showing of row.screenings) {
          if (!inWindow(date,undefined,options.window)) { outsideWindow++; continue; }
          const time = screeningTime(showing.hour);
          if (!time) { reject(id,entry.url,scheduled.title,'INVALID_SCREENING_TIME',showing.hour); continue; }
          const variant = labels([...showing.labels,...showing.labelTitles,...showing.icons]);
          const key = `${date}|${time}|${variant.map(fold).join('|')}`;
          const value: Slot = {date,time,labels:variant,ticket_url:externalLink(showing.href)};
          if (!slots.has(key) || !slots.get(key)!.ticket_url && value.ticket_url) slots.set(key,value);
        }
      }
      if (!slots.size) continue; // Do not fetch metadata for movies outside the window.
      let meta = fromSchedule(scheduled,homeMovies.get(id));
      if (!meta) { reject(id,entry.url,scheduled.title,'MOVIE_METADATA_MISMATCH','Cinema card and movie metadata IDs do not match.'); continue; }
      if (!movieCache.has(id)) {
        if (folder && !files.has(`movie-${id}.html`)) {
          movieCache.set(id,null); complete = false;
          notice('OFFLINE_MOVIE_UNAVAILABLE',`No movie-${id}.html; existing home metadata remains labelled as such.`,id);
        } else if (!folder && requests >= MAX_EVENT_PAGE_REQUESTS) {
          movieCache.set(id,null); complete = false; stopReason = 'request_limit'; notice('MOVIE_REQUEST_LIMIT','Film enrichment omitted; cinema showtimes remain eligible.',id);
        } else {
          progress({stage:'details',completed:processed,total:discovered,message:`Film: ${scheduled.title}`,events:events.length,errors:fetchErrors,fallbacks});
          try {
            if (!folder) requests++;
            const page = folder ? {html:await readFile(join(folder,`movie-${id}.html`),'utf8'),url} : await client!.request(url);
            if (cinemaId(page.url,'movie') !== id) throw new Error('MOVIE_RESPONSE_IDENTITY_MISMATCH');
            const enriched = enrichMovie(moviePage(extractor,page.html),meta);
            if (meta.runtime_minutes !== null && enriched.runtime_minutes !== null && meta.runtime_minutes !== enriched.runtime_minutes) {
              notice('MOVIE_RUNTIME_CONFLICT',`Detail page wins: ${enriched.runtime_minutes} minutes; home tooltip: ${meta.runtime_minutes}.`,id);
            }
            movieCache.set(id,enriched); catalog.movie_pages++;
          } catch (error) { movieCache.set(id,null); complete = false; fetchErrors++; notice('MOVIE_PAGE_FAILED',String(error),id); }
        }
      }
      const enriched = movieCache.get(id);
      if (enriched) meta = enriched;
      else {
        if (!options.listingFallback) { reject(id,url,scheduled.title,'MOVIE_DETAIL_UNAVAILABLE','Movie detail required by --no-listing-fallback.'); continue; }
        fallbacks++;
        notice('MOVIE_METADATA_FALLBACK','Using only metadata already present on the home/cinema pages; missing fields remain null.',id);
      }
      usedMovies.set(id,meta);
      const ordered = [...slots.values()].sort((a,b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      for (const slot of ordered) {
        const event = toEvent(entry,location,scheduled,meta,slot);
        if (retainedIds.has(event.id)) continue;
        if (events.length >= maxEvents) {
          complete = false; stopReason = 'event_limit'; entry.status = 'limited'; omittedByLimit++; continue;
        }
        retainedIds.add(event.id);
        events.push(event);
        catalog.screenings.push({event_id:event.id,cinema_id:entry.id,movie_id:id,date:slot.date,time:slot.time,labels:slot.labels,ticket_url:slot.ticket_url});
        audits.push({event_id:event.id,source_id:id,date_source:'listing',start_source:'cinema.schedule_and_iso_day_filter',
          end_source:event.end_date_time ? `film_runtime_without_ads:${meta.field_sources.runtime_minutes ?? url}` : null,
          location_sources:[entry.url,raw.city ? 'cinema.explicit_city' : 'home.cinema_city_group'],price_source:'unknown'});
      }
    }
  }
  if (omittedByLimit) notice('EVENT_LIMIT',`${omittedByLimit} parsed screenings omitted by output limit; unvisited cinemas may contain more.`);
  for (const entry of catalog.cinemas) if (entry.status === 'pending') entry.status = 'not_processed_due_to_limit';
  const unique = deduplicate(events).slice(0,maxEvents), eventIds = new Set(unique.map(e => e.id));
  catalog.movies = [...usedMovies.values()];
  catalog.screenings = [...new Map(catalog.screenings.filter(s => eventIds.has(s.event_id)).map(s => [s.event_id,s])).values()];
  progress({stage:'finalize',completed:1,total:1,message:`Kino: ${unique.length} seansow`,events:unique.length,errors:fetchErrors,fallbacks});
  return {events:unique,rejected,report:{started_at:started,finished_at:new Date().toISOString(),mode:folder?'offline':'live',engine:extractor.engine,window:options.window,source:CINEMA.url,
    discovered,source_events_processed:processed,source_events_unprocessed:discovered-processed,detail_pages:catalog.cinema_pages+catalog.movie_pages,
    detail_requests:requests,listing_fallbacks:fallbacks,hydration_requests:0,fetch_errors:fetchErrors,outside_window:outsideWindow,
    events_total:unique.length,rejected_total:rejected.length,collection_complete:complete,
    limits:{max_events_per_url:maxEvents,max_details:maxDetails,max_event_page_requests:MAX_EVENT_PAGE_REQUESTS},event_limit_reached:unique.length>=maxEvents,
    events_omitted_by_limit:omittedByLimit,stop_reason:stopReason,notices,audits:audits.filter(a => eventIds.has(a.event_id)),cinema_catalog:catalog}};
}
