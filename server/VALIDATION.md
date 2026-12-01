# Walidacja poprawionej wersji — v1.3.0

## Stan wejściowy z przesłanego ZIP-a

- `npm run build`: OK.
- `npm test`: **103/106** — 3 regresje wynikające z rozbieżnych przykładowych plików (`examples/request.json`, `examples/events.json`, `examples/response.json`).
- `.env` wskazywał pusty `data/events.json`, mimo istnienia 85 testowych wydarzeń w innym pliku.
- Dostępne były frontend HTML i wiele endpointów HTTP.

## Stan po naprawie

- `npm run build` + `npm test` — wyniki w sekcji poniżej oraz w `AUDIT.md`.
- Nowy test sprawdza niedostępność wszystkich dawnych podstron: `/`, `/demo.js`, `/demo.css`, `/health`, `/api/transport/options`.
- Nowy test sprawdza, że pusty lub niepoprawny feed daje 503 `NO_EVENTS_LOADED`.
- Nowy test sprawdza, że 85 DEMO wydarzeń daje niepusty plan z providerem testowym przy zgodnym requeście.
- Nowy test sprawdza, że publiczny JSON nie zawiera pól `car_available`, `steps` i dodatkowych metadanych.
- Sprawdzany jest poprawny CORS dla `http://localhost:4200` wyłącznie dla `/api/plan`.
- Przewidziano jawne `start.cmd demo`, bez nadpisywania istniejącego `.env` i danych produkcyjnych.

Nie zweryfikowano rzeczywistej instancji OTP na Windowsie — do tego służy `.\start.cmd check` na komputerze użytkownika.

## Wyniki końcowe

- `npm test`: **106/106 PASS**.
- Uruchomienie rzeczywistego procesu `node scripts/server.mjs` z lokalnym symulatorem odpowiedzi OTP:
  - przy `EVENTS_FILE=data/events.json`: HTTP **503** `NO_EVENTS_LOADED`;
  - przy `EVENTS_FILE=examples/events.json`: HTTP **200** z **3 aktywnościami** dla `examples/request.json`;
  - w obu przypadkach `GET /`: HTTP **404** w formacie JSON.
- W tym teście symulowano odpowiedzi API OTP. Nie testowano prawdziwego rozkładu ani Javy w Dockerze.
