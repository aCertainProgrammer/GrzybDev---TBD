# Publiczny kontrakt JSON /api/plan — v1.3.0

Podstawa: `docs/source-README.md` z oryginalnego projektu. `POST /api/plan` przyjmuje `user_context` z podaną datą, godzinami, lokalizacją, budżetem, tagami i potrzebami dostępności. Nie wymaga `car_available`.

HTTP 200: **wyłącznie** `hash`, `weather`, `summary`, `timeline`.

- `weather`: `condition`, `temperature_c`, `description`, `indoor_recommended`. Bez źródła pogody są `null`, `null`, `"brak danych"`, `null`.
- `summary`: `estimated_cost_pln`, `has_unknown_prices`, `activities_count`, `total_duration_minutes`.
- `timeline` — `activity`: `type`, `start_date_time`, `end_date_time`, `title`, `category`, `description`, `location`, `cost`, `is_indoor`, `accessibility`, `source`.
- `location`: `name`, `address`, `district`, `lat`, `lng`, `distance_from_start_km`.
- `cost`: `amount_pln`, `display`.
- `accessibility`: `step_free_access`, `elevator`, `accessible_toilet`, `induction_loop`.
- `source`: `name`, `url`.
- `timeline` — `transit`: `type`, `start_date_time`, `end_date_time`, `mode`, `line`, `from_stop`, `to_stop`, `transfers`, `duration_minutes`.
- `timeline` — `break`: `type`, `start_date_time`, `end_date_time`, `note`.

Wewnętrzne kroki OTP rozbijane są na wiersze `transit` (spacer/tramwaj/autobus/samochód) i `break` (oczekiwanie). Każda linia otrzymuje własne pole `line`; `transfers` w wierszu dotyczy konkretnego odcinka. Brakujące informacje pozostają `null`, nigdy nie są wymyślane.

Błędy HTTP nie są poprawnymi planami i mają format `{ "error": "KOD", "message": "..." }`:

- 400 `INVALID_REQUEST` — nieprawidłowy request.
- 404 `NOT_FOUND` — dowolny inny adres, w tym `/`, `/health`, `/api/transport/options`.
- 405 `METHOD_NOT_ALLOWED` — inna metoda niż POST dla `/api/plan`.
- 503 `NO_EVENTS_LOADED` — brak **poprawnych** wydarzeń w źródle.
- 503 `GTFS_DATE_UNAVAILABLE` — brak rozkładu na daną datę i brak wykonalnej alternatywy w dozwolonych trybach.
- 503 `ROUTING_UNAVAILABLE` — awaria OTP uniemożliwiła wyznaczenie planu. Poprawna odpowiedź „brak trasy” może dać pusty plan HTTP 200.
- 500 `INTERNAL_ERROR` — nieoczekiwany błąd serwera.

Przy danych dla innych dni/braku zgodności z filtrami może być poprawny pusty plan 200. Dla **pustego źródła wydarzeń** nie może.

Jedynym publicznym endpointem backendu jest `POST /api/plan`. Przeglądarki mogą wykonać techniczne `OPTIONS /api/plan` (204) dla CORS. Nie ma HTML, widoku demo ani drugiego API. Zgodność pól jest sprawdzana w `tests/contract-helpers.mjs` oraz przez `schemas/plan-response.schema.json`.
