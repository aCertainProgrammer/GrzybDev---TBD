# Gdańsk na dziś — backend JSON (v1.3.0)

Backend TypeScript zwracający **wyłącznie JSON** zgodny z kontraktem `docs/source-README.md`. Do obliczania tras wykorzystuje prywatną instancję OpenTripPlanner (OTP), uruchamianą lokalnie przez Docker. Nie ma strony głównej, formularza, `car_available` w interfejsie, panelu demo ani dodatkowego endpointu HTTP.

## Jedyny endpoint backendu

`POST http://localhost:3000/api/plan`, `Content-Type: application/json`.

W katalogu projektu, w drugim terminalu VS Code:

```cmd
curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"
```

Request jest zgodny z oryginalnym README:

```json
{
  "user_context": {
    "language": "pl",
    "start_location": { "query": "Zaspa", "lat": 54.3912, "lng": 18.6041 },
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
    "indoor_only": false
  }
}
```

HTTP 200 zawiera **wyłącznie** `hash`, `weather`, `summary` i `timeline` (aktywności, trasy i przerwy). Pola wewnętrzne, opcje tras, `car_available` i dodatkowe metadane nigdy nie są serializowane w odpowiedzi. Konkretne kroki dojazdu są odwzorowane na wpisy `transit` i `break`, z numerami linii, jeśli są w danych OTP. `weather` to `null`/`brak danych`, bo nie podłączono pogody. Pełny opis pól: `docs/response-contract.md` i `schemas/plan-response.schema.json`.

Przeglądanie `GET /`, `GET /health`, `GET /demo.js`, `POST /api/transport/options` itp. zwraca **404 JSON**. `GET /api/plan` zwraca **405 JSON**. Preflight przeglądarkowy `OPTIONS /api/plan` zwraca 204. Żadna ścieżka nie zwraca HTML.

### Dlaczego wcześniej plan był pusty?

W przesłanym `server.zip` **`.env` zawierał `EVENTS_FILE=data/events.json`, a `data/events.json` składał się z `[]`**. Jednocześnie `examples/events.json` miał 85 rekordów DEMO — inny plik. Stary serwer zwracał wtedy HTTP 200 z pustym planem, co maskowało problem konfiguracji.

W tej wersji, gdy wczytany zbiór nie zawiera żadnego poprawnego wydarzenia, `POST /api/plan` zwraca:

```json
{
  "error": "NO_EVENTS_LOADED",
  "message": "Brak wydarzeń w EVENTS_FILE. Wskaż plik JSON ze scrapera albo uruchom .\\start.cmd demo do testów."
}
```

HTTP **503** sygnalizuje brak danych, a nie prawidłowy plan. Jeśli zbiór zawiera wydarzenia, lecz żadne nie spełnia daty, godzin, zainteresowań lub budżetu, możliwy jest poprawny pusty plan HTTP 200. Powód niedopasowania jest logowany przez serwer, bez zmieniania kontraktu odpowiedzi.

## Uruchomienie na Windows (VS Code)

Wymagane: Node.js 20+, npm oraz działający Docker Desktop z kontenerami Linux. OTP musi mieć już zbudowany graf w `otp/data/graph.obj`.

- Pierwsze uruchomienie na nowym komputerze: `start.cmd setup` (pobiera GTFS/OSM i buduje graf).
- Kolejny start z **prawdziwymi** wydarzeniami: `start.cmd` (wczyta `EVENTS_FILE` z `.env`).
- Test z **85 fikcyjnymi rekordami DEMO**: `start.cmd demo` (nadpisuje `EVENTS_FILE` tylko dla uruchamianego procesu, nie zmienia `.env`).
- Jeśli OTP już pracuje: `npm run serve` albo `npm start` (tylko backend HTTP).
- Sprawdzenie prawdziwego trasowania: `start.cmd check` (nie jest endpointem HTTP).

**Przed zmianą trybu zatrzymaj poprzedni backend przez Ctrl+C.** Nie uruchamiaj `setup`, jeśli graf istnieje i nie wymaga przebudowy.

`examples/events.json` zawiera 85 **fikcyjnych** wydarzeń (oznaczenie `DEMO`, adresy `example.org`). Nie wolno ich pokazywać jako rzeczywistych ofert Gdańska. W produkcji zapisz rzeczywiste dane scrapera do `data/events.json` lub zmień w `.env` wartość:

```dotenv
EVENTS_FILE=../scraper/data/events.json
```

W zintegrowanym repozytorium tak ustawiony jest też `server/.env.example`.
Istniejący `server/.env` nie jest automatycznie nadpisywany; sprawdź jego wartość osobno.

Plik jest wczytywany **przy starcie backendu** — po zmianie `EVENTS_FILE` albo zawartości wydarzeń uruchom ponownie proces Node. Nie zmieniaj `.env` przy użyciu `start.cmd demo`, bo przełącza on ścieżkę tylko tymczasowo.

