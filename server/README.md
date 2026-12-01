# Gdansk na dzis: planer z wariantami dojazdu (1.2.1 - audyt)

TypeScript + bezplatne, samodzielnie hostowane API **OpenTripPlanner 2.8.1**. Rozszerzenie poprzedniego planera: ten sam format wydarzen i `user_context`, ale wyszukiwanie tras zamiast przyblizenia odleglosci w linii prostej. Plan B na pogode nadal pomijamy.

## Aktualizacja dzialajacego projektu (Windows / VS Code)

Wersja 1.2.0 przywraca zestaw pol odpowiedzi `/api/plan` z oryginalnego README.
**Nie trzeba pobierac map, rozkladow ani przebudowywac grafu OTP.**

1. Zatrzymaj tylko backend Node przez Ctrl+C.
2. Rozpakuj `planer-response-patch.zip` do katalogu z `package.json`, nadpisujac pliki.
   Paczka nie zawiera `.env`, `node_modules` ani `otp/data`.
   Alternatywnie skopiuj pliki z pelnej paczki do istniejacego projektu, zachowujac swoje `.env` i `otp/data`.
3. Gdy OTP nadal dziala, uruchom `npm run serve` lub `.\start.cmd server`.
   Gdy jest zatrzymany, uruchom `.\start.cmd` (bez `setup`).

Szybki test z drugiego terminala CMD/PowerShell:

```cmd
curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"
```

Pelna paczka i dodatek zawieraja poprzednie poprawki `start.cmd` oraz pobierania danych przez systemowy curl.
**Nowe zaleznosci nie sa wymagane.** Instalacja i konfiguracja od zera sa opisane nizej.

## Co oznacza tutaj bezplatne API?

Nie potrzeba karty, klucza API, konta Google, ORS ani Jakdojade. Wszystkie zapytania o dojazd kierowane sa do wlasnej instancji OTP. Oprogramowanie korzysta z otwartych danych OSM i oficjalnego rozkladu GTFS ZTM Gdansk. Nie ma platnego fallbacku.

**To nie jest darmowy hosting.** OTP trzeba uruchomic na swoim komputerze lub serwerze. W paczce jest konfiguracja Docker Compose. Koszty infrastruktury, zasoby komputera i ewentualne oplaty za bilety nie sa kosztem API i nie znikaja. Domyslny limit sterty Javy to 6 GB; komputer/Docker potrzebuje tez pamieci poza sterta. Nie jest to gwarancja, ze dowolny zestaw danych zmiesci sie w tym limicie.

## Co dodano

- Trzy rodzaje wariantow: pieszo, samochodem i komunikacja miejska (np. tramwaj/autobus).
- Dla komunikacji: linia, kierunek, przystanki wejscia/wyjscia, godziny, przesiadki, dojscia i oczekiwanie.
- Plan uwzglednia wybrane dojazdy (takze start -> pierwsze wydarzenie). Alternatywy z przyczynami odrzucenia sa dostepne osobno w `/api/transport/options`.
- Osobny endpoint do porownania tras miedzy dowolnymi dwoma punktami.
- Czas i cena dojazdu uczestnicza w wyborze wydarzen, nie sa dopisywane po ulozeniu planu.
- Geometria poszczegolnych odcinkow jako GeoJSON LineString do wykorzystania na mapie.
- Lokalny ekran demonstracyjny, cache, deduplikacja rownoleglych zapytan, timeouty, obsluga bledow i testy.

## 1. Uruchomienie

### Windows: jedna komenda

Uruchom Docker Desktop (kontenery Linux), otworz PowerShell w katalogu projektu. Pierwszy raz: `.\start.cmd setup`. Kolejne starty: `.\start.cmd`. Skrypt przygotowuje `.env` tylko gdy go brakuje, czeka na gotowosc GraphQL OTP i uruchamia `npm run serve`, nie konsolowe `npm start`.

Jest tez Makefile dla GNU Make na Windowsie: `make setup`, `make start`, `make server`, `make stop`, `make logs`, `make check`. Make nie jest potrzebny do wariantu CMD. Pelna instrukcja i zakres weryfikacji: [WINDOWS.md](WINDOWS.md).

Wymagania: Node.js 20+ (testowano na 22.16.0), npm, Docker Engine/Compose i dostep do internetu na etapie instalacji oraz pobierania danych. Java 21 jest w obrazie Dockera.

