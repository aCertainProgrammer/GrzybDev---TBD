# Gdańsk: scraper Jestem z Gdańska

Wersja **2.1.0**: samodzielny scraper tylko dla `jestemzgdanska.pl`, z postepem w terminalu i twardymi limitami 30. **Nie uruchamia GAK ani UG i nie wysyla zapytan do ich domen.** Zawiera dotychczasowe reguly laczenia listy ze szczegolami oraz priorytet sidebara.

## Postep i limit 30

`npm start -- --days 5` pokazuje etapy listy, pobierania i parsowania szczegolow, walidacji oraz zapisu. W terminalu pasek odswieza sie w miejscu; przy przekierowaniu do pliku lub w CI zapisuje zwykle wiersze bez sekwencji ANSI. Podaje licznik podstron, liczbe eventow, bledow sieci i rekordow odzyskanych z listy, czas od uruchomienia oraz aktualna czynnosc. Oczekiwanie na serwer, retry, limit tempa i odczyt cache sa widoczne. Procent dotyczy aktualnego etapu, nie calej witryny.

**Znaczenie limitow:**

- Maksymalnie **30 wynikowych rekordow Event z adresu zrodla/listy**. Tutaj istnieje tylko jeden adres zrodla: `https://jestemzgdanska.pl/pl/wydarzenia`, wiec caly `events.json` ma najwyzej 30 rekordow. Osobne seanse i podwydarzenia licza sie osobno. Limit jest nakladany po walidacji i deduplikacji; odrzucone rekordy nie zuzywaja limitu.
- Maksymalnie **30 kart wydarzen / podstron szczegolow** do przetworzenia. Po uzyskaniu 30 poprawnych rekordow scraper zatrzymuje petle, bez pobierania reszty szczegolow. Jezeli jedna podstrona zawiera np. 40 seansow, wynik zawiera najwyzej 30.
- Dodatkowo maksymalnie **30 wywolan pobrania stron wydarzen lacznie z uzupelnianiem godzin przez `dataFiltra`**. Po wyczerpaniu budzetu pozostaje odczyt juz pobranej karty; nieznane konce maja `null`. Zapytania do listy, formularza filtrowania i `robots.txt` nie wchodza do tego budzetu. Retry pojedynczego wywolania moze ponownie pobrac ten sam URL.

Limit nie jest bledem parsera. Raport ma `limits`, `stop_reason`, `event_limit_reached`, `events_omitted_by_limit`, `source_events_processed`, `source_events_unprocessed` i `detail_requests`. Zatrzymanie przed koncem daje `collection_complete: false`. `events_omitted_by_limit` liczy tylko juz sparsowane rekordy ponad limit; nie udaje znajomosci zawartosci niepobranych stron.

Jest to **ograniczona probka w kolejnosci kart listy**, posortowana chronologicznie po zebraniu, a nie gwarantowane 30 najwczesniejszych wydarzen calego serwisu. Jedna podstrona z licznymi seansami moze wypelnic znaczna czesc limitu. Dni pozostaja ograniczone do wybranego okna. Priorytety pol i parsowanie podwydarzen nie zmienily sie.

```bash
# Domyslnie: postep auto, 30 rekordow, 30 kart, Gdansk, 5 dni
npm start -- --days 5

# Mniejszy limit (1..30); --max-events jest aliasem --max-events-per-url
npm start -- --days 5 --max-events-per-url 15 --max-details 20

# Czytelne logi bez animacji
npm start -- --progress plain

# Bez paskow (koncowe podsumowanie JSON nadal jest wypisywane)
npm start -- --no-progress

# Rozdzielenie podsumowania i logow bez komunikatow samego npm:
node dist/src/main.js --days 5 > summary.json 2> progress.log
```

Wartosci powyzej 30 sa odrzucane przed pobieraniem. Postep trafia do **stderr**, a koncowe podsumowanie JSON do **stdout**. Nie potrzeba dodatkowej biblioteki do paskow.

## Uruchomienie

Wymagany Node.js >=20.11. Nie potrzeba kluczy API ani pliku `.env`.

```bash
cd gdansk-jzg-scraper
npm install
npm run check
npm start -- --days 5
```

W ZIP-ie jest również skompilowany katalog `dist/`. Po zmianie kodu: `npm run build`.

