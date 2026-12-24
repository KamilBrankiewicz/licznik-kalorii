# Utrzymanie i wdrażanie zmian

W projekcie nie ma CI ani testów automatycznych poza `node tools/check_dane.js` (reguły danych),
więc przed regresją chroni głównie ta lista.

## Ile testować — wg ryzyka zmiany

| Zmiana | Zakres |
|---|---|
| Tekst w UI, CSS | C1; zmieniony widok raz, na ~375 px, konsola bez błędów; przy CSS oba motywy |
| Funkcja, formularz, obliczenia | C1; ścieżka szczęśliwa i trwałość; pasujące punkty C3; regresja rdzenia raz, na końcu |
| Storage, model danych, sync, import, `sw.js` | cała sekcja C, z `node tools/check_dane.js` |

Sekcje C4 (dokumentacja) i C5 (commit) obowiązują zawsze. W razie wątpliwości wybierz wyższy poziom.

## A. Przed napisaniem kodu

- [ ] Przeczytaj [CLAUDE.md](../CLAUDE.md) — zwłaszcza „Nienaruszalne zasady".
- [ ] Sprawdź `PLAN.md` → sekcja „Stan realizacji": czy funkcja nie została już zrobiona
      albo świadomie odłożona.
- [ ] Sprawdź [CHANGELOG.md](CHANGELOG.md) — czy podobna rzecz nie była już próbowana.
- [ ] Ustal, czy zmiana dotyka modelu danych. Jeśli tak → przeczytaj sekcję 3 i 4
      w [ARCHITECTURE.md](ARCHITECTURE.md) **przed** pisaniem.
- [ ] `git status` — upewnij się, że nie budujesz na cudzych niezacommitowanych zmianach
      nieświadomie.

## B. Podczas pisania

- [ ] Nowe stringi UI po polsku, inline (bez systemu tłumaczeń).
- [ ] Handlery elementów statycznych → `app.js` (jedna linia, delegacja do `UI.*`).
      Logika → `ui.js`. Dostęp do danych → `Storage.*`, nigdy `localStorage` w `ui.js`.
- [ ] Nowe pole w danych: wartość domyślna przy odczycie (`Number(x) || 0`,
      `{ ...DEFAULT_SETTINGS, ...zapisane }`). Stare wpisy muszą działać.
- [ ] Nowe pole w `settings` → dopisz do `DEFAULT_SETTINGS` w `storage.js`.
- [ ] Usuwanie czegokolwiek synchronizowanego → nagrobek `{ id, deleted: true, updatedAt }`,
      nie `splice`.
- [ ] Każdy zapis ustawia `updatedAt: new Date().toISOString()`.
- [ ] Wywołanie sieciowe → `try/catch` z polskim komunikatem w UI. Bez cichego `catch {}`.
- [ ] Nowy plik JS → dopisany w **trzech** miejscach: `<script>` w `index.html`,
      `APP_SHELL` w `sw.js`, drzewko plików w `ARCHITECTURE.md`.
- [ ] Nowa synchronizowana kolekcja → komplet: nagrobki, `merge*` (`mergeListBy`/`mergeMaps`),
      wpis w tabeli `META` w `ui.js` (z `shard`, jeśli rośnie z czasem — limit 1 MB dokumentu),
      `pushMetaToCloud(nazwa)` po każdym zapisie, obsługa w eksporcie/imporcie JSON.
- [ ] Nowe wywołanie Gemini → przez `requestGemini`/`callGemini` w `ocr.js` (koszt liczy się sam),
      sukces przez `UI.showAiToast`, błąd przez `UI.showAiError`/`UI.aiErrorText`.
- [ ] Zapytanie wypełniające okno (AI, kod kreskowy) → `formGuard` przed `await`, sprawdzenie po nim i w `catch`
      (okno mogło zostać zamknięte lub otwarte dla innego rekordu). Datę dnia zapamiętaj przed `await`.
- [ ] Nowe okno (`modal-overlay`) → wpis w `MODALS` w `ui.js`, inaczej gest Wstecz wyjdzie z aplikacji,
      a dotknięcie obok go nie zamknie.

## C. Przed uznaniem zadania za zrobione

### C1. Bump cache — **zawsze**
- [ ] `CACHE_NAME` w `sw.js` podniesiony (`licznik-kalorii-vN` → `vN+1`).
      Dotyczy każdej zmiany w JS, CSS lub HTML. To najczęstsza przyczyna „nowa funkcja nie działa".
