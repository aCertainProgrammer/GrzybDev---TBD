# [NAZWA PROJEKTU] – Gdańsk na dziś

> Projekt realizowany w ramach **V Edycji Best Coding Marathon – SmartApp: Gdańsk na dziś**.

## 1. Opis rozwiązania i dla kogo jest
**[NAZWA PROJEKTU]** to codzienny cyfrowy pomocnik mieszkańca Gdańska, który odpowiada na pytanie: *„Mam trochę wolnego czasu. Co ciekawego mogę dziś zrobić w Gdańsku?”*. 

Aplikacja zamiast zwykłej listy wydarzeń układa spersonalizowany plan dnia dopasowany do lokalizacji startowej, dostępnego czasu, budżetu, zainteresowań oraz potrzeb dostępnościowych.

**Dla kogo:**
* **Mieszkańcy Gdańska** szukający szybkiego pomysłu na wolny dzień lub popołudnie.
* **Seniorzy (60+) i osoby ze szczególnymi potrzebami** – dzięki uwzględnieniu barier architektonicznych, unikaniu przesiadek i czytelnemu interfejsowi.
* **Rodziny z dziećmi oraz studenci** – filtrowanie po budżecie (w tym 0 zł), udogodnieniach dla wózków i planie B na deszcz.
* **Osoby anglo- i ukraińskojęzyczne** – wsparcie wielojęzyczne.

---

## 2. Nasze funkcjonalności
*(Uzupełnić w trakcie prac: jaki problem rozwiązują i dla kogo)*

* **[Nazwa funkcji 1]** – [opis problemu i grupy docelowej]
* **[Nazwa funkcji 2]** – [opis problemu i grupy docelowej]

---

## 3. Źródła danych
Wszystkie propozycje pochodzą z prawdziwych, aktualnych źródeł (każde wydarzenie zawiera bezpośredni link; brakujące pola oznaczane są jako „brak danych”):
* [Źródło 1 – np. Gdański Archipelag Kultury]
* [Źródło 2 – np. Trójmiasto.pl – Kultura]
* [Źródło 3 – np. Wojewódzka Biblioteka Publiczna w Gdańsku]

---

## 4. Jak uruchomić projekt

### Wymagania i konfiguracja

Użyj Node.js 22.x, co najmniej 22.22 (zależność SDK `machina` w obecnym lockfile
wymaga `>=22.22`), oraz npm. Trasowanie wymaga działającego OpenTripPlanner;
konfiguracja Dockera, GTFS i grafu jest opisana w `server/README.md`.

Przy pierwszej instalacji utwórz `server/.env` na podstawie `server/.env.example`.
Nie nadpisuj istniejącego `.env`. Dla struktury tego repozytorium ustaw:

```dotenv
API_HOST=127.0.0.1
API_PORT=3000
EVENTS_FILE=../scraper/data/events.json
OTP_URL=http://localhost:8080/otp/gtfs/v1
```

`server/data/events.json` w przesłanej wersji jest pusty. Właściwy plik ze scrapera
znajduje się w `scraper/data/events.json`. Backend wczytuje go podczas startu;
po aktualizacji danych uruchom backend ponownie. Nie podmieniaj go na fikcyjne dane demo.

Opcjonalnie utwórz `frontend/.env` na podstawie `frontend/.env.example` i ustaw
publiczny `AGENT_ID` dla ElevenLabs oraz `APP_NAME`. Bez `AGENT_ID` działa formularz
planera i połączenie z backendem; niedostępna jest rozmowa głosowa.
Klucza API ElevenLabs nie umieszczaj we frontendzie.

### Backend i frontend

Polecenia poniżej wykonuj z katalogu głównego repozytorium.

Terminal 1 (uruchamia API; OTP musi działać oddzielnie):

```bash
npm --prefix server ci
npm --prefix server start
```

Terminal 2:

```bash
npm --prefix frontend ci
npm --prefix frontend start
```

Otwórz `http://localhost:4200`. Nie wpisuj adresu backendu w konfiguracji przeglądarki:
frontend wywołuje `POST /api/plan`, a proxy Angulara kieruje to samo żądanie do
`http://127.0.0.1:3000/api/plan`. Prefiks `/api` pozostaje bez zmian.
Mocki są domyślnie wyłączone. Po zmianie proxy zatrzymaj i uruchom frontend ponownie.

Sprawdzenie uruchomionego połączenia, bez wywoływania OTP:

```bash
npm --prefix frontend run check:proxy
```

Test porównuje odpowiedzi backendu z odpowiedziami przez proxy (400, 404 i 405 JSON).
Nie zastępuje testu generowania planu z rzeczywistymi danymi i działającym OTP.
Szczegóły konfiguracji, testów i ograniczeń: `frontend/README.md` i `PROXY-FIX.md`.

