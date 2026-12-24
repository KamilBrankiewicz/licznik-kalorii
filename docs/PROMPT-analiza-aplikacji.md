# Polecenie: pogłębiona analiza aplikacji Licznik Kalorii

> Wklej całość poniżej jako polecenie dla modelu z dostępem do repo (Claude Code, Codex itp.).

---

Jesteś doświadczonym inżynierem robiącym niezależny przegląd tej aplikacji. Twoim zadaniem jest
**znaleźć realne problemy i realne szanse na poprawę** — i udokumentować je tak, żeby każdą
dało się od razu wdrożyć albo świadomie odrzucić. **Nie zmieniasz kodu, nie commitujesz.**
Jedyny plik, który tworzysz, to raport `docs/ANALIZA-RRRR-MM-DD.md` (dzisiejsza data).

**Zakres: wszystko.** Kod, logika, dane, sync, offline, bezpieczeństwo, wydajność, UX,
wygląd, teksty w UI, dokumentacja, proces utrzymania i sam zestaw funkcji. Żaden obszar nie
jest wyłączony — lista w sekcji 3 to minimum, nie granica. Jeśli zauważysz coś spoza niej,
zgłoś to.

Szukasz dwóch rodzajów problemów i oba są równie ważne:
- **Błędy w kodzie** — kod nie robi tego, co miał robić (crash, zła gałąź, wyścig, brak
  `updatedAt`, XSS, zgubiony wyjątek).
- **Błędy logiki** — kod robi dokładnie to, co zaprojektowano, ale sama reguła jest zła:
  wprowadza w błąd, przeczy innej regule, daje użytkownikowi fałszywy obraz albo
  wypacza zachowanie (np. średnia liczona tak, że zawyża wynik; dwa widoki pokazujące różne
  liczby dla tego samego; próg, który da się „oszukać”; ocena dnia sprzeczna z celem;
  prompt AI dostający mylący kontekst). Tu nie wystarczy czytać kod — trzeba zapytać
  „czy to w ogóle ma sens dla osoby, która na tej podstawie podejmuje decyzje o jedzeniu?”.

## 1. Kontekst — przeczytaj najpierw, w całości

1. `CLAUDE.md` — założenia i nienaruszalne zasady (nagrobki, `updatedAt`, bump `CACHE_NAME`,
   `APP_SHELL`, klucze API, wsteczna zgodność danych).
2. `docs/ARCHITECTURE.md` — model danych, sync, service worker, integracje, **sekcja 7
   „Świadome ograniczenia”**.
3. `docs/MAINTENANCE.md` — checklista i tabela typowych awarii.
4. `PLAN.md`, sekcja „Stan realizacji” — co jest zrobione, co świadomie odłożone, co jest na
   liście „Pomysły na później”.
5. `docs/CHANGELOG.md` — historia; zwróć uwagę na wpis v64 (poprzedni przegląd), żeby nie
   zgłaszać ponownie rzeczy już naprawionych.
6. `firestore.rules` — kopia referencyjna reguł.

Pomiń `docs/archiwum/` i `docs/SPEC-*.md` (to plany, nie kod) — chyba że obecny kod
blokuje realizację którejś specyfikacji; wtedy to odnotuj.

**Założenia, których nie kwestionujesz** (to decyzje właściciela, nie braki): jeden
użytkownik, UI wyłącznie po polsku, koszt zero zł, GitHub Pages, brak backendu poza
Firebase, brak bundlera/frameworka/npm, brak testów automatycznych, brak realtime sync,
brak paginacji historii, nagrobki nigdy nie są usuwane. Propozycje typu „przejdź na
React/TypeScript”, „dodaj Jest”, „dodaj i18n” są bezwartościowe — nie zgłaszaj ich.

## 2. Metoda

- **Czytaj pliki w całości**, nie tylko wyniki grepa. `js/ui.js` ma ~4000 linii — czytaj go
  partiami do końca. Dopiero pełny obraz pozwala odróżnić błąd od świadomego wzorca.
- **Śledź przepływy od początku do końca**, np.: dodanie wpisu → `Storage` → push do
  Firestore → pull na drugim urządzeniu → merge → render. Usunięcie → nagrobek → sync.
  Import JSON → merge z lokalnymi danymi. Zdjęcie etykiety → `requestGemini` → parsowanie →
  formularz → zapis.