- [ ] Ten sam numer wpisany w statycznym tekście „vN" obok nagłówka „Ustawienia" w
      `index.html` (od razu widoczny, bez przewijania). To jedyny widoczny dla użytkownika sposób sprawdzenia
      na telefonie, czy przeglądarka wczytała już najnowszą wersję po wdrożeniu — musi być
      bumpowany razem z `CACHE_NAME`, inaczej wprowadza w błąd. Celowo to zwykły tekst w
      HTML, nie odczyt z `CACHE_NAME` przez service workera: `index.html` jest jedynym
      zasobem serwowanym network-first (patrz `sw.js`), więc tylko on gwarantuje, że numer
      odpowiada dokładnie temu, co faktycznie jest teraz na ekranie — odpytanie service
      workera o wersję mogłoby pokazać nowszy numer, zanim przeglądarka realnie doładuje
      nowe pliki JS (`stale-while-revalidate`).

### C2. Test w przeglądarce
Uruchom lokalny serwer (konfiguracja `licznik-kalorii` w `.claude/launch.json`, `npx serve .`)
i sprawdź:

- [ ] Konsola bez błędów przy starcie i podczas korzystania z nowej funkcji.
- [ ] **Ścieżka szczęśliwa** nowej funkcji działa.
- [ ] **Trwałość:** dodaj wpis → F5 → wpis nadal jest, sumy się zgadzają.
- [ ] **Regresja rdzenia** (raz, na końcu; pomijasz tylko przy zmianie samego tekstu lub CSS):
      dodanie wpisu ręcznie, edycja wpisu, usunięcie wpisu, przełączenie dnia
      (‹ ›), przełączenie widoków (Dziennik / Historia / Ustawienia).
- [ ] **Widok mobilny** — DevTools ~375 px. Aplikacja jest mobile-first, to główny scenariusz.
- [ ] **Tryb ciemny i jasny**, jeśli zmiana dotykała CSS (jasny — sprawdź czytelność kolorów akcentu na białym).
- [ ] **Wywołania między modułami** — po zmianie nazwy lub usunięciu funkcji `UI.*` sprawdź, czy nikt jej
      nie woła (w v64 tak zepsuł się „Zapamiętaj składnik”). Ma nic nie wypisać:
      `for f in $(grep -oh "UI\.[a-zA-Z0-9]*" js/*.js | sort -u | cut -d. -f2); do grep -q "^    $f,\?$\|^    $f:" js/ui.js || echo "brak UI.$f"; done`

### C3. Testy zależne od zakresu zmiany