### Wywołwyanie moudłów

```bash
make -C scraper
make -C server routing
make -C server
make -C frontend
```

---

## 5. Kontrakt API (JSON)

### Request (`Frontend -> Backend`)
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
    "time_window": {
      "start": "12:00",
      "end": "20:00"
    },
    "budget_pln": 50,
    "tags": ["muzyka", "sport", "warsztaty"],
    "accessibility_needs": {
      "avoid_stairs": false,
      "avoid_transfers": false,
      "stroller_friendly": false,
      "induction_loop": false
    },
    "indoor_only": false,
    "car_available": true,
    "scooter/bike available": true
  }
}
```

### Response (`Backend -> Frontend`)

```json
{
  "hash": "pln_9f8a2b1c",
  "weather": {
    "condition": "rain",
    "temperature_c": 4,
    "description": "Przelotne opady deszczu",
    "indoor_recommended": true
  },
  "summary": {
    "estimated_cost_pln": 25,
    "has_unknown_prices": true,
    "activities_count": 2,
    "total_duration_minutes": 480
  },
  "timeline": [
    {
      "type": "activity",
      "start_date_time": "01.12.2026 12:30",
      "end_date_time": "01.12.2026 14:00",
      "title": "Zajęcia ruchowe dla mieszkańców",
      "category": "sport",
      "description": "Otwarte zajęcia rozciągające w sali gimnastycznej.",
      "location": {
        "name": "Klub Sąsiedzki na Zaspie",
        "address": "ul. Pilotów 15, Gdańsk",
        "district": "Zaspa",
        "lat": 54.3935,
        "lng": 18.6010,
        "distance_from_start_km": 0.4
      },
      "cost": {
        "amount_pln": 0,
        "display": "Bezpłatne"
      },
      "is_indoor": true,
      "accessibility": {
        "step_free_access": true,
        "elevator": null,
        "accessible_toilet": true,
        "induction_loop": null
      },
      "source": {
        "name": "Gdański Archipelag Kultury",
        "url": "https://gak.gda.pl/wydarzenia/przyklad-1"
      },
    },
    {
      "type": "transit",
      "start_date_time": "01.12.2026 14:00",
      "end_date_time": "01.12.2026 14:25",
      "mode": "tram",
      "line": "8",
      "from_stop": "Zaspa",
      "to_stop": "Brama Wyżynna",
      "transfers": 0,
      "duration_minutes": 25
    },
    {
      "type": "break",
      "start_date_time": "01.12.2026 14:25",
      "end_date_time": "01.12.2026 15:30",
      "note": "Przerwa na obiad i odpoczynek w okolicy Śródmieścia"
    },
    {
      "type": "activity",
      "start_date_time": "01.12.2026 15:30",
      "end_date_time": "01.12.2026 17:30",
      "title": "Kameralny koncert akustyczny",
      "category": "muzyka",
      "description": "Występ lokalnych zespołów w sali koncertowej.",
      "location": {
        "name": "Nadbałtyckie Centrum Kultury",
        "address": "ul. Korzenna 33/35, Gdańsk",
        "district": "Śródmieście",
        "lat": 54.3541,
        "lng": 18.6512,
        "distance_from_start_km": 6.2
      },
      "cost": {
        "amount_pln": null,
        "display": "brak danych"
      },
      "is_indoor": true,
      "accessibility": {
        "step_free_access": true,
        "elevator": true,
        "accessible_toilet": true,
        "induction_loop": false
      },
      "source": {
        "name": "Nadbałtyckie Centrum Kultury",
        "url": "https://nck.org.pl/wydarzenia/przyklad-2"
      }
    }
  ]
}
```

Event:
```
{
  "type": "activity",
  "start_date_time": "01.12.2026 12:30",
  "end_date_time": "01.12.2026 14:00",
  "title": "Zajęcia ruchowe dla mieszkańców",
  "category": "sport",
  "tags": ["ruch", "fitness"],
  "description": "Otwarte zajęcia rozciągające w sali gimnastycznej.",
  "location": {
    "name": "Klub Sąsiedzki na Zaspie",
    "address": "ul. Pilotów 15, Gdańsk",
    "district": "Zaspa",
    "lat": 54.3935,
    "lng": 18.6010,
  },
  "cost": {
    "amount_pln": 0,
    "display": "Bezpłatne"
  },
  "is_indoor": true,
  "accessibility": {
    "step_free_access": true,
    "elevator": null,
    "accessible_toilet": true,
    "induction_loop": null
  },
  "source": {
    "name": "Gdański Archipelag Kultury",
    "url": "https://gak.gda.pl/wydarzenia/przyklad-1"
  }
}
```
