# Gdańsk na dziś — frontend Angular

## Uruchomienie lokalne

Node.js 22.x, co najmniej 22.22 ze względu na `machina` w obecnym lockfile.
W katalogu `frontend`:

```bash
npm ci
npm start
```

Otwórz `http://localhost:4200`. Backend uruchom w drugim terminalu, z katalogu `server`:

```bash
npm ci
npm start
```

API domyślnie słucha na `127.0.0.1:3000`. Samo `npm start` w `server` nie uruchamia OTP.
Instrukcje konfiguracji rzeczywistego trasowania: `../server/README.md`.

## Proxy frontend → backend

```text
Przeglądarka: POST http://localhost:4200/api/plan
    -> proxy Angulara
    -> backend: POST http://127.0.0.1:3000/api/plan
    -> JSON wraca do tej samej przeglądarki
```

`src/environments/environment.ts` ma domyślnie `apiUrl: '/api'` i `useMockData: false`.
`ApiService` dopisuje `/plan` i zachowuje dotychczasowy adapter odpowiedzi.
Agent ElevenLabs korzysta z tego samego `PlanStoreService` i `ApiService` co formularz.

`angular.json` wskazuje `src/proxy.conf.json`:

```json
{
  "/api/**": {
    "target": "http://127.0.0.1:3000",
    "secure": false,
    "changeOrigin": true
  }
}
```

Nie dodawaj `pathRewrite` usuwającego `/api`: jedyną trasą backendu jest `POST /api/plan`.
Adres `127.0.0.1` zgadza się z `API_HOST` backendu i nie zależy od rozwiązania `localhost` na IPv6.
Jeżeli zmienisz port backendu, zmień `target` w tym pliku. Zatrzymaj i ponownie uruchom `npm start`.
Nie kieruj frontendu bezpośrednio do OTP na porcie 8080.

## Zmienne środowiskowe i ElevenLabs

`frontend/.env` jest opcjonalny. Można utworzyć go z `.env.example`:

```dotenv
APP_NAME="Gdańsk na dziś"
AGENT_ID=
```

`AGENT_ID` to publiczny identyfikator agenta, nie klucz API. Nie zapisuj sekretów we frontendzie.
Bez identyfikatora start i budowanie nie są blokowane; próba uruchomienia rozmowy pokazuje
komunikat przed prośbą o dostęp do mikrofonu. Pozostała część aplikacji działa bez głosu.

`npm start` i `npm run build` automatycznie wykonują `generate:env`.
Generator zapisuje wyłącznie `agent.generated.ts` i `app-name.generated.ts` w `src/environments`;
oba pliki są ignorowane przez Git. Zmienne procesu mają pierwszeństwo przed `.env`.
Przed bezpośrednim `ng serve` lub `ng build` uruchom `npm run generate:env`.

## Dane backendu

W `server/.env` ustaw `EVENTS_FILE=../scraper/data/events.json` i uruchom backend ponownie.
Nie kopiuj pliku `.env.example` na istniejący `.env` bez sprawdzenia jego zawartości.
Pusty `server/data/events.json` zwraca `503 NO_EVENTS_LOADED`, a nie błąd proxy.
Brak działającego OTP może powodować `503 ROUTING_UNAVAILABLE`; nieaktualny zakres GTFS
może powodować `503 GTFS_DATE_UNAVAILABLE`.
Nie uzupełniamy brakujących godzin, cen ani udogodnień fikcyjnymi informacjami.

## Testy

```bash
npm run test:proxy
npm run test:api
npm run test:onboarding
node scripts/test-plan-session.mjs
npm run build
```

`test:proxy` sprawdza konfigurację tras oraz generator środowiska; nie uruchamia Angulara ani OTP.
Po uruchomieniu prawdziwego Angulara i API, w trzecim terminalu:

```bash
npm run check:proxy
```

Ten test sieciowy porównuje status i treść JSON bezpośrednio z backendu i przez Angulara.
Używa `GET /api/plan` (405), błędnego `POST /api/plan` (400) i nieistniejącej trasy API (404),
więc nie wymaga działającego OTP. Zmienne procesu `FRONTEND_URL` i `BACKEND_URL`
pozwalają testować inne porty; nie zmieniają konfiguracji samego proxy.

Pełne żądanie z katalogu głównego repozytorium:

```bash
curl -i -X POST http://localhost:4200/api/plan -H "Content-Type: application/json" --data-binary @server/examples/request.json
```

W PowerShell użyj `curl.exe`. Aby uzyskać plan, potrzebne są pasujące wydarzenia,
właściwa data oraz działające trasowanie. Przykładowy request ma datę `2026-12-01`;
zmień ją przy testach innego dnia. Wejście w `/api/plan` paskiem adresu wysyła GET
i prawidłowo zwraca 405, nie plan.

## Wdrożenie po `npm run build`

Proxy w `angular.json` jest konfiguracją serwera deweloperskiego, nie statycznego buildu.
Po wdrożeniu skonfiguruj reverse proxy serwera WWW: `/api/*` do backendu,
z zachowaniem `/api`; reszta do `dist/gdansk-na-dzis/browser`.
Nie wdrażaj samego statycznego frontendu bez takiej reguły i nie traktuj `ng serve` jako konfiguracji produkcyjnej.

Dotychczasowe ograniczenia pozostają bez zmian: opcja „bliżej” jest dostępna tylko dla mocków,
filtry „bez wieczoru” i „pod dachem” zmieniają request; pogoda zależy od danych backendu.
Kafelki mapy i połączenie głosowe wymagają internetu.

Dokumentacja Angulara 19: https://v19.angular.dev/tools/cli/serve#proxying-to-a-backend-server
