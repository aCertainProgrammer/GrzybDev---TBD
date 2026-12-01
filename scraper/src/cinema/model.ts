import { clean, fold, isDate, dateTokens, validTime } from '../dates.js';
import type { Location } from '../types.js';
import { CINEMA, cinemaId, cinemaUrl } from './dom.js';
import type { RawCinemaHome, RawCinemaPage, RawHomeMovie, RawMoviePage, RawProperty, RawScheduledFilm } from './dom.js';

export interface CinemaEntry {
  id: string; name: string; url: string; group: string; city: string | null; place: string | null;
  reported_films: number | null; status: string;
}
export interface MovieMetadata {
  id: string; url: string; title: string; runtime_minutes: number | null; genres: string[]; production: string | null;
  director: string | null; screenplay: string | null; premieres: string | null; age_min: number | null;
  description: string; cast: string | null; flags: string[]; detail_loaded: boolean;
  field_sources: Record<string, string>;
}
const CITIES = new Map([['gdansk','Gda\u0144sk'],['gdynia','Gdynia'],['sopot','Sopot'],['rumia','Rumia'],['pruszcz gdanski','Pruszcz Gda\u0144ski']]);
export function discoverCinemas(raw: RawCinemaHome): CinemaEntry[] {
  const entries = new Map<string, CinemaEntry>();
  for (const group of raw.groups) for (const c of group.cinemas) {
    const url = cinemaUrl(c.href, 'cinema'), id = url && cinemaId(url, 'cinema');
    if (!url || !id || !clean(c.name)) continue;
    // DKF groups label individual cities; outdoor groups may need a venue page.
    const city = CITIES.get(fold(clean(group.name))) ?? CITIES.get(fold(clean(c.place))) ?? null;
    const candidate: CinemaEntry = {id, url, name: clean(c.name), group: clean(group.name), city, place: clean(c.place) || null,
      reported_films: /^\s*(\d+)/.test(c.filmCount) ? Number(/^\s*(\d+)/.exec(c.filmCount)![1]) : null,
      status: city && fold(city) !== 'gdansk' ? 'outside_gdansk' : 'pending'};
    if (!entries.has(id) || !entries.get(id)!.city && city) entries.set(id, candidate);
  }
  return [...entries.values()];
}
export function cinemaLocation(raw: RawCinemaPage, entry: CinemaEntry): Location | null {
  // Header city wins; never infer city from a movie title, venue adjective or map pixels.
  const city = clean(raw.city) || entry.city;
  const name = clean(raw.name) || entry.name;
  if (!city || fold(city) !== 'gdansk' || !name) return null;
  const address = raw.street ? `${clean(raw.street)}, ${clean(raw.postcode) ? clean(raw.postcode) + ' ' : ''}${city}` : null;
  return { name, address, district: null, lat: null, lng: null };
}
const MONTHS: Record<string, number> = {sty:1,lut:2,mar:3,kwi:4,maj:5,cze:6,lip:7,sie:8,wrz:9,paz:10,lis:11,gru:12};
/** The row omits the year. Join it to explicit ISO days from this cinema's form. */
export function screeningDate(text: string, isoDays: string[]): string | null {
  const full = dateTokens(text);
  if (full.length === 1) return full[0]!.date;
  const m = /^(\d{1,2})\s+(sty|lut|mar|kwi|maj|cze|lip|sie|wrz|paz|lis|gru)\.?$/i.exec(fold(clean(text)));
  if (!m) return null;
  const candidates = [...new Set(isoDays.filter(isDate))].filter(d => Number(d.slice(8)) === Number(m[1]) && Number(d.slice(5,7)) === MONTHS[m[2]!]);
  return candidates.length === 1 ? candidates[0]! : null;
}
export function screeningTime(text: string): string | null {
  const m = /^(\d{1,2}):([0-5]\d)(?:\s|$)/.exec(clean(text));
  const time = m ? `${m[1]!.padStart(2,'0')}:${m[2]}` : '';
  return validTime(time) ? time : null;
}
export function movieRuntime(text: string): number | null {
  const s = fold(clean(text));
  const m = /^(?:(\d{1,2})\s*(?:h|godz\.?|godzin[a-z]*)\s*)?(?:(\d{1,3})\s*(?:m|min\.?|minut[a-z]*))?\s*\.?$/.exec(s);
  if (!m || !m[1] && !m[2]) return null;
  const value = Number(m[1] ?? 0)*60 + Number(m[2] ?? 0);
  return value > 0 && value <= 1440 ? value : null;
}
const property = (fields: RawProperty[], name: string) => clean(fields.find(f => fold(clean(f.label)).replace(/:$/, '') === name)?.value);
const genres = (text: string) => [...new Set(clean(text).toLowerCase().split(',').map(clean).filter(Boolean))];
const age = (text: string) => /^\d{1,2}\+?$/.test(clean(text)) ? Number(clean(text).replace('+','')) : null;
export function emptyMovie(id: string, url: string, title: string): MovieMetadata {
  return { id,url,title,runtime_minutes:null,genres:[],production:null,director:null,screenplay:null,premieres:null,age_min:null,
    description:'',cast:null,flags:[],detail_loaded:false,field_sources:{} };
}
export function homeMovie(raw: RawHomeMovie): MovieMetadata | null {
  const url = cinemaUrl(raw.href,'movie'), id = url && cinemaId(url,'movie');
  if (!url || !id || !raw.title) return null;
  return { ...emptyMovie(id,url,clean(raw.title)),runtime_minutes: raw.topbar.map(movieRuntime).find(n => n !== null) ?? null,
    genres:genres(raw.genres), production:clean(raw.production).replace(/^\(|\)$/g,'') || null, age_min:age(raw.age),
    director:property(raw.fields,'rezyseria')||null,screenplay:property(raw.fields,'scenariusz')||null,premieres:property(raw.fields,'premiera')||null,
    description:clean(raw.description), flags:[...new Set(raw.flags.map(clean))],
    field_sources:{ title:CINEMA.url,runtime_minutes:CINEMA.url,description:CINEMA.url,metadata:CINEMA.url } };
}
export function fromSchedule(raw: RawScheduledFilm, fallback: MovieMetadata | undefined): MovieMetadata | null {
  const url = cinemaUrl(raw.href,'movie'), id = url && cinemaId(url,'movie');
  if (!url || !id || raw.movieId && raw.movieId !== id) return null;
  const base = fallback ? structuredClone(fallback) : emptyMovie(id,url,clean(raw.title));
  if (!base.title) base.title = clean(raw.title);
  if (!base.genres.length) base.genres = genres(raw.genres);
  base.production ??= clean(raw.production).replace(/^\(|\)$/g,'') || null;
  base.flags = [...new Set([...base.flags,...raw.flags.map(clean)])];
  return base;
}
export function enrichMovie(raw: RawMoviePage, previous: MovieMetadata): MovieMetadata {
  if (!raw.recognized || !raw.title) throw new Error('MOVIE_LAYOUT_UNRECOGNIZED');
  if (raw.canonical && cinemaId(raw.canonical,'movie') !== previous.id || raw.movieId && raw.movieId !== previous.id) throw new Error('MOVIE_IDENTITY_MISMATCH');
  const result = structuredClone(previous), url = previous.url;
  result.title = clean(raw.title); result.field_sources.title = url;
  const runtime = movieRuntime(raw.runtime);
  if (runtime !== null) { result.runtime_minutes = runtime; result.field_sources.runtime_minutes = url; }
  const description = raw.sections.find(s => fold(clean(s.title)) === 'opis filmu')?.paragraphs.map(clean).filter(Boolean).join('\n');
  if (description) { result.description = description; result.field_sources.description = url; }
  const cast = raw.sections.find(s => fold(clean(s.title)) === 'obsada')?.paragraphs.map(clean).filter(Boolean).join(' ');
  if (cast) result.cast = cast;
  for (const [label,key] of [['produkcja','production'],['rezyseria','director'],['scenariusz','screenplay'],['premiera','premieres']] as const) {
    const value = property(raw.fields,label); if (value) { result[key] = value; result.field_sources[key] = url; }
  }
  const g = property(raw.fields,'gatunek'); if (g) { result.genres = genres(g); result.field_sources.genres = url; }
  const minAge = age(property(raw.fields,'od lat')); if (minAge !== null) { result.age_min = minAge; result.field_sources.age_min = url; }
  result.flags = [...new Set([...result.flags,...raw.flags.map(clean)])]; result.detail_loaded = true;
  return result;
}