Z katalogu projektu:

```bash
npm install
cp .env.example .env
npm run data:download
docker compose build otp
docker compose run --rm otp-build
docker compose up -d otp
```

W PowerShell zamiast `cp` mozna uzyc `Copy-Item .env.example .env`.

Pierwsze polecenie pobierania zapisuje GTFS ZTM i regionalny wycinek OSM Pomorskie oraz kopiuje konfiguracje do `otp/data`. Budowanie grafu musi zakonczyc sie powodzeniem przed uruchomieniem serwera OTP. Stan sprawdzisz przez `docker compose logs otp`.

Po uruchomieniu OTP:

```bash
npm run routing:check
npm run serve
```

Ekran demonstracyjny: **http://localhost:3000**. OTP GraphQL: **http://localhost:8080/otp/gtfs/v1**. Wbudowane narzedzie OTP: **http://localhost:8080/graphiql**.

`routing:check` odpytuje agencje i linie z zaimportowanego GTFS i trzy sposoby dojazdu dla dzisiejszej daty w Europe/Warsaw. Wymaga rzeczywistej trasy pieszej oraz wariantu komunikacji z odcinkiem tramwajowym. W przeciwnym razie konczy sie bledem (to nadal nie jest gwarancja kazdego kursu). Mozesz wybrac date: `node scripts/check-routing.mjs --date 2026-12-01` po `npm run build`. Przy dostepnym `otp/data/sources.json` waliduje zakres dat GTFS; samotny komunikat `GraphQL ready` nie oznacza poprawnych tras.

Pliki zrodlowe z duzymi danymi, graf OTP, obrazy Dockera, `dist` i `node_modules` nie sa dolaczone do ZIP-a.

### Przykladowe wydarzenia i data

`examples/events.json` zachowuje przyklad z materialow, ale jego link nie zostal niezaleznie zweryfikowany. **Nie nalezy traktowac go jako prawdziwego wydarzenia na zywo.** Dla nowej instalacji domyslny `EVENTS_FILE=data/events.json` zawiera pusta tablice `[]`. Scraper musi wypelnic ja *zweryfikowanymi* eventami przed prezentacja. Istniejace `.env` nie jest nadpisywane przez aktualizacje. Przyklad ma date **1 grudnia 2026 r.** i jest tylko demonstracja kontraktu.

Do testowania innych dni trzeba dostarczyc wydarzenia i request na date objeta pobranym GTFS. Aktualny GTFS nie musi zawierac rozkladu historycznego. Dopisanie daty do requesta nie tworzy wydarzen ani kursow na ten dzien.

## 2. Integracja TypeScript

```typescript
import {
  buildPlanAsync,
  createOtpTravelProvider,
  readEvents,
  toPlanResponse,
  type PlanRequest,
  type PlanResponse,
} from './dist/index.js';

// Jedna instancja na proces backendu: wspolny cache i deduplikacja zapytan.
const provider = createOtpTravelProvider({
  endpoint: 'http://localhost:8080/otp/gtfs/v1',
  timeoutMs: 12_000,
  cacheTtlMs: 30_000,
  itinerariesPerMode: 5,
});

export async function generatePlan(
  request: PlanRequest,
  scrapedData: unknown,
): Promise<PlanResponse> {
  const internal = await buildPlanAsync(request, readEvents(scrapedData), {
    travelProvider: provider,
    arrivalBufferMinutes: 3,
    requireVerifiedAccessibleRoutes: true,
    allowUnknownTransportPrices: false,
  });
  return toPlanResponse(internal);
}
```

Dopasuj sciezke importu do miejsca, w ktorym umieszczasz modul. Deklaracje `.d.ts` powstaja przez `npm run build`. Nie ma zaleznosci runtime od frameworka backendowego ani modelu AI.

`buildPlan()` i `buildPlanAsync()` zwracaja wewnetrzny `PlannerResult`. `toPlanResponse()` buduje publiczny `PlanResponse`; endpoint HTTP oraz oba CLI robia to automatycznie. Nigdy nie serializuj wewnetrznego wyniku bez mapowania.

Stare `buildPlan()` nadal jest synchroniczne i dziala offline z estymowanym dojciem. **Nowe trasy z API wymagaja `await buildPlanAsync()`**. Nie nastapuje automatyczne przejscie z awarii OTP do estymacji starego planera.

