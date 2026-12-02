# Frontend planera – Gdańsk na dziś

Frontend aplikacji został napisany w Angularze i wykorzystuje Leaflet do obsługi mapy oraz ElevenLabs do rozmowy z asystentem głosowym.

## Wymagania

- Node.js 22.x, minimum 22.22.0.
- npm.
- GNU Make (opcjonalnie).
- Połączenie z internetem do obsługi mapy, granic dzielnic i asystenta głosowego.
- Działający backend i OpenTripPlanner do generowania rzeczywistych planów dnia.

## Uruchomienie z czystego repozytorium

W głównym katalogu repozytorium wykonaj:

```bash
cd frontend
npm ci
```

Opcjonalnie utwórz plik `.env` na podstawie `.env.example`:

```bash
cp -n .env.example .env
```

Dostępne zmienne środowiskowe:

```dotenv
APP_NAME="Gdańsk na dziś"
AGENT_ID=
```

`AGENT_ID` to publiczny identyfikator agenta ElevenLabs. Bez niego aplikacja działa poprawnie, ale asystent głosowy jest niedostępny.

Nie umieszczaj kluczy API ElevenLabs we frontendzie.

Uruchom aplikację:

```bash
npm start
```

Otwórz http://localhost:4200.

## Alternatywne uruchomienie przez GNU Make

Z głównego katalogu repozytorium:

```bash
make -C frontend
```

Make automatycznie instaluje wymagane zależności przy pierwszym uruchomieniu i uruchamia serwer deweloperski Angulara.

## Połączenie z backendem

Frontend wywołuje `POST /api/plan`. Proxy Angulara automatycznie przekazuje zapytania do `http://127.0.0.1:3000`, zachowując prefiks `/api`.

Backend oraz OpenTripPlanner należy uruchomić zgodnie z instrukcją w `server/README.md`.

Do uruchomienia samego frontendu nie jest wymagany Docker.

## Korzystanie z aplikacji

1. Wybierz ustawienia wyglądu i zainteresowania podczas pierwszego uruchomienia.
2. Zaznacz punkt startowy na mapie.
3. Kliknij „Ułóż plan”.
4. Uzupełnij kolejne kroki kreatora: datę, godziny, budżet, transport, dostępność oraz zainteresowania.
5. Wygenerowany harmonogram zostanie wyświetlony w postaci roadmapy, a lokalizacje aktywności pojawią się na mapie.

Domyślnie aplikacja wyszukuje wydarzenia we wszystkich kategoriach. Użytkownik może ograniczyć wyniki do zapisanych zainteresowań.

## Budowanie wersji produkcyjnej

```bash
npm run build
```

Pliki wynikowe znajdują się w katalogu `dist/gdansk-na-dzis/`.

Przy wdrożeniu produkcyjnym należy skonfigurować przekazywanie zapytań `/api/` do backendu na serwerze WWW.