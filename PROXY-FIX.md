# Naprawa połączenia frontend → backend

## Co było nie tak

W przesłanym ZIP-ie proxy było już zadeklarowane w `frontend/angular.json`
i `frontend/src/proxy.conf.json`, ale nie było używane przez domyślną konfigurację klienta:

- `useMockData: true` pomijało HTTP.
- `apiUrl: 'http://localhost:8000'` oraz dopisywane `/plan` nie zgadzały się z backendem.
- Backend udostępnia tylko `POST /api/plan` na `127.0.0.1:3000`.
- Proxy wskazywało `localhost`, podczas gdy backend domyślnie nasłuchuje na IPv4.
- Generator wymagał `AGENT_ID` nawet do uruchomienia formularza bez głosu.
- `server/data/events.json` zawierało `[]`, mimo że plik scrapera był dostępny obok.

## Zmiany

1. `frontend/src/environments/environment.ts`: `apiUrl: '/api'`, `useMockData: false`.
2. `frontend/src/proxy.conf.json`: `http://127.0.0.1:3000`, `changeOrigin: true`, bez przepisywania ścieżki.
3. `frontend/scripts/generate-env.mjs`: opcjonalny `AGENT_ID`, obsługa `APP_NAME`,
   generowanie wyłącznie publicznych ustawień. Brak `.env` nie blokuje startu.
4. `frontend/src/app/services/elevenlabs.service.ts`: komunikat o braku agenta przed prośbą o mikrofon.
5. `server/.env.example`: ścieżka do rzeczywistych danych w `../scraper/data/events.json`.
6. Testy konfiguracji/generatora, sieciowy smoke test `check:proxy` oraz aktualizacja README.

Nie zmieniono algorytmu planera, trasowania, endpointów, kontraktu JSON, adaptera odpowiedzi,
preferencji, sesji ani kodu scrapera. Nie dodano fikcyjnych danych.
Agent i formularz nadal korzystają ze wspólnego `PlanStoreService` i `ApiService`.

## Zastosowanie poprawki

Archiwum `GrzybDev-proxy-poprawka.zip` zawiera wyłącznie zmienione i nowe pliki,
z katalogami `frontend/` i `server/` na głównym poziomie. Rozpakuj je do katalogu repozytorium.
Przed nadpisaniem zachowaj własne nowsze zmiany w tych samych plikach.
Alternatywnie plik `.patch` pozwala sprawdzić i zastosować różnice przez Git.

Istniejących `.env` poprawka nie nadpisuje. W `server/.env` ustaw:

```dotenv
API_HOST=127.0.0.1
API_PORT=3000
EVENTS_FILE=../scraper/data/events.json
```

Zachowaj dotychczasową konfigurację OTP. Jeżeli backend działa na innym porcie,
zmień też `target` w `frontend/src/proxy.conf.json`.
Dla głosu zachowaj swój `AGENT_ID` w `frontend/.env`.

Z katalogu głównego, dwa terminale:

```bash
npm --prefix server ci
npm --prefix server start
```

```bash
npm --prefix frontend ci
npm --prefix frontend start
```

Otwórz `http://localhost:4200`. Po zmianie proxy konieczny jest restart procesu frontendu.
API wymaga osobno działającego OTP do planowania tras. Te polecenia nie budują ani nie uruchamiają OTP.

## Weryfikacja

W środowisku naprawy wykonano na Node.js 22.16.0 i globalnym TypeScript 5.8.3:

| Zakres | Wynik |
| --- | --- |
| Kompilacja backendu | OK |
| Testy backendu (w tym HTTP i kontrakt odpowiedzi) | 106/106 |
| Testy konfiguracji proxy i generowania środowiska | 16/16 |
| Dotychczasowe testy adaptera odpowiedzi frontendu | 21/21 |
| Dotychczasowe testy logiki onboardingu | 48/48 |
| Dotychczasowe testy przechowywania sesji planu | 18/18 |

Razem: **209 zaliczonych testów**. To nie jest deklaracja przejścia testu E2E Angulara.
Testy TypeScript frontendu wykonano dostępnym kompilatorem 5.8.3, a nie wersją 5.7.3 z jego lockfile.
Generator uruchomiono również bez `.env` i bez `AGENT_ID`.

**Nieweryfikowane:** pełny build Angulara, działający `ng serve` z proxy, sesja ElevenLabs
oraz rzeczywiste trasy OTP. Instalacja npm była zablokowana przez DNS
(`EAI_AGAIN registry.npmjs.org`); po nieudanej instalacji Angular CLI nie był dostępny.
Nie zastąpiono go innym serwerem i nie przedstawiono takiego zamiennika jako testu Angulara.

Po instalacji zależności na swoim komputerze wykonaj:

```bash
npm --prefix frontend run test:proxy
npm --prefix frontend run test:api
npm --prefix frontend run build
```

Po uruchomieniu frontendu i backendu:

```bash
npm --prefix frontend run check:proxy
```

`check:proxy` porównuje statusy i JSON bezpośredniego backendu oraz tych samych żądań
przez prawdziwy frontend: GET endpointu (405), niepoprawny POST (400), brak trasy (404).
Test nie wywołuje OTP i nie wymaga pasujących wydarzeń.

Do testu planu, z katalogu głównego repozytorium:

```bash
curl -i -X POST http://localhost:4200/api/plan -H "Content-Type: application/json" --data-binary @server/examples/request.json
```

W PowerShell użyj `curl.exe`. Przykładowy request jest na **1 grudnia 2026**.
Dobierz datę do swoich danych i zakresu GTFS. Wywołanie planera może zwrócić
200 z pustą listą, gdy nie ma pasujących wydarzeń; samo proxy nie zmienia tych ograniczeń.

## Stan danych w otrzymanym ZIP-ie

`server/data/events.json`: 0 rekordów.
`scraper/data/events.json`: 156 rekordów, z których obecny `normalizeEvent` akceptuje 100 i odrzuca 56.
Zaakceptowane rekordy obejmują daty 1–5 grudnia 2026.
Nie dopisywano brakujących godzin ani nie zmieniano walidatora w ramach naprawy proxy.
Ta kontrola dotyczy struktury dostarczonych danych, nie ponownej weryfikacji stron źródłowych.

`503 NO_EVENTS_LOADED` oznacza problem danych; `503 ROUTING_UNAVAILABLE` problem trasowania;
`503 GTFS_DATE_UNAVAILABLE` problem pokrycia daty przez GTFS. To nie są same w sobie błędy proxy.

## Zakres wdrożenia

Naprawa dotyczy lokalnego `npm start`/`ng serve`. Po `npm run build` reverse proxy musi
zapewnić serwer WWW: `/api/*` do backendu, bez usuwania `/api`.
W tej poprawce nie dodano ani nie przetestowano infrastruktury produkcyjnej.

Dokumentacja Angulara 19 wykorzystana do sprawdzenia konfiguracji:
https://v19.angular.dev/tools/cli/serve#proxying-to-a-backend-server
