# Poprawka pobierania danych na Windows

Rozpakuj zawartosc ZIP-a do istniejacego katalogu projektu obok package.json.
Zastap scripts/download-data.mjs. Nie usuwaj pozostalych plikow w scripts/.
Skrypt nadal korzysta z istniejacego scripts/gtfs-info.mjs.
Nie wymaga zmiany package.json, Docker Desktop ani ustawien VS Code.

## Uruchomienie w terminalu VS Code (CMD lub PowerShell)

```text
.\start.cmd setup
```

Na Windows skrypt najpierw uzywa systemowego curl.exe. W logu pojawi sie:
`Download method: curl`.
Po niepowodzeniu probuje fetch z Node i pokazuje pelna przyczyne (cause/code).
Nie wylacza sprawdzania certyfikatow TLS. Nie usuwa poprzedniego pliku przy
nieudanym pobieraniu. Pliki sa pobierane do .part i sprawdzane przed podmiana.
GTFS podlega dotychczasowej walidacji struktury ZIP i metadanych. Dla OSM
sprawdzana jest sygnatura OSMHeader, nie integralnosc calej mapy.

Mozesz tez uruchomic samo pobieranie przez `npm run data:download`, a po jego
powodzeniu powtorzyc `.\start.cmd setup` w celu budowy grafu i startu.
Domyslnie pelne pobieranie odswieza oba pliki. Parametr --gtfs-only zachowuje
poprzednie dzialanie: odswieza tylko rozklad. To nie przebudowuje grafu OTP.

## Gdy nadal wystepuje blad

Zachowaj komunikat curl (np. curl: (6) lub curl: (60)) oraz cause/code z Node.
Sam tekst 'fetch failed' nie ustala przyczyny. Logi OTP nie wyjasniaja bledu
na etapie pobierania danych. Poprawka nie gwarantuje obejscia problemow DNS,
proxy, firewalla, certyfikatow lub niedostepnosci serwera.

Nie ustawiaj NODE_TLS_REJECT_UNAUTHORIZED=0 i nie uzywaj curl --insecure.
Jesli DOWNLOAD_METHOD jest ustawione w srodowisku, ma pierwszenstwo nad auto.
Dozwolone wartosci: auto, curl, fetch. Domyslna wartosc: auto.

## Weryfikacja poprawki

```text
node --test tests/download-data.test.mjs
```

12/12 testow na Linuxie z Node 22.16.0. Testy uzywaja sztucznego minimalnego
GTFS i kontrolowanych odpowiedzi; nie sa to prawdziwe kursy ZTM.
Sprawdzono wybor transportu, fallback, informacje o bledach, zapisywanie plikow,
walidacje i zachowanie poprzednich danych. Nie przeprowadzono uruchomienia
na Windowsie, pelnego pobrania danych z ZTM/Geofabrik ani startu Docker/OTP.

## Oficjalne zrodla

- GTFS: https://ckan.multimediagdansk.pl/pl/dataset/tristar/resource/30e783e4-2bec-4a7d-bb22-ee3e3b26ca96
- curl i certyfikaty: https://curl.se/docs/sslcerts.html
- Node error.cause: https://nodejs.org/api/errors.html#errorcause
