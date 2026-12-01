# AUDYT ZIP: planer-dnia-response-exact.zip (kod bazowy 1.2.0) -> poprawki 1.2.1

Data przegladu: 2026-12-01. Podstawa: **rzeczywisty plik** `planer-dnia-response-exact.zip` z ostatniej pelnej paczki, nie sama wczesniejsza deklaracja na czacie. Archiwum zawieralo 64 pliki (258 990 B po dekompresji). Sprawdzono centralna strukture ZIP (CRC, brak duplikatow i niebezpiecznych sciezek), kod TypeScript, skrypty JavaScript i Windows CMD, Docker/OTP/GTFS, HTTP/DTO, frontend demo, fixture, testy, dokumentacje i konfiguracje. Szczegolowy SHA256 kazdego pliku oryginalnego archiwum: `AUDYT-ORIGINAL-MANIFEST.txt`.

## Odpowiedz na pytanie o log OTP

`OTP not ready yet: fetch failed` po starcie, a nastepnie `OTP GraphQL ready. Imported agencies: 1.`: **to poprawna sekwencja rozruchu, nie dowod awarii.** Pierwsza proba mogla trafic na jeszcze niedostepny serwer; druga uzyskala odpowiedz GraphQL i liste operatorow. Nie ma w tych dwoch liniach potwierdzenia, ze dostepne sa trasy piesze/tramwajowe, daty kursow i poprawne bilety. W starszej wersji kontrola sprawdzala tylko `agencies`.

## Potwierdzone problemy i naprawy

| Waga | Lokalizacja | Dowod / wplyw | Naprawa |
|---|---|---|---|
| Wysoka | `scripts/check-routing.mjs` | Stara kontrola konczyla sie kodem 0 nawet przy **braku wszystkich tras** (`no_route` byl tylko ostrzezeniem). Mozna bylo uznac usluge za sprawna, gdy nie planowala podrozy. | `check` musi otrzymac faktyczny wariant **WALK i TRANSIT z odcinkiem TRAM**, a bledy HTTP/GraphQL i brak tras koncza skrypt statusem niezerowym; opcjonalne `--date`. |
| Wysoka | `scripts/wait-for-otp.mjs` | Stary warunek gotowosci sprawdzal tylko `agencies.length > 0`. Import jednego operatora nie gwarantuje obecnosci ani jednej linii. | Warunek wymaga co najmniej jednej zaimportowanej `route`; komunikat podaje teraz liczbe operatorow, linii i linii tramwajowych. Nadal uczciwie odroznia gotowosc API od dzialania rozkladow. |
| Wysoka | `src/planner.ts` | Odtworzono `RangeError: Too many routing queries` dla 46 poprawnych wydarzen; algorytm probowal porownywac zbyt wiele par (przed naprawa >1000 zapytan). | Zastosowano jawne ograniczenie kandydatow **24** (rozdzielanych po godzinach) i poprzednikow **2** na wydarzenie: domyslnie do **72** zapytan o polaczenie. To nadal heurystyka; wynik moze pominac mniej wysoko ocenione wydarzenie. Zglasza ostrzezenie w wyniku wewnetrznym i logu serwera. |
| Wysoka | `scripts/server.mjs`, `.env.example` | Domyslny `examples/events.json` byl **niezweryfikowanym przykladem** ze zrodla z adresem `/przyklad-1`. Backend mogl zwracac go tak, jakby byl prawdziwym aktualnym eventem. | Nowe instalacje startuja z `data/events.json` zawierajacym `[]`, nie z przykladem. Serwer zglasza pusty zbior, a przy wskazaniu `examples/events.json` wypisuje ostrzezenie. Istniejace `.env` nie jest nadpisywane. |
| Srednia | `scripts/server.mjs` | Request wymagajacy komunikacji miedzy terminami **poza znanym zakresem GTFS** mogl skonczyc sie pustym planem 200 zamiast jasnego bledu danych. | Jezeli dostepny jest `otp/data/sources.json` z granicami kalendarza, endpoint zwraca `503 GTFS_DATE_UNAVAILABLE` dla trybu TRANSIT poza zakresem. Zapytania tylko piesze/samochodowe moga dzialac. Nie przyjmuje tego zakresu za dowod istnienia kursow *wewnatrz* zakresu. |
| Srednia | `start.cmd` | Przy ponownym `setup` nie nadpisywano istniejacych plikow konfiguracji w `otp/data`, nawet jesli kod w `otp/config` zostal zmieniony. Stary graf mogl byc budowany na starych ustawieniach. | `setup` kopiuje trzy pliki konfiguracyjne z `otp/config` przy kazdym rebuildzie. UWAGA: jesli recznie zmieniales `otp/data/*config.json`, przed `setup` przenies zmiany do `otp/config`. |
| Niska | `scripts/server.mjs` | Przy HTTP 500/503 klient dostawal generyczny blad, a serwer nie logowal diagnostyki przyczyn. | Dodano zapis diagnostyki 500/503 na stderr z pozostawieniem nieujawniajacej szczegolow odpowiedzi klienta 500. |

