# Source notes

## Primary input

The eleven original HTML snapshots supplied by the user are copied verbatim to fixtures/. The manifest records their original names. Website JavaScript is never executed. Public list/filter POST parameters are extracted from the supplied listing. Event-specific values are never hardcoded in parser logic.

## Supplemental venue registry (city/address only)

Checked 2026-12-01 using the venue operators' official pages:

- Kino Kameralne Cafe: https://www.kinokameralnecafe.pl/kameralne-kino-w-sercu-gdanska/
- I Like Chopin: https://ilikechopingdansk.com/pl/wydarzenia/i-like-chopin
- Dom Technika NOT: https://gdansk.enot.pl/kontakt-2
- Stary Manez: https://www.starymanez.pl/kontakt

These registry values are external to the uploaded snapshots. The registry does not supply event hours, duration, ticket prices or accessibility. Every use is recorded as venue_registry:<source URL> in the report.

## Library references

- Cheerio loading API: https://cheerio.js.org/docs/basics/loading/
- Node.js test runner: https://nodejs.org/api/test.html

The project uses native Intl for Europe/Warsaw arithmetic and runtime validation functions; Luxon, Zod, Vitest and Playwright are not required.


## University adapters (v3)

Parser structures are based on the 14 university HTML uploads (2 listings + 12 details).
No live event calendar refresh was performed in the container.

The following official sources were independently read on 2026-12-01 ONLY to
confirm the city for existing UG building addresses, not to supply event dates/prices:
- https://ug.edu.pl/mapy/budynek/biblioteka-ug : Wita Stwosza 53, 80-308 Gdansk
- https://ug.edu.pl/mapy/budynek/wydzial-filologiczny-neofilologia : Wita Stwosza 51, 80-308 Gdansk
- https://muzeum.ug.edu.pl/ : Bielanska 5, 80-851 Gdansk

The registry is separate in src/university/venues.ts and every such use is audited.
Explicit Sopot or another city still overrides the registry. No campus-wide GPS
coordinates from CollegeOrUniversity JSON-LD are copied into an event.


## Cinema adapter

Based solely on three uploaded HTML files copied to fixtures/cinema/:
- listing.html: cinema groups and inline film tooltips.
- cinema-69882.html: venue address and dated/language-specific screenings.
- movie-9672.html: full movie description, runtime and metadata.

The adapter does not infer a screening date from a movie premiere, and does not use
pseudo-map pixels as GPS. Source-specific metadata fallback is recorded per field.
No live web verification was performed for this update. No test suite is included.
