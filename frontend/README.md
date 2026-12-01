# Frontend planera

Wymagania: Node.js 22.22+, npm i GNU Make. W katalogu modułu uruchom `make` i otwórz http://localhost:4200.

Formularz i asystent głosowy wywołują `POST /api/plan`. Serwer Angulara przekazuje żądania do `127.0.0.1:3000`. Przy zmianie adresu API zmień `src/proxy.conf.json` i uruchom frontend ponownie. Przy wdrażaniu statycznego buildu ustaw przekazywanie `/api/` do backendu na serwerze WWW.

`npm run build` tworzy wersję do wdrożenia. Opcjonalne `APP_NAME` i publiczny identyfikator ElevenLabs `AGENT_ID` możesz ustawić w `.env`.
