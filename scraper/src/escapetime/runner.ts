
import { load } from 'cheerio';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  addDays,
  dateTime,
  plusMinutes,
  validTime,
  clean,
  isDate
} from '../dates.js';
import {
  MAX_EVENTS_PER_URL,
  MAX_DETAILS_PER_URL,
  MAX_EVENT_PAGE_REQUESTS
} from '../limits.js';
import type { RunOptions, RunOutput } from '../runner.js';
import type { HtmlExtractor } from '../dom.js';
import type { Transport } from '../http.js';
import type { Event, Notice, Audit } from '../types.js';

export const ESCAPETIME =
  'https://widget.lock.me/pl/calendar/b14a9402632209361ebcca4b3ba11f72_6017.html?chooser=1';

export const ESCAPETIME_PAGE =
  'https://escapetime.pl/lokalizacje/oddzia%C5%82-iii';

export async function collectEscapetime(
  options: RunOptions,
  extractor: HtmlExtractor,
  client?: Transport
): Promise<RunOutput> {
  const started = new Date().toISOString();
  const events = new Map<string, Event>();
  const notices: Notice[] = [];
  const audits: Audit[] = [];

  let errors = 0;
  let pages = 0;
  let discovered = 0;

  const max = options.maxEvents ?? MAX_EVENTS_PER_URL;
  const covered = new Set<string>();

  try {
    const html = options.offlineDir
      ? await readFile(
          join(options.offlineDir, 'escapetime', 'metropolia.html'),
          'utf8'
        )
      : (await client!.request(ESCAPETIME)).html;

    const $ = load(html);

    const rooms = new Map<
      string,
      { title: string; duration: number }
    >();

    for (const node of $('.selection_grid a[data-toggle-id]').toArray()) {
      const card = $(node);
      const id = card.attr('data-toggle-id')!;
      const title = clean(card.find('h4').text());

      const duration = Number(
        clean(card.find('p span').first().text())
          .match(/^(\d{2,3})\s*['′]$/)?.[1]
      );

      if (title && Number.isFinite(duration) && duration > 0) {
        rooms.set(id, { title, duration });
      }
    }

    if (!rooms.size) {
      throw new Error('ESCAPETIME_NO_ROOMS');
    }

    const calendars = $(
      '[data-live-name-value="Calendar:Widget:RoomWeek"]'
    );

    if (!calendars.length) {
      throw new Error('ESCAPETIME_NO_CALENDARS');
    }

    for (const node of calendars.toArray()) {
      const calendar = $(node);

      const props = JSON.parse(
        calendar.attr('data-live-props-value') ?? '{}'
      );

      const roomId = String(props.room);
      const room = rooms.get(roomId);

      if (!room) continue;

      for (const dayNode of calendar.find('.day').toArray()) {
        const day = $(dayNode);

        const date = day
          .find('time[datetime]')
          .attr('datetime');

        if (!date || !isDate(date)) continue;

        covered.add(`${roomId}|${date}`);

        if (
          date < options.window.from ||
          date > options.window.to
        ) {
          continue;
        }

        for (const slot of day
          .find(
            'a.hour:not(.booked):not(.disabled)[data-model="slot"][data-value]'
          )
          .toArray()) {

          const m = $(slot)
            .attr('data-value')
            ?.match(
              /^(\d+)-(\d{4}-\d{2}-\d{2})-(\d{2}:\d{2}):00$/
            );

          if (
            !m ||
            m[1] !== roomId ||
            m[2] !== date ||
            !validTime(m[3]!)
          ) {
            continue;
          }

          discovered++;

          const end = plusMinutes(
            date,
            m[3]!,
            room.duration
          );

          if (!end) continue;

          const id = `escapetime-${roomId}-${date}-${m[3]!.replace(':', '')}`;

          if (events.has(id)) continue;

          events.set(id, {
            id,
            type: 'activity',
            event_date: date,
            event_end_date: end.date,
            start_date_time: dateTime(date, m[3]!),
            end_date_time: dateTime(end.date, end.time),
            schedule_type: 'fixed',
            duration_minutes: room.duration,
            title: room.title,
            category: 'rozrywka',
            tags: ['escape room', 'rozrywka'],
            description: 'Escape room – dostępny termin rezerwacji.',

            location: {
              name: 'Escape Time – Metropolia',
              address: 'ul. Jana Kilińskiego 4, Gdańsk',
              district: 'Wrzeszcz Dolny',
              lat: 54.3830,
              lng: 18.6064
            },

            cost: {
              amount_pln: null,
              display: 'brak danych'
            },

            is_indoor: true,

            accessibility: {
              step_free_access: null,
              elevator: null,
              accessible_toilet: null,
              induction_loop: null
            },

            source: {
              name: 'Escape Time',
              url: ESCAPETIME_PAGE
            }
          });

          audits.push({
            event_id: id,
            source_id: roomId,
            date_source: 'listing',
            start_source: 'calendar slot data-value',
            end_source: 'start + room duration',
            location_sources: [
              ESCAPETIME_PAGE,
              'static branch coordinates'
            ],
            price_source: 'unknown'
          });
        }
      }
    }

    if (!covered.size) {
      throw new Error('ESCAPETIME_NO_DATES');
    }

    pages++;

    for (
      let date = options.window.from;
      date <= options.window.to;
      date = addDays(date, 1)
    ) {
      if (
        [...rooms.keys()].some(
          id => !covered.has(`${id}|${date}`)
        )
      ) {
        notices.push({
          code: 'ESCAPETIME_DATE_NOT_COVERED',
          date,
          message: 'Calendar does not cover all rooms for this date.'
        });
      }
    }

  } catch (e) {
    errors++;
    throw new Error('ESCAPETIME_FAILED: ' + String(e));
  }

  const all = [...events.values()];
  const result = all.slice(0, max);
  const ids = new Set(result.map(e => e.id));

  return {
    events: result,
    rejected: [],

    report: {
      started_at: started,
      finished_at: new Date().toISOString(),
      mode: options.offlineDir ? 'offline' : 'live',
      engine: extractor.engine,
      window: options.window,
      source: ESCAPETIME_PAGE,
      discovered,
      source_events_processed: discovered,
      source_events_unprocessed: 0,
      detail_pages: 0,
      detail_requests: 0,
      listing_fallbacks: 0,
      hydration_requests: 0,
      fetch_errors: errors,
      outside_window: 0,
      events_total: result.length,
      rejected_total: 0,

      collection_complete:
        pages > 0 &&
        notices.length === 0 &&
        all.length <= max,

      limits: {
        max_events_per_url: max,
        max_details: options.maxDetails ?? MAX_DETAILS_PER_URL,
        max_event_page_requests: MAX_EVENT_PAGE_REQUESTS
      },

      event_limit_reached: all.length > max,
      events_omitted_by_limit: all.length - result.length,

      stop_reason:
        all.length > max ? 'event_limit' : 'completed',

      notices,
      audits: audits.filter(a => ids.has(a.event_id))
    }
  };
}
