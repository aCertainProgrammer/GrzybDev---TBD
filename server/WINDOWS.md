# Start na Windowsie

Dodatek do projektu planer-dnia-transport. Nie zmienia logiki planera, kontraktu API ani istniejacych skryptow npm.

## Wymagania

Node.js z npm (kontrakt projektu: 20+, zalecana wspierana wersja LTS), Docker Desktop uruchomiony w trybie kontenerow Linux oraz internet do pierwszej instalacji/pobierania danych.

Polecenia ponizej uruchamiaj w PowerShell lub CMD, w katalogu zawierajacym package.json, docker-compose.yml i start.cmd. Skrypt przechodzi do swojego katalogu; obsluguje tez sciezki ze spacjami. Nie wymaga make, Git Basha ani zmiany polityki wykonywania skryptow PowerShell. Wywoluje npm.cmd, nie npm.ps1.

## Pierwsze uruchomienie

Uruchom Docker Desktop, a nastepnie:

```powershell
.\start.cmd setup
```

Polecenie:

1. Sprawdza Node/npm, Docker Compose i dostepnosc demona Docker.
2. Kopiuje .env.example do .env tylko wtedy, gdy .env jeszcze nie istnieje.
3. Wykonuje npm install.
4. Pobiera dane, gdy brakuje otp/data/ztm.gtfs.zip lub otp/data/pomorskie.osm.pbf. Istniejacy skrypt data:download pobiera wtedy oba zbiory i kopiuje konfiguracje z otp/config. Gdy oba zbiory istnieja, setup je zachowuje, ale aktualizuje trzy pliki konfiguracyjne w otp/data na podstawie otp/config. Zrob kopie wlasnych modyfikacji otp/data/*-config.json przed setup.
5. Buduje obraz OTP, zatrzymuje poprzednia instancje OTP i buduje graf.
6. Uruchamia OTP, sprawdza jego gotowosc przez GraphQL i uruchamia npm run serve.

Setup zawsze przebudowuje graf. Uzywaj go przy pierwszej instalacji, uszkodzonym/brakujacym grafie albo po aktualizacji rozkladow. Nie jest potrzebny przy kazdym starcie.

Przy braku RAM sprawdz ustawienia Docker/WSL oraz OTP_HEAP w .env. Domyslnie projekt ustawia sterte Javy na 6g; potrzebna jest dodatkowa pamiec dla systemu i innych procesow. Mniejszy limit nie gwarantuje, ze regionalny graf da sie zbudowac.

## Kolejne uruchomienia

```powershell
.\start.cmd
```

To samo co .\start.cmd start. Nie pobiera map ani rozkladow i nie przebudowuje grafu. Brak grafu daje komunikat, aby wykonac setup. Brak lokalnego kompilatora TypeScript powoduje npm install. Gdy zaleznosci w package.json sie zmienia, uruchom npm.cmd install ponownie.

Przy domyslnym .env aplikacja dziala pod http://localhost:3000. OTP: http://localhost:8080/otp/gtfs/v1. Faktyczny adres backendu jest wypisywany w terminalu i zalezy od API_HOST/API_PORT.

Backend dziala na pierwszym planie, a OTP w kontenerze w tle. Ctrl+C zatrzymuje backend; gdy CMD pyta o zakonczenie zadania wsadowego, potwierdz. OTP zatrzymuje sie osobno poleceniem stop. Zamkniecie konsoli backendu nie zatrzymuje kontenera.

## Pozostale polecenia

| Polecenie | Dzialanie |
| --- | --- |
| `.\start.cmd server` | Tylko backend Node: npm run serve. Wymaga zainstalowanych zaleznosci; nie uruchamia ani nie sprawdza OTP. |
| `.\start.cmd stop` | Zatrzymuje kontener OTP. Nie usuwa map, grafu ani .env. Nie zatrzymuje osobnego procesu Node. |
| `.\start.cmd logs` | Pokazuje ostatnie logi OTP i sledzi nowe. Ctrl+C konczy podglad. |
| `.\start.cmd check` | Istniejacy test rzeczywistych zapytan routing:check; wymaga uruchomionego OTP. |
| `.\start.cmd help` | Pomoc. |

W tym projekcie npm start nadal uruchamia planer w konsoli, a NIE serwer HTTP. Skrypt celowo uzywa npm run serve.

## Makefile

Dla GNU Make zainstalowanego na Windowsie:

```powershell
make setup
# Po zakonczonej konfiguracji, przy nastepnych uruchomieniach:
make start
```

Dostepne takze: make server, make stop, make logs, make check, make help. Domyslne make jest rownowazne make start. Makefile jawnie uzywa cmd.exe i nie jest Makefile'em dla Linuksa/WSL. Nie wymaga skladni Bash ani powershell.exe. Przy komunikacie 'make is not recognized' uzyj start.cmd, nie musisz instalowac make.

## Kontrola gotowosci

scripts/wait-for-otp.mjs czyta .env i odpytuje GraphQL o agencje ORAZ zaimportowane linie z GTFS. Samo otwarcie portu / uruchomienie kontenera nie wystarcza. Bledy HTTP, GraphQL, pusta lista agencji, pusta lista linii i brak polaczenia powoduja ponowienie zapytania. Po przekroczeniu limitu start konczy sie bledem i pokazuje logi OTP; backend nie jest wtedy uruchamiany.

Domyslny limit sprawdzania gotowosci to 900 sekund, nie jest to prognoza czasu uruchomienia. Zmienna OTP_WAIT_TIMEOUT_SECONDS pozwala go zmienic, np. dopisujac do .env:

```dotenv
OTP_WAIT_TIMEOUT_SECONDS=1200
```

Jesli zmieniasz OTP_PORT, zmien tez port w OTP_URL. Istniejacy backend i kontrola gotowosci czytaja OTP_URL; nie wyliczaja go automatycznie z OTP_PORT.

Gotowosc GraphQL, agencje i linie NIE gwarantuja kursow na wybrana date. `start.cmd check` wymaga spaceru oraz polaczenia z odcinkiem TRAM w przykladowym zapytaniu i sprawdza zakres dat GTFS, gdy sa metadane. Nie gwarantuje dostepnosci, cen ani wszystkich kursow.

## Aktualizacja rozkladu

```powershell
npm.cmd run data:refresh
.\start.cmd setup
```

Pierwsze polecenie pobiera aktualny GTFS. Drugie przebudowuje graf i uruchamia uslugi. Samo setup z istniejacymi danymi nie odswieza rozkladu. Przed przebudowa zatrzymaj poprzedni backend (Ctrl+C), aby nie bylo konfliktu portu i zapytan do zatrzymanego OTP.

## Weryfikacja dodatku

Po audycie uruchomiono 106/106 testow na Linuxie z Node.js 22.16.0 i TypeScript 5.8.3. Testy gotowosci, transportu i serwera uzywaja kontrolowanych odpowiedzi, nie rzeczywistego OTP. Nie testowano polecen CMD bezposrednio w Windowsie.

Nie wykonano start.cmd na Windowsie ani pelnego startu Docker/OTP na rzeczywistym grafie. Pliki CMD przygotowano z zakonczeniami linii CRLF i bez znakow spoza ASCII. Nie oznaczamy testow na Linuxie jako potwierdzenia end-to-end na Windowsie.

## Dokumentacja dostawcow

- Docker Desktop na Windows: https://docs.docker.com/desktop/setup/install/windows-install/
- Gotowosc uslug w Compose: https://docs.docker.com/compose/how-tos/startup-order/
- Zapis i odczyt graph.obj: https://docs.opentripplanner.org/en/v2.8.0/Basic-Tutorial/
