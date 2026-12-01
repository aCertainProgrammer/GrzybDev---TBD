# Adapter Polskiej Filharmonii Bałtyckiej (`pfb`)

Dodatek do wersji JZG + UG + PG z limitami 200. Adapter korzysta z przesłanego repertuaru i dziewięciu podstron. Nie zmienia parserów poprzednich źródeł.

## Uruchomienie

```bash
npm install
npm run check
npm start -- --sources jzg,ug,pg,pfb --days 5
```

Tylko Filharmonia, do osobnego pliku:

```bash
npm start -- --sources pfb --days 5 --output data/events-pfb.json
```

Bez flagi `--sources` nadal uruchamiają się **jzg,ug,pg**, tak jak przed aktualizacją. PFB jest włączane jawnie. GAK pozostaje wyłączony. Trzy dotychczasowe limity nadal wynoszą 200; PFB ma niezależny budżet, jak każde inne źródło. Okno 5 dni obejmuje dzisiaj i 4 następne dni kalendarzowe w Europe/Warsaw.

Test na przesłanych HTML-ach, bez sieci:

```bash
npm start -- --sources pfb --offline fixtures --from 2026-12-01 --days 5 --output data/events-pfb.offline.json
```

Domyślny silnik to Cheerio 1.0.0, już obecny w zależnościach projektu. Nie dodano nowych pakietów. Opcjonalny silnik Python/BeautifulSoup pozostaje dostępny przez `--engine python` po instalacji `requirements-optional.txt`.

## Struktura HTML i reguły

| Pole | Źródło |
|---|---|
| Karty repertuaru | `#eb-events .eb-event-container` |
| Link i tytuł karty | `h2 a.eb-event-title` |
| Data i godzina karty | `.eb-event-date-info` |
| Cena karty | `.eb-individual-price` |
| Miejsce karty | `.eb-event-information div.clearfix:has(> i.fa-map-marker)` |
| Tytuł szczegółów | `#eb-event-page h1.eb-page-heading` |
| Data, cena, miejsce, kategorie | Wiersze `.eb-event-property` i ich etykiety |
| Właściwy opis | `#eb-event-page .eb-description-details` |
| Następna strona | Rzeczywisty odnośnik `.pagination a[href]`, np. `?layout=timeline&start=10` |

Pierwszeństwo ma **tabela informacji o wydarzeniu**, następnie odpowiadająca mu karta repertuaru. Opis może uzupełnić jawnie oznaczony termin lub czas trwania, ale daty z biografii i czasy poszczególnych utworów nie są terminami koncertu. Konflikt dat/godzin nie tworzy kombinacji początku z jednej informacji i końca z drugiej.

### Odwołanie, wyprzedanie i rejestracja

- Odwołany termin ma odrzucenie `EVENT_CANCELLED`. Przykład: Harfa, ID 2060, 1 grudnia o 09:15. Zaproszenie w opisie na 11:15 nie tworzy dodatkowego rekordu: drugi termin ma własne ID 2061.
- `Wyprzedany` pozostaje w katalogu z tagiem `wyprzedane`, oryginalnym tekstem ceny oraz powiadomieniem `SOLD_OUT`. Nie jest to zapewnienie dostępności biletu; planer powinien uwzględniać ten tag.
- `Nie akceptujemy już rejestracji...` daje tag `rejestracja zakończona` i powiadomienie `REGISTRATION_CLOSED`, a nie odrzucenie jako odwołany koncert.
- `Bilety u org.` oznacza `amount_pln: null`, nie 0. Adapter nie odwiedza zewnętrznych sprzedawców biletów.

### Lokalizacja i brakujące dane

Znane sale z przesłanego repertuaru: Koncertowa, Kameralna, nad Motławą, Biała i Dębowa. Dopiero jawne wskazanie jednej z tych sal pozwala powiązać ją z adresem PFB obecnym w bloku kontaktowym strony: `ul. Ołowianka 1, 80-751 Gdańsk`. Sama stopka bez miejsca wydarzenia nie wystarcza. Nieznana sala nie dostaje automatycznie tego adresu. Miejsca spoza tego zestawu wymagają potwierdzenia Gdańska w polu lokalizacji.