Domyślnie pobierany jest Gdańsk na **5 dni kalendarzowych: dzisiaj + 4 kolejne dni**, w strefie `Europe/Warsaw`. Dla 1 grudnia 2026 jest to 1–5 grudnia. Nie usuwamy automatycznie wydarzeń z wcześniejszych godzin dzisiejszego dnia; to filtr planera, nie błąd datowania.

```bash
npm start -- --from 2026-12-01 --days 5
npm start -- --days 5 --output ../backend/data/events-jestemzgdanska.json
npm start -- --days 5 --no-subevents
npm start -- --days 5 --no-hydrate
npm start -- --help
```

## Pliki wynikowe

Dla domyślnego `--output data/events.json`:

- `data/events.json`: bezpośrednio tablica poprawnych wydarzeń.
- `data/events.report.json`: statystyki, kompletność pobrania, ostrzeżenia i pochodzenie pól.
- `data/events.rejected.json`: powody pominięcia całego wydarzenia lub podwydarzenia.
- `data/cache/`: udane odpowiedzi GET, domyślnie ważne jedną godzinę. `--cache-hours 0` wyłącza ich odczyt.

Zapis tablicy jest atomowy. Blokada `events.json.lock` zapobiega równoległemu zapisowi do tego samego pliku. Po zabiciu procesu usuń pozostawioną blokadę dopiero po upewnieniu się, że proces już nie działa. Błąd pobrania początkowej listy nie nadpisuje poprzedniego wyniku; raport zawiera `wrote_output: false`. Backend powinien sprawdzać raport, a nie traktować poprzedniego pliku jako świeżego.

## Kolejność danych: sidebar > karta na liście > opis

Priorytet dotyczy **konkretnego pola i konkretnego terminu**, a nie całego dokumentu naraz.

Sidebar podaje 07:00–23:00, opis 11:00–20:00: zostaje 07:00–23:00, a rozbieżność trafia do raportu. Jeżeli dla kolejnego dnia sidebar podaje tylko 07:00, a opis 11:00–20:00, nie tworzymy hybrydy 07:00–20:00. Koniec pozostaje `null` lub jest uzupełniany przez pobranie podstrony dla tej daty.

Brak danych w sidebarze nie blokuje odzyskania ich z karty lub jednoznacznego, lokalnego fragmentu opisu. Nie przeszukujemy całego HTML-a w poszukiwaniu przypadkowych godzin: nawigacja, stopka i polecane wydarzenia nie są danymi analizowanego wydarzenia.

### Główna lista

Karty `article.postbox-2__item` są przetwarzane osobno. Pobieramy pełny tytuł, datę i miejsce z `aria-label`, tagi z `.tagcloud`, adres z linku mapy i jawne ikony udogodnień. Tytuł widoczny na karcie bywa ucięty. Nie kopiujemy dzielnic z sąsiedniej karty. Połączenie z detalem odbywa się po numerycznym ID z URL, nie po tytule.

`00:00` z listy traktujemy jako godzinę niepotwierdzoną. Jawna północ w sidebarze pozostaje prawidłową godziną. `dataFiltra` w URL nie jest datą wydarzenia.

Mechanizm pobierania kolejnych kart pochodzi ze skryptu załączonej strony: formularz `fFiltry` jest wysyłany metodą POST do względnego `n-filtruj-wydarzenia`, z `iDataOd`, `iDataDo` i flagą `pokazWszystkie`. Endpoint jest odczytywany z HTML, nie zgadywany. Utrzymujemy cookies sesji. Jeżeli filtrowanie lub rozszerzenie listy zawiedzie, raport oznacza wynik jako niepełny.

### Terminy