## 3. Request planu

Dotychczasowy kontrakt zostaje. Nowe pole jest opcjonalne: `user_context.transport_preferences`.

```json
{
  "user_context": {
    "language": "pl",
    "start_location": {
      "query": "Zaspa",
      "lat": 54.3912,
      "lng": 18.6041
    },
    "date": "2026-12-01",
    "time_window": { "start": "12:00", "end": "20:00" },
    "budget_pln": 50,
    "tags": ["muzyka", "sport", "warsztaty"],
    "accessibility_needs": {
      "avoid_stairs": false,
      "avoid_transfers": false,
      "stroller_friendly": false,
      "induction_loop": false
    },
    "indoor_only": false,
    "transport_preferences": {
      "modes": ["walk", "transit", "car"],
      "car_available": false,
      "max_walk_minutes": 60,
      "max_transfers": 1
    }
  }
}
```

Brak `transport_preferences` oznacza `walk` i `transit`. `car_available: false` pozwala pokazac samochod w porownaniu, ale nie pozwala wstawic go do harmonogramu. Zmien na `true` tylko gdy uzytkownik rzeczywiscie ma samochod w punkcie startowym.

`transit_modes: ["TRAM"]` ogranicza zapytanie o komunikacje do tramwajow. Bez tego ograniczenia OTP moze zwrocic takze autobusy i inne srodki dostepne w zaladowanych danych. `avoid_transfers: true` ma pierwszenstwo nad `max_transfers` i oznacza zero przesiadek.

`max_walk_minutes` dotyczy lacznego chodzenia **w jednym polaczeniu**, nie sumy dla calego dnia. Domyslnie 60 minut. Infrastruktura nie geokoduje nazw: potrzebne sa wspolrzedne startu i wydarzen.

## 4. Response: dokladny zestaw pol z oryginalnego README

`POST /api/plan` zwraca **tylko**:

```text
hash
weather: condition, temperature_c, description, indoor_recommended
summary: estimated_cost_pln, has_unknown_prices, activities_count, total_duration_minutes
timeline: activity | transit | break
```

Nie ma juz `transport_connections`, `routing`, `budget_confirmed`, `has_estimated_transport_costs`,
`steps`, `warnings`, `cost_pln` ani innych dodatkowych pol. Mapowanie obejmuje kazdy poziom,
rowniez `location`, `cost`, `accessibility` i `source`. Typy publiczne: `PlanResponse`,
`PlanSummary` i `PlanTransitItem` w `src/types.ts`. Implementacja: `src/response.ts`.

Oryginalny plik zrodlowy jest zachowany bez zmian w `docs/source-README.md`.
Schemat `schemas/plan-response.schema.json` ma `additionalProperties: false` na wszystkich
obiektach. To formalizacja nazw i struktury z przykladu, nie kopia jego wartosci.
README zrodlowe nie okresla kompletnego enumu trybow ani wszystkich przypadkow null.
Szczegoly przyjetych zasad: `docs/response-contract.md`.

### Przejazdy i przesiadki

Kazdy konkretny odcinek jest osobnym `transit` o polach:
`type`, `start_date_time`, `end_date_time`, `mode`, `line`, `from_stop`, `to_stop`,
`transfers`, `duration_minutes`.

Podroz pieszo -> tramwaj -> autobus -> pieszo jest rozbijana na takie wiersze.
Kazdy tramwaj/autobus ma wlasny numer linii i godziny. Oczekiwanie jest `break`.
`transfers: 0` w rozbitym wierszu dotyczy pojedynczego odcinka bez zmiany pojazdu;
liczba przesiadek calej podrozy pozostaje w szczegolowym endpoincie.
`line` jest `null` dla spaceru/samochodu i gdy dostawca nie podal linii.

Daty pozostaja `DD.MM.YYYY HH:mm` w Europe/Warsaw. Wewnetrzne granice krokow
zaokraglamy wspolnie w dol do minut, a koncowe dotarcie w gore, aby nie tworzyc
nakladajacych sie wierszy. Bardzo krotki odcinek moze miec 0 minut; nie znika z planu.
Sekundy, kierunki i geometria pozostaja w `/api/transport/options`.

### Brak danych nie jest uzupelniany fikcja

