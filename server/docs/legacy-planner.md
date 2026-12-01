> Dokument historyczny trybu offline. W wersji 1.2.0 publiczny wynik uzyskuje sie przez `toPlanResponse(buildPlan(...))`; aktualny kontrakt jest w `response-contract.md`.

# Gdańsk na dziś — planer wydarzeń

Samodzielny moduł TypeScript do backendu aplikacji. Przyjmuje request z `user_context` z kontraktu projektu i tablicę wydarzeń ze scrapera, zwraca `hash`, `weather`, `summary` oraz `timeline`. Nie wymaga LLM, kluczy API ani bibliotek runtime.

## Uruchomienie

Node.js 20+ i npm:

```bash
npm install
npm run demo
npm test
```

Własne dane (po kompilacji):

```bash
npm run build
npm start -- /sciezka/events.json /sciezka/request.json
```

CLI przyjmuje poprawny JSON: tablicę `[...]`, obiekt `{ "events": [...] }`, `{ "Events": [...] }` lub pojedynczy obiekt activity. Przesłany `pli.txt` miał niepoprawne nawiasy i końcowy przecinek; jego jedyne wydarzenie zostało przeniesione bez zmiany danych do poprawnej tablicy w `examples/events.json`. `examples/request.json` pochodzi z README projektu. `examples/response.json` to wynik uruchomienia. Źródło przykładu nie było niezależnie weryfikowane; dane testowe w `tests/` są sztuczne i nie trafiają do planów demo.

## Integracja z backendem

Skopiuj katalog `src` do backendu lub użyj tego pakietu po kompilacji. Import z lokalnego modułu (ESM / NodeNext):

```ts
import { buildPlan, readEvents, toPlanResponse } from './planner/index.js';
import type { PlanRequest, PlanResponse } from './planner/index.js';

// request = body z frontendu; scrapedData = wynik JSON ze scrapera.
export function generatePlan(request: PlanRequest, scrapedData: unknown): PlanResponse {
  return toPlanResponse(buildPlan(request, readEvents(scrapedData)));
}
```

Nie trzeba modyfikować requestu. Błędne okno czasu lub budżet powodują wyjątek (na poziomie HTTP można go zamienić na 400). Brak pasujących wydarzeń zwraca pusty `timeline`, `activities_count: 0` i `total_duration_minutes: 0`.

## Algorytm

1. Normalizacja i filtrowanie: poprawny link HTTP(S), kompletny przedział czasu mieszczący się w dniu i oknie użytkownika, budżet, zainteresowania i dostępność. Przy niepustej liście zainteresowań wydarzenie musi mieć przynajmniej jeden zgodny tag lub kategorię (bez rozróżniania wielkości liter i polskich znaków). Przy pustej liście dopuszczane są wszystkie kategorie. Nie są dopisywane synonimy, tłumaczenia ani cechy, których nie ma w danych.
2. Budowa grafu chronologicznego: połączenie między wydarzeniami jest dozwolone tylko, jeśli jest wystarczająco dużo czasu na przejście/przejazd. Uwzględniany jest też dojazd z miejsca startowego.
3. Przeszukiwanie grafu (beam search z zachowaniem alternatyw budżetowych): preferuje większą liczbę pasujących aktywności, większe pokrycie zainteresowań i krótsze trasy. Wynik dodatkowo premiuje długość aktywności (do 180 min) i niższe koszty. Każde rozszerzenie harmonogramu sprawdza sumę wydatków w groszach. Domyślna szerokość wiązki to 32 stany na wydarzenie. Jest to heurystyka, nie gwarancja globalnego optimum; dla n kandydatów i szerokości B liczba rozpatrywanych rozszerzeń jest O(n²B), a sortowanie stanów dodaje narzut logarytmiczny. Dla bardzo dużych zbiorów warto ograniczyć kandydatów przed planowaniem.
4. Złożenie `timeline`: faktyczne aktywności, dojazdy/dojścia i przerwy w lukach, także przed pierwszą i po ostatniej aktywności. Nie wymyśla restauracji, zajęć ani wydarzeń. Plan jest deterministyczny przy jednakowych danych i deterministycznym providerze tras.

## Polityka danych i dostępności

| Pole / warunek | Zachowanie |
|---|---|
| `budget_pln` | Suma znanych cen wydarzeń i kosztów odcinków transportu nie może przekroczyć budżetu. Przerwy nie zawierają zakupów ani wyceny posiłków. |
| `cost.amount_pln: null` | Domyślnie odrzucane. Z opcją `allowUnknownPrices: true` i budżetem > 0 może wejść do planu z `has_unknown_prices: true`; koszt nieznany NIE oznacza kosztu zero. `estimated_cost_pln` to wtedy tylko suma znanych kosztów i nie gwarantuje zmieszczenia się w budżecie. |
| `budget_pln: 0` | Tylko potwierdzony koszt 0, także dla transportu. |
| `avoid_stairs` | Wymaga `step_free_access === true` w danych wydarzenia. Samo istnienie windy nie wystarcza. |
| `stroller_friendly` | Wymaga potwierdzonego wejścia bez schodów jako przybliżenia; schemat źródłowy nie ma osobnego pola dla wózków, więc nie da się potwierdzić np. szerokości drzwi. |
| `induction_loop` | Wymaga `induction_loop === true`. |
| `avoid_transfers` | Wymaga `transfers === 0` dla każdego odcinka. |
| `indoor_only` | Wymaga `is_indoor === true`, niezależnie od pogody. |
| Nieznane wymagane udogodnienie miejsca | Wydarzenie nie jest wybierane. Nieznane niewymagane udogodnienia pozostają `null`. |
| Brak daty/godziny lub linku | Wydarzenie nie jest wybierane. |
| Brak współrzędnych | Bez dostawcy tras nie można obliczyć dojścia i wydarzenie jest pomijane. Provider może obsłużyć lokalizację po nazwie/adresie; wtedy odległość od startu może pozostać `null`. |

