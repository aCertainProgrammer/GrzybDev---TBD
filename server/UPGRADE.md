# Aktualizacja do 1.3.0 — tylko JSON

1. Zatrzymaj backend (`Ctrl+C`). Nie usuwaj istniejącego grafu OTP.
2. Rozpakuj `planer-api-only-patch.zip` do folderu z `package.json` i `start.cmd`, nadpisując pliki. **Poprawka nie zawiera `.env`, `data/events.json` ani `otp/data`.**
3. Opcjonalnie usuń stary folder `public/`; w nowej wersji żaden plik z niego nie jest serwowany.
4. Zrób test: `.\start.cmd demo` — 85 fikcyjnych wydarzeń, tylko dla testów. Gdy OTP działa, możesz też w `.env` tymczasowo ustawić `EVENTS_FILE=examples/events.json` i użyć `npm run serve`.
5. Wyślij `curl.exe -X POST "http://localhost:3000/api/plan" -H "Content-Type: application/json" --data-binary "@examples/request.json"`.
6. Dla rzeczywistych danych wróć do `EVENTS_FILE=data/events.json`, wypełnij ten plik wydarzeniami ze scrapera i zrestartuj backend.

**Diagnoza pierwotnego błędu:** w przesłanym ZIP-ie `.env` wskazywał `data/events.json` z zawartością `[]`. Alternatywne 85 wydarzeń znajdowało się w innym pliku. Od teraz pusty aktywny feed oznacza HTTP 503 `NO_EVENTS_LOADED`, nie fikcyjną poprawność.

**Zmiany HTTP:** dostępne jest tylko `POST /api/plan` (oraz techniczne `OPTIONS /api/plan` dla CORS). Usunięto HTML demo, `/health` i `/api/transport/options`. Inne ścieżki zwracają 404 JSON.

**Zgodność odpowiedzi:** sukces HTTP 200 nadal zawiera dokładnie `hash`, `weather`, `summary`, `timeline` i pola przewidziane w źródłowym README. Przesłany `examples/request.json` przywrócono do godzin 12:00–20:00. Aktualny `examples/response.json` jest wynikiem offline na fikcyjnych danych i nie jest live prognozą OTP.
