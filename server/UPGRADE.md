# Aktualizacja do 1.2.0 - bez ponownego budowania OTP

Dodatek `planer-response-patch.zip` rozpakuj bezposrednio do katalogu projektu,
obok package.json i start.cmd. Potwierdz nadpisanie plikow. Nie tworz dodatkowego
podkatalogu wewnatrz projektu. Zachowaj swoje .env, wydarzenia i otp/data.

1. Zatrzymaj backend przez Ctrl+C.
2. Nadpisz pliki z dodatku.
3. Gdy OTP dziala, wykonaj w terminalu VS Code:

   npm run serve

   Alternatywnie: .\start.cmd server
   Gdy OTP jest zatrzymany: .\start.cmd

Nie uruchamiaj setup tylko z powodu tej aktualizacji. Nie zmieniono Dockerfile,
konfiguracji grafu ani API OTP. Nowe zaleznosci nie sa potrzebne.
Nie kasuj .env ani otp/data. Pelna paczka takze nie zawiera tych prywatnych danych.

Test z drugiego terminala:

curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"

Odpowiedz 200 zawiera tylko hash, weather, summary i timeline. Alternatywy
transportu sa nadal w POST /api/transport/options. Dokladne pola i zasady null
sa w docs/response-contract.md; schemat w schemas/plan-response.schema.json.

Poprawki Windows z poprzednich wiadomosci sa dolaczone: automatyczne szukanie
docker.exe (takze instalacji per-user), start.cmd doctor oraz downloader
uzywajacy systemowego curl. Bez node_modules, map, grafu OTP i prywatnego .env.

## Zmiany audytu 1.2.1

Poprawka `planer-audit-patch.zip` nie zawiera `.env`, `otp/data`, `node_modules` ani `data/events.json`. Nie zmienia juz zbudowanego grafu. Zatrzymaj tylko backend Node przez Ctrl+C, nadpisz pliki z poprawki i uruchom `npm run serve`, a gdy OTP jest zatrzymany — `start.cmd`.

Po aktualizacji uruchom `start.cmd check`: sam napis `OTP GraphQL ready` nie gwarantuje dzialania rozkladow. Nowe `check` wymaga faktycznej trasy pieszej i tramwajowej (oraz zgodnosci dat feedu, jesli dostepne sa metadane). Jesli test oblewa, zobacz `AUDIT.md` i odswiez GTFS + przebuduj graf.

Nowa *czysta instalacja* uzywa pustego `data/events.json`, aby nie prezentowac niezweryfikowanego przykladu jako prawdziwego eventu. Zapisz tam dane scrapera. Jesli w swoim `.env` masz `EVENTS_FILE=examples/events.json`, pozostaje on bez zmian i serwer wypisze ostrzezenie.