## Zakres przegladu plikow

- **Kontrakt:** `docs/source-README.md`, `README.md`, `src/types.ts`, `src/response.ts`, `schemas/plan-response.schema.json`, `tests/contract-helpers.mjs`, `tests/response.test.mjs`, `tests/fixtures/source-response.json`: podstawowa struktura 4 pol `hash/weather/summary/timeline` i wszystkie pola `activity/transit/break` pozostaly zgodne z przykladowym README. Jest to **zgodnosc pol**, nie skopiowanie z przykladu zmyslonej prognozy i cen.
- **Planowanie:** `src/planner.ts`, `src/events.ts`, `src/travel.ts`, `src/time.ts`, `src/zone.ts`, `src/geo.ts`, `src/transport-policy.ts`, `src/transport-service.ts`: sprawdzono filtrowanie dat, dopasowanie tagow, koszt w groszach, rygor dostepnosci, brak nakladania sie czasu, pozycje auta, przejscia DST, limity wyszukiwania. Dodano dwie regresje wydajnosci (46 i 200 eventow).
- **OTP:** `src/otp.ts`, `src/transport-types.ts`, `otp/Dockerfile`, `otp/config/{build-config,otp-config,router-config}.json`, `docker-compose.yml`: przeanalizowano zapytanie `planConnection`, obsluge danych transportu i brakow, cache, uslugi Compose i konfiguracje grafu. Zapytania w testach sa symulowane — nie jest to potwierdzenie prawdziwego GTFS.
- **Pobieranie i rozruch:** `scripts/{download-data,gtfs-info,wait-for-otp,check-routing,env}.mjs`, `start.cmd`, `Makefile`, `.env.example`, `.gitignore`, `otp/data/.gitkeep`: sprawdzono obsluge Windows, priorytet systemowego curl, czas oczekiwania, import agencji, date rozkladow, nieprzechowywanie kluczy w repozytorium i aktualizacje grafu. Kod pobierania nie wymaga zmiany przy obecnym logu.
- **HTTP i demo:** `scripts/server.mjs`, `scripts/{plan,plan-async}.mjs`, `src/index.ts`, `public/{index.html,demo.js,demo.css}`, `examples/*.json`: trasy HTTP, walidacja body, CORS, jawne mapowanie odpowiedzi, bezpieczne `textContent` do danych z API, brak samodzielnego wymyslania linii lub wydarzen. `examples` pozostaja tylko przykładem, nie danymi produkcyjnymi.
- **Testy i dokumentacja:** `tests/*.test.mjs`, `tests/fixtures/*`, `README.md`, `WINDOWS.md`, `DOWNLOAD-FIX.md`, `UPGRADE.md`, `VALIDATION.md`, `docs/legacy-planner.md`, `docs/response-contract.md`, `docs/source-Wymagania.md`: sprawdzenie zgodnosci opisu ze stanem kodu. Dane TEST/TEST-8 w testach to fikcyjne fixture, nie rozklad Gdanska.

## Jakie testy rzeczywiscie wykonano