Nazwa sali jest zachowana w `location.name`. Współrzędne, dzielnica i udogodnienia pozostają `null`, jeżeli nie są potwierdzone. Dla rozpoznanych sal `is_indoor` wynosi `true`. Nie używamy widżetów dostępności strony jako dowodu dostępności budynku.

Czas `ok. 45 min` zapisujemy jako `duration_minutes: 45` wraz z tagiem `czas trwania orientacyjny` i powiadomieniem `APPROXIMATE_DURATION`; nie wyliczamy z niego dokładnej godziny zakończenia. Dokładny, jawny czas całego wydarzenia pozwala obliczyć koniec. Nie sumujemy fragmentów programu typu `[5’]`, `[23’]`, `Przerwa [20’]` w rzekomo dokładny czas koncertu.

Informacja, że jeden bilet obejmuje dziecko i opiekuna, zostaje w `cost.display`. Opłata operatora bez podanej kwoty nie jest zgadywana.

### Pobieranie i raporty

Zachowano wspólny mechanizm timeoutów, retry, robots.txt, cache i pasków postępu. Dopuszczono wyłącznie nowy origin `https://www.filharmonia.gda.pl`. Każdy klient nadal jest ograniczony do swojego origin; przekierowania do sprzedawców i innych domen są blokowane.

Paginacja korzysta z linków obecnych w HTML; nie zgaduje API. Raport informuje o braku kolejnej zapisanej strony, powtórzeniach stron, błędach pobrania i osiągniętych limitach. Brak podstrony pozwala odzyskać rekord z właściwej karty tylko z zachowaniem obowiązkowej daty i potwierdzonego miejsca. `--no-listing-fallback` wyłącza takie odzyskiwanie.

Wydarzenia poza zakresem są zliczane w `outside_window`, a nie dodawane do odrzuceń. Wcześniejsze reguły UG/PG pozostają bez zmian.

## Wynik testu na przesłanych plikach

Dla 1–5 grudnia 2026: 10 kart, 9 plików szczegółów, **9 rekordów wynikowych**. Odwołana Harfa jest odrzucona; 8 aktywnych podstron odczytano, a warsztaty dla seniorów (ID 2107) odzyskano wyłącznie z karty. Ten wynik obejmuje oznaczony jako wyprzedany koncert Bohdana Lutsa.

Repertuar ma następną stronę, której nie przesłano, więc przebieg offline jest jawnie niepełny (`collection_complete: false`). Nie jest to świeże pobranie z internetu ani pełny kalendarz Filharmonii.

Przykłady: `data/events.pfb.offline.json`, `data/events.pfb.offline.report.json`, `data/events.pfb.offline.rejected.json`.

## Zakres zmian i weryfikacja

Nowy kod znajduje się wyłącznie w `src/pfb/{dom,parser,runner}.ts`. W starym kodzie zmieniono tylko punkty rejestracji:

- `src/multi-runner.ts`: identyfikator/URL/wywołanie adaptera `pfb`.
- `src/http.ts`: dopuszczenie nowego origin bez rozszerzania uprawnień starych klientów.
- `src/main.ts`: pomoc CLI; domyślne źródła bez zmian.
- `src/index.ts`: dodatkowe eksporty adaptera.

Nie zmieniono parserów JZG/UG/PG, deduplikacji, listy dzielnic, dat, cen, limitów, konfiguracji sal poprzednich źródeł ani ich starych testów. `fixtures/pfb/legacy-sha256.json` zawiera sumy SHA-256 28 zachowanych plików kodu/testów/konfiguracji. `fixtures/pfb/manifest.json` identyfikuje 10 nowych, oryginalnych HTML-i.

81 rekordów poprzednich źródeł porównano pole po polu z wynikiem z poprzedniego ZIP-a: bez zmian. Testy nowego adaptera: `tests/pfb.test.ts`. Szczegóły wykonanej weryfikacji i ograniczenia: `PFB_VERIFICATION.json`.

Nie zweryfikowano pobierania na żywo ani uruchomienia Cheerio w tym środowisku: pobranie zależności npm nie powiodło się z `EAI_AGAIN`. Kompilacja korzystała z rzeczywistego lokalnego TypeScript i typów Node; testy HTML z istniejącego silnika Python/BeautifulSoup. Przykłady HTTP w testach to kontrolowane odpowiedzi, nie serwery produkcyjne.
