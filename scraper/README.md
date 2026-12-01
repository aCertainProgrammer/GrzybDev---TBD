# Gdańsk: Jestem z Gdańska + UG + PG (v3.0)

Rozszerzenie wersji `gdansk-jzg-scraper-progress-30`. Pozostawia dotychczasowe selektory,
reguły sidebara, harmonogramy, ceny i lokalizacje JZG. Dodaje osobne adaptery UG/PG,
naprawia deduplikację JZG i podnosi trzy limity z 30 do 200. GAK nie jest pobierany.

## Uruchomienie

Node.js >=20.11. Archiwum zawiera kod TypeScript i aktualnie skompilowany `dist/`.
Rozpakuj do **nowego katalogu**, aby nie nadpisać lokalnych zmian i danych starego projektu.

```bash
cd gdansk-jzg-scraper
npm install
npm run check
npm start -- --days 5
```

Domyślne źródła: `jzg,ug,pg`. Pięć dni obejmuje dzisiaj i kolejne cztery dni
w `Europe/Warsaw`. Dla 1 grudnia 2026 jest to 1-5 grudnia 2026.

```bash
# Tylko poprzedni scraper JZG:
npm start -- --sources jzg --days 5

# Tylko nowe uczelnie:
npm start -- --sources ug,pg --days 5

# Wszystkie trzy, zapis do backendu:
npm start -- --sources jzg,ug,pg --days 5 --output ../backend/data/events.json

# Jawny zakres i niższe limity (wszystkie trzy domyślnie wynoszą 200):
npm start -- --from 2026-12-01 --days 5 --max-events-per-url 200 --max-details 200 --max-hydration 200
```

## Trzy limity

W `src/limits.ts`:

```typescript
export const MAX_EVENTS_PER_URL = 200;
export const MAX_DETAILS_PER_URL = 200;
export const MAX_EVENT_PAGE_REQUESTS = 200;
```

Każde źródło ma **osobny** limit 200 poprawnych rekordów, 200 kart
oraz 200 wywołań pobrania szczegółów. Dla JZG ostatni budżet obejmuje
również dopobieranie godzin dla konkretnej daty. Listy, `robots.txt` oraz techniczne
ponowienia/przekierowania nie są rekordami wydarzeń i nie wchodzą do tego licznika.
Maksymalny wynik trzech źródeł wynosi 600 rekordów; to limit, nie oczekiwana liczba.
Duplikaty i odrzucone rekordy nie zużywają limitu wyniku.
Argumenty CLI mogą zmniejszyć limity, ale nie przekroczyć tych stałych.
Po zmianie stałych wykonaj `npm run build`.

## Wyniki i postęp

```text
data/events.json           tablica wydarzeń do backendu
data/events.report.json    raport całości + report.sources[] osobno dla JZG, UG, PG
data/events.rejected.json  odrzucone rekordy z powodem
```

Pasek postępu został zachowany. Komunikaty zawierają teraz nazwę źródła.
`--progress plain` zapisuje zwykłe wiersze, `--no-progress` wyłącza postęp.
Postęp idzie na stderr, końcowe podsumowanie JSON na stdout.
Błąd jednej uczelni nie przerywa JZG ani drugiej uczelni. W raporcie źródło
ma wtedy `status: failed`. Przy awarii wszystkich źródeł poprzedni wynik nie jest nadpisywany.
Przy awarii części źródeł wynik zawiera dane udanych źródeł, bez cichego
przywracania starych wydarzeń z nieudanego źródła.

## Zasady danych: bez zgadywania

Wymagane: tytuł, potwierdzona data lub zakres dat, fizyczna lokalizacja w Gdańsku,
bezpośredni URL. Brak ceny, końca, GPS czy szczegółowej dostępności nie usuwa
wydarzenia: te pola pozostają `null`.

- **JZG:** sidebar > właściwa karta na liście > jednoznaczny opis. Dotychczasowy
  parser zachowany, włącznie z 35 dzielnicami, wieloma seansami, podwydarzeniami,
  datami ukrytymi w DOM i kontrolą dopobierania godzin.
- **UG:** selektory Drupal `field--name-field-data-wydarzenia` i
  `field--name-field-miejsce-wydarzenia`. Każdy `field__item` jest osobnym terminem;
  dwa `time` w jednym elemencie stanowią parę początek/koniec. Daty publikacji
  i daty historyczne w opisie są ignorowane. Zduplikowane atrybuty `class` to zwykły
  HTML, nie błąd XML. Godziny widoczne w polu mają priorytet; atrybut UTC jest
  przeliczany do Warszawy tylko przy braku poprawnej widocznej wartości.
- **PG:** karty `a.event`, nagłówek `.page-header__event-date/time`, opis
  `.event-page__wrapper`. Rozpoznawane są godziny `09.00 - 16.35`. `00:00` w
  szablonowym JSON-LD nie tworzy sesji o północy. Miejsce wskazane dla wydarzenia
  w opisie wygrywa z ogólnym adresem kampusu w JSON-LD. Dane `CollegeOrUniversity.geo`
  nigdy nie są współrzędnymi wydarzenia.

Wielodniowe wystawy i konferencje bez potwierdzonych osobnych terminów pozostają
**jednym `date_range`**. Granice godzinowe znajdują się w audycie `boundary_start/end`,
a nie w wymyślonych godzinach każdego dnia. MUG jest z kolei listą dwóch spotkań,
nie ciągłym wydarzeniem między listopadem i grudniem.

## Weryfikacja miasta a dane źródłowe