- Każda data pozostaje powiązana ze swoją godziną. Nie tworzymy iloczynu wszystkich dat i godzin.
- Ukryte wpisy `#listaDat` są czytane bez wykonywania JavaScriptu. Duplikaty terminów są usuwane.
- Jawny codzienny harmonogram warsztatów z opisu uzupełnia dni bez godzin.
- Dokładny czas trwania może wyznaczyć koniec konkretnego seansu. Czas rundy, przerwy lub zapisów nie jest czasem trwania wydarzenia.
- Godziny dostępności nie oznaczają czasu wizyty. Dwugodzinna wycieczka dostępna 09:00–18:00 nie staje się dziewięciogodzinną aktywnością ani potwierdzonym wejściem 09:00–11:00.
- Sam wielodniowy zakres jest zachowywany jako **jeden rekord `date_range`**. Nie generujemy rzekomych codziennych wizyt. Jego przedział musi przecinać okno zapytania. Graniczne godziny źródła są w audycie, a dzienne godziny pozostają `null`.
- W trybie live brakujące końce okien dostępności mogą zostać odczytane z ponownego pobrania `dataFiltra=YYYY-MM-DD`. Akceptujemy wynik tylko wtedy, gdy główna data zwróconego sidebara odpowiada żądaniu. Nie kopiujemy końca z pierwszego dnia.

### Zagnieżdżone wydarzenia

Parser sekcji `W programie:` rozpoznaje nazwę atrakcji, jawne listy dni, zakresy dni oraz godziny. Rok pochodzi z jednoznacznych dat rodzica. Błędny podpunkt nie usuwa rodzica ani poprawnych podpunktów. Trudne podwydarzenia mogą zostać pominięte. `--no-subevents` wyłącza to rozwijanie.

Rekordy dzieci mają `parent_id: "jzg_<ID źródła>"`. Jest to identyfikator **rodziny rekordów**, nie ID jednego wiersza w bazie. Planer powinien unikać proponowania rodzica i jego podwydarzenia jako dwóch niezależnych atrakcji.

## Data i lokalizacja są wymagane

Nie zapisujemy wydarzenia, jeżeli po połączeniu dostępnych danych brakuje prawidłowej daty lub fizycznej lokalizacji. Sama dzielnica nie wystarcza: potrzebny jest adres, nazwa miejsca lub współrzędne oraz potwierdzenie Gdańska.

Lista 35 dzielnic jest w `src/location.ts`; uwzględnia m.in. Aniołki i Śródmieście oraz aliasy i zapis bez polskich znaków. Sąsiednie miasta wymienione w lokalizacji mają pierwszeństwo przed mylącym tagiem dzielnicy. Nie wnioskujemy miasta z samego tytułu ani nazwy organizatora.

Dla czterech miejsc bez dzielnicy w dostarczonej liście jest osobny, edytowalny `config/venues.json`: Kino Kameralne Cafe, I Like Chopin, Scena Teatralna w Domu Technika NOT i Stary Maneż. **To dodatkowy rejestr miejsc zweryfikowany w oficjalnych źródłach, nie dane odczytane z załączonych HTML-i.** Każdy wpis ma adres źródła i datę sprawdzenia. Rejestr może uzupełnić adres i potwierdzić miasto, nigdy daty, ceny ani godziny. Uzupełnienie jest oznaczone w audycie. Nowe potwierdzone miejsca można dodawać do tego pliku albo wskazać własny przez `--venues`.

Nie uznajemy prostokąta na mapie za granicę miasta. Nieznane miejsce bez potwierdzenia Gdańska otrzymuje `CITY_UNCONFIRMED`; nie jest arbitralnie przypisywane do miasta. GPS jest pobierany wyłącznie z inicjalizacji mapy powiązanej z ID analizowanego wydarzenia, nie z domyślnego środka mapy lub pozycji użytkownika.

Brak ceny, godziny końca, GPS, zdjęcia czy informacji o windzie **nie odrzuca** wydarzenia. Nieznane dane to `null`. Cena „od 89 zł” zachowuje tekst, lecz nie staje się dokładną ceną 89 zł. Ogólny symbol dostępności nie implikuje windy ani dostępnej toalety.

## Kontrakt dla backendu

Zachowane są pola Event z README projektu. Rozszerzenia:

| Pole | Znaczenie |
|---|---|
| `id` | Stabilne ID wystąpienia, a nie tylko wydarzenia źródłowego. |
| `event_date` | Potwierdzona data `YYYY-MM-DD`, także przy nieznanej godzinie. |
| `event_end_date` | Koniec wielodniowego zakresu, gdy taki podaje źródło. |
| `schedule_type` | `fixed`, `availability`, `date_range`, `unknown`. |
| `duration_minutes` | Znany czas trwania; dla dostępności nie jest liczony jako cały dzień otwarcia. |
| `parent_id` | Opcjonalny identyfikator rodziny zagnieżdżonych atrakcji. |