Pogoda nadal nie jest pobierana: `condition`, `temperature_c` i `indoor_recommended`
maja wartosc `null`, a `description` to `brak danych`. Nie wpisujemy na sztywno deszczu
ani temperatury z przykladu w README. Brakujaca cena/udogodnienie pozostaje `null`.
`summary.has_unknown_prices` obejmuje tez nieznany koszt wybranego transportu.
Kwota `estimated_cost_pln` jest suma znanych kosztow; nie gwarantuje wydatkow.
Pusty poprawny plan zachowuje wszystkie cztery pola i `timeline: []`.

### Opcje dojazdu sa osobno

`POST /api/transport/options` zachowuje szczegoly wariantow, `steps`, numery linii,
kierunki, geometrie, ceny, przesiadki, `selectable`, `rejection_reasons`,
`requires_replan` i informacje o zrodlach. Request: `examples/transport-request.json`.
Wynik tego endpointu nie podlega schematowi odpowiedzi planu.

Zmiana wybranej trasy moze zmienic budzet i polozenie samochodu, dlatego przelicz plan
po zmianie preferencji zamiast podmieniac sam wiersz. Szczegolowy endpoint sprawdza
pojedyncze polaczenie, nie gwarantuje wykonalnosci pozostalej czesci dnia.
Zachowaj oznaczenia danych OSM i ZTM przy prezentacji na mapie.

## 5. Endpointy HTTP

### `POST /api/plan`

Przyjmuje dotychczasowy request. Domyslnie czyta wydarzenia z `EVENTS_FILE` albo `data/events.json`. Opcjonalne pole `events` przy request pozwala dostarczyc inna tablice wydarzen. Limit serwera demonstracyjnego: 200 wydarzen i 2 MB body.

Dodatkowa konfiguracja endpointu jest poza `user_context`:

```json
{
  "planner_options": {
    "allow_unknown_transport_prices": false,
    "require_verified_accessible_routes": true
  }
}
```

To fragment do dodania do pelnego requesta, nie samodzielny request. Flagi domyslnie maja powyzsze wartosci.

### `POST /api/transport/options`

Porownuje warianty dla dwoch wskazanych miejsc. Przydatne takze wtedy, gdy rygorystyczny budzet nie pozwala wstawic platnego dojazdu do planu. Przyklad kompletny: `examples/transport-request.json`.

```bash
curl -X POST http://localhost:3000/api/transport/options -H 'Content-Type: application/json' --data-binary @examples/transport-request.json
curl -X POST http://localhost:3000/api/plan -H 'Content-Type: application/json' --data-binary @examples/request.transport.json
```

Pola: `from`, `to`, `earliest_departure`, `arrive_by`, `accessibility_needs`, opcjonalne `transport_preferences`, `budget_pln`, `allow_unknown_prices` i `require_verified_accessible_routes`. W tym endpoincie `budget_pln` to budzet dla sprawdzanego odcinka, nie automatycznie pozostaly budzet dnia.

Wynik: `options`, `modes`, `warnings`, `status`. `modes` rozroznia `ok`, `no_route` i `error`; blad dostawcy to nie to samo co brak tramwaju. `status` moze byc `ok`, `partial` lub `unavailable`. `ok` nie obiecuje, ze znaleziono kurs dla kazdego trybu.

Bledny request daje HTTP 400. Awaria OTP dla planera daje HTTP 503; kompletny brak dostepu do OTP dla porownania rowniez 503. Porownanie z czesciowym wynikiem daje 200 i `status: "partial"`.

### `GET /health`

Sprawdza tylko backend Node. Nie udaje testu gotowosci OTP. Do weryfikacji grafu i zapytan GraphQL sluzy `npm run routing:check`.

## 6. Budzet i nieznane ceny

**Bezpłatne API nie oznacza bezplatnych przejazdow.** Adapter nie zgaduje cen biletow, paliwa, parkingu ani oplat drogowych. Domyslnie:

- pieszo: `cost_pln: 0`;
- komunikacja i samochod: `cost_pln: null`, widoczne w porownaniu;
- planer nie wybiera nieznanego kosztu do harmonogramu z twardym budzetem.

Sa dwa sposoby zachowania rygorystycznego budzetu: rzeczywisty, zweryfikowany `fareResolver` wyceniajacy cale polaczenie albo deklaracja waznego biletu obejmujacego wszystkich operatorow danego dojazdu. Ta druga opcja to `transit_pass_agency_ids`, np. identyfikatory odczytane przez zapytanie `{ agencies { gtfsId name } }`. Nie zgaduj ID operatora. Bilet musi byc faktycznie wazny w terminie i zakresie podrozy. Koszt zakupu juz posiadanego biletu nie jest ponownie doliczany.