- **Każde znalezisko weryfikuj w kodzie**: wskaż `plik:linia` i opisz konkretny scenariusz
  (dane wejściowe/stan → zły wynik). Jeśli nie umiesz go wskazać, to hipoteza — oznacz ją
  tak i napisz, jak ją sprawdzić.
- Jeśli masz przeglądarkę, uruchom aplikację wg `.claude/launch.json` i potwierdzaj
  znaleziska na żywo (konsola, Application → Local Storage, tryb offline, wąski viewport,
  ciemny motyw). Nie odczytuj ani nie wypisuj klucza Gemini ani configu Firebase.
- Jeśli możesz uruchamiać subagentów, możesz podzielić obszary z sekcji 3 między nich —
  ale każde znalezisko przed wpisaniem do raportu zweryfikuj sam w kodzie.

## 3. Obszary do sprawdzenia (w kolejności ważności)

### A. Integralność danych i synchronizacja — najważniejsze
- Czy **każda** synchronizowana kolekcja ma nagrobki, funkcję `merge*` i wpis w `META`
  w `ui.js`; czy kolekcje rosnące bez końca mają `shard`.
- Czy **każda** ścieżka zapisu ustawia `updatedAt` (także edycje, przełączniki, odznaczenia,
  import, zapisy z odpowiedzi AI, import od partnera).
- Konflikty: równe `updatedAt`, przesunięty zegar między urządzeniami, zapis offline
  i późniejszy sync, dwa szybkie zapisy (debounce, wyścig pushy), częściowa awaria syncu
  jednej kolekcji, przerwany push.
- Import/eksport JSON: czy import scala czy nadpisuje, czy nagrobki przeżywają, czy stary
  plik eksportu (sprzed nowych pól) importuje się poprawnie.
- Wsteczna zgodność: odczyt starych rekordów bez nowych pól (`NaN`, `undefined` w UI,
  wpisy bez `meal`), domyślne wartości ustawień.
- Daty: lokalne vs UTC, przejście przez północ w otwartej aplikacji, zmiana czasu
  (DST — marzec/październik), klucze `entries_YYYY-MM-DD`, granice tygodnia Pn–Nd.
- Limity: ~5 MB localStorage, 1 MB dokumentu Firestore, liczba odczytów/zapisów
  w darmowym tierze.

### B. Offline i service worker
- Czy `APP_SHELL` w `sw.js` zawiera wszystkie pliki z `<script>`/`<link>` w `index.html`,
  ikony i manifest; czy `CACHE_NAME` zgadza się z „vN” w `index.html`.
- Stale-while-revalidate + przeładowanie po `controllerchange` (ostatni commit) — ryzyko
  pętli przeładowań, utraty niezapisanego formularza, mieszanki starego JS z nowym HTML.
- Zachowanie każdej funkcji bez sieci: czy daje polski komunikat, czy wisi/milczy.

### C. Bezpieczeństwo i prywatność
- XSS: każde `innerHTML`/szablon z danymi, które nie pochodzą z kodu — nazwy produktów
  wpisane przez użytkownika, odpowiedzi Gemini, dane z Open Food Facts, przepisy
  i suplementy od partnera, importowany JSON.
- Klucz Gemini: czy nie trafia do logów, URL-i widocznych w historii, komunikatów błędów,
  eksportu; jak jest przesyłany do API.
- Reguły Firestore vs to, co kod faktycznie zapisuje/odczytuje; walidacja danych od
  partnera przed zapisem do lokalnych kolekcji.

### D. Integracje i obsługa błędów
- Czy wszystkie wywołania Gemini idą przez `requestGemini`; obsługa błędu parsowania JSON,
  pustej/uciętej odpowiedzi, 429, 5xx, timeoutu; czy koszt jest liczony poprawnie.
- Open Food Facts: brak produktu, niekompletne dane, jednostki (kJ vs kcal, g vs ml).
- Web Speech / nagrywanie audio / `BarcodeDetector` / kamera: brak wsparcia, odmowa
  uprawnień, przerwanie w trakcie.
- Ciche `catch` bez komunikatu, `console.error` zamiast informacji dla użytkownika.

