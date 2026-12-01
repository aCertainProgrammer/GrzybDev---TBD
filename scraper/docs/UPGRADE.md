# Aktualizacja z v2.1

1. Zachowaj stary katalog i jego dane. Rozpakuj v3 do osobnego katalogu.
2. Przenieś lokalne dopiski config/venues.json tylko po porównaniu.
3. Wykonaj npm install i npm run check.
4. npm start -- --sources jzg odtwarza poprzedni wybór źródła.
5. npm start -- --sources jzg,ug,pg uruchamia wszystkie trzy adaptery.

API collect(), parseEvent(), listing(), detail() pozostaje dostępne dla JZG.
Dla wielu źródeł dodano collectSources(); dla uczelni collectUniversity().
Zmiana domyślnych limitów 30 -> 200 jest zamierzona.

Pełna lista plików zachowanych bez zmian jest w VERIFICATION.json.
Nie zmieniono reguł dat, harmonogramu, cen, dzielnic ani selektorów JZG.
Zmiana w dom.ts tylko udostępnia istniejący silnik selektorów nowym adapterom.
Nowa deduplikacja wybiera jeden oryginalny rekord i rejestruje oba URL-e.

Nie wprowadzono geokodowania ani nowego formatu Event.
Nie wprowadzono pobierania z GAK.