Alternatywnie mozna jawnie dopuscic nieznany koszt przez `allowUnknownTransportPrices: true` w bibliotece albo `planner_options.allow_unknown_transport_prices: true` w API planu. Wtedy publiczne `summary.has_unknown_prices` jest true, a `estimated_cost_pln` jest tylko suma **znanych** pozycji. Flaga `budget_confirmed: false` pozostaje wylacznie w wewnetrznym `PlannerResult`, nie w odpowiedzi `/api/plan`. Przy budzecie 0 zl nieznane ceny nigdy nie sa dopuszczane.

`fareResolver` dostaje kompletne polaczenie i request. Zwraca `null` albo `{ amount_pln, is_estimate }`. Nie ma w paczce zaszytej taryfy ZTM; bez zweryfikowanej taryfy nie nalezy obiecywac ceny. Wycenianie wieloodcinkowych i czasowych biletow bez poprawnego modelu moze wielokrotnie policzyc ten sam bilet. Obecny planner sumuje koszty polaczen; nie optymalizuje zakupu biletu dobowego.

## 7. Dostepnosc i bezpieczenstwo planu

Potwierdzone udogodnienia miejsca pozostaja twardym filtrem. `avoid_stairs` i `stroller_friendly` wymagaja potwierdzonego `step_free_access` miejsca; sam fakt istnienia windy nie wystarcza. `induction_loop` dotyczy miejsca wydarzenia.

Dla tras adapter ustawia preferencje wheelchair w OTP i odczytuje dostepnosc pojazdow/przystankow. **Nie uznaje tego za dowod dostepnosci calej podrozy.** `step_free_access` pozostaje null, chyba ze zostanie znaleziona potwierdzona bariera, wtedy false. Domyslnie `buildPlanAsync` i oba endpointy wymagaja potwierdzenia calej trasy przy potrzebach bezschodowych. W rezultacie moze nie byc zadnego wybranego wydarzenia poza lokalizacja startowa.

`requireVerifiedAccessibleRoutes: false` dopuszcza niepotwierdzone trasy z ostrzezeniem, ale nadal odrzuca znane bariery. Nie znosi wymagan wobec samego miejsca. Ta opcja jest swiadomym poluzowaniem zasad, nie gwarancja bezpiecznej trasy dla wozka.

Samochod nie teleportuje sie: stan wyszukiwania pamieta wspolrzedne zaparkowanego pojazdu. Po spacerze albo tramwaju z dala od auta nie mozna kontynuowac samochodem. Odbior auta wymaga powrotu do tych samych wspolrzednych. Nie sa modelowane parkingi, poszukiwanie miejsca, powrot do domu ani osobny spacer po pozostawione auto.

## 8. Algorytm i ograniczenia

Najpierw filtrujemy rzeczywiste wydarzenia wedlug dnia, godzin, kategorii/tagow, budzetu, wymagan miejsca i `indoor_only`. Dopasowanie tagow jest znormalizowane tekstowo, nie semantyczne. Nastepnie beam search porownuje harmonogramy, koszty i alternatywne dojazdy. Jest to heurystyka, nie gwarancja globalnego optimum.

Zapytanie o trase otrzymuje koniec poprzedniego wydarzenia jako najwczesniejsze wyjscie i poczatek nastepnego minus bufor jako deadline. Domyslny bufor: 3 minuty, bez sztucznego bufora dla identycznych wspolrzednych. Sam brak przemieszczenia nie potwierdza dostepnosci przejscia wewnatrz budynku.

Adapter odpytuje tryby rownolegle. Przegladanie krawedzi grafu planera jest sekwencyjne; zapytania nie sa wykonywane osobno dla kazdego stanu beam search. Domyslnie co najwyzej 24 rozkladanych rownomiernie po godzinach kandydatow oraz 2 najblizszych czasowo poprzednikow na aktywnosc, tj. do 72 zapytan o polaczenie (twardy limit: 1000), do 5 propozycji na tryb, okno wyszukiwania OTP do 90 minut, cache 30 sekund/500 kluczy. Wynik to HEURYSTYKA, nie matematyczne optimum ani komplet wszystkich kursow. Wewnetrzny wynik `routing.warnings` informuje o skroceniu listy kandydatow; /api/plan pozostaje scisle zgodne z oryginalnym kontraktem i nie ma pola warnings. W razie potrzeby programista moze ustawic `maxCandidateEvents`/`maxPreviousConnections`, pamietajac o limicie zapytan.

