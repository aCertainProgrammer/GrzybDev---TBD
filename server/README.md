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

Domyślnie trasowanie uwzględnia przejścia i komunikację miejską; backend nie wymaga `car_available` od frontendu. Nieznanych cen biletów nie podstawia jako 0 zł. Bez podanych taryf takie przejazdy mogą być odrzucane na rzecz spacerów. Dla świadomego dopuszczenia nieznanych cen nadal działa opcjonalna flaga kompatybilności:

```json
"planner_options": { "allow_unknown_transport_prices": true }
```

Dodaje się ją na poziomie głównym requestu, **obok** `user_context`; nie zmienia publicznego formatu response. Zwrócony koszt jest wówczas niepełny, a `summary.has_unknown_prices` jest ustawiony na `true`. Użytkownik nadal nie ma gwarancji zmieszczenia się w budżecie. Dla budżetu `0 zł` nieznane ceny nie są dopuszczane.

Dostępność lokalu i całej trasy są odrębne; nieznane udogodnienia nie są automatycznie uznawane za dostępne. OTP bazuje na rozkładach GTFS i mapie OSM, więc nie dowodzi rzeczywistych opóźnień ani dostępności miejsc w pojeździe. Rzeczywiste daty muszą mieścić się w zakresie pobranego GTFS. Backend nie pobiera pogody i nie generuje planu B.

## Testy

```cmd
npm install
npm test
```

Testy sprawdzają m.in. **jedyny endpoint JSON**, CORS, pusty plik źródłowy, daty GTFS, ścisły kontrakt odpowiedzi, dane DEMO oraz rozwinięcie przesiadek na wpisy `transit`. Testy OTP używają kontrolowanych danych, nie potwierdzają rzeczywistych kursów w Gdańsku.

Dokładny zakres napraw: `AUDIT.md`. Krótka instrukcja aktualizacji: `UPGRADE.md`. Instrukcja Windows: `WINDOWS.md`.
