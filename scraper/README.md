# Gdansk: scraper wydarzen i repertuaru kin

Zrodla: `jzg`, `ug`, `pg`, `pfb` oraz nowy adapter `kino` (Trojmiasto.pl).
Domyslny wybor nadal wynosi `jzg,ug,pg`; pozostale zrodla wlacza sie jawnie.
GAK pozostaje wylaczony. Nowy kod repertuaru znajduje sie w `src/cinema/`.

## Uruchomienie

Node.js >=20.11. Archiwum zawiera zrodla, bez `node_modules/` i `dist/`.

```bash
cd scraper
npm ci
npm run build
npm start -- --sources jzg,ug,pg,pfb,kino --days 5
```

Tylko repertuar kin:

```bash
npm start -- --sources kino --days 5 --output data/kino.json
```

Dotychczasowe adaptery:

```bash
npm start -- --sources jzg,ug,pg --days 5
npm start -- --sources pfb --days 5 --output data/pfb.json
```

Piec dni oznacza dzisiaj i cztery kolejne dni kalendarzowe w `Europe/Warsaw`.
`--from YYYY-MM-DD` ustawia jawny poczatek. `--help` wyswietla pozostale opcje.
Paski postepu sa zachowane; `--progress plain` zapisuje zwykle linie, a `--no-progress`
wylacza postep. Postep trafia na stderr, podsumowanie JSON na stdout.

## Eksport i zgodnosc

W pliku wynikowym jest tablica aktywnosci zgodna z dotychczasowym eksportem.
Nie przywrocono pol `duration_minutes`, `event_date` ani `schedule_type`.
Nadal istnieja wewnetrznie, by poprawnie filtrowac i deduplikowac dane.
Dla kin runtime filmu jest opisany w `description` i strukturalnie zapisany w raporcie,
nie w dodatkowym polu aktywnosci. Daty maja format `DD.MM.YYYY HH:mm`.
Wydarzenia wymagaja daty i potwierdzonej lokalizacji; brak ceny, GPS i dostepnosci to `null`.

```text
data/events.json            aktywnosci dla backendu
data/events.report.json     statystyki, notices, audits i raport sources[]
data/events.rejected.json   rekordy niepoprawne / bez wymaganych danych
```

Raport nowego zrodla zawiera dodatkowo
`sources[].cinema_catalog`: liste kin, metadane filmow i powiazania seansow z linkami
biletow. Tego katalogu nie nalezy wysylac frontendowi zamiast tablicy aktywnosci.

Wystawy z zakresem dat nadal moga miec godziny `null`. Tak jak w przeslanym projekcie,
usuniecie `event_date` z eksportu oznacza, ze termin ich rozpoczecia pozostaje tylko
w modelu wewnetrznym/raporcie, a nie w polu poczatku aktywnosci.

## Repertuar filmowy

Przeplyw: glowna lista kin -> glowna strona wybranego kina -> szczegoly filmow
wymienionych w repertuarze tego kina. Nie pobieramy wszystkich filmow portalu,
archiwow, paginacji filmow ani stron sprzedawcow biletow.
Jedna podstrona filmu jest pobierana najwyzej raz w przebiegu, nawet gdy film ma
wiele seansow lub wystepuje w kilku kinach.

Na glownej stronie rozpoznawane sa grupy miast oraz osobne etykiety miast przy DKF-ach.
Kina jawnie spoza Gdanska sa pomijane. Gdy grupa nie okresla miasta (np. Plenerowe),
miasto musi potwierdzic naglowek kina; nie zgadujemy go z przymiotnika w nazwie.

Daty skrocone typu `04 gru` sa laczone z pelnymi datami `2026-12-04` zapisanymi
w filtrze `days[]` tej samej strony. Nie wykorzystujemy aktualnego roku ani daty
premiery do zgadywania daty seansu. Kazda data jest powiazana tylko ze swoimi godzinami.

Strona filmu uzupelnia runtime, opis, gatunek, produkcje, rezyserie, scenariusz,
premiery, wiek oraz sekcje obsady. Nie wykorzystuje jej listy innych kin do tworzenia
kolejnych seansow. W pierwszej kolejnosci sa metadane podstrony filmu; w razie jej
braku mozna wykorzystac informacje z dokladnie pasujacej karty filmu na stronie
glownej. Zrodla poszczegolnych pol sa zapisane w `field_sources` raportu.
`--no-listing-fallback` wymaga udanego pobrania szczegolow filmu.

Koniec seansu = godzina z repertuaru + podany czas filmu. **To wyliczenie nie obejmuje
reklam, zwiastunow ani przerw**; informacja jest w opisie i audycie. Nie dodajemy
arbitralnego bufora. Gdy runtime nie jest znany, koniec pozostaje `null`.