Po awarii dostawcy `buildPlanAsync` domyslnie przerywa z `RoutingUnavailableError`. Opcja biblioteki `failOnRoutingError: false` pozwala kontynuowac dostepnymi wariantami, zachowujac ostrzezenia. Bledy dostawcy nie trafiaja do cache.

Daty wydarzen i timeline zachowuja `DD.MM.YYYY HH:mm`. Wszystkie wejscia sa interpretowane w Europe/Warsaw, niezaleznie od strefy serwera. Szczegoly tras maja ISO 8601 z jawnym offsetem (normalizowane do UTC). Sekundy zaokraglamy na zewnatrz: wyjscie w dol, dotarcie w gore. Nie przycinamy requesta do biezacego czasu. Okna przecinajace zmiane czasu oraz niejednoznaczne godziny DST sa jawnie odrzucane przez minutowy kontrakt.

Konfiguracja obejmuje **rozkladowe GTFS**, bez domyslnych updaterow GTFS-RT. Dlatego nie obiecuje opoznien na zywo. Pola real-time w adapterze sa przygotowane do odczytu, gdy OTP zostanie dodatkowo skonfigurowane z updaterem. Samochod: estymacja po sieci drog, bez aktualnych korkow i dostepnosci parkingow. Pieszo: czas szacunkowy po sieci przejsc, nie pomiar rzeczywistego tempa uzytkownika.

Dolaczony zestaw danych to ZTM Gdansk. Nie jest to gwarancja wszystkich polaczen calego Trojmiasta, SKM i PKM. Inne feedy wymagaja dodania ich do `transitFeeds`, aktualizacji atrybucji i przebudowy grafu. Braki danych i brak kursow nie sa uzupelniane fikcyjnymi wynikami.

Serwer HTTP jest demonstracyjny, domyslnie dostepny tylko lokalnie. Brak logowania i limitowania ruchu; przed wystawieniem publicznie dodaj uwierzytelnianie, rate limiting, reverse proxy, TLS oraz monitoring. CORS nie jest uwierzytelnianiem. Nie wystawiaj bezposrednio OTP w internecie. Aktualizacje OTP wymagaja sprawdzenia schematu GraphQL; wersja jest przypieta, nie ogloszona jako najnowsza.

## 9. Aktualizacja danych

Skrypt zapisuje `otp/data/sources.json` z URL, czasem pobrania, naglowkiem Last-Modified, przyblizonym zakresem dat GTFS i operatorami. Weryfikuje strukture ZIP, wymagane pliki, kalendarz i naglowek OSM; nie jest pelnym walidatorem semantycznym GTFS. Zakres min/max kalendarza nie oznacza kursowania kazdej linii kazdego dnia.

```bash
npm run data:refresh
docker compose stop otp
docker compose run --rm otp-build
docker compose up -d --force-recreate otp
npm run routing:check
```

Samo podmienienie ZIP-a nie aktualizuje dzialajacego grafu. `data:refresh` pobiera tylko GTFS, zachowujac OSM i wlasne konfiguracje. `data:download` ponownie pobiera oba zrodla i kopiuje wzorcowe konfiguracje z `otp/config`. Zrob kopie wlasnych zmian przed pelnym pobraniem. Swiezosc danych trzeba utrzymywac na swoim serwerze; nie ma w tle automatycznego harmonogramu aktualizacji.

## 10. Testy i komendy

```bash
npm test
npm run demo
npm run plan:api -- examples/events.json examples/request.transport.json
npm run plan:api -- examples/events.json examples/request.transport.json --allow-unknown-transport-prices
```

`npm test` nie wymaga internetu ani OTP po zainstalowaniu TypeScript. `npm run demo` to dotychczasowy tryb offline, nie rzeczywiste dane transportowe. `examples/response.json` jest aktualnym wynikiem tego trybu, przepuszczonym przez ten sam publiczny mapper co HTTP. To estymacja offline, nie rzeczywisty kurs OTP. `plan:api` i `serve` wymagaja dzialajacego OTP.

