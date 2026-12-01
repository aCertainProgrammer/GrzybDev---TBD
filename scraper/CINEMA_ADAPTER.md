# Adapter kino: Trojmiasto.pl

Wlaczenie: `npm start -- --sources kino --days 5`.
Dotychczasowy domyslny wybor jzg,ug,pg pozostaje bez zmian.

## Selektory z przeslanych HTML-i

- Lista kin: `.favCinemas .favCinemasGroup` i `.favCinemasItem`.
- Cinema URL: link `favCinemasItem__content--name`, koncowka `-o<ID>.html`.
- Tytul/adres kina: `.objectName h1`, `.objectAddress__city`, `.objectAddress__street`.
- Lista filmow: `#schedule_list_box.scheduleList--movie-date > article.scheduleList__item`.
- Tytul/URL filmu: `a.scheduleMovieInfo__title`, koncowka `-f<ID>.html`.
- Dzien: `.scheduleSeance__row .scheduleSeance__month`, rok z input `days[]`.
- Seanse: `.scheduleSeanceList__item .scheduleSeanceList__hour`.
- Jezyk/format: `.scheduleSeanceList__item--param` oraz title ikon.
- Runtime filmu: `.movieContent__item:has(> .trm-clock)`.
- Pozostale metadane: pary `.movieContent__item--left/right`.
- Opis/obsada: nazwane sekcje `.movieInfoBox`, bez reklam, ocen i polecanych wydarzen.

## Dwa poziomy danych

`events.json` zachowuje poprzedni eksport. Czas filmu jest opisany tekstowo i uzywany
do wyliczenia konca bez reklam. Nie wracaja top-level `duration_minutes`, `event_date`
ani `schedule_type`.

W `events.report.json`, w zrodle `id: kino`, obiekt `cinema_catalog` zawiera:
- `cinemas`: wszystkie rozpoznane kina, miasto/grupa, URL, status pobrania i adres.
- `movies`: metadane wykorzystanych filmow, `runtime_minutes`, `age_min`, rezyser,
  scenariusz, premiery i `field_sources` wskazujace pochodzenie danych.
- `screenings`: powiazania ID aktywnosci z kinem, filmem, data, godzina i linkiem biletu.

## Konkretna przeslana migawka

23 pozycje na liscie kin: 13 jawnie gdanskich, 8 jawnie poza Gdanskiem,
2 plenerowe bez podanego miasta wymagaja sprawdzenia strony miejsca.
Zapisano tylko jedna podstrone kina, Helios Metropolia, oraz jeden film.
Kino pokazuje 24 karty filmow i 313 terminow w szerszym zakresie; okno 1-5 grudnia
2026 obejmuje 150 seansow 21 filmow, 163 terminy wypadaja poza okno.
20 filmow ma metadane z pasujacych kart strony glownej zamiast z nieprzeslanych podstron.

Podana godzina Asteriksa 04.12.2026 02:35 zostala zachowana dokladnie z HTML-a,
bez domyslnego poprawiania na godzine popoludniowa. Runtime 1 godz. 26 min daje
86 minut i wyliczony koniec 04:01. Dwa pozostale seanse w oknie: 04.12 13:45 i 05.12 14:30.
Zrodlo nie podaje ceny tych seansow, dlatego `amount_pln` pozostaje null.

Nie otwieramy linkow bilety.helios.pl ani filmweb.pl. Statyczne przyklady w katalogu
examples/ pochodza tylko z zalaczonych plikow, a nie z aktualnego pobrania na zywo.

## Utrzymanie starego kodu

Dotychczasowe parsery JZG, UG, PG, PFB oraz deduplikacja i obcinanie pol eksportu
pozostaja bez zmian. Podlaczenie obejmuje tylko rejestr zrodel, allowliste HTTP,
pomoc CLI i eksporty modulow. Nie ma nowych zaleznosci npm.
Testy usuniete zgodnie z prosba; npm run check wykonuje tylko TypeScript --noEmit.
