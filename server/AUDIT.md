# Analiza przesłanego `server.zip` i poprawki v1.3.0

Data: 2026-12-01. Analiza bazuje na **rzeczywiście przesłanym archiwum `/mnt/data/server.zip`** (204 MiB), jego `.env`, `data/events.json`, `examples/events.json`, skryptach, kodzie TS, testach i konfiguracji Docker/OTP. Nie na wcześniejszych opisach odpowiedzi. Oryginał zachowany; poprawka działa na osobnej kopii kodu.

## Najważniejsza przyczyna pustego planu — potwierdzona

- W przesłanym `.env`: `EVENTS_FILE=data/events.json`.
- W `data/events.json`: `[]` (3 bajty).
- W `examples/events.json`: 85 syntetycznych rekordów, z czego 65 na 2026-12-01, 12 na 2026-12-02 i 8 na 2026-12-03. Każdy jest oznaczony `DEMO` i ma testowy link `example.org`.
- `scripts/server.mjs` wczytywał wydarzenia tylko przy starcie z `EVENTS_FILE`. Nie miał automatycznego fallbacku, więc normalnie otrzymywał `[]`.
- `buildPlanAsync` przy `[]` zwracał pusty plan HTTP 200 (`activities_count: 0`). Zgłoszony hash i odpowiedź pasują do tego scenariusza.

### Naprawa

HTTP `POST /api/plan` zwraca teraz **503 `NO_EVENTS_LOADED`**, jeśli wczytany feed jest pusty albo wszystkie rekordy są niepoprawne. Jest to **błąd konfiguracji danych**, nie prawidłowy pusty harmonogram. Jeśli wydarzenia istnieją, ale żadne nie pasują do filtrów lub są niewykonalne czasowo, HTTP 200 z pustą `timeline` nadal jest dopuszczalne i nie jest mylone z pustym źródłem.

Dodano `start.cmd demo`: uruchamia ten sam backend z `EVENTS_FILE=examples/events.json`, bez trwałego nadpisywania `.env`, z jednoznacznym ostrzeżeniem **FIKCYJNE DANE TESTOWE**. Nie przełącza bez zgody produkcyjnego feedu na fikcyjny.

## Drugi problem — potwierdzony

W `scripts/server.mjs` znajdował się mini-frontend HTML oraz 6 dodatkowych ścieżek: `/`, `/demo.js`, `/demo.css`, `/example-request.json`, `/example-transport.json`, `/health`; był także osobny endpoint POST `/api/transport/options`. Z tego pochodził widoczny formularz `car_available`, którego użytkownik nie potrzebuje.

### Naprawa

- Usunięto **wszystkie** te publiczne ścieżki z routera i usunięto pliki `public/` z nowej pełnej paczki.
- Jedyny endpoint z logiką biznesową to `POST /api/plan` (oraz techniczne `OPTIONS /api/plan` dla CORS).
- Pozostałe ścieżki zwracają JSON 404; `GET /api/plan` zwraca 405 JSON. Nie ma odpowiedzi HTML.
- Wewnętrzny OpenTripPlanner pozostaje na localhost:8080, ale frontend Angular rozmawia tylko z backendem na localhost:3000.
- Odrzucane jest wysyłanie `events` w body HTTP — nie pozwala frontendowi przekazać niezweryfikowanych źródeł. Zdarzenia są czytane wyłącznie z pliku wskazanego przez backend.
- Reszta mechanizmu transportowego (pieszo / tramwaj / inne tryby) pozostała w kodzie wewnętrznym, żeby nie łamać planowania przejazdów.

## Trzeci problem — potwierdzony w testach z archiwum

Wykonano `npm run build` i `npm test` na **niezmienionym wejściowym ZIP-ie**. Kompilacja przechodziła, ale testy nie: **103/106**. Trzy porażki wynikały z niespójnych danych przykładowych:

- `examples/request.json` ustawiono na 08:00–20:00, podczas gdy testy oczekiwały 12:00–20:00 (720 zamiast 480 minut).
- `examples/events.json` zastąpiono 85 rekordami DEMO, a test jednostkowy wciąż zakładał pierwotne wydarzenie ze źródłowego README.
- `examples/response.json` pozostał odpowiedzią z wcześniejszego pojedynczego eventu, a CLI generował już plan dla zbioru DEMO.

Przywrócono okno requestu do oryginalnego **12:00–20:00**, a pojedynczy rekord źródłowy przeniesiono do fixture `tests/fixtures/source-event.json`, niezależnie od danych demonstracyjnych. Przeliczono `examples/response.json` dla 85 rekordów testowych. Pozwala to odróżnić test poprawności kontraktu od testowania generatora na dużych danych.

## Dodatkowe usprawnienia

- `npm start` uruchamia teraz serwer REST zamiast CLI wypisującego plan; `npm run demo` wciąż uruchamia offline CLI dla fikcyjnych danych.
- CORS na `/api/plan` pozostaje zgodny z `ALLOWED_ORIGIN` dla Angulara. Nie ma już CORS dla innych ścieżek.
- Zapytanie o datę poza znanym zakresem GTFS nadal daje 503, a awaria dostawcy tras 503 zamiast fikcyjnego przejazdu.
- Dane wejściowe przychodzą wyłącznie ze wskazanego źródła, a użytkownik jest informowany o odrzuconych wadliwych rekordach.
- Zachowano `toPlanResponse()`, jawnie projektujące wszystkie pola z oryginalnego kontraktu (`hash`, `weather`, `summary`, `timeline`), włącznie z `null` i krokami transportu.
- Nie wprowadzano nowej odpłatnej usługi ani kosztownego API. OTP działa tak, jak w przesłanym projekcie.

## Zakres weryfikacji

- Uruchomiono dodatkowo **rzeczywisty proces Node HTTP** (`scripts/server.mjs`) z lokalnym symulatorem OTP: `EVENTS_FILE=data/events.json` -> HTTP 503; `EVENTS_FILE=examples/events.json` -> HTTP 200 z 3 aktywnościami; `GET /` -> 404 JSON w obu przypadkach. Potwierdza to działanie ładowania `.env`/`EVENTS_FILE` i routera. **Nie potwierdza realnych tras.**

- `npm run build` (TypeScript 5.8.3, Node 22.16.0).
- `npm test`: testy scenariuszy HTTP, 85 rekordów DEMO z fikcyjnym providerem tras, 404/405/503, CORS, kontrakt, harmonogram, budget, czas, trasy i błędy OTP.
- `npm run demo` oraz walidacja `examples/response.json` ze schematem odpowiedzi.
- Składnia plików JSON i kontrola archiwów ZIP.

**Granice analizy:** nie wykonano end-to-end Docker Desktop + Java OTP + prawdziwy graf na Windowsie. W testach dla routing użyto kontrolowanych odpowiedzi, więc wyniki nie potwierdzają konkretnych tramwajów, opóźnień i biletów. Rozkład w przesłanym `otp/data/sources.json` deklarował zakres 2026-12-01 do 2026-12-15; to granice kalendarza, nie gwarancja każdego kursu. Plik `.cmd` przygotowano z CRLF/ASCII, ale jego uruchomienia na Windowsie nie zasymulowano.

### Zasady danych projektu

Zgodnie z oryginalnymi wymaganiami hackathonu aplikacja nie może wymyślać wydarzeń ani cen. Dlatego `start.cmd demo` jest **jawnym** trybem testowym, a działający endpoint z prawdziwymi propozycjami wymaga faktycznych danych ze scrapera. W odpowiedzi braki źródłowe pozostają `null`, a nie są zastępowane fikcyjną prognozą lub ceną biletu.
