# Walidacja wydania 1.2.1 po audycie ZIP

## Stan wejściowy

Zbadano pełny `planer-dnia-response-exact.zip`: 64 pliki, SHA256 w `AUDYT-ORIGINAL-MANIFEST.txt`.
Wersja 1.2.0 przechodziła 97 testów — nie oznaczało to jednak, że jej test gotowości
wykrywa brak połączeń; pominięte scenariusze zostały odtworzone.

## Sprawdzone polecenia

- `tsc -p tsconfig.json` — PASS (globalny TypeScript 5.8.3, Node 22.16.0).
- `node --test tests/*.test.mjs` — **106/106 PASS**.
- 240 dodatkowych deterministycznych planów fuzz (offline) — PASS, budżety i czas.
- JSON Schema `schemas/plan-response.schema.json` sprawdzony z przykładem przez `jsonschema` 4.26.0 — PASS.
- `docker-compose.yml` — poprawna składnia YAML, ale nie uruchomiony kontener.
- Archiwum wejściowe — poprawne CRC, brak zdublowanych i niebezpiecznych ścieżek.

## Ograniczenia

- Nie wykonano testu live OTP + Docker + aktualny GTFS na Windowsie ani w tej maszynie.
- Testy adaptera OTP korzystają z kontrolowanych odpowiedzi, nie z faktycznych kursów ZTM.
- Zmiana wewnętrznego limitu kandydatów to kompromis wydajności i pełności wyszukiwania.
- `start.cmd` nie został uruchomiony w Windows CMD. Zapisany jest w CRLF i ASCII.

Zobacz `AUDIT.md` i `AUDYT-ORIGINAL-MANIFEST.txt` po szczegóły wszystkich ustaleń.
