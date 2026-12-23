# Książka Kucharska w przeglądarce

[Otwórz aplikację](https://piotrm1974.github.io/ksiazkakucharska-web/)

Wyszukaj danie, wybierz sprzęt i porcje, a następnie przejdź do gotowania krok po kroku. Katalog zawiera 541 przepisów. Możesz filtrować dania według kuchni, czasu, kaloryczności i makroskładników. Wartości odżywcze są orientacyjne.

Ulubione, spiżarnia i zakupy są zapisywane lokalnie w bieżącym profilu przeglądarki. Wyczyszczenie danych witryny może je usunąć. Aplikacja nie synchronizuje tych danych z Androidem ani innymi urządzeniami. Okno „Zdjęcie i składniki” pozwala podejrzeć zdjęcie i wpisać składniki. Zdjęcie pozostaje na urządzeniu. Rozpoznawanie obrazu przez zewnętrzne AI jest wyłączone.

## Publikacja i praca lokalna

GitHub Pages udostępnia folder `docs` z gałęzi `main`. Pierwsze otwarcie wymaga internetu. Przeglądarka z obsługą service worker może zachować katalog oraz ostatnio używane zdjęcia do pracy offline. Zdjęcia są pobierane w miarę potrzeb.

Do testów lokalnych uruchom `python -m http.server 8080 --bind 127.0.0.1 --directory docs` i otwórz http://127.0.0.1:8080/. Automatyczne testy działają w Node.js bez dodatkowych pakietów.

## Odświeżanie katalogu

Pierwszy import pochodzi z [wersji 0.3.7 projektu Android](https://github.com/PiotrM1974/ksiazkakucharska/tree/296ec29/web-preview). Repozytoria mają osobne wydania. Aby przenieść kolejny katalog, użyj w systemie Windows programu PowerShell 7.3 lub nowszego i Node.js.

```powershell
pwsh -NoProfile -File tools/Media.ps1 -Source ../ksiazkakucharska/web-preview
node tools/catalog.cjs ../ksiazkakucharska/web-preview
node --test tests/*.test.js
```

Po zmianie katalogu zweryfikuj liczby przepisów i ilustracji w testach, zaktualizuj wersję pamięci podręcznej w `docs/sw.js` i sprawdź galerię w przeglądarce. Publikuj tylko sprawdzoną wersję. Nie ma potrzeby kopiowania danych użytkowników, kluczy API ani plików instalacyjnych Androida.