### E. Logika aplikacji i obliczenia
Dla każdej reguły najpierw ustal, **co miała osiągnąć** (CHANGELOG, PLAN, komentarze),
potem sprawdź dwie rzeczy osobno: czy kod ją poprawnie realizuje i czy sama reguła jest
sensowna, spójna z resztą aplikacji i odporna na przypadki brzegowe.
- Obliczenia: przeliczanie na 100 g / porcję, przepisy i porcje (waga surowa vs po
  ugotowaniu), zaokrąglenia (suma zaokrągleń ≠ zaokrąglenie sumy), kcal vs suma makr
  (4/4/9 — czy rozjazd jest gdzieś wykrywany/pokazywany), polski przecinek dziesiętny.
- Ocena dnia: tryb celu Redukcja/Utrzymanie/Masa i tolerancja ±5% — czy ocena jest
  sensowna dla każdego makra i trybu, jak traktowany jest dzień dzisiejszy (niedokończony)
  vs miniony, dzień bez wpisów vs dzień z jednym wpisem.
- Statystyki: średnie (czy puste/niepełne dni je zaniżają lub są pomijane i zawyżają
  regularność), „dni w celu”, seria i „dzień zapasu” (czy próg ≥50% kcal nie nagradza
  niedologowania), podsumowanie tygodnia, historia celów (`goalHistory`) — czy stare dni
  oceniane są wg celu obowiązującego wtedy, we **wszystkich** miejscach.
- Spójność między widokami: czy Dziennik, Historia, karta tygodnia, eksport Markdown
  i dane wysyłane do AI pokazują te same liczby dla tego samego okresu.
- Bilans energetyczny z wagi: wahania wody, rzadkie pomiary, brakujące dni, minimalna
  liczba danych, zanim wynik w ogóle jest pokazywany.
- Analizy AI: czy prompt dostaje kompletny i poprawny kontekst (cele, tryb, profil,
  niepełne dni oznaczone jako niepełne), czy wynik AI jest gdzieś bezkrytycznie
  traktowany jako fakt (zapisywany jako dane, a nie sugestia).
- Podpowiedzi i nawyki: kiedy się pokazują, czy mogą się wykluczać/nachodzić, czy
  ton „nowy start” / zachęty działa sensownie na granicach (poniedziałek, przerwa, pierwszy
  dzień używania).
- Kategoria posiłku wg godziny dla starych wpisów, domyślny posiłek/godzina przy
  dodawaniu na inny dzień.
- Suplementy: zapas, dni pokrycia, harmonogramy, dawki doraźne vs stałe, co się dzieje
  przy zmianie harmonogramu w trakcie opakowania.

### F. Wydajność
- Ile razy na render czytane i parsowane są klucze `entries_*`, rozmiar danych po roku
  użytkowania, przerysowywanie całych widoków, koszt wykresów SVG, ilość danych
  wysyłanych przy syncu.

### G. UX na telefonie i dostępność
- Liczba tapnięć dla najczęstszych ścieżek (dodanie posiłku, relog, skan), pola
  `inputmode`/`type`, klawiatura zasłaniająca formularz, cele dotyku, etykiety i `aria`
  dla przycisków-ikon, kontrast w obu motywach, stany puste, potwierdzenie przed
  usunięciem i możliwość cofnięcia, czytelność komunikatów.

### H. Jakość kodu
- Łamanie podziału warstw: logika w `app.js`, `localStorage` użyte poza `storage.js`.
- Zduplikowana logika (szczególnie w `ui.js`), martwy kod, nieużywane funkcje/CSS,
  niespójne wzorce dla tego samego problemu. Preferuj **usuwanie i scalanie** nad
  dodawaniem abstrakcji. Podział `ui.js` proponuj tylko, jeśli realnie ułatwia pracę —
  każdy nowy plik musi trafić do `APP_SHELL` i `index.html`.

### I. Dokumentacja vs kod
- Rozjazdy: klucze localStorage, kolekcje, pola rekordów, struktura plików, opis syncu
  w `CLAUDE.md`/`ARCHITECTURE.md` niezgodne z tym, co robi kod.

### J. Wygląd, nawigacja i teksty
- Spójność wizualna (odstępy, przyciski, kolory, ikony) między widokami i modalami,
  układ na małym (360 px) i dużym ekranie, oba motywy.
