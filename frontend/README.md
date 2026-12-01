# Frontend planera

Wymagania: Node.js 22.22+, npm i GNU Make. W katalogu modułu uruchom `make` i otwórz http://localhost:4200.

Formularz i asystent głosowy wywołują `POST /api/plan`. Serwer Angulara przekazuje żądania do `127.0.0.1:3000`. Przy zmianie adresu API zmień `src/proxy.conf.json` i uruchom frontend ponownie. Przy wdrażaniu statycznego buildu ustaw przekazywanie `/api/` do backendu na serwerze WWW.

`npm run build` tworzy wersję do wdrożenia. Opcjonalne `APP_NAME` i publiczny identyfikator ElevenLabs `AGENT_ID` możesz ustawić w `.env`.


## Punkt startowy i request

Punkt startowy wybierz bezpośrednio na wspólnej mapie (kliknięcie lub przycisk
wyboru środka mapy). Nie ma pól tekstowych na nazwę dzielnicy ani współrzędne.
W `start_location.query` wysyłana jest nazwa dzielnicy z publicznej warstwy
ArcGIS „dzielnice Gdańsk” (pole `DZIELNICY`); `lat` i `lng` to współrzędne
kliknięcia, nie centroid dzielnicy. Przeglądarka pobiera granice raz na sesję
aplikacji i sprawdza zawieranie punktu w wielokątach lokalnie. Żadne współrzędne
kliknięcia nie są wysyłane do dostawcy granic. Źródło:
https://services3.arcgis.com/rZ8P4EROuRgBtX11/ArcGIS/rest/services/ZREALIZOWANE_PROJEKTY_LINKI/FeatureServer/3
Warstwa wymaga internetu i dostępnego CORS. W razie błędu lub punktu poza
jednoznaczną dzielnicą wybierz ponownie; nie zgadujemy nazwy. Starsze sesje
z etykietą współrzędnych wymagają ponownego wyboru. Nie pobieramy adresu ulicy.
Aktualność granic i działanie zapytania należy potwierdzić w przeglądarce.
Oficjalny alternatywny zbiór do samodzielnego hostowania granic:
https://ckan.multimediagdansk.pl/dataset/granice-dzielnic-w-gdansku. Formularz i ElevenLabs korzystają
z tego samego punktu, a asystent nie zastępuje go nazwą z rozmowy. Zmiana punktu
usuwa poprzedni plan; po udanym wygenerowaniu punkt zostaje zapisany razem z planem
w sesji. Agent ElevenLabs powinien instruować użytkownika, aby wybrał punkt na mapie.
Data, okno czasu, budżet, kategorie oraz ustawienia dostępności i transportu
pochodzą z formularza lub asystenta. API otrzymuje pola z głównego README,
w tym dokładny klucz `scooter/bike available`, oraz rozszerzenie
`transport_preferences` obsługiwane przez aktualny backend. Bilet miesięczny
oraz rower/hulajnoga nie wpływają na trasowanie w tej wersji backendu.
Nieznane ceny przejazdów są dopuszczane tylko po zgodzie użytkownika;
nieznane ceny wydarzeń pozostają odrzucane przez backend.

## Diagnostyka pustego planu

1. Uruchom backend z `EVENTS_FILE=../scraper/data/events.json` w `server/.env`
   i działającym OTP. Po aktualizacji pliku zrestartuj backend. Plik musi
   istnieć lokalnie; nie jest zawarty w przesłanym archiwum repozytorium.
2. Sprawdź `npm run check:proxy` przy uruchomionych obu modułach.
3. W DevTools > Network sprawdź POST `/api/plan`: Payload i Response.
   Payload musi zawierać prawidłowe `start_location.lat` i `lng`, aktualną
   wybraną datę i ustawienia użytkownika. Przy statusie 200 i `activities_count: 0`
   backend nie znalazł wykonalnego planu; frontend nie odrzuca jego aktywności.
4. W celach diagnostycznych wybierz wszystkie kategorie, szerokie okno czasu
   i, jeśli odpowiada użytkownikowi, opcję „Tylko pieszo”. Nie zmieniaj
   automatycznie wymagań dostępności, daty ani budżetu.
5. Błędy `NO_EVENTS_LOADED`, `GTFS_DATE_UNAVAILABLE` i `ROUTING_UNAVAILABLE`
   są sygnalizowane w interfejsie. Wymagają naprawy danych lub trasowania,
   a nie podmiany odpowiedzi na przykładowe wydarzenia.

Testy logiki: `npm run test:onboarding`, `npm run test:api`,
`npm run test:session`. Pełna weryfikacja: `npm run build` i rzeczywisty POST
na działającym backendzie z OTP.
