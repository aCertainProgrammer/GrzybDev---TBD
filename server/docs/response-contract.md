# Kontrakt response 1.2.0

Podstawa: zalaczony przez uzytkownika README (`source-README.md`, sekcja 5),
wymagania (`source-Wymagania.md`) i format wydarzen. Lista pol jest zgodna z tym
przykladem; nie kopiujemy na sztywno jego liczb, prognozy ani wydarzen.
Oryginalny README jest przykladem, nie pelna specyfikacja typow/enumow.

## Granica publiczna

`POST /api/plan` -> HTTP 200: `PlanResponse`, tylko `hash`, `weather`, `summary`,
`timeline`. Te same zasady obowiazuja `npm run demo` i `npm run plan:api`.
`buildPlan()` i `buildPlanAsync()` zachowuja wewnetrzny `PlannerResult` z danymi
tras. Wlasny endpoint musi uzyc `toPlanResponse(internal)`.
Nie wykorzystuj `JSON.stringify(internal)` do wysylania publicznego response.

Mapper tworzy nowy obiekt, recznie wybierajac kazde pole, w tym zagniezdzone.
Typ TypeScript nie jest filtrem pol w runtime, dlatego samo rzutowanie na
`PlanResponse` nie wystarczy. Mapper nie zmienia oryginalnego wyniku.

## Pola

- weather: condition, temperature_c, description, indoor_recommended.
- summary: estimated_cost_pln, has_unknown_prices, activities_count,
  total_duration_minutes.
- activity: type, start_date_time, end_date_time, title, category, description,
  location, cost, is_indoor, accessibility, source.
- location: name, address, district, lat, lng, distance_from_start_km.
- cost: amount_pln, display.
- accessibility: step_free_access, elevator, accessible_toilet, induction_loop.
- source: name, url.
- transit: type, start_date_time, end_date_time, mode, line, from_stop, to_stop,
  transfers, duration_minutes.
- break: type, start_date_time, end_date_time, note.

Nie ma `tags` w publicznym activity (sa na wejsciu), `steps` w transit,
`routing`, `transport_connections` ani rozszerzen summary.

## Braki i znaczenie wartosci

Bez integracji pogodowej: trzy pola pogodowe null, description `brak danych`.
Nieznane ceny, wspolrzedne, dostepnosc i inne brakujace dane zrodlowe pozostaja
null zgodnie z wymaganiami projektu. Nieznana cena nigdy nie staje sie cena 0.
`line` spaceru/samochodu jest null; brak numeru linii tez pozostaje null.
Hash pozostaje identyfikatorem wewnetrznego planu, nie tokenem bezpieczenstwa.
Suma kosztow i liczba aktywnosci nie zmieniaja sie przy rozbijaniu dojazdow.

Dane pogodowe mozna przekazac jawnie opcji biblioteki `weather`; HTTP nie pobiera
ich automatycznie. Wartosc z przykladu README nie jest domyslna prognoza.

## Przesiadki bez dodatkowych pol

Szczegolowy przejazd OTP jest rozbijany na odcinki transit (chodzenie, samochod,
tramwaj, autobus itd.) i break (oczekiwanie). Kazda linia ma osobny wiersz i
wlasne godziny. `transfers: 0` w pojedynczym odcinku oznacza brak przesiadki
wewnatrz niego; nie jest suma przesiadek calego polaczenia. Dla providerow
bez steps zachowywany jest pojedynczy wiersz i ich licznik przesiadek.

Format minutowy pozostaje DD.MM.YYYY HH:mm w Europe/Warsaw. Wspolne granice
miedzy krokami sa zaokraglane w dol, koncowy przyjazd w gore. Nie zaokraglamy
konca kazdego kroku osobno w gore, bo nakladalby sie na poczatek kolejnego.
Krotki krok moze miec czas 0 minut: pozostaje widoczny, nie znika z planu.
To ograniczenie precyzji oryginalnego formatu; sekundy sa w opcjach transportu.
Nieprawidlowe wewnetrzne kroki powoduja blad, nie cichy falszywy harmonogram.

## Osobny endpoint transportu i bledy

`POST /api/transport/options` zachowuje poprzednia szczegolowa odpowiedz.
Odpowiedz 200 `/api/plan` podlega `schemas/plan-response.schema.json`.
Bledy HTTP 400/404/500/503 nadal maja obiekt `error` / `message` zgodnie z serwerem;
nie sa udawane jako poprawny plan i nie podlegaja temu schematowi.
Prawidlowy pusty wynik jest HTTP 200 ze wszystkimi polami i pusta timeline.

## Weryfikacja

Testy porownuja klucze do `tests/fixtures/source-response.json`, uzyskanego
z oryginalnego przykladu tylko przez usuniecie niedozwolonych koncowych przecinkow.
Fixture pozostaje w testach i nigdy nie sluzy jako dane wydarzen/tras aplikacji.
Schemat ma additionalProperties=false na kazdym obiekcie.
Nullable pola i dopuszczenie roznych trybow sa jawnym doprecyzowaniem luk
przykladu wedlug zasad brakujacych danych; nie pochodza z formalnego schematu
uzytkownika (nie zostal dostarczony).