- Struktura informacji: czy najczęstsze akcje są najbliżej kciuka, czy Ustawienia są
  logicznie pogrupowane, czy ukryte funkcje (np. moduł suplementów) da się znaleźć.
- Teksty w UI: literówki, niespójna terminologia (to samo nazwane różnie w różnych
  miejscach), niejasne komunikaty błędów, brak polskich znaków.

### K. Proces i utrzymanie
- Czy checklista w `MAINTENANCE.md` wyłapałaby błędy, które znalazłeś — czego w niej brakuje.
- Kandydaci do **usunięcia**: funkcje lub kod, które dokładają złożoności, a dają mało
  wartości (z uzasadnieniem — usunięcie to decyzja właściciela).
- Zależności z datą ważności: wersja SDK Firebase, model i cennik Gemini, API Open Food Facts.

### L. Wartość dla użytkownika
- Na końcu: maksymalnie 10 usprawnień funkcjonalnych o najlepszym stosunku wartości do
  kosztu dla **jednej osoby logującej jedzenie codziennie na telefonie**, posortowanych wg
  tego stosunku. Nie powtarzaj pozycji z „Pomysły na później” w `PLAN.md` — możesz najwyżej
  ocenić ich priorytet.

## 4. Format raportu (`docs/ANALIZA-RRRR-MM-DD.md`, po polsku)

1. **Podsumowanie** — 5–8 zdań: ogólny stan, największe ryzyka, top 5 rzeczy do zrobienia
   najpierw (z ID).
2. **Znaleziska**, posortowane od najpoważniejszych. Każde w tym formacie:

   ```
   ### [K-01] Krótki tytuł
   - Waga: Krytyczna | Wysoka | Średnia | Niska
   - Typ: Błąd w kodzie | Błąd logiki
   - Obszar: A–L
   - Pewność: Potwierdzone (w kodzie / w przeglądarce) | Hipoteza
   - Miejsce: js/plik.js:123 (i inne)
   - Problem: co jest nie tak, 1–3 zdania.
   - Scenariusz: konkretne kroki/stan → zły wynik.
   - Poprawka: najmniejsza zmiana, która to naprawia (opis lub krótki szkic kodu).
   - Koszt: S (< 30 min) | M (kilka godzin) | L (więcej)
   - Uwagi wdrożeniowe: wymaga bumpu CACHE_NAME? zmiany modelu danych / wstecznej
     zgodności? zmiany reguł Firestore (decyzja właściciela)?
   ```

   Skala wagi: **Krytyczna** — utrata lub uszkodzenie danych, wyciek klucza, XSS.
   **Wysoka** — funkcja błędnie działa w realnym scenariuszu, błędne liczby, reguła
   dająca mylący obraz postępów.
   **Średnia** — problem w rzadszym przypadku, wyraźne tarcie w UX, rozjazd dokumentacji
   wprowadzający w błąd. **Niska** — porządki, drobne usprawnienia.

3. **Sprawdzone i w porządku** — krótka lista obszarów, które przejrzałeś i nie znalazłeś
   problemów (żeby było widać pokrycie).
4. **Odrzucone hipotezy** — to, co wyglądało na błąd, ale nim nie jest (1 linia + powód).
5. **Pytania do właściciela** — decyzje, których nie da się rozstrzygnąć z kodu.

## 5. Zasady jakości

- Jakość ponad ilość. 15 zweryfikowanych znalezisk jest wartych więcej niż 60 ogólników.
  Nie dopychaj raportu.
- Żadnych ogólnych porad bez wskazania miejsca w kodzie („warto dodać obsługę błędów”).
- Bez uwag czysto stylistycznych (nazewnictwo, formatowanie), chyba że prowadzą do błędu.
- Nie proponuj nowych zależności ani usług — koszt utrzymania ma zostać zero zł.
- Nie zgłaszaj świadomych ograniczeń z `ARCHITECTURE.md` sekcja 7 jako błędów.
- Przy błędach logiki zawsze podaj, jak reguła powinna brzmieć zamiast obecnej — i jeśli
  to kwestia preferencji, a nie obiektywnego błędu, przenieś ją do „Pytań do właściciela”.
- Na koniec pracy podaj w czacie ścieżkę raportu i liczbę znalezisk wg wagi i typu.
