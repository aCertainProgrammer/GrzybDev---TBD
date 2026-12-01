import { readFile, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { HtmlExtractor } from "./dom.js";
import { makeWindow } from "./dates.js";
import { HttpClient } from "./http.js";
import { collectSources, parseSources, SOURCE_URLS } from "./multi-runner.js";
import { TerminalProgress } from "./progress.js";
import {
  MAX_EVENTS_PER_URL,
  MAX_DETAILS_PER_URL,
  MAX_EVENT_PAGE_REQUESTS,
} from "./limits.js";
import type { ProgressMode } from "./progress.js";
import type { Engine, Venue } from "./types.js";

export async function writeAtomic(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + "\n", "utf8");
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}
function integer(
  s: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = s === undefined ? fallback : Number(s);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`Expected integer ${min}..${max}, got ${s}`);
  return n;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      sources: { type: "string" },
      from: { type: "string" },
      days: { type: "string" },
      offline: { type: "string" },
      output: { type: "string" },
      engine: { type: "string" },
      venues: { type: "string" },
      "max-events": { type: "string" },
      "max-events-per-url": { type: "string" },
      "max-details": { type: "string" },
      "max-hydration": { type: "string" },
      "delay-ms": { type: "string" },
      "timeout-ms": { type: "string" },
      "cache-hours": { type: "string" },
      "no-subevents": { type: "boolean" },
      "no-hydrate": { type: "boolean" },
      "no-listing-fallback": { type: "boolean" },
      progress: { type: "string" },
      "no-progress": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: false,
    strict: true,
  });
  if (values.help) {
    console.log(`Gdansk scraper: Jestem z Gdanska + UG + PG, optional PFB + Kino (NO GAK)

node dist/src/main.js [--from YYYY-MM-DD] [--days 5] [--output data/events.json]
  --sources jzg,ug,pg     Enabled sources (default all three); jzg retains legacy behavior
  --sources jzg,ug,pg,pfb Add the Baltic Philharmonic (pfb); defaults above unchanged
  --sources kino         Cinema schedules (Gdansk); first cinema pages + movie metadata
  --sources escapetime   Escape Time Metropolia bookable room slots
  --sources jzg,ug,pg,pfb,kino,escapetime  All supported sources; old defaults unchanged
  --max-events N          Optional output-record ceiling (default: unlimited)
  --max-events-per-url N  Alias for --max-events
  --max-details N         Process at most N source event cards: 1..200 (default 200)
  --max-hydration N       Date-specific re-fetches: 0..200 (default 200)
                         All event-page requests share a hard budget of 200 per source.
  --progress auto|plain|off  Default auto: animated TTY, line-by-line logs in CI
  --no-progress          Disable progress (the final JSON summary stays)
  --offline DIR          Parse saved listing.html + detail HTML; no network
  --engine cheerio|python Default cheerio; optional Python/bs4
  --venues FILE          Verified venue aliases with explicit city/source
  --no-subevents          Do not expand parseable description program blocks
  --no-hydrate            Do not re-fetch pages for missing end times
  --no-listing-fallback   Require a detail page (otherwise recover card data)
  --delay-ms N           Default 1200 per host; respects robots Crawl-delay
  --timeout-ms N         Default 20000, includes response body
  --cache-hours N        Default 1; GET cache, still requires current robots.txt

5 days = today + next 4 calendar days, Europe/Warsaw.
Sidebar > matching listing card > description, field by field.
Each session and subevent counts as a separate record. No default output-record cap.
At most 200 event pages/details per source; listings may produce more records.
Progress goes to stderr, final JSON summary to stdout.`);
    return;
  }
  const sources = parseSources(values.sources ?? "jzg,ug,pg");
  const engine = values.engine ?? process.env.HTML_ENGINE ?? "cheerio";
  if (engine !== "cheerio" && engine !== "python")
    throw new Error("Invalid --engine");
  const mode = values["no-progress"] ? "off" : (values.progress ?? "auto");
  if (!["auto", "plain", "off"].includes(mode))
    throw new Error("Invalid --progress: use auto, plain or off");
  if (
    values["max-events"] !== undefined &&
    values["max-events-per-url"] !== undefined &&
    values["max-events"] !== values["max-events-per-url"]
  ) {
    throw new Error(
      "Use either --max-events or --max-events-per-url, not conflicting values.",
    );
  }
  // Validate all limits before any I/O or HTTP request.
  const window = makeWindow(values.from, integer(values.days, 5, 1, 90));
  const maxEvents = integer(
    values["max-events-per-url"] ?? values["max-events"],
    MAX_EVENTS_PER_URL,
    1,
    MAX_EVENTS_PER_URL,
  );
  const maxDetails = integer(
    values["max-details"],
    MAX_DETAILS_PER_URL,
    1,
    MAX_DETAILS_PER_URL,
  );
  const maxHydrationRequests = integer(
    values["max-hydration"],
    MAX_EVENT_PAGE_REQUESTS,
    0,
    MAX_EVENT_PAGE_REQUESTS,
  );
  const httpOptions = {
    delayMs: integer(values["delay-ms"], 1200, 0, 60000),
    timeoutMs: integer(values["timeout-ms"], 20000, 100, 120000),
    retries: 2,
    cacheHours: integer(values["cache-hours"], 1, 0, 24),
  };
  const output = resolve(values.output ?? "data/events.json"),
    dir = dirname(output);
  await mkdir(dir, { recursive: true });
  const lock = output + ".lock";
  try {
    const fd = await open(lock, "wx");
    try {
      await fd.writeFile(
        JSON.stringify({ pid: process.pid, at: new Date().toISOString() }),
      );
    } finally {
      await fd.close();
    }
  } catch {
    throw new Error(
      `Output is locked: ${lock}. Check the running process; remove a stale lock only after it has stopped.`,
    );
  }
  const reportPath = join(dir, basename(output, ".json") + ".report.json");
  const progress = new TerminalProgress({ mode: mode as ProgressMode });
  let wroteOutput = false;
  try {
    progress.update({
      stage: "listing",
      completed: 0,
      total: null,
      message: `Gdansk ${window.from}..${window.to} | ${sources.join(", ")} | max ${maxDetails} details / zrodlo; wyniki ${maxEvents===MAX_EVENTS_PER_URL?"bez limitu":maxEvents}`,
    });
    const venuesPath = values.venues
      ? resolve(values.venues)
      : fileURLToPath(new URL("../../config/venues.json", import.meta.url));
    const venues: unknown = JSON.parse(await readFile(venuesPath, "utf8"));
    if (
      !Array.isArray(venues) ||
      !venues.every(
        (v) =>
          v &&
          Array.isArray(v.aliases) &&
          v.aliases.every((a: unknown) => typeof a === "string") &&
          typeof v.city === "string" &&
          typeof v.source === "string" &&
          (!v.address || typeof v.address === "string"),
      )
    )
      throw new Error("Invalid venues config");
    const extractor = new HtmlExtractor(engine as Engine);
    const options = {
      window,
      includeSubevents: !values["no-subevents"],
      venues: venues as Venue[],
      offlineDir: values.offline ? resolve(values.offline) : undefined,
      maxDetails,
      maxEvents,
      hydrateDates: !values["no-hydrate"],
      listingFallback: !values["no-listing-fallback"],
      maxHydrationRequests,
      onProgress: (update: Parameters<TerminalProgress["update"]>[0]) =>
        progress.update(update),
    };
    const result = await collectSources(
      sources,
      options,
      extractor,
      (id) =>
        new HttpClient({
          ...httpOptions,
          origin: new URL(SOURCE_URLS[id]).origin,
          cacheDir: join(dir, "cache", id),
          onStatus: (message) => progress.status(`[${id}] ${message}`),
        }),
    );
    progress.update({
      stage: "write",
      completed: 0,
      total: 3,
      message: "Raport odrzucen",
      events: result.events.length,
      errors: result.report.fetch_errors,
      fallbacks: result.report.listing_fallbacks,
    });
    await writeAtomic(
      join(dir, basename(output, ".json") + ".rejected.json"),
      result.rejected,
    );
    progress.update({
      stage: "write",
      completed: 1,
      total: 3,
      message: "Atomowy zapis events.json",
      events: result.events.length,
      errors: result.report.fetch_errors,
      fallbacks: result.report.listing_fallbacks,
    });
    const exportEvents = result.events.map(
      ({ duration_minutes, event_date, schedule_type, ...event }) => event,
    );

    await writeAtomic(output, exportEvents);
    wroteOutput = true;
    progress.update({
      stage: "write",
      completed: 2,
      total: 3,
      message: "Raport koncowy",
      events: result.events.length,
      errors: result.report.fetch_errors,
      fallbacks: result.report.listing_fallbacks,
    });
    await writeAtomic(reportPath, {
      ...result.report,
      output,
      wrote_output: true,
    });
    progress.update({
      stage: "write",
      completed: 3,
      total: 3,
      message: "Gotowe",
      events: result.events.length,
      errors: result.report.fetch_errors,
      fallbacks: result.report.listing_fallbacks,
    });
    progress.close(
      `Zapisano ${result.events.length} rekordow; limit ${maxEvents} na zrodlo. Powod zakonczenia: ${result.report.stop_reason}.`,
    );
    console.log(
      JSON.stringify(
        {
          source: result.report.source,
          output,
          events: result.events.length,
          max_events_per_url: maxEvents,
          sources: result.report.sources.map((s) => ({
            id: s.id,
            status: s.status,
            events: s.events_total,
            stop_reason: s.stop_reason,
          })),
          rejected: result.rejected.length,
          details: result.report.detail_pages,
          detail_requests: result.report.detail_requests,
          listing_fallbacks: result.report.listing_fallbacks,
          stop_reason: result.report.stop_reason,
          complete: result.report.collection_complete,
          report: reportPath,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    progress.close(`Blad: ${String(error)}`);
    await writeAtomic(reportPath, {
      finished_at: new Date().toISOString(),
      output,
      wrote_output: wroteOutput,
      fatal_error: String(error),
    });
    throw error;
  } finally {
    progress.close();
    await rm(lock, { force: true });
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