Zmiana w **modelu danych / storage**:
- [ ] `node tools/check_dane.js` przechodzi. Nowa kolekcja → nowy wiersz w `COLLECTIONS` w tym skrypcie.
- [ ] Otwórz aplikację z danymi sprzed zmiany (nie czyść localStorage) — stare wpisy renderują się poprawnie.
- [ ] Eksport JSON → import JSON (UI ma tylko tryb „scal"; `Storage.importData(data, 'replace')` jest dostępny z konsoli) → dane spójne.
- [ ] Nowa kolekcja → także w `sanitizeImport` i `Storage.tombstoneAll` (inaczej import jej nie wczyta, a „wyczyść w chmurze” jej nie usunie).

Zmiana w **synchronizacji**:
- [ ] Zaloguj się, zsynchronizuj, przeładuj — dane się nie zdublowały.
- [ ] Drugi sync bez zmian nie robi żadnych zapisów (DevTools → Network, brak żądań `Write`/`Commit`).
- [ ] Usuń wpis, zsynchronizuj, przeładuj — wpis **nie wrócił** (test nagrobków).
- [ ] **Dwa urządzenia / karty:** A dodaje wpis; B (otwarta wcześniej, bez przeładowania) dodaje wpis na ten
      sam dzień; w chmurze są **oba** (push w tle scala z chmurą, nie nadpisuje).
- [ ] Sprawdź dokumenty w konsoli Firestore.
- [ ] Bez prawdziwego Firebase: podmień `window.FirebaseSync` na obiekt w pamięci (`pullDay`/`pushDay`/
      `pullMeta`/`pushMeta`/`pullAllDays`/`pullAllMeta`) i sprawdź stan „chmury” po akcji.

Zmiana w **statystykach, ocenie dnia lub danych dla AI**:
- [ ] Dzień w toku i miniony dzień z <50% celu kcal nie zmieniają średnich ani „dni w celu” (są przygaszone).
- [ ] Dzień sprzed pierwszego wpisu i sprzed dodania suplementu nie liczy się jako brak.
- [ ] Dzień sprzed zmiany celu oceniany wg ówczesnego celu (`settings.goalHistory`).

Zmiana w **integracji AI/skanowaniu**:
- [ ] Ścieżka bez klucza Gemini → czytelny komunikat kierujący do Ustawień, nie crash.
- [ ] Odpowiedź nieparsowalna / błąd sieci → komunikat, formularz nadal użyteczny.
- [ ] Kod kreskowy nieznany w Open Food Facts → fallback na ręczne wpisanie działa.

Zmiana w **service workerze lub liście plików**:
- [ ] DevTools → Application → Service Workers: nowa wersja aktywna, stare cache usunięte.
- [ ] DevTools → Network → Offline → przeładowanie: aplikacja się uruchamia.

### C4. Dokumentacja
- [ ] [CHANGELOG.md](CHANGELOG.md) — nowy wpis (data, co, dlaczego, dotknięte pliki).
- [ ] `PLAN.md` → „Stan realizacji" — przenieś pozycję do „Zrobione" lub dopisz nową.
- [ ] [ARCHITECTURE.md](ARCHITECTURE.md) — tylko jeśli zmienił się model danych, doszedł
      plik/moduł, doszła integracja albo zmieniła się strategia synca lub cache'owania.
- [ ] [CLAUDE.md](../CLAUDE.md) — tylko jeśli powstała nowa zasada, której złamanie psuje
      dane albo aplikację.

### C5. Commit
- [ ] `git diff` przejrzany — brak zapomnianych `console.log`, zakomentowanego kodu,
      **brak kluczy API**.
- [ ] Komunikat commita: tryb rozkazujący, po angielsku, zgodnie z historią repo
      (np. `Add recipe builder with per-portion macros`).
- [ ] Commit obejmuje bump `CACHE_NAME` i aktualizację dokumentacji.

## D. Po wdrożeniu na GitHub Pages

- [ ] Otwórz publiczny URL na telefonie, wymuś przeładowanie.
- [ ] Zainstalowana PWA: zamknij i otwórz ponownie — nowa wersja się załadowała.
- [ ] Dane sprzed aktualizacji na miejscu.

## Diagnostyka typowych awarii

| Objaw | Prawdopodobna przyczyna | Sprawdź |
|---|---|---|
| Przycisk nic nie robi, w konsoli `UI.x is not a function` | niezbumpowany `CACHE_NAME` | `sw.js`, potem Application → Clear storage |
| Działa online, wybucha offline | plik poza `APP_SHELL` | `sw.js` |
| Usunięty wpis wraca po syncu | brak nagrobka lub `merge*` | `storage.js` |
| Duplikaty po syncu | brak lub złe `id`, brak `updatedAt` | `storage.js`, `firebase-sync.js` |
| Stare wpisy renderują się z `NaN` | nowe pole bez wartości domyślnej | miejsce odczytu w `ui.js` |
| Logowanie Google nie działa na Pages | domena nieautoryzowana | konsola Firebase → Authentication → Settings |
| Skan zwraca śmieci | zmiana formatu odpowiedzi Gemini | parser w `js/ocr.js` |
| Toast „Brak miejsca w pamięci przeglądarki" | localStorage pełny (~5 MB) | eksport JSON, przegląd największych kluczy |
| „Błąd synchronizacji: <kolekcja>" | np. limit 1 MB dokumentu Firestore | czy kolekcja ma `shard` w `META` |

## Rytm utrzymaniowy (co kilka miesięcy)

- [ ] `FIREBASE_SDK_VERSION` w `firebase-sync.js` — czy nie jest mocno przestarzała (10.12.2 to gałąź z 2024 r.;
      po podbiciu: logowanie popupem, pełny sync, push w tle).
- [ ] Model Gemini w `ocr.js` (`gemini-flash-latest`) — czy endpoint i nazwa nadal aktualne. Alias sam przechodzi
      na nowsze modele: sprawdź, czy `modelVersion` z odpowiedzi ma wiersz w `GEMINI_PRICES`, i jakość OCR etykiet.
- [ ] Ustawienia → Kopia zapasowa → „Dane na tym urządzeniu” — daleko od ~5 MB?
- [ ] Cennik `GEMINI_PRICES` i kurs `USD_PLN` w `ocr.js` — 1.01.2027 drożeją modele 3.7/3.8 Flash.
- [ ] Zużycie darmowego tieru Firebase i Gemini.
- [ ] Ręczny eksport JSON jako kopia zapasowa niezależna od Firestore.