Wykonano kompilacje i **97 testow**, w tym 15 pierwotnych testow regresji. Testy kontraktu porownuja klucze z przykladem zrodlowego README, zagniezdzenia, null, brak mutacji, trasy wieloodcinkowe, minuty bez nakladania i odpowiedz HTTP. Testy transportowe korzystaja z jawnie syntetycznych odpowiedzi (nazwy TEST i domena example.invalid). Testy HTTP rzeczywiscie uruchamiaja lokalny serwer Node, lecz jego provider transportowy jest kontrolowanym mockiem. Fixture ZIP w `tests/fixtures` sluzy tylko do odczytu metadanych i nie jest kompletnym rozkladem.

**W wersji 1.2.1 uruchomiono kompilacje i 106 syntetycznych testow (w tym regresja dla 46 i 200 eventow), ale nie wykonano end-to-end Docker + rzeczywisty graf OTP + rozklad ZTM.** Srodowisko wykonawcze nie udostepnialo Dockera ani pobierania tych danych. Schemat zapytania sprawdzono w oficjalnym kodzie OTP 2.8.1. Do weryfikacji uruchomienia sluzy `npm run routing:check` / `npm run test:live`. Szczegoly: `VALIDATION.md`.

## Pliki

```text
src/
  planner.ts             wspolny silnik sync/async i wybor tras
  otp.ts                 adapter GraphQL, cache, timeout, normalizacja
  transport-types.ts     typy tras, krokow i preferencji
  transport-service.ts   porownywanie polaczen
  transport-policy.ts    budzet, bariery, przesiadki i pozycja auta
  zone.ts                Europe/Warsaw, offsety i DST
  types.ts               publiczny PlanResponse i wewnetrzny PlannerResult
  response.ts            jawne mapowanie na oryginalny zestaw pol
scripts/
  server.mjs             endpointy HTTP + serwowanie demo
  plan-async.mjs          CLI planu z API
  check-routing.mjs      test prawdziwego OTP
  download-data.mjs      pobieranie GTFS/OSM
  gtfs-info.mjs           walidacja metadanych ZIP/CSV
public/                  lokalny ekran porownania wariantow
otp/                     Dockerfile, konfiguracja i katalog danych
schemas/                 scisly schemat publicznego response
examples/                dane uzytkownika, requesty i odpowiedz offline
tests/                  testy; ich dane nie trafiaja do aplikacji
```

Opis poprzedniego algorytmu offline: `docs/legacy-planner.md`. Aktualne zasady wersji z API sa opisane w tym pliku i maja pierwszenstwo.

## Zrodla i licencje danych

- Oficjalny kod i schemat OTP 2.8.1: https://github.com/opentripplanner/OpenTripPlanner/tree/v2.8.1
- Schemat GTFS GraphQL: https://raw.githubusercontent.com/opentripplanner/OpenTripPlanner/v2.8.1/application/src/main/resources/org/opentripplanner/apis/gtfs/schema.graphqls
- Instrukcja OTP 2.8: https://docs.opentripplanner.org/en/v2.8.0/Basic-Tutorial/
- Konfiguracja grafu: https://docs.opentripplanner.org/en/v2.8.0/BuildConfiguration/
- API GraphQL: https://docs.opentripplanner.org/en/v2.8.0/apis/GTFS-GraphQL-API/
- GTFS ZTM Gdansk, oficjalny zasob, licencja oznaczona jako CC BY: https://ckan.multimediagdansk.pl/pl/dataset/tristar/resource/30e783e4-2bec-4a7d-bb22-ee3e3b26ca96
- OSM Pomorskie przez Geofabrik, ODbL 1.0: https://download.geofabrik.de/europe/poland/pomorskie/index.html
- Atrybucja OSM: https://www.openstreetmap.org/copyright

Zachowaj informacje o zrodlach i wymagane oznaczenia licencji przy publikacji. Nie dolaczono ani nie zmodyfikowano binariow OTP i zrodlowych baz GTFS/OSM. Nie zmieniono warunkow licencyjnych tych projektow i danych.

## Audyt 1.2.1

Szczegolowy raport napraw, obszarow przejrzanych i wciaz nieweryfikowalnych bez rzeczywistego OTP jest w [AUDIT.md](AUDIT.md).