Nie zakładamy, że każda impreza UG odbywa się w Gdańsku. Jawny Sopot/Gdynia
jest odrzucany. Dla trzech adresów UG, które w HTML nie mają nazwy miasta,
dodano osobny rejestr `src/university/venues.ts`: Wita Stwosza 53, Wita Stwosza 51,
Bielańska 5. Dopasowanie wymaga ulicy, numeru i nazwy odpowiedniej instytucji.
Miasto potwierdzono w oficjalnych stronach UG; adresy źródłowe są w rejestrze,
a uzupełnienie jest oznaczone w audycie. Rejestr nie dopisuje godzin ani cen.

Miejsce PG, np. Kunszt Wodny lub ECS, zachowujemy zgodnie z opisem, nawet w jego
odmienionej gramatycznie postaci. Nie zamieniamy go na Narutowicza 11/12.
Sam szablonowy adres kampusu bez potwierdzonego miejsca wydarzenia nie wystarcza.
Dla jawnego Gmachu Głównego PG można uzupełnić adres z Event JSON-LD tej strony;
numer sali i informacja o nieznanej sali pozostają w nazwie miejsca.

## Deduplikacja JZG

Porównujemy znormalizowany tytuł, konkretny termin, typ harmonogramu i zgodne
miejsce. Różne ID portalu nie blokują już usunięcia identycznego koncertu.
Nie łączymy różnych seansów, dat, sal, podwydarzeń ani niezgodnych godzin końca.
Bez znanej godziny nie wykonujemy deduplikacji między różnymi ID.
Wybieramy pełniejszy oryginalny rekord, nie mieszamy sprzecznych pól.
`SEMANTIC_DUPLICATE` w raporcie zachowuje oba ID i oba URL-e.

Przesłany wynik 157 rekordów staje się 151 rekordami. Wszystkie pozostawione
rekordy są identyczne z wejściowymi. Deduplikacja między UG, PG i JZG nie jest
w tej wersji włączona: poprawka celowo dotyczy JZG.

## Testy i kopie HTML

```bash
npm run check
npm run offline

# Bez sieci, dokładnie załączone HTML-e:
npm start -- --offline fixtures --from 2026-12-01 --days 5 --sources jzg,ug,pg --output data/events.offline.json

# Opcjonalny silnik diagnostyczny, gdy Cheerio nie można zainstalować:
python3 -m pip install -r requirements-optional.txt
HTML_ENGINE=python npm run test:compiled
npm start -- --offline fixtures --engine python --from 2026-12-01 --days 5
```

`fixtures/` zawiera poprzednie kopie JZG, `fixtures/ug/` i `fixtures/pg/` nowe listy
oraz 12 podstron. Migawka `jzg-parser-baseline.json` pochodzi z parsera sprzed tej
aktualizacji; test porównuje wszystkie pola wszystkich 65 rekordów.
`jzg-output-regression.json` to przesłany wynik 157 rekordów, testujący sześć duplikatów.

Przebieg offline dla 1-5.12.2026: JZG 76, UG 3, PG 2 = 81 rekordów, zero odrzuceń.
JZG ma tylko 21 zapisanych kart i 10 szczegółów, więc 11 kart wykorzystuje fallback,
a raport oznacza pokrycie jako niepełne. To nie jest komplet bieżących wydarzeń.
Przyszłe wydarzenia uczelni poza pięciodniowym oknem są filtrowane, nie zgłaszane
jako błędy parsowania. Wystawy rozpoczęte wcześniej przechodzą, gdy ich zakres nachodzi na okno.

Weryfikacja w środowisku autora: kompilacja TypeScript oraz 140 testów w trzech
zakończonych grupach, wszystkie pozytywne, z silnikiem Python/BeautifulSoup.
Domyślnego Cheerio i pobierania na żywo tutaj nie uruchomiono: `npm install` kończył
się błędem DNS `EAI_AGAIN`. Dlatego po instalacji lokalnie wykonaj `npm run check`.

## Opcje, ograniczenia i bezpieczeństwo

`--help` pokazuje wszystkie przełączniki. Zachowane są `--no-subevents`,
`--no-hydrate`, `--no-listing-fallback`, `--venues`, `--delay-ms`, `--timeout-ms`
oraz `--cache-hours`. `--max-events` jest aliasem `--max-events-per-url`.

Każde źródło ma własny klient HTTP, cookies, `robots.txt` i katalog cache.
Dozwolone są wyłącznie dokładne hosty `jestemzgdanska.pl`, `ug.edu.pl`, `pg.edu.pl`;
klient danego źródła nie przechodzi na inny host nawet przez przekierowanie.
Pobieranie nie otwiera stron rejestracji, plakatów PDF, domen GAK ani stron biletowych.
UG/PG korzystają z rzeczywistych linków następnej strony, o ile występują w HTML;
nie zgadują prywatnych endpointów. Zapis wyniku pozostaje atomowy i zabezpieczony blokadą.
Przed wdrożeniem należy sprawdzić regulaminy źródeł. Kod respektuje robots,
limity żądań i HTTP 403, nie obchodzi zabezpieczeń.


## Dodatkowy adapter: Filharmonia Bałtycka (PFB)

Nowy adapter jest niezależny od JZG/UG/PG. Domyślne źródła pozostały bez zmian. Włączenie wszystkich czterech:

```bash
npm start -- --sources jzg,ug,pg,pfb --days 5
```

Tylko nowe źródło: `npm start -- --sources pfb --days 5 --output data/events-pfb.json`. Pełne zasady, raport z przesłanych HTML-i i zakres zmian: [PFB_ADAPTER.md](PFB_ADAPTER.md).
