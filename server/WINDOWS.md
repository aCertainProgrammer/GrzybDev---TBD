# Uruchamianie na Windows / VS Code — v1.3.0

Pracuj w CMD albo PowerShell w katalogu z `package.json`, `start.cmd` i `docker-compose.yml`. Wymagane: Node.js 20+, npm, Docker Desktop w trybie kontenerów Linux.

**Pierwsze uruchomienie**, gdy brakuje grafu OTP:

```cmd
.\start.cmd setup
```

**Kolejne uruchomienia** (dane prawdziwe wskazane przez EVENTS_FILE w `.env`):

```cmd
.\start.cmd
```

**Test 85 fikcyjnych rekordów DEMO bez zmiany `.env`:**

```cmd
.\start.cmd demo
```

Ta opcja ustawia lokalnie `EVENTS_FILE=examples/events.json`, po czym uruchamia OTP i backend. Zwrócone wydarzenia zawierają oznaczenia DEMO i nie są prawdziwymi ofertami. Nie używaj tego trybu do publicznego pokazu rzeczywistych wydarzeń.

**Kiedy OTP działa w Dockerze:**

```cmd
npm run serve
```

Komenda `npm start` jest teraz równoważna `npm run serve`. Po zmianie JSON z wydarzeniami zrestartuj Node (`Ctrl+C`, uruchom ponownie).

W drugim terminalu:

```cmd
curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"
```

Tylko ten endpoint udostępnia backend. `GET /` i inne ścieżki zwracają 404 JSON. Jeżeli otrzymujesz `503 NO_EVENTS_LOADED`, sprawdź `.env` → `EVENTS_FILE` oraz zawartość pliku; podmiana `examples/events.json` sama nie zmienia aktywnego źródła. Jeżeli `503 GTFS_DATE_UNAVAILABLE`, odśwież GTFS i przebuduj graf OTP, albo wybierz datę objętą aktualnym rozkładem.

Polecenia pomocnicze:

| Komenda | Działanie |
| --- | --- |
| `.\start.cmd doctor` | Sprawdza Docker i kontenery Linux |
| `.\start.cmd check` | Sprawdza trasowanie OTP przez skrypt konsolowy |
| `.\start.cmd logs` | Logi OTP |
| `.\start.cmd stop` | Zatrzymuje kontener OTP |
| `.\start.cmd server` | Uruchamia tylko backend Node |
| `.\start.cmd demo` | Uruchamia z **fikcyjnymi** danymi testowymi |

Pamiętaj: pierwszy start `setup` pobiera duże pliki OSM/GTFS i buduje graf; nie trzeba robić tego po aktualizacji samego backendu. `Ctrl+C` zatrzymuje Node, a OTP w Dockerze zatrzymuje się osobno.

Wykonano testy Node/TypeScript na Linuxie; nie było możliwości przetestowania samego pliku `.cmd` i Twojej instancji Docker Desktop na Windows.