## Dojścia i przyszła integracja komunikacji miejskiej

Domyślny provider liczy **szacunek**, a nie rzeczywistą trasę: odległość Haversine × 1,3, prędkość 4 km/h (3 km/h przy unikaniu schodów lub wózku), 5 min buforu, limit 60 min na odcinek. Można zmienić te parametry w `PlannerOptions`. Ruch pieszy nie wymaga opłaty za przejazd. W `timeline` pojawia się `type: 'transit', mode: 'walk', line: null, transfers: 0`. `from_stop` i `to_stop` są wtedy nazwami punktów, nie przystanków. `distance_from_start_km` to odległość w linii prostej od startu, zaokrąglona do 0,1 km. Wartości szacunkowe nie są danymi z rozkładów i nie stanowią gwarancji dojścia w podanym czasie.

Zachowano wszystkie pola kontraktu, z dodatkowymi metadanymi odcinka `is_estimate`, `cost_pln`, `step_free_access`, `stroller_friendly`. UI powinien wyraźnie oznaczać szacunki i niezweryfikowaną dostępność trasy. Domyślnie niepotwierdzona dostępność trasy nie blokuje potwierdzonego dostępnego wydarzenia; trasa z potwierdzoną barierą jest odrzucana. Włącz `requireVerifiedAccessibleRoutes: true`, jeżeli wymagane cechy całej trasy muszą być potwierdzone. Bez dostawcy danych o trasach taka opcja może dać pusty plan dla osób z ograniczoną mobilnością.

Aby dodać rzeczywiste dojazdy, przekaż synchroniczny `travelProvider` oparty na wcześniej pobranych danych (np. lokalnej pamięci podręcznej routingu). Nie podawaj wymyślonych numerów linii, kosztów ani czasów przejazdów:

```ts
import { buildPlan } from './planner/index.js';
import type { TravelProvider } from './planner/index.js';

// routeCache.lookup(query) jest funkcją implementowaną przez backend.
const provider: TravelProvider = query => routeCache.lookup(query) ?? null;

const plan = buildPlan(request, events, {
  travelProvider: provider,
  requireVerifiedAccessibleRoutes: true,
});
```

Provider otrzymuje `from`, `to`, `earliest_departure`, `arrive_by` oraz `accessibility_needs`. Zwraca `TransitItem` w podanym przedziale, z kosztem i liczbą przesiadek, lub `null` jeśli nie ma połączenia. Planner waliduje ramy czasowe, koszt, przesiadki i wymagania dostępności. Provider powinien wybrać odpowiednią trasę w ramach zapytania; planner nie porównuje wielu wariantów transportu dla jednej pary. Nie ma jeszcze integracji z GTFS, API komunikacji miejskiej ani geokodowaniem.

## Pogoda i ograniczenia

- Plan B i automatyczna reakcja na pogodę są pominięte. `weather` ma pola `null` i opis `brak danych`, chyba że przekażesz prawdziwą pogodę jako `options.weather` (tylko metadane). `indoor_only` nadal działa.
- `total_duration_minutes` oznacza całe wypełnione okno planu, łącznie z przerwami; dla pustego planu wynosi 0. `estimated_cost_pln` nie obejmuje potencjalnych posiłków ani powrotu do domu. Request nie zawiera informacji o wymaganym powrocie.
- Planner respektuje podane okno czasu i datę, nie przycina go automatycznie do aktualnej godziny. Backend/front może ustawić start od aktualnej godziny przed wywołaniem.
- Daty interpretowane są jako lokalne cywilne daty/godziny Warszawy, niezależnie od strefy serwera. Obsługa jednego dnia (`start < end`); nie rozstrzyga dwuznaczności zmiany czasu letniego/zimowego. Brak planowania po północy w tym samym requeście.
- Komunikaty generowane przez planner są po polsku; tytuły i opisy zachowują język źródła. Nie wykonuje tłumaczenia na podstawie `language`.
- `hash` jest stabilnym identyfikatorem planu do UI/cache, nie tokenem bezpieczeństwa.

## Pliki

- `src/types.ts` — kontrakt request/response, event i adapter tras.
- `src/planner.ts` — główny algorytm i generowanie timeline.
- `src/events.ts`, `src/time.ts`, `src/geo.ts`, `src/travel.ts` — walidacja, czas, odległości i szacowanie transportu.
- `examples/` — dane wejściowe i wynik przykładowy.
- `tests/planner.test.mjs` — testy Node.js bez dodatkowych bibliotek.
- `scripts/plan.mjs` — uruchomienie z plików JSON.
