# Twój Bajeczny Dzień – Gdańsk na dziś

## 1. Nasze funkcjonalności

* **Wybieranie miejsca startowego na podstawie mapy** – Dla użytkowników starszych lub osób, które nie pochodzą z Gdańska nawigowanie po nazwach ulic może sprawiać trudność, wybranie punktu początkowego jest prostsze.
* **Głosowy asystent planu** – Dla osób niewidomych, pomaga ułożyć i przeczytać plan 
* **Opcja wysokiego kontrastu** – Dla użytkowników niedowidzących, pozwala przeczytać plan
* **Wybór języka** – Dla osób, które nie posługują się językiem polskim

---

## 2. Źródła danych
Wszystkie propozycje pochodzą z prawdziwych, aktualnych źródeł (każde wydarzenie zawiera bezpośredni link; brakujące pola oznaczane są jako „brak danych”):
* https://escapetime.pl/lokalizacje/oddział-iii
* https://www.trojmiasto.pl/kino/
* https://www.filharmonia.gda.pl/repertuar
* https://ug.edu.pl/news/pl/events
* https://pg.edu.pl/wydarzenia

---

## 3. Jak uruchomić projekt

### Wywołwyanie modułów

* W głównym katalogu projektu należy wywołać

- Terminal 1

```bash
make
```

- Terminal 2
```bash
make -C frontend
```

* Osobne uruchomienie wszystkich modułów w głównym katalogu projektu

- Scraper

```bash
make -C scraper
```

- Serwer

```bash
make -C server setups
make -C server routing
make -C server
```

- Frontend (w katalogu projketu)

```bash
make -C frontend
```

- Frontend (w katalogu frontend)

```bash
npm run build
npm start
```

---

## 4. Kontrakt API (JSON)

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
