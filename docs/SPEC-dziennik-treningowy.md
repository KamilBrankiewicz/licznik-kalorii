# Specyfikacja — Dziennik Treningowy (PWA)

> **Nie realizujemy (decyzja 2026-12-23).** Dziennik działa jako artefakt Claude
> [„Dziennik siłowni”](https://claude.ai/artifact/GxQvZmKzxLSY7tsCbeq3jj): własna baza, sync między
> urządzeniami i kolejka zapisów bez internetu. Firebase i GitHub Pages nie są potrzebne.
> Waga i pomiary zostają w Liczniku kalorii, cardio to tylko czas i dystans, a kcal z treningu nie trafiają do Licznika.
>
> Gdyby jednak kiedyś powstała PWA na GitHub Pages: miałaby wspólny localStorage i cache z Licznikiem
> (ta sama domena). Potrzebny byłby prefiks kluczy (tu `settings`, `geminiUsage` i `themePreference` się pokrywają)
> oraz zmiana `activate` w `sw.js` obu aplikacji, bo dziś kasuje każdy cache poza własnym.

> Aplikacja siostrzana Licznika Kalorii: ta sama architektura, te same zasady, inna domena.
> Dokument ma posłużyć jako punkt startowy nowego repo — sekcje 1–3 przenieś potem do jego
> `CLAUDE.md`, sekcje 4–5 do `docs/ARCHITECTURE.md`, sekcję 8 do `PLAN.md`.

## 1. Założenia (bez zmian względem Licznika)

- **Jeden użytkownik**, UI **wyłącznie po polsku**, koszt **0 zł**, hosting GitHub Pages.
- Brak backendu, bundlera, npm, frameworka i kroku budowania. Vanilla JS w IIFE na `window`.
- **localStorage = źródło prawdy**, Firestore = kopia + kanał synca między urządzeniami.
  Kolejność zawsze: zapis lokalny → render → push w tle (bez `await` przed renderem).
- Działa w pełni offline (service worker). Trening na siłowni = często brak zasięgu.
- Brak testów automatycznych; obowiązkowa ręczna checklista (kopia `MAINTENANCE.md`).
- Mobile-first, obsługa **jedną ręką, w trakcie serii**: duże przyciski, minimum pisania.

## 2. Nienaruszalne zasady (przeniesione 1:1)

1. Nagrobki `{ id, deleted: true, updatedAt }` przy każdym usunięciu synchronizowanego rekordu.
2. `updatedAt` (ISO 8601) przy każdym zapisie; merge = wyższy `updatedAt` wygrywa.
3. Bump `CACHE_NAME` w `sw.js` + tekst „vN" przy Ustawieniach przy każdej zmianie JS/CSS/HTML.
4. Nowy plik JS → `<script>` w `index.html` + `APP_SHELL` w `sw.js` + drzewko w ARCHITECTURE.
5. Klucze (Gemini, config Firebase) wpisuje użytkownik w Ustawieniach; nigdy w repo/konsoli.
6. Zmiany modelu wstecznie zgodne: domyślne wartości przy odczycie, zero migracji niszczących.
7. Podział warstw: `app.js` tylko `addEventListener` → `UI.*`; logika w `ui.js`;
   localStorage wyłącznie przez `Storage.*`.

## 3. Struktura plików

```
index.html          # SPA: widoki Trening / Historia / Postęp / Ćwiczenia / Ustawienia + modale
css/style.css       # skopiowany z Licznika (zmienne, dark/light), potem przycięty
js/app.js           # tylko podpięcie zdarzeń
js/ui.js            # render widoków, formularze, tabela META, syncWithCloud
js/storage.js       # CRUD, mergeListBy/mergeMaps, agregaty (PR, e1RM, objętość), eksport/import
js/workout.js       # aktywny trening: stan sesji, timer przerwy, wake lock (moduł Workout)
js/exercises.js     # wbudowany katalog ćwiczeń (stała) + scalanie z własnymi
js/ocr.js           # Gemini: requestGemini/callGemini + koszt (skopiowane), prompty treningowe
js/voice.js         # skopiowany: nagranie audio → transkrypcja Gemini
js/firebase-sync.js # skopiowany prawie bez zmian (pushMeta/pullAllMeta/pushDay/pullAllDays)
sw.js               # skopiowany, CACHE_NAME = 'dziennik-treningowy-v1'
manifest.json, icons/
```

**Kopiujemy z Licznika:** `firebase-sync.js`, `sw.js`, szkielet `storage.js` (merge, eksport/import,
settings), `requestGemini`/`callGemini`/`GEMINI_PRICES` z `ocr.js`, `voice.js` (ścieżka audio),
tabelę `META` + `syncWithCloud` + `pushMetaToCloud`/`flushMetaPush` z `ui.js`, toasty
(`showAiToast`/`showAiError`/`aiErrorText`), CSS bazowy, `docs/MAINTENANCE.md`.
**Nie kopiujemy:** `barcode.js`, `recipes.js`, suplementy, skrzynki `shared*`.

## 4. Model danych

### localStorage

| Klucz | Typ | Sync | Opis |
|---|---|---|---|
| `workouts_YYYY-MM-DD` | `Workout[]` | `days/{date}` | treningi danego dnia (z nagrobkami) |
| `exercises` | `Exercise[]` | `meta/exercises` | własne ćwiczenia + nadpisania wbudowanych |
| `templates` | `Template[]` | `meta/templates` | plany treningowe („Push A", „Nogi") |
| `bodyMetrics` | `{ [date]: Metric }` | `meta/bodyMetrics` | waga + obwody (opcjonalnie, F3) |
| `weeklyReviews` | `{ [YYYY-Www]: Review }` | `meta/weeklyReviews-YYYY-MM` (shard) | raporty AI tygodnia |
| `settings` | `Settings` | `meta/settings` (bez `firebaseConfig`) | |
| `activeWorkoutId` | string | nie | id trwającego treningu na tym urządzeniu |
| `geminiUsage`, `themePreference` | | nie | per-urządzenie, jak w Liczniku |

```javascript
Workout = {
  id, date: "YYYY-MM-DD",
  name: string,                 // "Push A" albo "Trening" gdy bez planu
  templateId?: string,
  startedAt: ISO, finishedAt?: ISO,   // brak finishedAt = trening w toku
  notes?: string,
  exercises: [{
    exerciseId: string,
    note?: string,
    sets: [{
      id,                         // crypto.randomUUID()
      type: "work" | "warmup" | "drop" | "failure",   // brak = 'work'
      reps?: number, kg?: number, // siłowe
      sec?: number, km?: number,  // czasowe / dystansowe (plank, bieg)
      rpe?: number,               // 6–10, opcjonalne
      done: boolean
    }]
  }],
  updatedAt: ISO
}
// nagrobek: { id, deleted: true, updatedAt }

Exercise = {
  id,                            // wbudowane: "b-przysiad", własne: uuid
  name, muscle: "klatka"|"plecy"|"nogi"|"barki"|"biceps"|"triceps"|"brzuch"|"posladki"|"cardio"|"inne",
  kind: "weight_reps" | "bodyweight_reps" | "time" | "distance_time",
  equipment?: "sztanga"|"hantle"|"maszyna"|"wyciag"|"brak"|"inne",
  archived?: boolean,
  updatedAt
}

Template = {
  id, name,
  exercises: [{ exerciseId, sets: number, reps?: string /* "6-8" */, restSec?: number }],
  updatedAt
}

Settings = {
  defaultRestSec: 120,
  weightStep: 2.5,               // krok +/- przy kg
  geminiApiKey: "", healthProfile: "",  // profil: kontuzje, cel, staż — kontekst dla AI
  firebaseConfig: "",            // per-urządzenie
  updatedAt?
}
```

**Decyzje świadome:**
- Serie zagnieżdżone w treningu, nie osobna kolekcja. Konflikt rozstrzygany per-trening
  (cały `Workout` wygrywa po `updatedAt`). Przy jednym użytkowniku wystarczy — dwa urządzenia
  nie edytują tego samego treningu jednocześnie.
- **Rekordy (PR), e1RM, objętość, serie na partię mięśniową — zawsze liczone**, nigdy
  zapisywane. Brak denormalizacji = brak rozjazdów po edycji starej serii.
- Wbudowany katalog (~50 ćwiczeń po polsku) to stała w `exercises.js`, nie trafia do
  localStorage. `Storage.getExercises()` = wbudowane scalone z `exercises` po `id`
  (`mergeListBy`) — edycja wbudowanego tworzy nadpisanie z tym samym `id`, „usunięcie"
  wbudowanego = `archived: true` (nie nagrobek, bo wbudowane wróciłoby ze stałej).
- Trening w toku zapisuje się do `workouts_*` **po każdej odhaczonej serii** — zamknięcie
  karty / pad baterii nie traci danych. Push do chmury z debounce jak `pushMetaToCloud`.

### Firestore

```
users/{uid}/days/{YYYY-MM-DD}             → { workouts: Workout[] }
users/{uid}/meta/settings                 → Settings bez firebaseConfig
users/{uid}/meta/exercises                → { list }
users/{uid}/meta/templates                → { list }
users/{uid}/meta/bodyMetrics              → { map }
users/{uid}/meta/weeklyReviews-YYYY-MM    → { map }
```
Reguły: `users/{uid}/**` tylko dla `request.auth.uid == uid` (jak w Liczniku, bez skrzynek).

## 5. Funkcje i widoki

### 5.1 Trening (widok domyślny)
- Brak aktywnego treningu: przyciski **„Pusty trening"** i lista planów → „Start".
  Pod spodem ostatni trening (data, czas, objętość).
- Aktywny trening:
  - nagłówek: nazwa, stoper od `startedAt`, „Zakończ";
  - karta na ćwiczenie; wiersz serii: `[typ] [kg ±] [powt. ±] [✓]`;
  - **podpowiedź z poprzedniego razu**: szare „ost.: 80×8, 80×7" w każdym wierszu, a nowa
    seria startuje z wartościami poprzedniej serii / ostatniego treningu;
  - ✓ seria → zapis + **timer przerwy** (`restSec` z planu albo `defaultRestSec`), pasek na
    dole, +15 s / pomiń, wibracja (`navigator.vibrate`) i dźwięk na koniec;
  - dodanie ćwiczenia: wyszukiwarka z filtrem partii, ostatnio używane na górze;
  - **Screen Wake Lock API** w trakcie treningu (degradacja: brak wsparcia = nic);
  - po „Zakończ": podsumowanie (czas, objętość, serie, nowe PR-y 🏆) + „Zapisz jako plan".
- Timer liczony z różnicy `Date.now()`, nie z `setInterval`-licznika — przeżywa uśpienie
  telefonu. Powiadomienie systemowe po przerwie w tle: **pominięte w F1** (wymaga
  push/SW notification), dodać jeśli wibracja nie wystarczy.

### 5.2 Historia
- Lista treningów od najnowszych, grupowanie po tygodniach, nazwa / czas / objętość / liczba serii.
- Kalendarz miesiąca z kropkami dni treningowych + licznik „X treningów w tym tygodniu"
  i passa tygodni (wzorem passy logowania z Licznika v65).
- Tap → szczegóły, edycja (każda seria edytowalna), usunięcie (nagrobek), „Powtórz trening".

### 5.3 Postęp
- Wybór ćwiczenia → wykres (SVG ręcznie, bez bibliotek): **e1RM** (Epley `kg × (1 + reps/30)`,
  tylko serie `work` z reps ≤ 12), max ciężar, objętość na trening.
- Tabela rekordów ćwiczenia: max kg, max e1RM, max powtórzeń przy danym ciężarze, max objętość serii.
- **Serie robocze na partię mięśniową w tygodniu** (słupki) — główny wskaźnik objętości.
- Waga ciała / obwody (F3, opcjonalnie — patrz pytania otwarte).

### 5.4 Ćwiczenia
- Katalog z filtrem partii i wyszukiwarką; dodaj / edytuj / archiwizuj własne.
- Ekran ćwiczenia = skrót do wykresu z 5.3 + historia wszystkich serii.

### 5.5 Plany
- CRUD planów: lista ćwiczeń z zakresem serii/powtórzeń i przerwą, kolejność strzałkami ↑↓
  (bez drag&drop w F1).
- **Sugestia progresji** przy starcie z planu: gdy w ostatnim treningu wszystkie serie robocze
  osiągnęły górę zakresu (`"6-8"` → 8), podpowiedź „+`weightStep` kg". Czysta reguła, bez AI.

### 5.6 Ustawienia
Domyślna przerwa, krok ciężaru, profil (kontuzje/cel), klucz Gemini (+ koszt miesiąca),
Firebase (config, logowanie, status synca), eksport/import JSON, motyw, „vN".

### 5.7 AI (Gemini, opcjonalne — wszystko działa bez klucza)
Każde wywołanie przez `requestGemini`; sukces `showAiToast`, błąd `showAiError`. AI tylko
**wypełnia formularz** — nic nie zapisuje się bez zatwierdzenia.
- **Dyktowanie serii**: „przysiad trzy serie po osiem, sto kilo" → JSON `{exerciseId, sets[]}`
  (prompt dostaje listę nazw ćwiczeń z katalogu do dopasowania).
- **Import planu z tekstu / zdjęcia** (rozpiska od trenera, zrzut z innej aplikacji) → `Template`.
- **Przegląd tygodnia**: objętość na partię, progres kluczowych bojów, regularność, profil
  zdrowotny → krótki raport (`weeklyReviews`, shard po miesiącu).

## 6. Obsługa błędów (każda ścieżka po polsku, bez cichego `catch`)
- Brak klucza Gemini → komunikat z linkiem do Ustawień.
- Brak sieci przy AI → „Brak połączenia — wpisz ręcznie", formularz dalej używalny.
- Sync nieudany → toast z nazwą kolekcji, dane lokalne nietknięte.
- Brak Wake Lock / wibracji / mikrofonu → funkcja znika lub działa bez tego, bez błędu.
- Import JSON z innej wersji → nieznane pola ignorowane, brakujące z domyślnymi.

## 7. Poza zakresem (decyzje, nie braki)
Wielojęzyczność, funkcje społecznościowe, integracje z zegarkami/Health Connect, jednostki lb,
superserie jako osobny byt (wystarczy kolejność ćwiczeń), realtime sync, paginacja historii,
czyszczenie nagrobków.

## 8. Etapy (każdy kończy się testem w przeglądarce wg checklisty)

| Faza | Zakres | Gotowe, gdy |
|---|---|---|
| **F1 — rdzeń offline** | szkielet repo (kopie z Licznika), katalog ćwiczeń, pusty trening, serie, timer przerwy, zakończenie, historia z edycją/usuwaniem, eksport/import, SW | trening zalogowany w trybie samolotowym przetrwa F5 i zamknięcie karty |
| **F2 — plany i podpowiedzi** | plany CRUD, start z planu, „ost.: …", sugestia progresji, PR-y w podsumowaniu, wake lock | drugi trening z planu ma podpowiedzi z pierwszego |
| **F3 — postęp** | wykres e1RM/max/objętość, tabela rekordów, serie/partię/tydzień, kalendarz + passa, (waga/obwody) | wykres zgadza się z ręcznie policzonymi wartościami |
| **F4 — sync** | Firebase: META, `days/`, `syncWithCloud`, debounce + `flushMetaPush` | usunięcie na telefonie nie wraca po syncu z laptopa; drugi sync = 0 zapisów |
| **F5 — AI** | dyktowanie serii, import planu, przegląd tygodnia | ścieżka bez klucza i z błędnym JSON-em daje komunikat, nie crash |

Sync celowo w F4: model danych musi się ustabilizować w F1–F3, a `firebase-sync.js` jest
kopią, więc dołożenie go później to głównie tabela `META`.

## 9. Pytania otwarte (do decyzji przed F1)
1. **Osobny projekt Firebase czy ten sam co Licznik?** Ten sam = jedno logowanie, ale wspólne
   `users/{uid}/days/*` — wtedy dokumenty treningów muszą mieć inną ścieżkę (np. `trainingDays/`).
   Rekomendacja: osobny projekt, zero ryzyka nadpisania danych diety.
2. **Waga ciała** — dublować w tej aplikacji, czy zostawić w Liczniku (już ma `weights` z SMM/BF)?
   Rekomendacja: zostawić w Liczniku, tu pominąć.
3. **Cardio** — tylko proste wpisy czas/dystans, czy coś więcej (tętno, strefy)?
   Rekomendacja: tylko czas/dystans.
4. **Kcal z treningu do Licznika** — potrzebne? Jeśli tak, najprościej ręcznie; automatyka
   wymagałaby wspólnego Firebase (pkt 1).