W czasie startu backend loguje liczbę wczytanych rekordów. Zwróć uwagę, czy widzisz `Loaded 0 event records` lub `Loaded 85 event records`.

**Nie dołączam do ZIP-a `.env`, `node_modules`, dużego grafu OTP ani surowych map.** Dla nowej instalacji jest `.env.example` i `data/events.json` jako pusta tablica. Archiwum z poprawką nie nadpisuje istniejących danych użytkownika.

## Proxy Angulara i CORS

W `.env.example` domyślnie:

```dotenv
API_HOST=127.0.0.1
API_PORT=3000
ALLOWED_ORIGIN=http://localhost:4200
OTP_URL=http://localhost:8080/otp/gtfs/v1
```

Frontend wywołuje względny adres `POST /api/plan`. Proxy Angulara w
`frontend/src/proxy.conf.json` przekazuje żądanie z portu 4200 do
`http://127.0.0.1:3000/api/plan`, bez usuwania prefiksu `/api`.
Backend pozostaje wyłącznie JSON-owym API; nie dodajemy do niego strony ani endpointu health.
Dotychczasowy CORS pozostaje dla klientów łączących się bezpośrednio.
Żądania frontendowe nie powinny trafiać do OTP na porcie 8080. Nie musisz wystawiać OTP na zewnątrz.
Po zmianie konfiguracji proxy uruchom frontend ponownie.

## Budżet, dostępność, ograniczenia

Planer dobiera wydarzenia po co najmniej jednym wybranym tagu lub kategorii. Gdy brakuje obu pól, szuka pełnej nazwy zainteresowania w tytule. Przy braku dopasowań zwraca pusty plan. Pusta lista zainteresowań dopuszcza wszystkie kategorie.

Przy porównywalnych wydarzeniach planer preferuje znaną cenę i współrzędne. Wydarzenie bez ceny może trafić do planu także przy budżecie 0 zł. Wtedy `cost.amount_pln` ma wartość `null`, a `cost.display` zawiera „Cena nieznana”. Suma znanych kosztów musi mieścić się w budżecie. Pole `summary.has_unknown_prices` sygnalizuje, że rzeczywisty koszt może być wyższy.

Gdy brakuje współrzędnych początku lub końca przejazdu, planer może zostawić czas przed wydarzeniem z adnotacją „Dojazd do sprawdzenia”. Czas, koszt i wykonalność takiego dojazdu wymagają potwierdzenia. Jeśli rozpoznana trasa nie mieści się w oknie czasowym albo narusza wymagania, planer ją odrzuca.

Przy dodatnim budżecie planer dopuszcza także trasy z nieznaną taryfą. Aby wymagać wycenionego dojazdu, dodaj obok `user_context` pole `"planner_options": { "allow_unknown_transport_prices": false }`. Przy budżecie 0 zł połączenie z podaną trasą i nieznaną taryfą jest odrzucane.

Dostępność lokalu i całej trasy są odrębne; nieznane udogodnienia nie są automatycznie uznawane za dostępne. OTP bazuje na rozkładach GTFS i mapie OSM, więc nie dowodzi rzeczywistych opóźnień ani dostępności miejsc w pojeździe. Rozkładowe przejazdy wymagają pokrycia daty przez GTFS. Poza zakresem rozkładu planer sprawdza pozostałe dozwolone środki transportu. Backend nie pobiera pogody i nie generuje planu B.

## Powtórki, adresy i wybór transportu

Plan dzienny zawiera maksymalnie jedno kino i jeden escape room. Kolejne terminy konkretnej oferty są alternatywami. Pole `activity_id` oznacza wspólny identyfikator oferty, a `id` lub `event_id` identyfikuje rekord w obrębie domeny wydawcy. Serwer łączy także warianty na podstawie znormalizowanej nazwy, rodzaju i miejsca. Przy wyborze spośród wielu ofert uwzględnia różne rodzaje, godziny, pokrycie zainteresowań, dojazdy i przerwy.

