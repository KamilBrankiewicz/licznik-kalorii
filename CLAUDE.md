# CLAUDE.md — instrukcja dla modelu pracującego nad tym repo

> Czytaj to jako pierwsze. Szczegóły architektury: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
> Proces wdrażania zmian: [docs/MAINTENANCE.md](docs/MAINTENANCE.md).
> Historia funkcji: [docs/CHANGELOG.md](docs/CHANGELOG.md).

## Czym jest ta aplikacja

Osobisty licznik kalorii i makroskładników jako PWA. **Jeden użytkownik** (autor repo),
interfejs **wyłącznie po polsku**, koszt utrzymania **zero zł**. Hosting: GitHub Pages.

Konsekwencje tych założeń — trzymaj się ich przy każdej decyzji:
- Nie ma backendu. Firebase (Firestore + Auth Google) to jedyna usługa serwerowa i służy
  wyłącznie do synchronizacji między urządzeniami tego samego użytkownika.
- Nie ma bundlera, frameworka, npm-owych zależności ani kroku budowania. Pliki, które są
  w repo, to dokładnie te pliki, które trafiają do przeglądarki.
- Nie ma testów automatycznych poza jednym skryptem reguł danych (`node tools/check_dane.js`:
  scalanie, nagrobki, eksport/import). Nie dodawaj frameworka testowego ani kolejnych plików testów.
  Resztę weryfikujesz ręcznie w przeglądarce wg `docs/MAINTENANCE.md`, w zakresie zależnym od ryzyka zmiany.
- Nie ma wielojęzyczności i nie należy jej dodawać. Wszystkie stringi UI po polsku,
  inline w kodzie.

## Stack i struktura

Vanilla JS (moduły w IIFE eksponowane na `window`), CSS mobile-first, localStorage jako
źródło prawdy, service worker dla offline.

```
index.html          # cały SPA: markup wszystkich widoków i modali
css/style.css       # style, zmienne CSS, dark/light
js/app.js           # WYŁĄCZNIE podpięcie zdarzeń DOM → wywołania UI.*
js/ui.js            # renderowanie widoków, obsługa formularzy (największy plik)
js/storage.js       # localStorage: CRUD, merge do synca, eksport/import
js/recipes.js       # przepisy: kreator, składniki, porcje (moduł Recipes)
js/ocr.js           # wywołania Gemini API (etykieta, zrzut, zdjęcie, głos, przepis, analizy) + koszt zapytań
js/voice.js         # Web Speech API + nagrywanie audio
js/barcode.js       # BarcodeDetector + Open Food Facts
js/firebase-sync.js # push/pull do Firestore + logowanie Google
sw.js               # service worker
manifest.json, icons/
tools/              # skrypty poza aplikacją: check_dane.js (reguły danych), push_waga.py (import z wagi)
```

**Podział odpowiedzialności jest twardy.** `app.js` nigdy nie zawiera logiki — tylko
`addEventListener` delegujący do `UI.*`. Logika renderowania i walidacji zawsze w `ui.js`.
Każdy dostęp do localStorage przechodzi przez `Storage.*` — nigdy `localStorage` bezpośrednio
w `ui.js`.

## Nienaruszalne zasady (łamanie ich psuje dane użytkownika)

1. **Nagrobki przy usuwaniu.** Usunięcie wpisu, wagi, ulubionego produktu czy przepisu
   NIE kasuje rekordu — zapisuje `{ id, deleted: true, updatedAt }`. Bez tego usunięcie na
   telefonie „zmartwychwstaje" po syncu z laptopa. Każda nowa kolekcja danych, która ma być
   synchronizowana, musi mieć nagrobki, funkcję `merge*` (zwykle `mergeListBy`/`mergeMaps`)
   i wpis w tabeli `META` w `ui.js` (kolekcje rosnące bez końca — z `shard` po miesiącach).

2. **`updatedAt` przy każdym zapisie.** Merge rozstrzyga konflikty przez porównanie
   `updatedAt` (ISO 8601, string compare). Rekord bez `updatedAt` przegrywa każdy konflikt.