Jezyk i wersja pokazu (Dubbing/Napisy/3D/Sala dream, jezeli podane) trafiaja do tytulu,
tagow i raportu. Rozne wersje nie zlewaja sie w deduplikacji. `source.url` prowadzi do
repertuaru konkretnego kina, a URL filmu i biletu sa w opisie/raporcie.

Ceny z osobnej sekcji imprez kina, np. transmisji koncertow, nie sa cenami filmow.
Zewnetrzny cennik i link biletu zachowujemy jako dane, lecz nie pobieramy ich.
Adres z mapy w postaci `map/-100.31,121.85,...` nie jest GPS; wspolrzedne pozostaja `null`.
Szczegoly i przyklad: `CINEMA_ADAPTER.md`.

## Limity i awarie

Dla kazdego zrodla maksymalnie 200 przetwarzanych kart oraz 200 pobran podstron.
Brak domyslnego limitu liczby wynikowych rekordow (seansow, terminow, podwydarzen).
Kazde zrodlo ma osobny budzet. Dla `kino` limit zapytan obejmuje strony kin i filmow;
`--max-details` ogranicza liczbe przetwarzanych kart filmow.
Opcjonalne `--max-events N` / `--max-events-per-url N` ustawia wlasny limit rekordow.

```bash
npm start -- --sources kino --max-events-per-url 100 --max-details 100
```

Dane poza zakresem powiekszaja `outside_window`, nie liste odrzucen. Zatrzymanie przez
limit, brak pliku offline i brak podstrony filmu sa jawnie opisane w raporcie.
Wynik ograniczony do pierwszych stron kin nie jest deklarowany jako caly katalog.

Awaria jednego zrodla nie wylacza pozostalych. Gdy wszystkie zrodla zawioda, poprzedni
plik nie jest nadpisywany. Zapis wyniku pozostaje atomowy i ma blokade.
Klient HTTP ma osobne cookies/cache/robots dla kazdej domeny, respektuje timeout,
retry i ograniczenia robots. Nie obchodzi HTTP 403 ani nie wylacza weryfikacji TLS.

## Uruchomienie offline

W `fixtures/cinema/` sa trzy przeslane pliki: `listing.html`, `cinema-69882.html`
i `movie-9672.html`. To dane wejsciowe trybu offline, nie zestaw testow.

```bash
npm start -- --sources kino --offline fixtures --from 2026-12-01 --days 5 --output data/kino.offline.json
```

Na tych plikach otrzymano 150 seansow Heliosa Metropolii w okresie 1-5 grudnia 2026,
dotyczacych 21 filmow. Podstrona filmu Asteriks/Obeliks dostarcza pelne dane jednego
filmu; 20 pozostalych korzysta z jawnych metadanych kart na stronie glownej.
Pozostale podstrony kin nie byly przeslane: raport ma `collection_complete: false`.
To wynik kopii HTML, nie aktualny repertuar pobrany przez siec.

Opcjonalny dotychczasowy silnik Python/BeautifulSoup nadal dziala z
`--engine python`, po instalacji `requirements-optional.txt`.

## Testy i Git

Na zyczenie usunieto caly katalog testow, skompilowane testy, raporty wykonania,
pliki przeznaczone tylko do dawnych testow i polecenia npm `test`/`test:compiled`.
Nie dodano zadnych nowych testow. `npm run check` to teraz tylko kontrola typow:

```bash
npm run check
npm run build
```

`dist/` jest dodane do `.gitignore`. Jezeli bylo juz sledzone w istniejacym repozytorium:

```bash
git rm -r --cached --ignore-unmatch dist
```

Przy wdrazaniu rozpakuj paczke do nowego katalogu. Nadpisanie plikow ZIP-em w starym
katalogu nie usuwa samo z siebie pozostawionego tam `tests/` ani starego `dist/tests/`.
Nie uruchamiano testow; wykonano kompilacje i zwykle uruchomienie adaptera na zalaczonych
plikach z rzeczywistym Cheerio. Pobieranie na zywo nie zostalo zweryfikowane.


## Escape Time (escape roomy)

Nowe źródło `escapetime` z rezerwacjami Escape Time Metropolia z widgetu Lock.me. Każdy dostępny slot jest odrębnym wydarzeniem z faktyczną datą, godziną rozpoczęcia oraz końcem wyliczonym z czasu gry. Rezerwacje zajęte i wyłączone są pomijane.

```bash
npm start -- --sources escapetime --days 5
npm start -- --sources jzg,ug,pg,pfb,kino,escapetime --days 5
npm start -- --sources escapetime --offline fixtures --from 2026-12-01 --days 5
```

Limit 200 zapytań HTTP na źródło pozostaje zachowany. Standardowo brak limitu liczby rekordów; opcjonalny `--max-events` nadal działa. Pozostałe źródła i domyślna lista `jzg,ug,pg` są niezmienione.