Przy brakującym GPS serwer sprawdza pełny adres w lokalnie wczytanych wydarzeniach, również z innych dni. Następnie dla adresów bez rozstrzygnięcia korzysta domyślnie z usługi GUGiK. Dotyczy to adresu wydarzenia oraz adresu startowego. Na zewnątrz przekazywane są miasto, ulica i numer budynku. Sam adres uliczny bez miasta jest interpretowany w kontekście Gdańska. Można jawnie przekazać miasto w tekście adresu lub w opcjonalnym polu `city`. Niezgodny numer, sprzeczne punkty lokalne lub kilka różnych trafień pozostawiają pozycję nieustaloną. Wyniki są buforowane w pamięci, a równoległe wyszukania tego samego adresu współdzielą zapytanie. Synchroniczny planer offline korzysta z lokalnych dopasowań. [Dokumentacja GUGiK](https://services.gugik.gov.pl/uug/opis.html)

Opcjonalne ustawienia serwera w `.env`:

- `GEOCODER_URL` — pełny adres własnego endpointu wyszukiwania zgodnego z Nominatim, np. `http://localhost:8081/search`, jeżeli taka usługa działa lokalnie. Pomiń zmienną dla GUGiK. Wartość `off` włącza wyłącznie dopasowania lokalne. [Format Search API](https://nominatim.org/release-docs/latest/api/Search/)
- `LOCAL_TRANSIT_AGENCY_IDS` — identyfikatory operatorów objętych domyślnym biletem miejskim, oddzielone przecinkami. Domyślna konfiguracja aplikacji używa `ZTM:0` dla autobusów i tramwajów. Dopasuj listę do identyfikatorów w swoim grafie OTP.

**Frontend.** Gotowy request do `POST /api/plan` jest w `examples/request.mobility.json`. To dokładny JSON używany w teście HTTP. Gdy użytkownik zostawia wybór automatyczny, pomiń `transport_preferences.modes`. Wyślij flagi `has_transit_pass`, `has_bike_or_scooter` i `car_available` w `user_context`. Planer rozważa spacer i komunikację oraz zadeklarowane pojazdy. Gdy użytkownik wybierze tryby ręcznie, wyślij ich dokładną listę, np. `"transport_preferences":{"modes":["walk"]}` dla „tylko pieszo”. Lista `["walk","transit"]` oznacza jawny wybór tych dwóch trybów. Widok powinien pokazywać `timeline[].mode` w wierszach transportowych. Własny rower i hulajnoga mają wspólny profil `bicycle`.

Własny samochód, rower i hulajnoga kosztują 0 zł w budżecie planu. Użycie pojazdu na następnym odcinku wymaga jego obecności w punkcie wyjazdu. Dla biletu obejmującego wskazanych operatorów prześlij `transport_preferences.transit_pass_agency_ids`; jawna lista zastępuje domyślne pokrycie. Flaga `has_transit_pass: false` wyłącza bilet. Dla przejazdu mieszanego planer uwzględnia cenę nieobjętych odcinków lub oznacza koszt jako nieznany. Przy awarii jednego trybu zwraca wykonalny plan innym dozwolonym środkiem.

## Cenniki miejsc w Gdańsku

Serwer ma lokalną kopię stawek z 2 grudnia 2026 r. dla [Heliosa Metropolia](https://helios.pl/gdansk/kino-helios-metropolia/cennik) i [Escape Time](https://escapetime.pl/cennik). Stosuje je do wydarzeń ze źródła, którym brakuje kwoty. Cena podana przy wydarzeniu ma pierwszeństwo, również gdy wynosi 0 zł. Cenniki nie tworzą terminów seansów ani rezerwacji.

- **Helios Metropolia.** Domyślna wycena zakłada jeden bilet kupowany w kasie w dniu seansu. Dla seansów repertuarowych obowiązują progi zakupu z wyprzedzeniem i SuperWtorek. Rozpoznane cykle specjalne mają własne stawki. Przy seansie 3D planer dolicza okulary, jeśli użytkownik nie zadeklarował własnych.
- **Escape Time.** Kwota obejmuje całą grę. Serwer rozpoznaje dziesięć pokoi i uwzględnia dzień tygodnia. Domyślna cena w pokojach ze stałą stawką dotyczy grupy 2–5 osób. Szósta osoba kosztuje dodatkowo 40 zł. W pokojach „Ale Cyrk” i „Sala Przesłuchań” bez liczby graczy odpowiedź zawiera warianty w `cost.display`, a `cost.amount_pln` pozostaje puste. Przy ocenie budżetu planer uwzględnia najniższą możliwą cenę tej gry.

Opcjonalne pola w `user_context` pozwalają doprecyzować wycenę. `group_size` oznacza liczbę osób, `booking_date` datę zakupu biletu do kina w formacie YYYY-MM-DD, a `booking_online: true` dolicza 1,50 zł za bilet. `own_3d_glasses: true` oznacza własne okulary dla uczestników. `salon_kultury_card: true` stosuje stawkę z kartą dla uczestników Salonu Kultury. Kwotę oraz warunki wyceny klient odczytuje z dotychczasowych pól `cost.amount_pln` i `cost.display`.

## Testy

```cmd
npm install
npm test
```

Testy sprawdzają m.in. **jedyny endpoint JSON**, CORS, pusty plik źródłowy, daty GTFS, ścisły kontrakt odpowiedzi, dane DEMO oraz rozwinięcie przesiadek na wpisy `transit`. Testy OTP używają kontrolowanych danych, nie potwierdzają rzeczywistych kursów w Gdańsku.

Dokładny zakres napraw: `AUDIT.md`. Krótka instrukcja aktualizacji: `UPGRADE.md`. Instrukcja Windows: `WINDOWS.md`.