`start_date_time` i `end_date_time` to `DD.MM.YYYY HH:mm` lub `null`. Planer nie powinien bez dodatkowych reguł umieszczać `date_range` lub `unknown` w ścisłym harmonogramie. Znana godzina rozpoczęcia bez końca to poprawny rekord bazy, ale nie wystarczająca informacja do obliczenia bezkolizyjnego planu.

Kod można importować przez `dist/src/index.js`. Eksportuje `collect`, `HtmlExtractor`, `HttpClient`, `parseListing`, `parseEvent`, `makeWindow` i typy TypeScript. `collect` zwraca `{ events, report, rejected }`; adaptery innych źródeł pozostają niezależne.

## Powtarzalny test na dostarczonych HTML-ach

```bash
npm run offline

# Tylko karty, dla ktorych istnieje zapisany detal; limit 30 nadal obowiazuje:
npm start -- --offline fixtures --from 2026-12-01 --days 5 \
  --no-listing-fallback --output data/ten-fixtures.json
```

Na dostarczonej kopii listy i podstron przebieg domyslny daje **30 rekordow**: przetworzono 5 z 21 kart, uzyto 3 zapisanych detali i 2 razy danych karty. Po osiagnieciu limitu pozostale podstrony nie sa przetwarzane. Brak odrzucen nie oznacza pelnego kalendarza; raport pokazuje `stop_reason: "event_limit"` oraz `collection_complete: false`. To wynik offline, nie nowego pobrania na zywo.

Wczesniejsza wersja 2.0 zapisywala 76 rekordow dla wszystkich kart. Ta wersja celowo nie odtwarza tamtego wyniku: obowiazuje nowy limit 30. Dziesiec rzeczywistych plikow nadal jest objetych oddzielnymi testami parsera, bez zmieniania regul priorytetu i normalizacji. `fixtures/manifest.json` zachowuje oryginalne nazwy plikow.

## Weryfikacja i alternatywny silnik DOM

Domyslny silnik to **Cheerio**. Opcjonalny silnik Python/BeautifulSoup realizuje ten sam zestaw selektorow. Normalizacja, limity, filtrowanie, laczenie danych, walidacja i zapis dzialaja w TypeScript/Node.

```bash
# Opcjonalnie, gdy npm/Cheerio jest niedostepne:
python3 -m pip install -r requirements-optional.txt
node dist/src/main.js --offline fixtures --engine python --from 2026-12-01 \
  --progress plain --output data/events.offline.json
HTML_ENGINE=python npm run test:compiled
```

Dla wersji 2.1 wykonano kompilacje TypeScript oraz **89 testow: 89 zaliczonych, 0 bledow**, z `HTML_ENGINE=python`. Log: `verification/tests.log`. W tym sa nowe testy twardych limitow, wczesnego zatrzymania, budzetu uzupelniania godzin, postepu przy bledach, trybow TTY/log/off oraz zakazu pobierania GAK i UG (takze przez redirect). Testy sieciowe uzywaja kontrolowanych odpowiedzi, bez kontaktowania tych witryn.

Nie zweryfikowano pobierania na zywo ani uruchomienia Cheerio: proba instalacji zaleznosci npm w tym srodowisku zakonczyla sie bledem DNS `EAI_AGAIN`. Po `npm install` komenda `npm run check` kompiluje kod i uruchamia testy z Cheerio na docelowej maszynie. Zaktualizowany `dist/` jest dolaczony.

## Bezpieczne pobieranie

Kod sprawdza `robots.txt`, respektuje `Allow`, `Disallow` i `Crawl-delay`, stosuje timeout obejmujący pobranie treści, odstępy między zapytaniami i retry dla błędów przejściowych. 401/403 nie są obchodzone. Redirect do innej domeny jest blokowany. Treść skryptów ze stron jest tylko czytana, nigdy wykonywana. Brak lub błąd polityki robots, poza 404/410, blokuje pobieranie.

Przed wdrożeniem sprawdź regulamin i uprawnienie do automatycznego pobierania. Nie deklarujemy, że sam odczyt robots stanowi zgodę na każdy sposób wykorzystania treści. Używaj gotowego pliku w backendzie; nie uruchamiaj scrapera podczas każdej rozmowy z ElevenLabs.
