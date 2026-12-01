# Zmiany

Dodano src/cinema/dom.ts, model.ts i runner.ts.
Podlaczenie starego kodu: src/http.ts (nowy origin), src/multi-runner.ts
(rejestr/dispatch), src/main.ts (tylko pomoc CLI), src/index.ts (eksporty).
Stare adaptery, parsery, deduplikacja, limity i mapowanie eksportu pozostaly bez zmian.

Usunieto wszystkie testy, skompilowane testy, raporty i pliki przeznaczone tylko do testow.
Usunieto npm test i test:compiled. npm run check wykonuje tylko sprawdzenie typow.
Do .gitignore dopisano dist/. Nie dodano zaleznosci npm.

Wykonano npm run check, npm run build i uruchomienie offline z Cheerio na trzech
przeslanych HTML-ach. Wynik: 150 seansow Heliosa, 21 filmow w oknie 1-5.12.2026,
0 odrzuconych seansow, 163 terminy poza oknem. 1 pelna podstrona filmu + 20 filmow
z metadanymi znalezionymi na stronie glownej. To nie jest pobranie na zywo.

Paczka nie zawiera node_modules, dist ani poprzednich plikow wyjsciowych/cache w data/.
Wlasne dane z data/ zachowaj. Przyklady nowego wyniku sa w examples/.