1. Oryginalny ZIP: kompilacja `tsc -p tsconfig.json`, **97/97** testow jednostkowych/integracyjnych z mockowanym transportem.
2. Po naprawach: kompilacja `tsc -p tsconfig.json`, **106/106** testow. Nowe przypadki obejmuja pusty zbior tras, gotowosc mimo braku linii, daty poza GTFS, 46 i 200 eventow i wymog odcinka tramwajowego.
3. Dodatkowe **240** deterministycznych wariantow syntetycznych planow (sync/async): bez nachodzenia aktywnosci, bez przekroczenia budzetu i z poprawnymi licznikami. Skrypt fuzz byl narzedziem audytu, nie elementem produkcji.
4. Zewnetrzny parser JSON Schema (`jsonschema` 4.26.0): `examples/response.json` zgodny ze `schemas/plan-response.schema.json`. Parsowanie wszystkich dołączonych JSON: bez bledow. `docker-compose.yml` parsuje sie jako YAML.
5. Oryginalny ZIP: **64 pliki**, wszystkie poprawne CRC, bez duplikatow i niebezpiecznych sciezek w archiwum.

## Czego NIE zweryfikowano i nie nalezy zgadywac

- **Nie uruchomiono prawdziwego Docker Desktop/OTP z aktualnym GTFS ZTM i grafem OSM na Twoim Windowsie.** Brak tu dostepu do Twojego komputera/portu 8080 i dzialajacego Docker Engine. 106 testow nie dowodzi, ze tramwaj 8 kursuje o konkretnej godzinie. Jedyna uczciwa weryfikacja z Twoja instancja to `start.cmd check` i zapytania do niej.
- **Nie weryfikowano linku `/wydarzenia/przyklad-1`.** Pierwotne wydarzenie jest przykładem danych, nie potwierdzonym realnym terminem. Przy rzeczywistym scrapperze konieczne sa aktualne URL i dane wydarzen.
- **Nie ma pobierania pogody ani planu B.** Pola pogodowe pozostaja `null` / `brak danych`.
- **Nieznane ceny tramwaju/samochodu nie sa zgadywane.** Bez fareResolver lub zadeklarowanego poprawnego biletu wariant zostaje widoczny w `/api/transport/options`, ale jest domyslnie wykluczony z planu o rygorystycznym budzecie. `allow_unknown_transport_prices` swiadomie dopuszcza niepewnosc.
- **Dostepnosc pelnej trasy nie jest automatycznie potwierdzana.** Dla `avoid_stairs`/wozka domyslnie rygorystyczny plan moze byc pusty, poniewaz OTP nie daje gwarancji przejazdu door-to-door.
- **Ograniczony zasieg:** importowane sa GTFS ZTM i OSM Pomorskie, nie wszystkie feedy przewoznikow Trojmiasta; bez GTFS-RT plan bazuje na rozkladzie i nie potwierdza opoznien.
- **Heurystyka i limit:** wyszukiwanie 24 kandydatow / 2 poprzednikow moze przeoczyc lepsza kombinacje. Dla duzych baz to kompromis wydajnosci; pelny solver wymagalby szerszych zmian i walidacji wydajnosci live.
- **Windows CMD/Docker:** plik `start.cmd` analizowano statycznie; nie uruchomiono go w rzeczywistym `cmd.exe` z Docker Desktop. Weryfikacja CRLF i ASCII nie zastepuje testu systemowego.

## Instrukcja po aktualizacji

1. Zachowaj `.env`, `data/events.json`, `otp/data` (mapy, GTFS, graf) i wlasne zmiany w katalogu zdarzen.
2. Nadpisz kod z `planer-audit-patch.zip`, zatrzymaj poprzedni backend przez Ctrl+C.
3. Kiedy OTP juz dziala: `npm run serve` albo `start.cmd server`. Jesli OTP zatrzymany: `start.cmd` (bez `setup`). Zmiana TypeScript i skryptow nie wymaga ponownego zbudowania grafu.
4. W drugim terminalu uruchom `start.cmd check` — test powinien potwierdzic **WALK i tramwaj**. Jezeli wygasa kalendarz GTFS: `npm run data:refresh`, a nastepnie `start.cmd setup`, aby przebudowac graf.
5. Sprawdz prawdziwy plan przez `curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"`. Ta data i przykladowe wydarzenie sluza tylko do testowania kontraktu; przy produkcji zastap dane aktualnymi.

**Status końcowy:** kod i testy lokalne sprawdzone; poprawki wprowadzone. Stan rzeczywistej instancji OTP/GTFS na Twoim Windowsie pozostaje **niepotwierdzony** do wykonania `start.cmd check`.
