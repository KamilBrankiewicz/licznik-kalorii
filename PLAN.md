# Plan implementacji — Licznik Kalorii (PWA)

> **Ten plik to zakres i stan prac.** Pozostała dokumentacja:
> [CLAUDE.md](CLAUDE.md) — zasady pracy nad repo (czytaj jako pierwsze) ·
> [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — jak to działa ·
> [docs/MAINTENANCE.md](docs/MAINTENANCE.md) — checklista wdrożenia ·
> [docs/CHANGELOG.md](docs/CHANGELOG.md) — co i kiedy się zmieniło.

## Stan realizacji (2026-11-11)

**Zrobione:**
- ✅ Faza 1 (MVP) w całości: szkielet PWA, storage, widok dzienny, formularz ręczny, OCR etykiet (Gemini; od v63 z gramaturą porcji z kolumny „porcja"), ustawienia, nawigacja + historia
- ✅ Faza 2 w całości: eksport/import JSON, synchronizacja Firebase (Auth Google + Firestore)
- ✅ Poza pierwotnym planem:
  - Wpis głosowy przez Gemini (dyktowanie makr lub opisu jedzenia) — `js/voice.js`
  - Analiza zrzutu ekranu (makra z innej aplikacji/przepisu) przez Gemini
  - Edycja istniejących wpisów + pole godziny
  - Ostatnio używane produkty (chipy + podpowiedzi nazw z przeliczaniem /100g)
  - Skaner kodów kreskowych: natywny `BarcodeDetector` + baza Open Food Facts, fallback ręcznego wpisania kodu — `js/barcode.js`
  - Zdjęcie posiłku → szacowanie makr całej porcji przez Gemini (dawna Faza 3)
  - Wykres z ostatnich 7 dni + średnie makr i "dni w celu" w widoku Historia, z przełącznikiem metryki Kcal/Białko/Węgle/Tłuszcz (kolorowanie dobrze/źle tylko dla Kcal i Białka — mają jednoznaczny kierunek celu); przełącznik zakresu Tydzień/Miesiąc/Kwartał — miesiąc i kwartał jako wykres liniowy SVG (30/90 dni) z linią celu i statystykami
  - Śledzenie wagi ciała: pole w dzienniku + wykres trendu 90 dni w Historii (Faza 4)
  - Kategorie posiłków (śniadanie/obiad/kolacja/przekąska) z grupowaniem w dzienniku (Faza 4)
  - Relog — ponowne dodanie wpisu na dziś jednym tapnięciem (Faza 4)
  - Błonnik jako piąty składnik (cel, pasek, formularz, OCR/AI, Open Food Facts) (Faza 4)
  - Raport odżywczy — analiza dnia przez Gemini względem własnych, zapisanych celów (np. żelazo), z generycznym formatem wyniku (Faza 5)
  - Lista przepisów w „Dodaj porcję" od najnowszych (v77)
  - Składnik przepisu: podpowiedzi po nazwie (ulubione, inne przepisy, historia) i przelicznik „Sztuk × g/szt.” (v78)
  - Składnik przepisu: przycisk ✎ i tytuł „Edytuj składnik” — edycja gramatury jest widoczna (v79)
  - Udostępnianie przepisów między dwoma kontami (partner UID w Ustawieniach, skrzynka `sharedRecipes` w Firestore) — przepis trafia do listy przepisów drugiej osoby, każdy sam deklaruje swoją porcję przez „Dodaj porcję”; przycisk kopiowania własnego UID w Ustawieniach; zakładki „Własne”/„Udostępnione” w widoku Przepisy rozdzielają otrzymane przepisy od własnych
  - Ustawienia przeorganizowane w zwijane sekcje (`<details>`), z sekcją „Wygląd” na górze: ręczny przełącznik motywu Jasny/Ciemny/Auto, zapisywany per-urządzenie (`Storage.getTheme/saveTheme`, poza syncem Firebase)
  - Eksport podsumowania żywieniowego do Markdown (v66) — zakres dat, plik `RRRR-MM-DD_dane_zywienie.md` dla zewnętrznej aplikacji; historia celów `settings.goalHistory`
  - Moduł suplementów i leków (ukryty domyślnie, patrz Faza 6 niżej)
  - Analiza AI suplementów i leków (interakcje, sumy dawek vs limity, pory dawek vs posiłki,
    regularność przyjmowania, wzorce leków doraźnych) w widoku suplementów, z lokalnym cache
    sekcji statycznych — `docs/archiwum/PLAN-ANALIZA-SUPLEMENTOW.md`
  - Analiza AI diety w Dzienniku (Tydzień/Miesiąc/Kwartał) — bilans energetyczny liczony w JS
    z pomiarów wagi (AI go tylko interpretuje), przegląd makro vs cele, wzorce i rekomendacje;
    bez cache'u statycznego, z guardem „za mało danych" przed wywołaniem API
  - Usprawnienia modułu suplementów (6 poprawek, `docs/archiwum/PLAN-USPRAWNIENIA-SUPLEMENTY.md`):
    nagrobki/merge/sync/eksport dla chipów leków doraźnych, (śledzenie zapasu — usunięte w v70), sharding
    logu suplementów w Firestore po miesiącach z debounce'em pusha, edycja godziny dawki
    przez `<input type="time">` zamiast `prompt()`, jeden odczyt logu dnia na render
  - Dodawanie suplementów/leków ze zdjęcia etykiety i wyszukiwania po nazwie (AI, z
    groundingiem Google Search), formularz rozszerzony o typ/formę/opakowanie/markę/skład/
    zalecenia/ostrzeżenia, skład wykorzystywany w analizie AI suplementów —
    `docs/archiwum/PLAN-SUPLEMENTY-AI-DODAWANIE.md`
  - Udostępnianie suplementów/leków partnerowi — przycisk „Udostępnij” przy definicji na
    liście suplementów, ten sam mechanizm skrzynki odbiorczej co przy przepisach
    (`sharedSupplements` w Firestore, partner UID z Ustawień), odebrana pozycja trafia do
    listy suplementów partnera jako nowy, niezależny rekord
  - Sekcje raportów AI w Dzienniku zwinięte pod jedną zwijaną sekcję „Raporty odżywcze"
    (domyślnie zamkniętą, wzorzec `<details class="settings-accordion">`); przemianowane na
    „Analiza wybranego celu" (jeden dzień vs jeden wybrany własny cel) i „Analiza wszystkich
    celów" (tydzień/miesiąc/kwartał vs wszystkie liczbowe cele dzienne naraz)
  - Przegląd i poprawki v64: sync wysyła tylko zmiany (koszt nie rośnie z historią), raporty AI
    shardowane po miesiącach w Firestore, ustawienia z `updatedAt`, odporność na błąd jednej
    kolekcji; przejście przez północ w otwartej aplikacji, edycja wpisu 0 kcal, daty lokalne
    zamiast UTC, walidacja danych od partnera; koszt każdego zapytania Gemini w toaście + suma
    miesięczna w Ustawieniach, komunikat limitu 429, `responseMimeType` JSON; komunikat przy
    pełnym localStorage, `storage.persist()`, cofnięcie odznaczenia dawek
  - v65: tryb celu Redukcja/Utrzymanie/Masa, tolerancja ±5%, pomarańcz zamiast czerwieni dla dnia
    poza celem, tekst „zostało / ponad cel / brakuje” w Dzienniku (etap 1 planu nawyków niżej)
  - v65: kropki tygodnia Pn–Nd i seria logowania w Dzienniku (dzień zaliczony przy ≥50% celu kcal,
    1 dzień zapasu na tydzień) — etap 2 planu nawyków
  - v65: pasek podpowiedzi w Dzienniku — zachęta do uzupełnienia wczoraj/przedwczoraj, „nowy start”
    po przerwie; domyślny posiłek i godzina przy dodawaniu na miniony dzień — etap 3
  - v65: podsumowanie poprzedniego tygodnia na górze Historii + poniedziałkowa zajawka w Dzienniku — etap 4
  - v65: skróty na ikonie aplikacji (Android): Dodaj posiłek, Skanuj kod kreskowy — etap 5
  - v68: poprawki z analizy `docs/ANALIZA-2026-11-06.md`: scalanie z chmurą przed każdym zapisem
    w tle i lekkie odświeżenie przy powrocie z tła; jedna definicja dnia pełnego (≥50% celu kcal)
    w statystykach, eksporcie i AI; bilans z trendu wagi; ocena wg historii celów; eksport bez kluczy,
    bezpieczny import; dwa warianty czyszczenia danych (urządzenie / urządzenie + chmura)
  - v71: zapis ustawień scala z chmurą (tylko zmienione pola wygrywają), dosłanie danych po powrocie sieci,
    brak toastu błędu synca offline
  - v72: pole „Biorę od” w formularzu suplementu — suplement widoczny i do odhaczenia na dniach wstecz
  - v73: „Tłuszcz na dawkę (g)” w suplemencie — odhaczone dawki olejów doliczają się do tłuszczu i kcal dnia
  - v74: skaner kodu kreskowego z kreatora przepisu wyświetla się nad modalem przepisu (wcześniej był pod spodem)
  - v75: w kreatorze przepisu przycisk „📦 Zdjęcie składnika” (od v76, wcześniej „Opakowanie”) — zdjęcie opakowania lub samego produktu (bez tabeli /100g), Gemini rozpoznaje produkt i szuka jego wartości odżywczych (Google Search)
  - v88: gest Wstecz zamyka okno, pytanie przed utratą wpisanych danych, sync nie kasuje wpisywanej wagi i odświeża
    widok na ekranie, otwieranie z kopii przy słabym zasięgu, aparat i mikrofon gasną po anulowaniu
  - v87: poprawne przeliczanie gramatury, spóźnione wyniki AI nie psują innego wpisu, edycja przez północ, cele z chmury
    przy otwartych Ustawieniach, szybki Dziennik z olejami w suplementach
  - v86: jakość masy / redukcji na karcie wagi (tłuszcz i reszta z InBody i wagi domowej, pas)
  - v85: planowane tempo i waga docelowa, prognoza wagi, propozycja korekty celu kcal
  - v84: zapotrzebowanie na karcie wagi jako zakres, z okna do 56 dni
  - v83: masa tłuszczu w kg (liczona z wagi i PBF) na karcie wagi i w Dzienniku
  - v82: przypomnienia w Dzienniku o pomiarze pasa (>7 dni) i InBody (>6 tygodni)
  - v81: obwód pasa — pole w Dzienniku i zakładka na karcie wagi
  - v81: osobna historia InBody na karcie wagi (zakresy 90 dni/rok/wszystko, odczyt wydruku ze zdjęcia)
  - v80: karta wagi ze średnią 7-dniową, tempem i szacowanym zapotrzebowaniem kcal z 28 dni
  - 2026-12-23: skrypt `tools/check_dane.js` — sprawdza scalanie, nagrobki i eksport/import (`node tools/check_dane.js`)
  - 2026-12-19: skrypt `tools/push_waga.py` — import wagi/SMM/PBF z Xiaomi S400 przez WSL do `meta/weights` (konfiguracja konta i harmonogram po stronie użytkownika)

**Pozostało (świadomie odłożone):**
- Wielojęzyczność — raczej bez sensu przy aplikacji dla jednego użytkownika
- Realtime sync (nasłuchiwanie zmian na żywo między urządzeniami) — obecnie sync przy logowaniu/zapisie

**Zaplanowane — budowanie nawyku** (ustalone 2026-10-10, wdrażane etapami, każdy testowany osobno):
1. ✅ (v65) Tryb celu Redukcja / Utrzymanie / Masa (`settings.goalMode`, domyślnie redukcja) — jedna funkcja
   oceny dnia zamiast trzech kopii (`isBadHistoryDay`, `buildNutritionChart`, pasek w Dzienniku),
   tolerancja ±5%, przy masie „poniżej celu” oceniane dopiero dla minionych dni, pomarańcz
   (`--off-goal`) zamiast czerwieni, tekst „zostało / ponad cel / brakuje”, tryb przekazywany do AI
2. ✅ (v65) Seria i regularność — dzień zaliczony przy ≥50% celu kcal; 7 kropek Pn–Nd + „X/Y · seria N dni”
   w karcie podsumowania; 1 dzień zapasu na tydzień kalendarzowy; liczone z `entries_*`, bez nowych danych
3. ✅ (v65) Pasek podpowiedzi w Dzienniku (jeden slot): zachęta do uzupełnienia wczoraj/przedwczoraj; przy
   przerwie ≥3 dni ton „zaczynamy od dziś”; × ukrywa do jutra (per-urządzenie); przy okazji poprawka
   godziny/posiłku przy dodawaniu wpisu na miniony dzień
4. ✅ (v65) Karta tygodniowa w Historii (zamknięty tydzień Pn–Nd, bez AI) + zajawka w pasku podpowiedzi w poniedziałek
5. ✅ (v65) Skróty w `manifest.json` (Android): Dodaj posiłek, Skanuj kod (bez „Zdjęcie posiłku” — patrz CHANGELOG) — obsługa `?action=` w `app.js`

**Pomysły na później — budowanie nawyku** (z analizy 2026-10-10; odłożone, nie odrzucone):
- Chipy „Ostatnie” w modalu dodawania rozwinięte domyślnie — najczęstsza ścieżka 4 → 3 tapnięcia
- Kotwice rutyny (intencje implementacyjne): w Ustawieniach „po obiedzie w pracy → loguję”;
  przy otwarciu aplikacji po porze danego posiłku, jeśli go brak, delikatna podpowiedź w
  Dzienniku (bez powiadomień — kontekst rutyny buduje automatyzm lepiej niż przypomnienia)
- Pauza / „dzień niewliczany” (choroba, urlop) — nie zrywa serii ani statystyk regularności

## Opis projektu
Osobista aplikacja PWA do śledzenia dziennego spożycia kalorii i makroskładników (białko, węglowodany, tłuszcze). Interfejs w języku polskim. Aplikacja dla jednego użytkownika, zero kosztów.

## Stack technologiczny
- **Frontend:** HTML + CSS + vanilla JavaScript (bez frameworka — prostota, szybkość, zero bundlera)
- **Dane:** localStorage (JSON)
- **OCR etykiet:** Gemini API (darmowy tier, klucz API od użytkownika)
- **Hosting:** GitHub Pages
- **PWA:** manifest.json + service worker (offline)

## Struktura plików

```
/
├── index.html          # SPA — główna strona
├── css/
│   └── style.css       # Style (mobile-first, dark/light mode)
├── js/
│   ├── app.js          # Inicjalizacja, podpięcie zdarzeń
│   ├── storage.js      # Warstwa localStorage (CRUD wpisów, merge do synca)
│   ├── ui.js           # Renderowanie widoków, obsługa formularzy
│   ├── recipes.js      # Przepisy: kreator, składniki, porcje
│   ├── ocr.js          # Integracja z Gemini API (etykieta, zrzut ekranu, zdjęcie posiłku, głos)
│   ├── voice.js        # Rozpoznawanie mowy (Web Speech API)
│   ├── barcode.js      # Skaner kodów kreskowych (BarcodeDetector + Open Food Facts)
│   └── firebase-sync.js # Synchronizacja Firestore + logowanie Google
├── sw.js               # Service worker (cache offline)
├── manifest.json       # PWA manifest
├── icons/              # Ikony PWA (192x192, 512x512)
└── PLAN.md
```

## Model danych

```javascript
// Pojedynczy wpis posiłku
{
  id: "uuid",
  date: "2026-07-15",       // YYYY-MM-DD
  time: "12:30",            // HH:MM
  name: "Jogurt grecki",    // nazwa produktu/posiłku
  grams: 150,               // gramatura (opcjonalna)
  kcal: 230,
  protein: 15,              // białko [g]
  carbs: 12,                // węglowodany [g]
  fat: 14,                  // tłuszcze [g]
  fiber: 3,                 // błonnik [g]
  meal: "sniadanie",        // "sniadanie" | "obiad" | "kolacja" | "przekaska"
  source: "manual"          // "manual" | "ocr"
}

// Cele dzienne (ustawienia)
{
  kcalGoal: 2000,
  proteinGoal: 150,
  carbsGoal: 200,
  fatGoal: 70,
  fiberGoal: 30,
  geminiApiKey: "..."       // klucz Gemini, przechowywany lokalnie
}

// Waga (localStorage klucz "weights")
{
  "2026-07-16": { kg: 81.2, updatedAt: "ISO" }  // usunięcia jako { deleted: true, updatedAt }
}
```

## Faza 1 — MVP (do zbudowania teraz)

### Krok 1: Szkielet PWA
- Utworzyć `index.html` z meta viewport, manifest link, rejestracja SW
- `manifest.json` z nazwą "Licznik Kalorii", kolorami, ikonami
- `sw.js` — cache-first dla plików statycznych (app shell)
- Proste ikony (można wygenerować placeholder SVG)
- **Kryterium:** apka instaluje się na telefonie przez "Dodaj do ekranu głównego"

### Krok 2: Warstwa danych (storage.js)
- `getEntries(date)` — pobranie wpisów z danego dnia
- `addEntry(entry)` — dodanie wpisu (generuje UUID)
- `updateEntry(id, data)` — edycja wpisu
- `deleteEntry(id)` — usunięcie wpisu
- `getDailySummary(date)` — suma kcal/B/W/T dla dnia
- `getSettings()` / `saveSettings(settings)` — cele + klucz API
- Dane w localStorage pod kluczami: `entries_YYYY-MM-DD`, `settings`

### Krok 3: Interfejs — widok dzienny (główny)
- **Nagłówek:** data (z nawigacją ← dzisiaj →), podsumowanie dnia (kcal i makra vs cele)
- **Paski postępu:** wizualne słupki dla kcal, B, W, T (kolor zmienia się przy przekroczeniu celu)
- **Lista wpisów:** karty z nazwą, godziną, kcal, makra — swipe lub przycisk do usunięcia
- **Przycisk "+" (FAB):** otwiera formularz dodawania
- **Design:** mobile-first, ciemny motyw domyślny, duże przyciski dotykowe (min 48px)

### Krok 4: Formularz ręcznego dodawania
- Pola: nazwa produktu, gramatura (opcjonalna), kcal, białko, węglowodany, tłuszcze
- Walidacja: kcal wymagane, makra opcjonalne (ale zachęcane)
- Przelicznik "na 100g → na porcję": jeśli user poda gramaturę, może wpisać wartości /100g a apka przeliczy
- Przycisk "Zapisz" → dodaje do dziennika, wraca do widoku dziennego

### Krok 5: Zdjęcie etykiety (ocr.js)
- Przycisk "Skanuj etykietę" w formularzu dodawania
- Otwiera aparat telefonu (`<input type="file" accept="image/*" capture="environment">`)
- Wysyła zdjęcie do Gemini API z promptem:

```
Przeanalizuj zdjęcie etykiety wartości odżywczych produktu spożywczego.
Zwróć WYŁĄCZNIE JSON w formacie:
{
  "name": "nazwa produktu jeśli widoczna, inaczej null",
  "per100g": {
    "kcal": number,
    "protein": number,
    "carbs": number,
    "fat": number
  }
}
Jeśli nie rozpoznajesz etykiety, zwróć: {"error": "nie rozpoznano etykiety"}
```

- Parsuje odpowiedź, wypełnia formularz (user weryfikuje i może edytować przed zapisaniem)
- Obsługa błędów: brak klucza API → komunikat z linkiem do ustawień, błąd sieci → komunikat
- **Ustawienia:** pole na klucz Gemini API (z instrukcją jak go zdobyć: aistudio.google.com)

### Krok 6: Widok ustawień
- Cele dzienne (kcal, białko, węglowodany, tłuszcze)
- Klucz Gemini API (pole input type=password, przycisk pokaż/ukryj)
- Instrukcja: "Wejdź na aistudio.google.com → Get API Key → Create → skopiuj klucz"
- Przycisk "Wyczyść dane" (z potwierdzeniem)

### Krok 7: Nawigacja
- Dolny pasek nawigacji (3 zakładki): Dziennik | Historia | Ustawienia
- **Historia:** lista dni z podsumowaniem kcal (prosty widok, bez wykresów na start)

## Wymagania niefunkcjonalne
- Mobile-first, responsywny (ale priorytet to ekran telefonu ~375px)
- Offline-capable (service worker cachuje app shell; dane i tak w localStorage)
- Szybki start (<1s na przeciętnym telefonie)
- Brak zewnętrznych zależności (zero npm, zero CDN) — wszystko inline/lokalne
- Polski interfejs

## Prompt dla Gemini API
Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=API_KEY`

Payload:
```json
{
  "contents": [{
    "parts": [
      {"text": "PROMPT_TUTAJ"},
      {"inline_data": {"mime_type": "image/jpeg", "data": "BASE64_ZDJECIA"}}
    ]
  }]
}
```

## Faza 2 — dodane po MVP
- **Eksport/import danych (kopia zapasowa):** przycisk w Ustawieniach eksportuje wszystkie wpisy + ustawienia do pliku JSON (`Storage.exportData()`), import scala dane z pliku z istniejącymi (dedupe po `id`, `Storage.importData()`).
- **Synchronizacja z Firebase:** logowanie Google (Firebase Auth) + Firestore jako zapasowe/synchronizowane miejsce przechowywania. localStorage pozostaje źródłem prawdy do renderowania (szybkie, offline-first); po zalogowaniu dane są scalane (union po `id`) między lokalnym storage a Firestore (`users/{uid}/days/{date}`, `users/{uid}/meta/settings`), a każdy zapis wpisu/ustawień jest też wypychany do chmury w tle. Konfiguracja `firebaseConfig` wklejana ręcznie w Ustawieniach (użytkownik zakłada własny projekt na console.firebase.google.com, włącza Authentication → Google i Firestore Database). SDK Firebase ładowany dynamicznie z CDN (gstatic.com) tylko gdy konfiguracja jest ustawiona — nie obciąża aplikacji, gdy funkcja nieużywana.
  - Zalecane reguły bezpieczeństwa Firestore:
    ```
    match /databases/{database}/documents {
      match /users/{userId}/{document=**} {
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }
    ```

## Faza 3 — dodane po fazie 2 (2026-07-16)
- **Skaner kodów kreskowych:** przycisk w formularzu dodawania otwiera skaner — na wspieranych przeglądarkach (Chrome/Android) kamera + natywne API `BarcodeDetector` (zero zależności), w pozostałych ręczne wpisanie kodu. Dane z Open Food Facts (`/api/v2/product/{kod}.json`) jako wartości na 100 g — działają z istniejącym przelicznikiem gramatury. Moduł: `js/barcode.js`.
- **Zdjęcie posiłku → AI:** przycisk otwiera aparat, Gemini szacuje nazwę, gramaturę i makra CAŁEJ widocznej porcji (prompt `PROMPT_MEAL` w `js/ocr.js`, source: `photo`). Wartości trafiają do formularza do weryfikacji.
- **Statystyki tygodniowe:** karta "Ostatnie 7 dni" na górze Historii — słupki kcal (czerwone przy przekroczeniu celu, przerywana linia celu), średnie kcal/B/W/T oraz "dni w celu" liczone tylko z dni z wpisami. Klik w słupek/dzień przechodzi do dziennika tego dnia. Renderowanie: `renderWeeklyStats()` w `js/ui.js`, czysty HTML/CSS (bez bibliotek).

## Faza 4 — dodane po analizie rynku (2026-07-16)
- **Śledzenie wagi:** pole "⚖️ Waga" pod podsumowaniem dnia (zapis per dzień, `Storage.setWeight`), dane w localStorage pod kluczem `weights` jako mapa `{data: {kg, updatedAt}}` z nagrobkami (deleted) — ten sam mechanizm merge co wpisy. Model carry-forward: pomiar obowiązuje do następnego pomiaru — bez wpisu danego dnia pole pokazuje ostatnią znaną wagę jako placeholder z dopiskiem "ostatni pomiar dd.mm" (`Storage.getLatestWeight`); ważenie raz w tygodniu w zupełności wystarcza. Sync przez Firestore (`users/{uid}/meta/weights`). W Historii karta "Waga — ostatnie 90 dni": wykres SVG (polyline, bez bibliotek) + aktualna/zmiana/min/max.
- **Kategorie posiłków:** pole `meal` we wpisie (`sniadanie|obiad|kolacja|przekaska`), wybór segmentowany w formularzu z domyślną kategorią wg godziny (`mealFromTime`: 4–11 śniadanie, 11–16 obiad, 16–22 kolacja, reszta przekąska). Dziennik grupuje wpisy w sekcje z sumą kcal; stare wpisy bez `meal` są przypisywane wg godziny.
- **Relog:** przycisk ⟳ na karcie wpisu kopiuje go na dziś z bieżącą godziną i kategorią wg godziny — działa też z dni historycznych.
- **Błonnik:** pole `fiber` we wpisie + `fiberGoal` w ustawieniach (domyślnie 30 g). Czwarty pasek w podsumowaniu dnia, pole w formularzu, "śr. błonnik" w statystykach tygodnia. Źródła danych: prompty Gemini (etykieta per100g, głos, zrzut, zdjęcie) i Open Food Facts (`fiber_100g`); przelicznik /100g uwzględnia błonnik, gdy jest znany.

## Faza 5 — dodane po analizie potrzeb (2026-07-19)
- **Raport odżywczy (analiza dnia względem własnych celów):** przycisk "+ Nowa analiza" pod listą wpisów w widoku dnia otwiera wybór zapisanego "celu analizy" i wysyła do Gemini listę posiłków tego dnia (nazwa, gramatura, pora, godzina, kcal/B/W/T/błonnik) razem z treścią celu i globalnym "Profilem zdrowotnym" z Ustawień. Cele to własne system prompty (nazwa + treść), zarządzane w Ustawieniach → "Cele analizy dnia" (`Storage.getGoals/addGoal/updateGoal/deleteGoal`, kolekcja `analysisGoals` z nagrobkami). Appka dokleja do każdego promptu użytkownika stały, generyczny fragment wymuszający jeden kształt odpowiedzi JSON (`meals[].flag` good/neutral/warning, `daily_summary`, `data_gaps`...) — dzięki temu jeden renderer (`renderAnalysisBody` w `js/ui.js`) obsługuje dowolny cel bez zmian w kodzie. Wynik zapisuje się per dzień+cel (`Storage.saveDailyAnalysis`, kolekcja `dailyAnalyses`, klucz `"YYYY-MM-DD__goalId"`, nadpisuje poprzedni przy ponownym uruchomieniu) i jest widoczny jako rozwijana karta z kolorowym oznaczeniem. Sync obu kolekcji przez Firestore (`meta/goals`, `meta/dailyAnalyses`). Moduł: `Ocr.analyzeDayAgainstGoal` w `js/ocr.js`.

## Faza 6 — moduł suplementów i leków (2026-08-03)
- **Ukryty domyślnie:** potrójne tapnięcie (3 kliknięcia w ciągu 800 ms) nagłówka z datą
  w widoku dziennika odsłania/chowa cały moduł (pierwotnie długie przytrzymanie 1,5 s —
  zamienione, bo na telefonie zawodziło). Stan odblokowania żyje w `sessionStorage` — znika
  dopiero przy zamknięciu karty/aplikacji (przetrwa zwykłe przeładowanie strony), nie
  synchronizuje się między urządzeniami i nie trafia do eksportu. Przy zablokowanym module
  w DOM nie renderuje się żaden ślad (ani puste sekcje).
- **Definicje** (`Storage.getSupplements/addSupplement/updateSupplement/deleteSupplement`,
  kolekcja `supplements` z nagrobkami): nazwa, dawka, pora dnia, notatki,
  flaga aktywny/pauza. Cztery typy harmonogramu (`Storage.isSupplementDueOn`): codziennie,
  wybrane dni tygodnia, co N dni, cykl brania/przerwy — każdy liczony względem `anchorDate`.
- **Dziennik przyjęć** (`Storage.toggleSupplementTaken/addAdhocSupplementLog`, kolekcja
  `supplementLog`, klucz `"YYYY-MM-DD__id"`, z nagrobkami): checklista w widoku dnia
  pogrupowana wg pory dnia, tap = odhaczenie, drugi tap = cofnięcie; osobno wpisy doraźne (lek wzięty bez definicji) przez pole
  „Leki doraźne" z szybkimi chipami.
- **Zarządzanie listą w zakładce Suplementy** (sekcja „Zarządzaj suplementami”): modal edycji
  analogiczny do „Cele analizy dnia”, widoczny tylko przy odblokowanym module. Usunięcie definicji to nagrobek — historia
  przyjęć w dzienniku pozostaje.
- **Sync:** `meta/supplements` i `meta/supplementLog` w Firestore, ten sam wzorzec
  pull→merge→zapis→push co reszta kolekcji.
- Poza zakresem (świadomie, patrz `docs/archiwum/PLAN-MODUL-SUPLEMENTY.md`): powiadomienia/przypomnienia,
  doliczanie kcal z suplementów do sum dnia (od v73 jednak jest — tylko oleje, pole `fatPerDose`), statystyki compliance w Historii, skan etykiety
  przez Gemini, szyfrowanie danych (ukrycie jest tylko wizualne).

## Co NIE weszło (świadomie)
- Wielojęzyczność
- Realtime sync (nasłuchiwanie zmian na żywo między urządzeniami) — obecnie sync tylko przy logowaniu/zapisie

## Uwagi dla implementującego
1. Zaczynaj od kroków po kolei (1→7). Każdy krok powinien dać działający rezultat.
2. Używaj `crypto.randomUUID()` do generowania ID.
3. Gemini API wymaga HTTPS — na localhost działa, na GitHub Pages też.
4. Zdjęcie konwertuj do base64 przez FileReader, przed wysłaniem zmniejsz do max 1024px (canvas resize) żeby nie przekraczać limitu payloadu.
5. Service worker: strategia cache-first dla app shell, network-first dla API calls.
6. CSS: użyj CSS custom properties dla kolorów — ułatwi dark/light mode.
7. Testuj na telefonie od początku (GitHub Pages lub `npx serve` + ngrok).