3. **Bump `CACHE_NAME` w `sw.js` przy każdej zmianie JS/CSS/HTML** (`licznik-kalorii-vN` → `vN+1`,
   razem z tekstem „vN" obok nagłówka Ustawień w `index.html`). Service worker serwuje zasoby stale-while-revalidate, więc bez
   bumpu użytkownik dostanie stary JS przy nowym HTML — typowy objaw to „przycisk nic nie robi".

4. **Nowy plik JS musi trafić do `APP_SHELL` w `sw.js`** oraz do `<script>` w `index.html`.
   Pominięcie = aplikacja działa online i wybucha offline.

5. **Klucze API należą do użytkownika i nigdy nie trafiają do repo.** Klucz Gemini i config
   Firebase wpisuje użytkownik w Ustawieniach. Nigdy nie commituj kluczy, nie wpisuj ich
   w kod, nie loguj do konsoli. Klucz Gemini synchronizuje się razem z ustawieniami do
   prywatnego Firestore użytkownika (`users/{uid}/meta/settings`); config Firebase jest
   per-urządzenie i nie opuszcza localStorage.

6. **Zapis do chmury zawsze scala z chmurą i idzie przez `queueCloud`.** Nowy push nie może robić
   samego `setDoc` lokalnej wersji — najpierw `pullDay`/`pullMeta`, `merge*`, zapis lokalny, potem push
   (`pushDayToCloud`, `flushMetaPush`, `pushSettingsToCloud` w `ui.js`). Inaczej urządzenie bez świeżego synca kasuje w chmurze
   wpisy z drugiego urządzenia.

7. **Zmiana modelu danych musi być wstecznie zgodna.** W localStorage użytkownika leżą
   wpisy sprzed miesięcy. Nowe pole = wartość domyślna przy odczycie (wzorzec:
   `Number(e.fiber) || 0`, `{ ...DEFAULT_SETTINGS, ...zapisane }`), nigdy migracja
   niszcząca ani zakładanie, że pole istnieje.

## Model danych — skrót

localStorage:
- `entries_YYYY-MM-DD` → tablica wpisów
- `settings` → cele (+ `goalHistory`), klucz Gemini, profil zdrowotny, UID partnera, config Firebase, `updatedAt`
- `weights` (waga domowa) i `inbody` (analizator InBody, osobna seria) → mapy `{ "YYYY-MM-DD": { kg, smm?, bf?, updatedAt } }`; `waist` (obwód pasa) → `{ data: { cm, updatedAt } }`
- `favoriteProducts`, `recipes`, `analysisGoals`, `supplements`, `adhocQuickItems` → tablice
- `dailyAnalyses`, `supplementLog`, `supplementAnalyses`, `dietAnalyses` → mapy
- per-urządzenie, poza syncem: `themePreference`, `historyMetricPreference`, `geminiUsage`, `nudgeDismissed`,
  `seenSharedRecipeIds`, `seenSharedSupplementIds`
- eksport JSON nie zawiera `geminiApiKey` ani `firebaseConfig`; import ich nie nadpisuje

Wpis posiłku: `{ id, date, name, kcal, protein, carbs, fat, fiber, meal, time, updatedAt }`,
gdzie `meal` ∈ `sniadanie|obiad|kolacja|przekaska` (stare wpisy bez `meal` — kategoria wg godziny).

Firestore: `users/{uid}/days/{YYYY-MM-DD}`, `users/{uid}/meta/{nazwa}` (kolekcje z tabeli `META` w `ui.js` +
`settings`; shardowane jako `meta/{nazwa}-YYYY-MM`), skrzynki `sharedRecipes`/`sharedSupplements`.

Pełny opis w [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Zewnętrzne integracje

| Integracja | Gdzie | Uwagi |
|---|---|---|
| Gemini API | `js/ocr.js` | model `gemini-flash-latest`, darmowy tier, klucz użytkownika. HTTP tylko przez `requestGemini` (kody błędów, zapis kosztu). Odpowiedzi JSON — zawsze obsłuż błąd parsowania; komunikat przez `UI.aiErrorText`/`UI.showAiError`, sukces przez `UI.showAiToast` (dokleja koszt). |
| Open Food Facts | `js/barcode.js` | publiczne API, bez klucza, może nie znać kodu → fallback na ręczne wpisanie |
| Firebase | `js/firebase-sync.js` | SDK ładowane dynamicznym `import()` z gstatic, wersja w stałej `FIREBASE_SDK_VERSION` |
| Web Speech API | `js/voice.js` | Chrome/Android i Safari, wymaga HTTPS |

Wszystkie cztery mogą zawieść (brak sieci, brak uprawnień, brak wsparcia przeglądarki).
Każda ścieżka musi mieć czytelny polski komunikat błędu, nie cichy `catch`.

## Jak pracujemy

- **Większe zadanie z etapami:** osobny branch, każdy etap przetestowany i zapisany osobnym commitem,
  jeden raport na końcu. Merge do `master` (czyli wdrożenie na telefon) robi wyłącznie użytkownik.
- **Zakres:** rób to, o co poproszono. Inne zauważone problemy wypisz na końcu i zostaw bez zmian.
- **Testy:** nie powtarzaj tych, które przeszły, jeśli nie zmienił się kod, którego dotyczą.

## Zanim uznasz zadanie za skończone

Przejdź checklistę z [docs/MAINTENANCE.md](docs/MAINTENANCE.md) w zakresie z tabeli „Ile testować”.
Minimum przy każdej zmianie JS/CSS/HTML: bump `CACHE_NAME`, sprawdzenie zmienionego widoku w przeglądarce, aktualizacja `docs/CHANGELOG.md` i sekcji „Stan realizacji" w `PLAN.md`.
