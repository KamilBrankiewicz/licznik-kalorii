# Changelog

Dziennik zmian funkcjonalnych. Cel: model LLM otwierający repo za pół roku ma z tego pliku
wiedzieć **co już jest, co zostało odrzucone i dlaczego**, bez czytania całego kodu.

Format wpisu — nowe na górze:

```
## [commit lub "w toku"] YYYY-MM-DD — Tytuł
**Co:** jedno-dwa zdania o zmianie widocznej dla użytkownika.
**Dlaczego:** problem, który to rozwiązuje.
**Pliki:** lista dotkniętych plików.
**Uwagi:** pułapki, decyzje, rzeczy do zapamiętania. Pomiń, jeśli brak.
```

---

## [w toku] 2026-12-24 — Wygoda na telefonie i słaby zasięg (v88)
**Co:** gest Wstecz na Androidzie zamyka otwarte okno zamiast wychodzić z aplikacji. Wstecz, Escape i dotknięcie obok okna pytają, zanim przepadną wpisane dane („Anuluj” zamyka od razu). Synchronizacja nie kasuje wpisywanej wagi, pasa ani nazwy leku i odświeża widok, który jest na ekranie (Historia, Przepisy, Ustawienia, Suplementy). Aplikacja otwiera się z kopii, gdy serwer zwraca błąd albo nie odpowiada w 3 s. Aparat i mikrofon wyłączają się po zamknięciu okna przed udzieleniem zgody. Dziennik pokazuje właściwy dzień po zmianie daty w Suplementach, a Historia nie jest pusta po powrocie z wyszukiwania.
**Dlaczego:** drugi etap poprawek z analizy z 2026-12-24. Zmiana dnia w Suplementach była groźna: Dziennik pokazywał „Dziś”, a wpisy trafiały na inny dzień.
**Pliki:** `js/ui.js`, `js/app.js`, `js/recipes.js`, `js/barcode.js`, `sw.js`, `index.html`, `docs/ARCHITECTURE.md`, `docs/MAINTENANCE.md`, `PLAN.md`.
**Uwagi:** Wstecz obsługuje `CloseWatcher` (Chrome/Android), nie historia przeglądarki — bez niego Escape działa jak dawniej, a Wstecz jak wcześniej wychodzi. SW nie zapisuje już odpowiedzi nawigacji: strona błędu GitHuba nadpisywała `index.html` w cache.

## [w toku] 2026-12-24 — Poprawne liczby i szybszy Dziennik (v87)
**Co:** zmiana gramatury przelicza kcal i makra także dla produktów z „Ostatnich”, „Ulubionych” i podpowiedzi oraz po zdjęciu, zrzucie i głosie. Wartości jednego produktu nie przechodzą na drugi (wpis i składnik przepisu). Wynik AI lub kodu kreskowego nie trafia do okna, które w międzyczasie zamknięto albo otwarto dla czegoś innego, a raport dnia zapisuje się pod dniem, dla którego go zlecono. Edycja otwarta przed północą zapisuje się pod swoim dniem. „Zapisz” w Ustawieniach nie cofa celów, które w trakcie przyszły z chmury. Dziennik i Historia rysują się szybko także z suplementem mającym „Tłuszcz na dawkę”.
**Dlaczego:** błędy z analizy aplikacji z 2026-12-24 — zapisywały się złe liczby, a Dziennik zwalniał z każdym miesiącem danych (400 dni: 285 ms → 4 ms na komputerze).
**Pliki:** `js/ui.js`, `js/recipes.js`, `js/storage.js`, `sw.js`, `index.html`, `docs/MAINTENANCE.md`, `PLAN.md`.
**Uwagi:** `per100gOf` pomija zapisany skład na 100 g, który nie daje kcal wpisu — tak naprawiają się też stare wpisy z cudzym składem (przy edycji lub ponownym wyborze). Każdy handler z zapytaniem w oknie bierze `formGuard` przed zapytaniem i sprawdza go po nim. Sumy tłuszczu z suplementów są w pamięci (`suppFatByDate`), kasuje je każdy `setJSON` — zapis kolekcji z pominięciem `setJSON` pokazałby stare sumy.

## [w toku] 2026-12-23 — Skrypt reguł danych i testy zależne od ryzyka
**Co:** `node tools/check_dane.js` sprawdza scalanie, nagrobki oraz eksport/import wszystkich kolekcji. Zakres ręcznych testów zależy teraz od ryzyka zmiany. Aplikacja bez zmian, więc bez bumpu wersji.
**Dlaczego:** błąd w tych regułach kasuje dane, a ręcznie sprawdza się je najdłużej; pełna regresja przy zmianie jednego napisu była stratą czasu.
**Pliki:** `tools/check_dane.js`, `CLAUDE.md`, `docs/MAINTENANCE.md`, `docs/ARCHITECTURE.md`, `PLAN.md`.
**Uwagi:** jeden plik, bez npm i frameworka. Porównuje listę kolekcji w eksporcie z tabelą `META` w `ui.js`, więc zapomniana kolekcja od razu daje błąd. Nie sprawdza Firestore, UI ani service workera.

## [w toku] 2026-12-19 — Jakość masy / redukcji (v86)
**Co:** sekcja na karcie wagi (zakładki „Waga” i „Tłuszcz kg”): zmiana wagi podzielona na tłuszcz i resztę z krótką oceną, osobno dla InBody i wagi domowej, oraz zmiana pasa.
**Dlaczego:** sama zmiana kg nie mówi, czy masa lub redukcja idzie w dobrą stronę; dane trzeba było porównywać ręcznie.
**Pliki:** `js/ui.js`, `css/style.css`, `index.html`, `sw.js`.
**Uwagi:** nic nie jest zapisywane. InBody: dwa ostatnie pomiary w odstępie ≥28 dni. Waga domowa: średnie z pierwszych i ostatnich 7 dni z 56, tylko orientacyjnie; serii nie wolno mieszać. Zmiana tłuszczu i reszty poniżej 1 kg (pas: do 1 cm) = błąd pomiaru, bez oceny. Progi w `changeVerdict` to praktyczne przybliżenie.

## [w toku] 2026-12-19 — Cel kcal dostrajany do tempa i prognoza wagi (v85)
**Co:** w Ustawieniach planowane tempo i waga docelowa. Karta wagi pokazuje prognozę na 4 tygodnie (też na wykresie), przedział dat osiągnięcia wagi docelowej i czy cel kcal pasuje do planu. Gdy nie pasuje, proponuje nowy cel jednym przyciskiem, także w pasku podpowiedzi.
**Dlaczego:** cel kcal był ustawiany na oko i nie reagował na to, co pokazuje waga.
**Pliki:** `js/ui.js`, `js/storage.js`, `index.html`, `css/style.css`, `sw.js`.
**Uwagi:** nowe pola `settings.targetPace` (bez znaku, kierunek z `goalMode`) i `goalWeight` (0 = brak). Cel nigdy nie zmienia się sam. Porównujemy cel z zapotrzebowaniem + planowaną nadwyżką, nie tempo z planem — bo odchyłka tempa może wynikać z jedzenia innego niż cel. Propozycja dopiero, gdy cel wypada poza zakres, ≥14 dni od ostatniej zmiany, krok ≤150 kcal, nie poniżej 1500 kcal. Wyjątek: cel po złej stronie zapotrzebowania (np. po zmianie trybu) — pełna zmiana od razu. Różnica kcal idzie w węglowodany.

## [w toku] 2026-12-19 — Zapotrzebowanie jako zakres, z okna do 56 dni (v84)
**Co:** karta wagi pokazuje zapotrzebowanie jako zakres kcal, liczony z najdłuższego okna (56, 42 lub 28 dni) z kompletnym logowaniem. Tempo i bilans dalej z 28 dni.
**Dlaczego:** kilka dni zatrzymanej wody przesuwało wynik z 28 dni o ok. 200 kcal, a jedna liczba udawała dokładność, której nie ma.
**Pliki:** `js/ui.js`, `index.html`, `sw.js`.
**Uwagi:** okno dłuższe niż 28 dni wymaga ≥75% pełnych dni. Zakres = 2 × błąd trendu wagi (z poprawką na autokorelację) i brakujących dni, minimum ±100 kcal. Systematycznego niedologowania zakres nie obejmuje. Dzień ostatniego ważenia nie wchodzi do spożycia (waga poranna jest sprzed jedzenia).

## [w toku] 2026-12-19 — Masa tłuszczu w kg (v83)
**Co:** zakładka „Tłuszcz kg” na karcie wagi (osobno waga domowa i InBody) oraz kilogramy przy polu PBF w Dzienniku.
**Dlaczego:** procent zmienia się też od mięśni i wody; kilogramy pokazują, ile z przyrostu wagi to tłuszcz.
**Pliki:** `js/ui.js`, `css/style.css`, `index.html`, `sw.js`.
**Uwagi:** zawsze liczone jako kg × PBF (`fatKg`), nigdy zapisywane — bez zmiany modelu danych.

## [w toku] 2026-12-19 — Przypomnienia o pasie i InBody (v82)
**Co:** pasek podpowiedzi w Dzienniku przypomina o pomiarze pasa po ponad 7 dniach i o InBody po ponad 6 tygodniach od ostatniego.
**Dlaczego:** rzadkie pomiary łatwo przeoczyć, a trend wymaga regularności.
**Pliki:** `js/ui.js`, `index.html`, `sw.js`.
**Uwagi:** najniższy priorytet w `NUDGES` (po uzupełnianiu dni i podsumowaniu tygodnia). Pas po 12:00 proponuje jutrzejszy poranek. × ukrywa pas do jutra, InBody na 7 dni (`snoozeDays`). Bez wcześniejszego pomiaru nie przypomina. To podpowiedź po otwarciu aplikacji, nie powiadomienie systemowe (wymagałoby serwera push).

## [w toku] 2026-12-19 — Obwód pasa (v81)
**Co:** pole „Pas” w Dzienniku (po rozwinięciu wagi) i zakładka „Pas” na karcie wagi; pomiary trafiają też do analizy diety i raportu.
**Dlaczego:** niezależny od obu wag wskaźnik zmiany tkanki tłuszczowej.
**Pliki:** `js/storage.js`, `js/ui.js`, `js/app.js`, `index.html`.
**Uwagi:** osobna kolekcja `waist` (`meta/waist`), bo rekord dnia w `weights` jest podmieniany w całości. Tylko pomiary poranne, jeden na dzień — wieczorne po jedzeniu są nieporównywalne, więc nie ma pola na porę.

## [w toku] 2026-12-19 — Historia InBody obok wagi domowej (v81)
**Co:** karta wagi ma zakresy 90 dni / Rok / Wszystko i osobną serię InBody (żółta). Sekcja „Pomiary InBody”: formularz, odczyt wydruku ze zdjęcia (Gemini), lista z usuwaniem i cofaniem.
**Dlaczego:** pomiary InBody od 2023 r. i waga Xiaomi różnią się systematycznie; sklejone w jedną serię wyglądałyby jak utrata mięśni.
**Pliki:** `js/storage.js`, `js/ui.js`, `js/ocr.js`, `css/style.css`, `index.html`, `sw.js`.
**Uwagi:** nowa kolekcja `inbody` (mapa po dacie, nagrobki, `meta/inbody`), bo tego samego dnia mogą istnieć oba pomiary, a rekord w `weights` nadpisywałby drugi. Kg z InBody wchodzą do wspólnej linii wagi (gdy brak wagi domowej z tego dnia), SMM/PBF nigdy. Tempo i zapotrzebowanie liczone tylko z wagi domowej. Nie przeliczamy InBody na Xiaomi — aplikacja tylko pokazuje średnią różnicę ze wspólnych dni. Odczyt ze zdjęcia sprawdza kg × PBF względem kg tłuszczu. AI dostaje `pomiary_inbody` osobno z zakazem porównywania serii.

## [w toku] 2026-12-19 — Trend wagi i realne zapotrzebowanie (v80)
**Co:** karta wagi w Historii: linia = średnia 7-dniowa, kropki = pomiary; pod spodem tempo (kg/tydz.), bilans i szacowane zapotrzebowanie kcal z ostatnich 28 dni.
**Dlaczego:** przy codziennych pomiarach „zmiana” liczona z pierwszego i ostatniego punktu zależała od wahań wody; zapotrzebowanie było liczone tylko w analizie AI.
**Pliki:** `js/ui.js`, `css/style.css`, `index.html`, `sw.js`.
**Uwagi:** progi: ≥8 pomiarów na ≥14 dni oraz ≥14 dni pełnych; kcal zaokrąglone do 50. Trend to ta sama regresja co dla AI (`buildWeightBalance`), ale okno inne, więc wyniki mogą się różnić. Odrzucone: pozostałe pola z wagi (BMI, BMR, woda, kości, wiek metaboliczny, tętno) — na 45 pomiarach to głównie przeliczona waga albo szum; wykres kcal na tle wagi. Przy okazji: cztery kafelki statystyk znów w jednym wierszu.

## [w toku] 2026-12-19 — Import pomiarów z wagi Xiaomi S400 (skrypt poza PWA)
**Co:** `tools/push_waga.py` (WSL) uruchamia SmartScaleConnect i dopisuje kg/SMM/PBF do `meta/weights`; aplikacja dostaje je zwykłym syncem, bez zmian w kodzie.
**Dlaczego:** ręczne przepisywanie trzech liczb z Mi Home po każdym ważeniu.
**Pliki:** `tools/push_waga.py`, `firestore.rules`, dokumentacja. Bez bumpu `CACHE_NAME` (JS/CSS/HTML nietknięte).
**Uwagi:** `updatedAt` = czas ważenia w UTC, więc późniejsza ręczna zmiana lub usunięcie w aplikacji wygrywa z importem. Jeden pomiar na dzień: pierwszy z impedancją. Zapis maską pól tylko dla wysyłanych dni, z warunkiem `updateTime`. Osobne konto Firebase zamiast klucza konta usługi (klucz omija reguły). scaleconnect 0.4.1 zwraca kod 0 także po błędzie. Odrzucone: logowanie do Xiaomi z PWA (brak CORS, ciasteczka), osobna kolekcja `pomiary_wagi`.

## [w toku] 2026-11-24 — Widoczna edycja składnika przepisu (v79)
**Co:** karta składnika w przepisie ma przycisk ✎; modal w trybie edycji ma tytuł „Edytuj składnik” i przycisk „Zapisz zmiany”.
**Dlaczego:** edycja (np. gramatury) działała po kliknięciu w kartę, ale nic tego nie sygnalizowało — wyglądało, że się nie da.
**Pliki:** `js/recipes.js`, `index.html`, `css/style.css`, `sw.js`.

## [w toku] 2026-11-22 — Wyszukiwanie i sztuki przy składniku przepisu (v78)
**Co:** pole nazwy składnika podpowiada produkty (ulubione → składniki innych przepisów → historia wpisów) i wypełnia makro na 100g; nowe pola „Sztuk” i „g / szt.” liczą wagę (np. 5 × 60 g = 300 g).
**Dlaczego:** w modalu składnika nie było wyszukiwania po historii, a „5 jajek” trzeba było przeliczać ręcznie.
**Pliki:** index.html, js/recipes.js, js/app.js, sw.js.
**Uwagi:** wybór produktu z gramaturą wpisuje ją jako wagę sztuki. Wpis z historii bez per100g i bez gramatury jest pomijany (nieznany skład na 100g). Sztuki nie są zapisywane w składniku — tylko wynikowe gramy; ręczna zmiana wagi czyści pole „Sztuk”.

## [w toku] 2026-11-21 — Przepisy od najnowszych w „Dodaj porcję" (v77)
**Co:** lista przepisów w modalu dodawania porcji posortowana od najnowszych (`updatedAt` malejąco), jak w widoku Przepisy.
**Dlaczego:** wcześniej kolejność zapisu w localStorage — najstarsze na górze.
**Pliki:** `js/recipes.js`, `sw.js`, `index.html`.

## [w toku] 2026-11-21 — Składnik przepisu ze zdjęcia opakowania (v75)
**Co:** w modalu „Dodaj składnik" nowy przycisk „📦 Zdjęcie składnika" (v76; w v75 „Opakowanie"): zdjęcie opakowania lub samego produktu → Gemini
rozpoznaje markę/wariant i uzupełnia nazwę oraz wartości na 100g.
**Dlaczego:** nie zawsze da się sfotografować tabelę wartości odżywczych, a opakowanie jest pod ręką.
**Pliki:** `index.html`, `js/app.js`, `js/recipes.js`, `js/ocr.js`, `sw.js`.
**Uwagi:** `Ocr.analyzeProductPackage` używa `google_search` z fallbackiem bez narzędzia przy `API_ERROR`
(ten sam wzorzec co `lookupSupplementByName`). Brak danych konkretnego produktu → wartości typowe.

## [w toku] 2026-11-21 — Skaner kodu kreskowego w kreatorze przepisu pod spodem (v74)
**Co:** skaner otwarty z modalu składnika (kreator przepisu) pokazuje się teraz na wierzchu.
**Dlaczego:** wszystkie `.modal-overlay` miały `z-index: 20`, a `#barcodeOverlay` stoi w `index.html`
przed `#recipeModalOverlay`, więc rysował się pod przepisem — niewidoczny, z działającą w tle kamerą,
i wyskakiwał dopiero po zamknięciu przepisu. Ze skanerem z dziennika problemu nie było (modal wpisu jest
w DOM wcześniej).
**Pliki:** `css/style.css`, `sw.js`, `index.html`.
**Uwagi:** `#barcodeOverlay { z-index: 21 }` — skaner bywa otwierany z innych modali, więc zawsze nad nimi.

## [w toku] 2026-11-19 — Oleje z suplementów w kcal dnia (v73)
**Co:** w formularzu suplementu jest pole „Tłuszcz na dawkę, g” (`fatPerDose`). Każda odhaczona dawka takiego
suplementu (omega-3, MCT, tran) dolicza się do tłuszczu i kcal dnia (9 kcal/g); pasek kcal pokazuje
„w tym N z suplementów”.
**Dlaczego:** oleje z suplementów to realne kalorie, które dotąd nie trafiały do bilansu.
**Pliki:** `index.html`, `js/storage.js`, `js/ui.js`, `sw.js`.
**Uwagi:** liczone przy odczycie w `Storage.getDailySummary` (bez syntetycznych wpisów — brak duplikatów
przy syncu, nic nowego do synchronizowania poza polem w definicji suplementu). Wszystko, co używa
`getDailySummary` (historia, średnie, analizy AI, eksport MD), widzi oleje; suma kcal w nagłówkach posiłków nie.
Usunięcie suplementu (nagrobek) zabiera jego kcal także z minionych dni — żeby zachować historię, lepiej
wstrzymać suplement. `renderDiary` rozbity na `renderDaySummary` + `renderDiaryBody`, żeby odhaczenie
dawki odświeżało paski.

## [3e59d26] 2026-11-15 — Data rozpoczęcia suplementu, odhaczanie wstecz (v72)
**Co:** w formularzu suplementu jest pole „Biorę od” (`anchorDate`). Nowy suplement dodany na minionym dniu
dostaje ten dzień jako domyślną datę startu. Po przesunięciu daty wstecz suplement pojawia się na
wcześniejszych dniach i można odhaczyć dawki historycznie.
**Dlaczego:** `addSupplement` ustawiał `anchorDate` = dziś, a `isSupplementDueOn` ukrywa suplement przed tą
datą. Pola nie było w UI, więc nie dało się uzupełnić przyjęć z dni przed dodaniem suplementu.
**Pliki:** `index.html`, `js/ui.js`, `sw.js`.
**Uwagi:** przy harmonogramie „co N dni” i „cykl” `anchorDate` wyznacza też fazę cyklu, więc zmiana daty
przesuwa dni brania. Puste pole przy edycji zostawia dotychczasową wartość.

## [3e59d26] 2026-11-11 — Ustawienia scalane z chmurą, dosłanie po powrocie sieci (v71)
**Co:** zapis ustawień (cele, tryb celu, UID partnera) najpierw czyta ustawienia z chmury i nakłada na nie
tylko pola zmienione na tym urządzeniu. Po powrocie internetu aplikacja od razu dosyła to, co zapisało się
offline. Bez sieci nie ma już toastu „Błąd synchronizacji”.
**Dlaczego:** `pushSettingsToCloud` jako jedyny zapis omijał zasadę „scal przed zapisem” i `queueCloud`.
Telefon ze starym stanem, po przełączeniu trybu celu, nadpisywał w chmurze nowe cele i `goalHistory` z laptopa.
Od v68 push zaczyna się od odczytu, więc wpis dodany offline czekał na powrót z tła po ≥15 min albo zimny start.
**Pliki:** `js/ui.js`, `js/app.js`, `sw.js`, `index.html`, dokumentacja.
**Uwagi:** `pushSettingsToCloud(prev, settings)` — `prev` to stan sprzed edycji; chmura wygrywa, gdy jej
`updatedAt` jest nowszy niż `prev.updatedAt`. Gdy zmieniono tu cele, `goalHistory` liczy się od historii
z chmury (`nextGoalHistory(remote, …)`). `handleOnline` zeruje `lastCloudRefresh` i woła `refreshFromCloud`
(ostatnie 8 dni, bieżący miesiąc, ustawienia). Testowane z `FirebaseSync` w pamięci; nie na dwóch
prawdziwych urządzeniach ani w trybie samolotowym.

---

## [w toku] 2026-11-09 — Usunięcie śledzenia zapasu suplementów (v70)
**Co:** znika pole „Aktualny zapas" w formularzu suplementu i napis „zapas: N szt. · na X dni" na karcie.
**Dlaczego:** właściciel nie używał tej funkcji.
**Pliki:** `index.html`, `js/ui.js`, `js/storage.js`, `css/style.css`, `sw.js`.
**Uwagi:** pola `stock`/`stockBaseline`/`stockBaselineDate` w starych rekordach zostają nietknięte (bez migracji).
`packageSize` (wielkość opakowania z etykiety) zostaje. Nie przywracać bez pytania.

---

## [w toku] 2026-11-06 — Przywrócenie jasnego zielonego w motywie jasnym (v69)
**Co:** motyw jasny znów używa domyślnego zielonego `--accent` (`#34d399`) zamiast ciemnego `#047857` z v68.
**Dlaczego:** właścicielowi nie podobał się ciemniejszy zielony.
**Pliki:** `css/style.css`, `sw.js`, `index.html`.
**Uwagi:** ciemniejsze `--warning`/`--off-goal` z v68 zostają. Nie przyciemniać zielonego ponownie bez pytania, mimo słabszego kontrastu na białym.

---

## [3caa355] 2026-11-06 — Poprawki z analizy aplikacji (v68)
**Co:** wdrożenie znalezisk z `docs/ANALIZA-2026-11-06.md` (ID K-xx) i decyzji właściciela z sekcji 5 raportu.
- **Sync (K-02, K-22):** push w tle (`pushDayToCloud`, `flushMetaPush`) najpierw czyta dokument z chmury,
  scala go z lokalnym i dopiero zapisuje. Wcześniej urządzenie bez świeżego synca nadpisywało cudze wpisy.
  Wszystkie zapisy do chmury idą jedną kolejką (`queueCloud`), także pełny sync. Przy powrocie z tła
  (co ≥15 min) działa lekkie odświeżenie: ostatnie 8 dni, bieżący miesiąc kolekcji i ustawienia
  (`refreshFromCloud`, ~20 odczytów). W pełnym syncu każdy dzień ma własny `try`.
- **Dzień pełny = ≥50% celu kcal, wszędzie (K-03, K-11, K-12, K-17):** średnie, „dni w celu”, kolory w Historii,
  karta tygodnia, kalendarz, eksport Markdown i dane dla AI liczą tylko minione dni zaliczone. Dzień w toku
  i dni niepełne są przygaszone i nie liczą się jako „w celu”. „Średnia 7 dni” uśrednia tylko dni pełne
  (wcześniej puste dni liczyły się jako 0) i ma podpis o tym. AI dostaje flagi `dzien_w_toku`/`niepelny`,
  a próg „za mało danych” liczy dni pełne. Podpowiedzi i kropki tygodnia nie liczą dni sprzed pierwszego wpisu.
- **Bilans z wagi (K-04):** trend z regresji liniowej, min. 3 pomiary na ≥14 dni. Pomiar sprzed okresu
  brany jest tylko, jeśli jest ≤7 dni wcześniej. TDEE liczone ze średniej dni pełnych.
- **Historia celów w ocenie (K-06):** minione dni oceniane wg celu obowiązującego tego dnia (`goalsOnDate`).
  Tryb celu bez historii (decyzja właściciela).
- **Suplementy (K-05, K-10):** analiza AI i eksport Markdown dostają prawdziwą nazwę, nie wyświetlaną
  (cache interakcji unieważniony prefiksem `v2|`). „Planowe” dni dopiero od `anchorDate`. Dawki wstrzymanych,
  usuniętych i spoza harmonogramu widać w dniu jako „poza planem”.
- **Import/eksport (K-07, K-08, K-09):** eksport JSON bez klucza Gemini i configu Firebase. Import nie cofa
  nowszych ustawień, nie nadpisuje configu ani klucza, waliduje klucze dat i id, a po imporcie uruchamia sync.
  `parseFirebaseConfig` bez `new Function` (literał JS → JSON).
- **Czyszczenie danych (K-25):** dwa przyciski. „Tylko to urządzenie” robi to co wcześniej, plus wylogowanie
  i prawdziwy komunikat. „Urządzenie i chmura” to pełny sync → nagrobki dla wszystkiego (`Storage.tombstoneAll`)
  → sync → wyczyszczenie lokalne. Potwierdzenie: dialog i wpisanie „USUŃ”.
- **Drobne:** „⭐ Zapamiętaj składnik” działa (K-01, regresja z v64). UID partnera zapisuje się od razu (K-14).
  Timeout 60 s i osobny komunikat przy złym kluczu Gemini, blokada przycisków skanu w trakcie zapytania (K-18).
  Etykieta z samą kolumną „porcja” wypełnia formularz (K-19). Brak sieci przy starcie ponawia init Firebase
  po powrocie połączenia, a dyktowanie offline mówi o braku internetu (K-21). Indeks produktów budowany raz
  na otwarcie formularza, `per100g` zaokrąglone, rozmiar danych w Ustawieniach (K-23). Ponowne udostępnienie
  odebranego przepisu działa (K-24). `flag` z AI na białej liście (K-13). Ciemniejsze akcenty w jasnym
  motywie (K-15). Przeładowanie po aktualizacji SW czeka na zamknięcie formularza (K-20). Logika skanera
  przeniesiona z `app.js` do `UI.cancelBarcode`/`submitManualBarcode` (Escape w skanerze składnika wraca do
  składnika). Usunięte: zaślepka „Suplementy i leki” w Ustawieniach, pusty datalist, `getFrequentProducts` (K-26).
**Dlaczego:** analiza 2026-11-06. Najpoważniejsze były nadpisywanie danych w chmurze przez nieaktualne
urządzenie i statystyki nagradzające niedologowanie.
**Pliki:** `js/ui.js`, `js/storage.js`, `js/firebase-sync.js`, `js/ocr.js`, `js/recipes.js`, `js/voice.js`,
`js/app.js`, `index.html`, `css/style.css`, `sw.js` (v67→v68), dokumentacja.
**Uwagi:** zamiast pullu przyrostowego po `serverTimestamp` (wariant z raportu, sekcja 5) wdrożone lekkie
odświeżenie przy powrocie. Nie zmienia ono schematu Firestore, a przy jednym użytkowniku wystarcza
(komentarz `ponytail:` przy `refreshFromCloud`). Bez zmian: K-16 (przecinek w `type=number`, hipoteza do
sprawdzenia na telefonie), aktualizacja SDK Firebase (K-28). Stare raporty AI diety mają bilans liczony
dawną metodą.

## [b5698c4] 2026-10-31 — Automatyczne przeładowanie po aktualizacji (v67)
**Co:** gdy nowy service worker przejmie stronę, aplikacja raz się przeładowuje.
**Dlaczego:** po wdrożeniu v66 przycisk eksportu „nic nie robił”. Nawigacja idzie przez sieć
(network-first), więc HTML był nowy, ale JS pochodził jeszcze ze starego cache.
**Pliki:** `js/app.js`, `sw.js`, `index.html`.
**Uwagi:** listener `controllerchange` działa tylko wtedy, gdy strona miała już controllera przy
starcie. Przy pierwszej instalacji SW nie ma więc przeładowania. Pomaga od następnego wdrożenia,
bo ten JS musi najpierw trafić do cache. Przeładowanie następuje kilka sekund po otwarciu, więc
w praktyce nie przerywa wpisywania.

## [cd1c205] 2026-10-31 — Eksport podsumowania żywieniowego do Markdown (v66)
**Co:** w Ustawieniach → Kopia zapasowa przycisk „Eksport podsumowania (Markdown)”. Modal z zakresem
dat (domyślnie poprzedni miesiąc kalendarzowy) i notatką generuje plik `RRRR-MM-DD_dane_zywienie.md`
(data = koniec zakresu). Plik ma YAML front matter, a pod nim sekcje: nagłówek, cele, tabela dzienna,
średnie tygodniowe ISO, dni robocze vs weekend, top 15 produktów, wpisy z ≥20 g tłuszczu, wagę, suplementy
i notatkę. Przycisk „Pobierz” (Blob); „Udostępnij” (`navigator.share`) pojawia się tylko tam, gdzie
przeglądarka umie udostępniać pliki. Zapis Ustawień dopisuje zmiany celów do `settings.goalHistory`.
**Dlaczego:** dane dla zewnętrznej aplikacji. Spec od użytkownika.
**Pliki:** `index.html`, `js/app.js`, `js/ui.js`, `sw.js`, `docs/ARCHITECTURE.md`.
**Uwagi:** dzień niepełny = <3 wpisy lub <1000 kcal; jest w tabeli, ale nie wchodzi do średnich.
Ta reguła jest niezależna od `LOGGED_DAY_SHARE`. Eksport celowo pomija `meal`, `time` i błonnik
(dane nierzetelne). Historia celów działa dopiero od v66, bo wcześniej cele były nadpisywane. Dla
dni sprzed `goalHistory[0].date` % realizacji liczy się względem celów aktualnych, a plik ma o tym
dopisek. Kolumny „źródło” przy wadze nie ma, bo pomiary go nie zapisują. Liczby mają kropkę dziesiętną
(łatwiej je sparsować).

## [cfb2dc4] 2026-10-10 — Skróty na ikonie aplikacji (Android) (v65)
**Co:** przytrzymanie ikony zainstalowanej aplikacji pokazuje „Dodaj posiłek” (otwiera formularz)
i „Skanuj kod kreskowy” (formularz + skaner od razu). Działa też w PWA zainstalowanej na Windows
(prawy przycisk na ikonie); iOS nie obsługuje.
**Dlaczego:** etap 5 planu nawyków — krótsza droga od zamiaru do wpisu.
**Pliki:** `manifest.json`, `js/app.js`, `js/ui.js`.
**Uwagi:** URL-e `./?action=…` (nie `index.html?action=…` — lokalny `npx serve` przekierowuje
`/index.html` i gubi parametr). `handleLaunchAction` czyści parametr przez `history.replaceState`,
żeby przeładowanie nie powtarzało akcji. Bez skrótu „Zdjęcie posiłku”: przeglądarka nie otworzy
wyboru pliku/aparatu bez tapnięcia, więc byłby identyczny jak „Dodaj posiłek”. Skróty pojawiają się
dopiero po ponownej instalacji PWA lub aktualizacji manifestu przez Chrome (może potrwać do doby).

## [cfb2dc4] 2026-10-10 — Podsumowanie poprzedniego tygodnia (v65)
**Co:** na górze Historii karta zamkniętego tygodnia Pn–Nd: kropki logowania i X/7, średnie kcal i
białka wobec celów z liczbą dni w celu (wg trybu celu), średnia waga; obok neutralna (bez kolorów
dobrze/źle) zmiana względem tygodnia wcześniej. W poniedziałek pasek podpowiedzi w Dzienniku:
„Podsumowanie poprzedniego tygodnia jest gotowe. [Zobacz]” — kliknięcie otwiera Historię i ukrywa pasek.
**Dlaczego:** etap 4 planu nawyków — samo zapisywanie działa słabiej niż zapisywanie + przegląd
wyników; poniedziałek jako moment „nowego startu”. Karta w Historii, w Dzienniku tylko zajawka,
żeby nie dokładać stałych elementów do głównego widoku.
**Pliki:** `js/ui.js`, `index.html`, `css/style.css`.
**Uwagi:** bez AI i bez nowych danych. Pasek podpowiedzi ma teraz listę `NUDGES` (kolejność =
priorytet: uzupełnianie dni > zajawka tygodnia), każda zwraca `{ kind, text, actions:[{label, run}] }`.

## [cfb2dc4] 2026-10-10 — Pasek podpowiedzi: uzupełnianie wczoraj/przedwczoraj (v65)
**Co:**
- Nad kartą podsumowania (tylko na „dziś”) pasek „Uzupełnisz z pamięci niepełne dni?” z przyciskami
  dni (wczoraj i/lub przedwczoraj, jeśli są niezaliczone — próg jak w serii). × ukrywa do jutra.
- Po przerwie ≥3 dni zamiast wyliczania braków: „Dobrze, że wracasz — zaczynamy od dziś.” (z
  przyciskiem tylko do wczoraj); znika po zalogowaniu dzisiejszego dnia. Bez historii — brak paska.
- Dodawanie na miniony dzień (formularz i porcja z przepisu): domyślnie pierwszy niewypełniony
  posiłek (śniadanie → obiad → kolacja) i jego typowa godzina; zmiana posiłku zmienia godzinę.
  Wcześniej godzina „teraz” wrzucała np. wczorajszy obiad do kolacji.
**Dlaczego:** etap 3 planu nawyków — luki w logowaniu łatwiej zamknąć od razu niż po tygodniu;
starszych dni nie proponujemy (z pamięci za trudne, decyzja użytkownika).
**Pliki:** `js/ui.js`, `js/storage.js`, `js/recipes.js`, `index.html`, `css/style.css`.
**Uwagi:** `#nudgeSlot` to jeden slot na podpowiedzi — `renderNudge` bierze pierwszą niepustą z
listy funkcji (kolejność = priorytet); kolejne podpowiedzi dopisywać tam, nie dokładać nowych
pasków. Ukrycie per-urządzenie w `nudgeDismissed` (`{ rodzaj: data }`), poza sync/eksportem.

## [cfb2dc4] 2026-10-10 — Regularność logowania: kropki tygodnia i seria (v65)
**Co:** na górze karty podsumowania w Dzienniku 7 kropek Pn–Nd tygodnia oglądanego dnia (pełna =
dzień zaliczony, przerywana = brak, obwódka = dziś jeszcze niezaliczony) i tekst „X/Y · seria N dni”.
Kropka jest klikalna — przenosi na ten dzień.
**Dlaczego:** etap 2 planu nawyków — widoczna, wyrozumiała miara regularności („5/7”) zamiast
zero-jedynkowej serii, która po jednym potknięciu zniechęca.
**Pliki:** `js/ui.js`, `index.html`, `css/style.css`.
**Uwagi:** dzień zaliczony = zalogowane ≥50% celu kcal (`LOGGED_DAY_SHARE`). Seria liczona wstecz
od dziś: dziś niezaliczone nie przerywa, 1 brak na tydzień kalendarzowy to „dzień zapasu” (nie
dolicza się, nie zrywa), drugi brak w tym samym tygodniu kończy serię. Wszystko wyliczane z
`entries_*` przy renderze — brak nowych danych i synca, uzupełnienie wstecz samo naprawia serię.

## [cfb2dc4] 2026-10-10 — Tryb celu Redukcja/Utrzymanie/Masa, łagodniejsza ocena dnia (v65)
**Co:**
- W „Cele dzienne” przełącznik trybu (zapis od razu po kliknięciu, jak motyw). Redukcja: poza celem
  = powyżej celu kcal; Masa: poniżej; Utrzymanie: odejście w którąkolwiek stronę.
- Tolerancja ±5% (2060 przy celu 2000 to wciąż „w celu”), także dla białka.
- „Za mało” oceniane tylko dla minionych dni — dziś niedobór to normalny stan, nie porażka.
- Dzień poza celem pomarańczowy (`--off-goal`) zamiast czerwonego: pasek kcal, słupki tygodnia,
  kropki kalendarza i listy historii.
- Obok celu kcal w Dzienniku tekst: „zostało 420”, „350 ponad cel”, „brakuje 900”, „cel osiągnięty ✓”.
- Tryb celu przekazywany do analizy diety AI (`cele.tryb_celu`).
**Dlaczego:** pierwszy etap zmian budujących nawyk logowania (analiza 2026-10-10, plan w `PLAN.md`):
czerwony stan „porażki” i ocena zero-jedynkowa sprzyjają efektowi „a, co tam” i porzucaniu
logowania; przy masie kierunek oceny był odwrócony.
**Pliki:** `js/ui.js`, `js/app.js`, `js/storage.js`, `index.html`, `css/style.css`, `sw.js`.
**Uwagi:** cała ocena dnia przechodzi przez `isBadHistoryDay(summary, metric, date)` +
`metricWithGoal()` — wcześniej była skopiowana w `buildNutritionChart` i w `renderDiary`. Kolejne
etapy (seria, karta tygodniowa) mają korzystać z tej samej funkcji. Pomarańcz zamiast `--warning`,
bo `--warning` = kolor paska węglowodanów.

## [f3c4d4e] 2026-10-07 — Przegląd kodu: sync, poprawki błędów, koszt zapytań Gemini (v64)
**Co:**
- Sync wysyła do Firestore tylko dokumenty, które po merge różnią się od chmury (wcześniej każde
  otwarcie aplikacji przepisywało wszystkie dni i kolekcje). Każda kolekcja synchronizuje się we
  własnym `try` — błąd jednej nie blokuje reszty, toast mówi która zawiodła.
- Raporty AI (`dailyAnalyses`, `supplementAnalyses`, `dietAnalyses`) shardowane po miesiącach
  w Firestore jak log suplementów (limit 1 MB na dokument). Stary dokument zbiorczy jest scalany
  i opróżniany przy syncu.
- Ustawienia mają `updatedAt` — wygrywa nowsza wersja (dawniej chmura zawsze nadpisywała lokalne,
  np. zmienione offline). `firebaseConfig` nie trafia już do chmury.
- Poprawki: wpis 0 kcal dało się dodać, ale nie edytować; aplikacja otwarta przez północ zapisywała
  na wczoraj; ulubiony z modalu składnika nie szedł do chmury; daty UTC zamiast lokalnych
  (`anchorDate`, `stockBaselineDate`, pokrycie zapasu); dane od partnera i z AI normalizowane przed
  zapisem/renderem; odmiana „N przepisy/suplementy"; toast zawija tekst i nie chowa się pod FAB.
- Analiza diety: `szacowany_deficyt_dzienny` dodatni = deficyt (był ujemny), pole `szacowana_tdee`
  zgodne z formatem odpowiedzi. Stare zapisane raporty mają odwrotny znak deficytu.
- Gemini: jedno `requestGemini` dla całego HTTP, `responseMimeType: application/json`, osobny
  komunikat przy 429 (limit darmowego tieru), wspólne `UI.aiErrorText`/`UI.showAiError`.
- **Koszt zapytania**: toast sukcesu akcji AI ma drugą, drobną linijkę „≈0,4 gr · 1,2k tok";
  w Ustawieniach → Klucz Gemini API suma bieżącego miesiąca (per-urządzenie).
- Odporność: pełny localStorage → komunikat zamiast cichej porażki (`Storage` rzuca
  `STORAGE_FULL`, `app.js` łapie globalnie); `navigator.storage.persist()`; cofnięcie
  odznaczenia wszystkich dawek suplementu.
- Uproszczenia: 11 funkcji `merge*` → `mergeListBy` + `mergeMaps`; 20 par push/pull w
  `firebase-sync.js` → `pushMeta`/`pullAllMeta` + tabela `META` w `ui.js`; recipes.js korzysta
  z helperów `UI` zamiast kopii; usunięty martwy kod. SW pobiera shell z `cache: 'reload'`.
- Dokumentacja: CHANGELOG z hashami commitów zamiast „niezacommitowane", poprawiony model danych
  w CLAUDE.md/ARCHITECTURE.md, `firestore.rules` jako kopia referencyjna, zrealizowane plany
  suplementów w `docs/archiwum/`.

**Dlaczego:** przegląd repo — koszt synca rósł z historią i po 1–2 latach zjadałby darmowy limit
Firestore; kilka błędów realnie gubiło lub przekłamywało dane.
**Pliki:** `js/ui.js`, `js/storage.js`, `js/firebase-sync.js`, `js/ocr.js`, `js/recipes.js`,
`js/app.js`, `css/style.css`, `index.html`, `sw.js` (bump v63→v64), `firestore.rules`, dokumentacja.
**Uwagi:** cennik Gemini w `GEMINI_PRICES` (`ocr.js`) jest przepisany ręcznie — modele 3.7/3.8
Flash drożeją 1.01.2027. Pierwszy sync po aktualizacji zapisze shardy raportów (jednorazowo).

## [164450d] 2026-09-14 — Etykieta: gramatura porcji z kolumny „porcja"
**Co:** Skan etykiety (📷 Etykieta) rozpoznaje teraz także kolumnę „porcja" i wagę porcji.
  Gdy etykieta ma obie kolumny, pole gramów jest wypełniane wagą porcji (podaną wprost, a gdy
  jej brak — wyliczoną z proporcji kcal porcja / kcal 100 g), więc makra od razu odpowiadają
  całej porcji. Etykiety tylko „na 100 g" działają jak dotąd (100 g).
**Dlaczego:** dla gotowych dań (np. Gastro Paczka) wpisywało się 100 g i trzeba było zgadywać
  wagę opakowania, żeby wyjść na porcję.
**Pliki:** `js/ocr.js` (PROMPT_LABEL: pola `servingGrams`, `perServing` + zasady), `js/ui.js`
  (`labelServingGrams`), `sw.js` + `index.html` (bump v62→v63).
**Uwagi:** model tylko przepisuje liczby z etykiety — dzielenie robi kod, nie LLM.
  `pendingPer100g` nadal trzyma wartości na 100 g, więc zmiana gramów przelicza jak dotąd.

## [e7de554] 2026-08-05 — Zwinięta sekcja "Raporty odżywcze" w Dzienniku
**Co:** Na karcie Dziennik dwie sekcje raportów AI ("Raport odżywczy" i "Analiza AI diety")
  są teraz schowane pod jedną zwijaną sekcją "Raporty odżywcze" (domyślnie zwiniętą).
  Przy okazji doprecyzowano ich nazwy: "Analiza wybranego celu" (dawniej "Raport odżywczy" —
  analiza jednego dnia względem jednego wybranego własnego celu z Ustawień) i "Analiza
  wszystkich celów" (dawniej "Analiza AI diety" — analiza tygodnia/miesiąca/kwartału względem
  wszystkich liczbowych celów dziennych naraz).
**Dlaczego:** karta Dziennik robiła się zatłoczona — obie sekcje raportów były zawsze widoczne
  na dole, nawet gdy użytkownik ich w danej chwili nie potrzebował.
**Pliki:** `index.html`, `js/ui.js`, `sw.js` (bump v60→v61).
**Uwagi:** czysto strukturalna zmiana — użyto istniejącego wzorca `.settings-accordion`
  (natywny `<details>/<summary>`, bez dodatkowego JS). Świadomie NIE dodano wyboru
  tydzień/miesiąc do "Analizy wybranego celu" — wymagałoby to nowego formatu promptu/odpowiedzi
  AI dla wielu dni naraz (obecny format w `ocr.js` analizuje posiłek-po-posiłku, nieskalowalne
  na dłuższe okresy).

## [c4c9542] 2026-08-05 — Wykres liniowy historii (tydzień/miesiąc/kwartał) + średnia 7-dniowa
**Co:** W widoku Historia dodano przełącznik zakresu Tydzień/Miesiąc/Kwartał. Tydzień to
  dotychczasowe 7 słupków. Miesiąc i kwartał to wykresy liniowe SVG (30/90 dni) z linią celu
  i statystykami (średnia, min, max, dni w celu). Dla miesiąca/kwartału dodatkowo przełącznik
  „Miara: Suma dnia / Średnia 7 dni" — wygładza wykres kroczącą średnią z ostatnich 7 dni
  kalendarzowych (dni bez wpisu liczone jako 0, jak w typowych wykresach epidemiologicznych).
**Dlaczego:** słupki dla 30/90 dni byłyby nieczytelne — liniowy wykres lepiej pokazuje trend,
  a surowe dzienne wartości są zaszumione, więc średnia krocząca ułatwia odczyt kierunku.
**Pliki:** `index.html`, `js/ui.js`, `js/app.js`, `css/style.css`, `sw.js` (bump v58→v60).
**Uwagi:** `buildNutritionChart()` w `ui.js` wzorowana na istniejącej `buildWeightChart()`.
  Dni bez wpisów są odfiltrowywane przed rysowaniem (po ewentualnym wyliczeniu średniej), oś X
  mapowana po dacie (nie po indeksie), więc przerwy w danych tworzą realne odstępy na wykresie.
  `computeMovingAverage()` liczy okno 7-dniowe na pełnej tablicy dni zakresu (z zerami dla
  brakujących wpisów) — dopiero potem filtrowane są dni bez oryginalnego wpisu.

## [6fbb9ac] 2026-08-04 — Udostępnianie suplementów/leków partnerowi
**Co:** Przycisk „Udostępnij" przy każdym suplemencie/leku na liście definicji. Wysyła kopię
  definicji (bez zapasu/harmonogramu aktywności — `active`/`stockBaseline` partner ustawia
  sam) na skrzynkę odbiorczą partnera; przy najbliższym syncu partnera pozycja trafia do jego
  listy suplementów jako nowy, niezależny rekord (`shared: true`, własne `id`/`updatedAt`).
**Dlaczego:** analogiczny mechanizm do „Udostępnianie przepisów partnerowi" niżej — dwie
  niezależne osoby na dwóch kontach, które chcą przekazać sobie gotowy suplement/lek bez
  ręcznego przepisywania składu i dawkowania.
**Pliki:** `js/firebase-sync.js`, `js/storage.js`, `js/ui.js`, `sw.js`, `index.html`,
  `docs/ARCHITECTURE.md`.
**Uwagi:** wzorowane 1:1 na `sharedRecipes` — jednorazowa skrzynka `sharedSupplements/{uid}/inbox`
  poza drzewem `users/{uid}`, bez nagrobków i `merge*` (nie ma czego scalać), z tym samym
  lokalnym guardem przed podwójnym importem (`seenSharedSupplementIds`, analogicznie do
  `seenSharedRecipeIds`). Reguły bezpieczeństwa Firestore dla `sharedSupplements` trzeba
  dopisać ręcznie w konsoli Firebase — patrz `ARCHITECTURE.md` sekcja 7.

---

## [46768d2] 2026-08-04 — Dodawanie suplementów/leków ze zdjęcia etykiety i po nazwie (AI)
**Co:** Dwa nowe sposoby wypełniania formularza suplementu/leku: „📷 Ze zdjęcia etykiety"
  (Gemini analizuje zdjęcie opakowania) i „🔍 Znajdź po nazwie" (Gemini z groundingiem
  Google Search). Oba tylko wypełniają formularz — zapis wymaga ręcznego zatwierdzenia.
  Formularz suplementu rozszerzony o: typ (suplement/lek, badge „lek" na liście), formę,
  wielkość opakowania, markę, skład (dynamiczna lista składników w zwijanej sekcji),
  zalecenia przyjmowania, ostrzeżenia. Analiza AI suplementów (`Ocr.analyzeSupplements`)
  wykorzystuje teraz skład (`ingredients`), jeśli jest dostępny, zamiast zgadywać po nazwie.
**Dlaczego:** ręczne przepisywanie składu z etykiety było żmudne i podatne na literówki
  w dawkach — te dane są jednocześnie podstawą analizy interakcji/sumowania dawek.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/app.js`, `js/ocr.js`, `sw.js`.
**Uwagi:** `Ocr.callGemini` przyjął trzeci opcjonalny parametr `extraPayload` (używany do
  `tools: [{ google_search: {} }]` przy wyszukiwaniu po nazwie) — żadne istniejące wywołanie
  nie zmieniło zachowania. Wyszukiwanie po nazwie ma jedną próbę ponowną bez groundingu przy
  błędzie HTTP. Model danych suplementu wstecznie zgodny — stare rekordy bez nowych pól
  działają bez zmian, bez migracji. `storage.js`, nagrobki, merge i sync nie wymagały zmian
  (cały obiekt suplementu już podróżował w całości). Zob. `docs/archiwum/PLAN-SUPLEMENTY-AI-DODAWANIE.md`.

---

## [c2a5371] 2026-08-04 — Usprawnienia modułu suplementów (6 poprawek)
**Co:** Sześć poprawek modułu suplementów wg `docs/archiwum/PLAN-USPRAWNIENIA-SUPLEMENTY.md`:
  (1) `escapeHtml` escapuje też `"`/`'`, więc nazwy z cudzysłowem nie psują atrybutów HTML;
  (2) szybkie chipy leków doraźnych (`adhocQuickItems`) mają teraz nagrobki, merge po
  `updatedAt`, sync do Firestore (`meta/adhocQuickItems`) i obsługę w eksporcie/imporcie —
  wcześniej żyły tylko lokalnie i znikały przy czyszczeniu danych bez śladu; (3) zapas
  suplementu przeszedł z modelu „bieżąca liczba nadpisywana przy każdym odhaczeniu" na
  „baza (`stockBaseline`/`stockBaselineDate`) minus dawki z logu policzone na bieżąco" —
  odhaczenia z dwóch urządzeń już się nie gubią, bo log ma merge per-wpis, a definicja
  suplementu nie jest już dotykana przy każdym kliknięciu; (4) alarm zapasu liczy dni
  pokrycia z harmonogramu („zapas: N szt. · na X dni (do DD.MM)", czerwony przy ≤ 7 dniach
  lub 0 szt.) zamiast sztywnego progu „≤ 7 sztuk"; (5) log suplementów w Firestore jest
  teraz shardowany po miesiącach (`meta/supplementLog-YYYY-MM`) z debounce'em pusha (2 s),
  żeby jeden rosnący dokument nie uderzył w limit 1 MB; (6) edycja godziny dawki (planowej
  i doraźnej) przez natywny `<input type="time">` zamiast `prompt()`, a
  `renderSupplementsSection` czyta log dnia raz na render zamiast po razie na suplement.
**Dlaczego:** Moduł suplementów działał, ale łamał kilka nienaruszalnych zasad projektu
  (brak nagrobków przy chipach, brak `updatedAt`) i miał realne ryzyko utraty danych przy
  syncu (nadpisywanie zapasu, rosnący bez końca dokument logu) oraz szorstki UX (`prompt()`).
**Pliki:** `js/storage.js`, `js/firebase-sync.js`, `js/ui.js`, `js/app.js`, `index.html`,
  `css/style.css`, `sw.js`
**Uwagi:**
- Stare rekordy z samym polem `stock` (sprzed tej zmiany) nadal się wyświetlają — traktowane
  jako baza z datą w przyszłości, więc żadna dawka nie jest jeszcze odejmowana, dopóki
  użytkownik nie edytuje suplementu w formularzu (wtedy zapis przechodzi na nowy model).
  Świadomie bez migracji hurtowej — poza zakresem planu.
- Stary dokument Firestore `meta/supplementLog` zostaje jako pusty (`{ map: {} }`) po
  pierwszym pełnym syncu po tej zmianie; pull nadal go czyta (razem z shardami), żeby nie
  zgubić danych sprzed shardingu.

## [8154aaf] 2026-08-04 — Analiza AI diety (tydzień/miesiąc/kwartał)
**Co:** W Dzienniku, pod istniejącym raportem odżywczym dnia, doszła sekcja „Analiza AI diety"
  z trzema zakresami wielodniowymi (Tydzień/Miesiąc/Kwartał — celowo bez „Dnia", bo ten
  przypadek pokrywa już analiza względem celów). Raport zawiera bilans energetyczny
  (zmiana wagi, szacowane TDEE i dzienny deficyt/nadwyżka), przegląd średnich makro vs cele,
  wykryte wzorce (regularność, dni odstające, jakość diety) i rekomendacje. Bilans liczony
  w JS z pomiarów wagi (`Δkg × 7700 / dni`), AI go tylko interpretuje — nie przelicza.
**Dlaczego:** Motywujący przypadek: „schudłem 1 kg w miesiąc, co to oznacza względem tego,
  co jadłem?" — wymaga trendów wielodniowych i korelacji spożycia z wagą, czego nie daje
  analiza pojedynczego dnia względem celu.
**Pliki:** `js/storage.js`, `js/ocr.js`, `js/firebase-sync.js`, `js/ui.js`, `index.html`,
  `css/style.css`, `sw.js`
**Uwagi:**
- Bez cache'u statycznego (w przeciwieństwie do analizy suplementów) — tu każda sekcja
  zależy od danych okresu, nic nie jest niezmienne między wywołaniami.
- Guard w JS przed wywołaniem API: minimalna liczba dni z wpisami (week ≥ 3, month ≥ 7,
  quarter ≥ 14) — poniżej progu zero żądań sieciowych, tylko komunikat.
- Budżet tokenów rośnie z zakresem: week wysyła dzienne wiersze + nazwy posiłków, month —
  30 podsumowań dziennych bez nazw + top-10 częstych produktów, quarter — 13 agregatów
  tygodniowych + top-15 produktów (nigdy pojedyncze wpisy dla month/quarter).
- Waga jest opcjonalna: przy < 2 pomiarach lub rozpiętości < 5 dni `bilans_wstepny` to
  `null`, a AI ma to odnotować w `data_gaps` zamiast zgadywać.

---

## [7751c9d] 2026-08-04 — Analiza AI suplementów i leków (Gemini)
**Co:** W widoku suplementów doszła sekcja „Analiza AI" z trzema zakresami (Dzień/Tydzień/
  Miesiąc). Jedno wywołanie Gemini zwraca wielosekcyjny raport: interakcje między pozycjami,
  sumowanie substancji vs limity, pory dawek vs posiłki (tylko dzień), regularność przyjmowania
  i wzorce leków doraźnych (tylko tydzień/miesiąc). Raporty są zapisywane, synchronizowane
  i przetrwają eksport/import. Każdy raport kończy się zastrzeżeniem, że to nie porada medyczna.
**Dlaczego:** Ręczne śledzenie interakcji i limitów dawek między wieloma suplementami/lekami
  jest trudne; AI robi to na podstawie już zebranych danych z modułu suplementów, bez dodatkowej
  pracy użytkownika.
**Pliki:** `js/storage.js`, `js/ocr.js`, `js/firebase-sync.js`, `js/ui.js`, `index.html`,
  `css/style.css`, `sw.js`
**Uwagi:**
- Sekcje `interactions`/`dose_totals` zależą tylko od listy definicji, więc są cache'owane
  lokalnie (`suppAnalysisStaticCache`, z fingerprintem listy) i pomijane w kolejnych promptach
  dopóki lista się nie zmieni — oszczędza tokeny.
- Tydzień/miesiąc dostają dane zagregowane w JS (nie surowy log) — prompt rośnie wolniej niż
  liczba dni.
- Przy pierwszej analizie w ogóle (brak cache i brak zapisanych raportów) pokazuje się
  potwierdzenie wysyłki danych do Gemini API.

## [4b56551] 2026-08-03 — Suplementy: picker dni tygodnia, sekcja leków doraźnych
**Co:**
- Picker dni tygodnia w formularzu suplementu przerobiony z prostych checkboxów na pełną
  siatkę 7 kolumn (Pn–Nd) z nazwą dnia na górze i okrągłym togglem pod spodem. Wypełnia
  cały wiersz, dużo czytelniejszy niż poprzednia wersja.
- Dodawanie leków doraźnych (Apap, Gripex itp.) wydzielone do osobnej sekcji „Leki doraźne"
  na dole widoku suplementów. Zamiast prostego `prompt()` jest pole tekstowe z przyciskiem
  „Dodaj". Po dodaniu leku pojawia się chip do szybkiego ponownego użycia — jedno tapnięcie
  i lek jest zapisany. Chipy można usuwać (×).
**Dlaczego:** Picker dni był mało czytelny. Dodawanie leków doraźnych przez `prompt()` było
  nieintuicyjne i nie zapamiętywało wcześniej używanych nazw.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/storage.js`, `sw.js`
**Uwagi:** Szybkie elementy doraźne przechowywane w `localStorage` pod kluczem `adhocQuickItems`.

## [8cdcf5b] 2026-08-03 — Suplementy: redesign UI, prywatność, log dawek, zwijane sekcje
**Co:** Kompletny redesign widoku suplementów:
- Karty w stylu posiłków (awatar z inicjałem, tło karty) zamiast prostej checklisty.
- Nowe pole „Nazwa wyświetlana" (opcjonalne) — w całym UI widoczna jest nazwa wyświetlana,
  prawdziwa nazwa pozostaje w danych i formularzu edycji. Cel: prywatność przy podglądaniu ekranu.
- Pole „Razy dziennie" — docelowa liczba dawek (np. 3 dla antybiotyku). Widok pokazuje
  postęp (1/3, 2/3, 3/3), nie blokuje dalszego klikania (4/3 OK). Awatar z obramowaniem
  gdy częściowo ukończone, zielony gdy ukończone.
- Sekcja „Log dawek" — każda dawka z godziną, posortowana chronologicznie. Kliknięcie wpisu
  pozwala edytować godzinę, „×" usuwa pojedynczą dawkę (aktualizuje licznik i zapas).
- „Log dawek" i „Zarządzaj suplementami" jako zwijalne sekcje (`<details>`).
- Nawigacja dni i „+" do wielokrotnych dawek z poprzedniego commitu.
- „Pora dnia" i „Harmonogram" w formularzu suplementu zamienione z natywnych `<select>`
  na stylowane grupy przycisków (button-grid), spójne z resztą UI.
- Harmonogram rozszerzalny: Codziennie / Dni tygodnia / Co N dni / Cykl — dodanie nowej
  opcji to jeden `<button>` w HTML i obsługa widoczności w `updateSuppScheduleRowsVisibility`.
- Pola „Dni brania" / „Dni przerwy" widoczne tylko przy wybranym „Cykl", „Dni tygodnia"
  pokazuje checkboxy dni, „Co N dni" — pole liczbowe.
**Dlaczego:** stara checklista wyglądała ubogo na tle reszty UI. Nazwy leków widoczne na ekranie
to problem prywatności. Brak informacji o godzinach dawek. Sekcje zarządzania i logu zajmowały
dużo miejsca — zwijanie porządkuje widok. Natywne `<select>` wyglądały niespójnie z resztą
formularzy w aplikacji.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/storage.js`, `js/app.js`, `sw.js` (bump v50).
**Uwagi:** Nowe pole `displayName` w definicji suplementu (opcjonalne, wstecznie zgodne — gdy
brak, wyświetlana jest `name`). `timesPerDay` (domyślnie 1). supplementLog: `{ times: [...] }`
zamiast `{ count, time }` — wstecznie zgodny. Nowe funkcje Storage: `getSupplementDoseTimes`,
`updateSupplementDoseTime`, `removeSupplementDose`. CSS: `.form-row-2[hidden] { display: none; }`
potrzebne, bo `display: grid` na `.form-row-2` nadpisywał atrybut `hidden`.

---

## [2378324] 2026-08-03 — Odblokowanie od razu prowadzi do "+ Nowy suplement"
**Co:** Po odblokowaniu gestem `toggleSupplementsUnlocked` przełącza teraz widok na Ustawienia,
rozwija akordeon „Suplementy i leki” (`acc.open = true`), przewija go w widok
(`scrollIntoView`) i pokazuje toast „Moduł suplementów odblokowany”. Zablokowanie (drugie
odblokowanie) działa jak wcześniej — tylko chowa checklistę/akordeon bez zmiany widoku.
**Dlaczego:** użytkownik odblokował moduł, ale nie widział, gdzie dodać definicję suplementu —
sekcja zarządzania to zwinięty akordeon w długiej liście Ustawień, bez żadnego sygnału po
odblokowaniu. Sama checklista w dzienniku daje tylko „+ Doraźnie” (wpis jednorazowy), nie
tworzenie harmonogramu.
**Pliki:** `js/ui.js` (`toggleSupplementsUnlocked`), `sw.js` (bump v43), `index.html` (v43).
**Uwagi:** zachowanie przy blokowaniu (drugi gest) celowo zostało bez zmian — nie ma potrzeby
nawigować nigdzie, użytkownik i tak zwykle jest wtedy na Dzienniku (tam żyje gest).

---

## [0748390] 2026-08-03 — Triple-tap: touch-action:manipulation + szersze okno
**Co:** Po wdrożeniu potrójnego tapnięcia (patrz wpis niżej) użytkownik zgłosił, że nadal nic
się nie dzieje na telefonie. Dodano `touch-action: manipulation` na nagłówku daty i poszerzono
okno wykrywania z 600 ms do 800 ms.
**Dlaczego:** bez `touch-action: manipulation` przeglądarka na dotyku czeka ok. 300 ms po każdym
tapnięciu, żeby rozstrzygnąć, czy to nie jest podwójne tapnięcie do przybliżenia (natywny gest
zoom) — to opóźnienie kumuluje się i łatwo przekracza wąskie okno 600 ms, a w gorszym razie jedno
z tapnięć zostaje "zjedzone" przez gest zoomu zamiast wygenerować `click`. `touch-action:
manipulation` wyłącza zoom podwójnym tapnięciem na tym elemencie i usuwa opóźnienie.
**Pliki:** `css/style.css` (`touch-action: manipulation` na `.date-header h2`), `js/app.js`
(okno 600ms → 800ms), `sw.js` (bump v42), `index.html` (v42).
**Uwagi:** nie dało się w pełni zweryfikować rzeczywistego opóźnienia dotyku w środowisku
testowym (desktopowa przeglądarka nie odtwarza tego zachowania) — to standardowa, dobrze
udokumentowana poprawka na ten problem, ale wymaga potwierdzenia na telefonie użytkownika.

---

## [7ddc205] 2026-08-03 — Suplementy: potrójne tapnięcie zamiast długiego przytrzymania
**Co:** Gest odsłaniający moduł suplementów zmieniony z długiego przytrzymania (1,5 s) na
potrójne tapnięcie nagłówka z datą (3 kliknięcia w ciągu 600 ms).
**Dlaczego:** użytkownik zgłosił, że długie przytrzymanie na telefonie nic nie robiło —
`pointerdown`/`pointerup` w praktyce zawodziły (prawdopodobnie konflikt z natywnym
zaznaczaniem tekstu/scrollem na dotyku). Potrójne tapnięcie liczy zwykłe zdarzenia `click`,
które przeglądarka gwarantowanie wysyła przy kolejnych tapnięciach — prostsze i pewniejsze.
**Pliki:** `js/app.js` (licznik tapnięć zamiast `setTimeout` na `pointerdown`),
`css/style.css` (komentarz), `sw.js` (bump v41), `index.html` (v41).
**Uwagi:** pojedyncze i podwójne tapnięcie nie robią nic — sprawdzone w przeglądarce. Okazało
się to niewystarczające na prawdziwym telefonie — patrz wpis wyżej.

---

## [8cd62c5] 2026-08-03 — Ukryty moduł suplementów i leków
**Co:** Nowy, domyślnie ukryty moduł do śledzenia suplementów/leków: definicje z dowolnym
harmonogramem (codziennie / wybrane dni tygodnia / co N dni / cykl brania-przerwy),
dzienna checklista z odhaczaniem w widoku dziennika (grupowana wg pory dnia, ze śledzeniem
zapasu), wpisy doraźne (lek wzięty bez wcześniejszej definicji) oraz zarządzanie listą
w Ustawieniach. Sekcja jest niewidoczna w DOM, dopóki użytkownik nie odsłoni jej gestem na
nagłówku z datą w widoku dziennika (pierwotnie długie przytrzymanie, patrz wpis wyżej) —
stan odblokowania żyje w `sessionStorage`, więc znika dopiero przy zamknięciu karty/aplikacji
(przetrwa zwykłe przeładowanie strony — świadomie zaakceptowane, patrz Uwagi).
**Dlaczego:** dane o lekach/suplementach są bardziej wrażliwe niż licznik kalorii; ukrycie
za gestem sprawia, że nie są widoczne przy zwykłym korzystaniu z aplikacji ani przy
przelotnym spojrzeniu na ekran przez kogoś innego.
**Pliki:** `js/storage.js` (CRUD + harmonogram + dziennik przyjęć + eksport/import),
`js/firebase-sync.js` (push/pull `supplements`/`supplementLog`), `js/ui.js` (gest
odblokowania, checklista w dzienniku, zarządzanie listą w Ustawieniach), `js/app.js`
(gest na `#currentDateLabel`, podpięcia formularza), `index.html` (kontener
checklisty, akordeon i modal w Ustawieniach), `css/style.css` (`.supp-*`, blokada
zaznaczania nagłówka daty), `sw.js` (bump v40).
**Uwagi:** ukrycie jest wyłącznie wizualne (świadoma decyzja, bez szyfrowania) — dane
i tak trafiają do eksportu JSON i do Firestore jak każda inna kolekcja. Zakres celowo
nie obejmuje powiadomień, doliczania kcal, statystyk compliance ani skanu etykiety —
patrz `docs/archiwum/PLAN-MODUL-SUPLEMENTY.md`, sekcja „Poza zakresem". `sessionStorage` NIE czyści
się przy przeładowaniu strony (tylko przy zamknięciu karty) — plan pierwotnie zakładał
inaczej, ale to świadomie zaakceptowana rozbieżność.

---

## [8197600] 2026-08-01 — Nie powtarzaj wartości SMM/PBF w podpisie
**Co:** Podpis pod panelem body-comp (`bodyCompLastHint`) pokazywał pełne „SMM X kg ·
PBF Y%" mimo że te same liczby są już widoczne jako placeholder w polach input tuż nad
nim. Teraz podpis pokazuje tylko datę ostatniego pomiaru, tak jak analogiczny hint przy
samej wadze (`weightLastHint`).
**Dlaczego:** użytkownik zauważył powielenie tych samych wartości w dwóch miejscach.
**Pliki:** `js/ui.js` (`renderDiary`), `sw.js` (bump v38), `index.html` (v38).

---

## [de824a8] 2026-08-01 — Fix: panel body-comp nie zwijał się
**Co:** Panel SMM/PBF pod wierszem wagi był zawsze widoczny mimo atrybutu `hidden` —
klasa `.body-comp-panel` ustawiała `display: flex` o tej samej specyficzności co domyślne
`[hidden] { display: none }` przeglądarki, więc reguła autora wygrywała i `hidden` nie
robił nic. Dodatkowo cały wiersz wagi (`.weight-row`) nie miał `cursor: pointer`, co
utrudniało trafienie w małą strzałkę — teraz cały wiersz jest oczywiście klikalny.
**Dlaczego:** użytkownik zgłosił, że kliknięcie strzałki nic nie robi i chciał, żeby
całý wiersz otwierał szczegóły.
**Pliki:** `css/style.css` (`.body-comp-panel[hidden] { display: none }`, `cursor: pointer`
na `.weight-row`), `sw.js` (bump v37), `index.html` (v37).
**Uwagi:** `js/app.js`/`UI.toggleBodyComp` już obsługiwały klik na całym wierszu (poza
polami input) — brakowało tylko poprawki CSS.

---

## [1d2a8dd] 2026-08-01 — Pomiary składu ciała (InBody)
**Co:** Kliknięcie wiersza wagi na głównej stronie rozwija panel z dwoma dodatkowymi
polami: SMM (masa mięśni szkieletowych, kg) i PBF (% tłuszczu). Dane zapisują się
razem z wagą. W sekcji Historia wykres wagi zyskał taby Waga/SMM/PBF — pojawiają się
gdy istnieją dane body comp.
**Dlaczego:** użytkownik co jakiś czas robi pomiar InBody i chce śledzić te wartości
w tej samej aplikacji.
**Pliki:** `js/storage.js` (rozszerzony `setWeight` o `body`, nowe `getWeightFull`,
`getLatestBodyComp`; `getLatestWeight`/`getWeightHistory` zwracają smm/bf),
`js/ui.js` (rozszerzony `renderDiary`/`saveWeightFromInput`, nowe `toggleBodyComp`,
`buildWeightChart`, `setWeightChartMetric`; refaktor `renderWeightStats` z tabami),
`js/app.js` (event listenery dla smmInput, bfInput, weightRowToggle),
`index.html` (rozbudowany weight-row w weight-section z body-comp-panel),
`css/style.css` (style body-comp-*, weight-metric-tabs, weight-expand-icon),
`sw.js` (bump v36).
**Uwagi:** model danych wstecznie zgodny — smm/bf to pola opcjonalne, odczyt przez
`Number(w.smm) || null`. Sync działa bez zmian bo `mergeWeights` operuje na całych
obiektach wagi.

---

## [5eeb99a] 2026-08-01 — Usunięto zbiorcze „Skopiuj z wczoraj"
**Co:** Usunięty przycisk „Skopiuj z wczoraj (N)" pokazywany przy pustych kategoriach
posiłków (kopiował całą kategorię z poprzedniego dnia naraz).
**Dlaczego:** funkcja okazała się zbędna — przycisk „⟳" (relog, `Dodaj ponownie dziś`)
na każdej karcie wpisu, dostępny również przy przeglądaniu poprzednich dni, już pozwala
dodać pojedynczy wpis ponownie na dziś. Zbiorcze kopiowanie całej kategorii było
funkcją nadmiarową („za dużo" względem potrzeby).
**Pliki:** `js/ui.js` (usunięte `copyMealsFromYesterday` i blok renderujący przycisk
w `renderDiary`, wraz z nieużywanymi już `yesterdayStr`/`yesterdayEntries`),
`css/style.css` (usunięte `.copy-yesterday-wrapper`, `.meal-header-empty`,
`.copy-yesterday-btn`), `sw.js` (bump v35), `index.html` (v35).
**Uwagi:** Funkcja „⟳" (relog pojedynczego wpisu) nie zmieniła się — to ona teraz w pełni
pokrywa przypadek użycia.

---

## [ce39456] 2026-07-31 — Fix: zmiana produktu po autouzupełnieniu nie odświeżała makr
**Co:** W modalu „Dodaj posiłek", po wybraniu produktu z listy/dropdowna, wpisanie innej
nazwy dokładnie pasującej do innego zapisanego produktu i opuszczenie pola (blur) nie
odświeżało kcal/makro — zostawały wartości poprzednio wybranego produktu.
**Dlaczego:** `autofillFromName` blokowała nadpisanie zawsze, gdy pole kcal miało już
jakąkolwiek wartość, bez sprawdzenia, czy ta wartość pochodzi z poprzedniego dopasowania
czy została wpisana ręcznie. Reprodukowane i zweryfikowane w przeglądarce (Playwright/MCP).
**Pliki:** `js/ui.js` (`fillFormFromProduct` zapisuje `lastAutoFilledName`; `autofillFromName`
porównuje aktualną nazwę z `lastAutoFilledName` zamiast tylko sprawdzać czy kcal jest puste;
`openEntryModal` resetuje `lastAutoFilledName` na `null`), `sw.js` (bump v34), `index.html` (v34).
**Uwagi:** Ręcznie wpisane kcal (bez wcześniejszego dopasowania z listy) nadal jest chronione
przed nadpisaniem — `lastAutoFilledName === null` traktowane jak "wartość ręczna".

---

## [e036587] 2026-07-31 — Autocomplete nazwy produktu przy dodawaniu posiłku
**Co:** Wpisywanie nazwy produktu w modalu „Dodaj posiłek" podpowiada pasujące produkty
z historii wpisów (substring match, debounce 200 ms, max 8 wyników). Kliknięcie podpowiedzi
wypełnia formularz (nazwa, gramy, kcal, makro). Zastępuje natywny `<datalist>` (8 pozycji)
custom dropdownem przeszukującym pełną historię unikalnych produktów.
**Dlaczego:** natywny `<datalist>` ograniczał podpowiedzi do 8 najczęstszych produktów i nie
pozwalał szukać; użytkownik musiał pamiętać dokładną nazwę lub scrollować chipy.
**Pliki:** `js/storage.js` (nowe: `buildProductIndex`, `getUniqueProducts`), `js/ui.js`
(`searchProducts`, `doSearchProducts`, `hideAutocomplete`, `buildProductCache`; `renderRecentProducts`
bez datalist), `js/app.js` (eventy `input`/`blur` na `#entryName`), `index.html` (dropdown
kontener zamiast datalist), `css/style.css` (style `.autocomplete-*`), `sw.js` (bump v32).
**Uwagi:** Cache budowany raz przy otwarciu modala (`buildProductCache`), filtrowanie na keystroke
operuje na tablicy w pamięci — zero dodatkowych odczytów localStorage. `mousedown` + `preventDefault`
na itemach dropdowna zapobiega `blur` przed obsłużeniem kliknięcia.

---

## [aa47c60] 2026-07-31 — Undo usunięcia, kopiowanie z wczoraj, szukaj w historii, kalendarz miesiąca, ekstrakcja przepisów do IIFE
**Co:** (1) Po usunięciu wpisu z dziennika pojawia się toast z przyciskiem „Cofnij" (5 s) —
kliknięcie przywraca wpis (tombstone z `deleted: false`).
(2) Puste kategorie posiłków pokazują przycisk „Skopiuj z wczoraj (N)" — kopiuje wpisy
z tej samej kategorii z poprzedniego dnia.
(3) Pole wyszukiwania w widoku Historia — szuka wpisów po nazwie we wszystkich dniach,
wyświetla do 50 wyników z debouncem 200 ms.
(4) Widok miesiąca (kalendarz) w Historii — siatka dni z kolorowymi kropkami (zielona =
w celu, czerwona = poza celem wg wybranej metryki), nawigacja miesiąc ←/→.
(5) Logika przepisów wyekstrahowana z `ui.js` do `js/recipes.js` (osobny moduł IIFE
`window.Recipes`), ~1000 linii mniej w `ui.js`. Cross-module: `Recipes.*` woła
`UI.showToast()`, `UI.switchView()`, `UI.getCurrentDate()`, `UI.pushDayToCloud()`,
`UI.renderDiary()`; lokalne kopie helperów (`escapeHtml`, `nowTimeStr`, `mealFromTime`,
`MEALS`) by uniknąć zależności cyklicznej.
**Dlaczego:** (1) przypadkowe usunięcie nie miało odwrotu; (2) ręczne przepisywanie
wczorajszych posiłków było uciążliwe; (3) brak sposobu na znalezienie dawnego wpisu;
(4) brak przeglądu miesiąca; (5) `ui.js` >2600 linii — przepisy stanowiły ~40% pliku.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/recipes.js` (nowy),
`js/app.js`, `sw.js`, `docs/CHANGELOG.md`.
**Uwagi:** `recipes.js` ładowany PO `ui.js`, PRZED `app.js`. Dodany do `APP_SHELL` w `sw.js`.
`app.js` zmienione: listenery przepisów `UI.*` → `Recipes.*`. Bump `CACHE_NAME` →
`licznik-kalorii-v31`, wersja widoczna → v31.

## [cd903bb] 2026-07-25 — Poprawki przepisów: merge składników, podgląd makro, zapamiętywanie
**Co:** (1) Analiza AI przepisu zachowuje ręcznie dodane składniki zamiast je nadpisywać —
nowe składniki z AI są dołączane, istniejące (po nazwie) nie są duplikowane.
(2) Pod polem gramów w modalu składnika wyświetla się podgląd przeliczonych makro na żywo
(np. „= 15 kcal · B: 0.6g · W: 3.3g · T: 0.1g"), aktualizowany przy każdej zmianie gramów
lub wartości per100g.
(3) Przycisk „Zapamiętaj składnik" w modalu składnika — zapisuje składnik do ulubionych
produktów z wartościami per100g i domyślną gramaturą, dzięki czemu przy kolejnych przepisach
wystarczy kliknąć chip i ewentualnie dostosować gramy.
**Dlaczego:** (1) składnik dodany z etykiety znikał po kliknięciu „Przeanalizuj przepis";
(2) użytkownik nie widział efektu zmiany gramów do momentu zapisania; (3) brak sposobu na
szybkie ponowne użycie składników przy nowych przepisach.
**Pliki:** `index.html`, `js/ui.js`, `js/app.js`, `sw.js`.
**Uwagi:** zapamiętane składniki korzystają z istniejącego systemu `favoriteProducts` — pojawiają
się też w formularzu dodawania wpisu do dziennika. Bump `CACHE_NAME` → `licznik-kalorii-v30`.

## [96a4357] 2026-07-20 — Przełącznik metryki (Kcal/Białko/Węgle/Tłuszcz) w Historii
**Co:** nad wykresem tygodniowym w widoku Historia doszły 4 zakładki pozwalające przełączyć,
którą wartość pokazują słupki, linia celu i lista dni: Kcal, Białko, Węgle lub Tłuszcz.
**Dlaczego:** śledzenie samego kcal nie wystarcza — białko jest dla użytkownika ważniejszym
celem niż limit kaloryczny, a dotychczas historia pokazywała wyłącznie kcal.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/app.js`, `js/storage.js`, `sw.js`.
**Uwagi:** wybrana zakładka jest **per-urządzenie**, zapisana w `localStorage` pod kluczem
`historyMetricPreference` przez `Storage.getHistoryMetric/saveHistoryMetric` — celowo nie
wchodzi do `settings` i nie synchronizuje się przez Firebase (analogicznie do `themePreference`).
Kolorowanie „dobrze/źle” (czerwona kropka/słupek) zależy od kierunku celu danej metryki: dla
Kcal przekroczenie celu jest złe, dla Białka nieosiągnięcie celu jest złe, a Węgle/Tłuszcz są
czysto poglądowe (bez oceniania) — te dwie metryki nie mają jednoznacznego kierunku „dobrze”.
Bump `CACHE_NAME` → `licznik-kalorii-v28`.

---

## [0a7b21f] 2026-07-19 — Reorganizacja Ustawień w akordeon + ręczny motyw jasny/ciemny
**Co:** zakładka Ustawienia była jedną długą listą 7 sekcji od góry do dołu. Teraz: sekcja
„Wygląd” z przełącznikiem Jasny/Ciemny/Auto na samej górze (zawsze widoczna), „Cele dzienne”
rozwinięte domyślnie, reszta (Profil zdrowotny, Klucz Gemini API, Cele analizy dnia, Kopia
zapasowa, Synchronizacja i udostępnianie, Strefa niebezpieczna) jako zwijane `<details>`.
Wszystkie dotychczasowe id pól zostały zachowane bez zmian.
**Dlaczego:** sekcja urosła organicznie (profil zdrowotny, cele analizy AI, udostępnianie
przepisów) i przewijanie stało się uciążliwe; brakowało ręcznego przełącznika motywu — apka
reagowała wyłącznie na `prefers-color-scheme` systemu.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/app.js`, `js/storage.js`, `sw.js`.
**Uwagi:** motyw jest **per-urządzenie** (świadomie), zapisany w `localStorage` pod kluczem
`themePreference` przez `Storage.getTheme/saveTheme` — celowo **nie** wchodzi do `settings` i
nie synchronizuje się przez Firebase ani nie jest usuwany przez „Wyczyść wszystkie dane”.
CSS: `:root[data-theme="light"]` nadpisuje jasne wartości niezależnie od systemu, a media query
`prefers-color-scheme: light` używa `:root:not([data-theme="dark"])`, żeby ręczny wybór
„Ciemny” działał nawet gdy system jest jasny. Inline `<script>` w `<head>` ustawia atrybut
`data-theme` przed pierwszym malowaniem strony (bez tego byłby flash jasnego motywu przy
starcie w trybie ciemnym). Bump `CACHE_NAME` → `licznik-kalorii-v27`.

---

## [e5a6220] 2026-07-19 — Zakładki Własne/Udostępnione w widoku Przepisy + kopiowanie UID
**Co:** przycisk „Kopiuj” obok własnego UID w Ustawieniach (kopiuje do schowka, toast
potwierdzenia). W widoku „Przepisy” doszły dwie zakładki nad listą, „Własne” i
„Udostępnione” — przepisy zaimportowane od partnera (patrz wpis niżej) mają teraz osobną
zakładkę zamiast mieszać się z własnymi przepisami na jednej liście. Lista przepisów (obie
zakładki) sortuje się teraz od najnowszych do najstarszych (`updatedAt` malejąco), zamiast
kolejności wstawienia. Naprawiono też bug: udostępniony przepis, którego odbiorca usunął
lokalnie, nie pojawiał się ponownie po ponownym udostępnieniu przez nadawcę tego samego
przepisu.
**Dlaczego:** po pierwszym użyciu udostępniania przepis od partnera lądował na końcu tej
samej listy co własne przepisy, trudno było go odróżnić. Bug z brakiem ponownego pojawienia
się: dokument w `sharedRecipes/{recipientUid}/inbox/{itemId}` używał jako `itemId` identyfikatora
przepisu nadawcy (`recipe.id`), stałego między kolejnymi udostępnieniami tego samego przepisu.
Lokalny `seenSharedRecipeIds` u odbiorcy (guard przeciw duplikatom, patrz `storage.js`) raz
zapisany dla tego `itemId` blokował import na zawsze, nawet po tym, jak odbiorca świadomie
usunął swoją kopię i nadawca udostępnił przepis ponownie.
**Pliki:** `js/ui.js`, `js/app.js`, `js/firebase-sync.js`, `index.html`, `css/style.css`, `sw.js`
**Uwagi:** import ustawia nowe pole `shared: true` na obiekcie przepisu — wsteczna
zgodność zachowana, bo filtr „Własne” to `!r.shared`, więc stare przepisy bez tego pola
trafiają tam domyślnie. Przełączenie zakładki jest czysto lokalnym stanem UI
(`recipeTabFilter` w `ui.js`), nie synchronizowanym — świeżo zaimportowany przepis nie
przełącza widoku automatycznie, trzeba samemu kliknąć „Udostępnione”. Naprawa buga: `itemId`
w skrzynce `sharedRecipes` to teraz świeży `crypto.randomUUID()` generowany przy każdym
wywołaniu „Udostępnij”, nie `recipe.id` nadawcy — każde udostępnienie tego samego przepisu
tworzy nowy, unikalny wpis w skrzynce odbiorcy, więc `seenSharedRecipeIds` już go nie myli
z poprzednim.

## [bd4c184] 2026-07-19 — Udostępnianie przepisów partnerowi (dwa konta Firebase)
**Co:** przycisk „Udostępnij” na karcie przepisu w widoku „Przepisy” wysyła kopię przepisu
(nazwa, składniki, waga po ugotowaniu, wartości na 100g) na konto partnera — osobne konto
Google/Firebase drugiej osoby, skonfigurowane wcześniej w Ustawieniach polem „UID partnera”
(własne UID widoczne w Ustawieniach po zalogowaniu, do skopiowania i przesłania partnerowi).
Przy najbliższej synchronizacji przepis pojawia się automatycznie na liście przepisów drugiej
osoby (bez potwierdzenia — to tylko dopisanie do listy, nie zalogowanie kcal), skąd może
użyć istniejącego „Dodaj porcję”, żeby zadeklarować własną zjedzoną gramaturę.
**Dlaczego:** dwie osoby używające aplikacji na osobnych kontach czasem gotują i jedzą to
samo danie, ale w innych porcjach — ręczne przepisywanie tego samego przepisu przez obie
osoby było zbędną pracą. Nie skopiowano gotowego wpisu dziennika (stałe kcal dla konkretnej
gramatury), tylko sam przepis, bo każda osoba je inną ilość.
**Pliki:** `js/storage.js`, `js/firebase-sync.js`, `js/ui.js`, `index.html`, `sw.js`
**Uwagi:** nowa kolekcja Firestore `sharedRecipes/{recipientUid}/inbox/{itemId}` jest
świadomym wyjątkiem od zasady 1 z CLAUDE.md (nagrobki + `merge*` dla każdej synchronizowanej
kolekcji) — to jednorazowa skrzynka odbiorcza, nie stan replikowany między urządzeniami
tego samego użytkownika: dokument jest usuwany z Firestore od razu po imporcie, a lokalny
`seenSharedRecipeIds` w `storage.js` (czysto lokalny, niesynchronizowany) chroni przed
duplikatem, gdyby usunięcie się nie powiodło. Reguły bezpieczeństwa Firestore trzeba dopisać
ręcznie w konsoli Firebase (repo nie zawiera pliku `.rules`) — patrz `docs/ARCHITECTURE.md`.

## [72125fe] 2026-07-19 — Raport odżywczy: analiza dnia względem własnych celów (AI)
**Co:** nowa funkcja „Raport odżywczy” w widoku dnia — przycisk „+ Nowa analiza” wysyła
listę posiłków z danego dnia do Gemini razem z wybranym, zapisanym wcześniej „celem
analizy” (własny system prompt, np. ocena spożycia żelaza z uwzględnieniem czynników
wchłaniania). Cele zarządzane w Ustawieniach → „Cele analizy dnia” (dodaj/edytuj/usuń,
nazwa + treść system promptu). Dodano też globalne pole „Profil zdrowotny” (wiek, płeć,
stan fizjologiczny itp.), dołączane automatycznie do każdej analizy jako kontekst. Wynik
zapisuje się per dzień+cel (nadpisuje poprzedni przy ponownym uruchomieniu) i jest widoczny
po przeładowaniu jako rozwijana karta z kolorowym oznaczeniem (dobrze/neutralnie/uwaga).
**Dlaczego:** appka liczy makra, ale nie mikroelementy ani interakcje wchłaniania —
użytkownik chciał okazjonalnej, głębszej analizy dnia pod kątem konkretnego celu (np.
żelazo przy niedoborach) bez trzymania tej logiki na sztywno w kodzie, żeby móc dodawać
własne cele (sód, cukry proste, witaminy...) samodzielnie przez UI.
**Pliki:** `js/storage.js`, `js/ocr.js`, `js/firebase-sync.js`, `js/ui.js`, `js/app.js`,
`index.html`, `css/style.css`, `sw.js`
**Uwagi:** appka celowo nie ustala schematu JSON per cel — dokleja do każdego user-owego
system promptu stały, generyczny fragment (`GOAL_RESPONSE_FORMAT` w `ocr.js`) wymuszający
jeden kształt odpowiedzi (`meals[].flag`, `daily_summary`, `data_gaps`...), dzięki czemu
jeden renderer w `ui.js` (`renderAnalysisBody`) obsługuje dowolny cel bez zmian w kodzie.
Nowe kolekcje `analysisGoals` (lista, id) i `dailyAnalyses` (mapa `"YYYY-MM-DD__goalId"`)
mają nagrobki + `merge*` + push/pull do Firestore (`meta/goals`, `meta/dailyAnalyses`),
zgodnie z zasadą 1 z CLAUDE.md. Usunięcie celu w Ustawieniach nie kasuje wcześniej
zapisanych raportów (trzymają snapshot `goalName` w chwili analizy). Zweryfikowane w
przeglądarce: dodanie/edycja/usunięcie celu, uruchomienie analizy (błąd przy braku klucza
API pokazuje czytelny komunikat), zapis i rozwijanie karty raportu, trwałość po
przeładowaniu, usuwanie raportu, brak regresji w istniejącym dodawaniu/usuwaniu wpisów
przy pustym dniu (wcześniejszy wczesny `return` w `renderDiary` pomijał renderowanie
sekcji raportu przy braku wpisów — poprawione).

## [37bc4bf] 2026-07-18 — Edycja składnika przepisu po kliknięciu karty
**Co:** kliknięcie karty składnika na liście w kreatorze przepisu otwiera teraz jego
edycję (nazwa, gramatura, makra na 100g) — wcześniej karta miała tylko przycisk usuwania.
**Dlaczego:** po dodaniu składników przez AI/dyktowanie/zrzut ekranu użytkownik często
musi poprawić pojedynczą wartość (np. źle rozpoznaną gramaturę), a jedyną opcją było
usunięcie całego składnika i ręczne dodanie go od nowa.
**Pliki:** `js/ui.js`, `css/style.css`, `sw.js`
**Uwagi:** funkcja edycji (`openIngredientModal(editIdx)` + `saveIngredient()`
nadpisujący `recipeIngredients[ingredientEditIndex]`) już istniała i była używana przez
`+ Dodaj`/edycję zapisanego przepisu — brakowało tylko wpięcia kliknięcia karty. Przycisk
usuwania woła `e.stopPropagation()`, więc klik w „×” nie otwiera przy okazji edycji.
Zweryfikowane w przeglądarce: klik w kartę wypełnia formularz poprawnymi danymi, zapis
nadpisuje ten sam wpis (nie duplikuje), usuwanie działa niezależnie od edycji.

## [dfd2e10] 2026-07-18 — Dyktowanie przepisu: nagranie audio + transkrypcja Gemini zamiast Web Speech API
**Co:** „Dyktuj przepis" zastąpione „Nagraj przepis" — zamiast rozpoznawania mowy na żywo
w przeglądarce, mikrofon teraz nagrywa dźwięk (można wstrzymać/wznowić w trakcie tego
samego nagrania), a po kliknięciu „Wyślij nagranie do AI" całe nagranie trafia jednym
requestem do Gemini, które zwraca przepisany tekst wstawiany do pola przepisu. Jest też
„Odrzuć nagranie" do anulowania bez wysyłki.
**Dlaczego:** trzy poprawki tego samego dnia (patrz wpisy niżej) nie rozwiązały trwale
duplikowania tekstu w Web Speech API na Androidzie — nawet rezygnacja z `continuous=true`
na rzecz łańcucha krótkich sesji nadal nie dawała satysfakcjonującego efektu w praktyce na
urządzeniu użytkownika. Transkrypcja całego nagrania za jednym razem przez Gemini nie ma
tej klasy błędów, bo nie polega na niestabilnej segmentacji w locie po stronie silnika
przeglądarki/systemu.
**Pliki:** `js/voice.js`, `js/ocr.js`, `js/ui.js`, `js/app.js`, `index.html`, `sw.js`
**Uwagi:** `Voice.startContinuous` (Web Speech API) usunięte całkowicie z `voice.js` —
zastąpione `Voice.createAudioRecorder()` (MediaRecorder: start/pause/resume/stopAndGetBlob/
discard). `Voice.listenOnce` (rozpoznawanie jednorazowe, używane gdzie indziej — szybkie
dodawanie posiłku głosem, wyszukiwanie składnika) zostaje bez zmian, bo nie miało tego
problemu. Nowa funkcja `Ocr.transcribeAudio(blob, apiKey)` wysyła nagranie jako
`inline_data` do Gemini i zwraca surowy tekst (nie JSON, w przeciwieństwie do reszty
promptów w `ocr.js`). Zweryfikowane w przeglądarce mockiem `getUserMedia`/`MediaRecorder`/
`fetch` — pełny przepływ nagraj → pauza → wznów → wyślij → tekst w polu, oraz osobno
„odrzuć nagranie".

## [ac527d1] 2026-07-18 — Dyktowanie: rezygnacja z continuous=true (trzecia próba)
**Co:** dyktowanie przepisu na Androidzie nadal powielało tekst mimo dwóch wcześniejszych
poprawek tego samego dnia — tym razem w jeszcze bardziej chaotyczny sposób, mieszając
narastające pełne frazy z pojedynczymi słowami w nieprzewidywalnej kolejności
(„25 25 25 25 dag … 25 dag ryżu do sushi 10 25 dag ryżu do sushi 10 g … wędzonego łososia”).
**Dlaczego:** obie poprzednie poprawki próbowały odgadnąć i naprawić duplikaty parsując
wzorce w `event.results` z założeniem, że silnik zachowuje się w miarę przewidywalnie
(albo identyczne powtórzone eventy, albo czyste progresywne rozszerzenia). Realne
zachowanie silnika Androida w trybie `continuous=true` jest znacznie bardziej niestabilne
niż oba te założenia — nie da się tego niezawodnie odgadnąć samym parsowaniem po fakcie.
**Pliki:** `js/voice.js`, `sw.js`, `index.html`
**Uwagi:** zamiast łatać duplikaty, usunięto `continuous=true` z korzenia problemu.
`startContinuous` teraz otwiera krótkie, pojedyncze sesje (`continuous=false`, jak
działający od dawna `listenOnce`) i sam odpowiada za „ciągłość", automatycznie tworząc
nową sesję po każdym `onend`, dopóki użytkownik nie kliknie stop. Każda sesja daje więc
z definicji dokładnie jeden finalny wynik — nie ma czego duplikować. Usunięto
`mergeFinalChunks()` z poprzedniej (nieudanej) próby jako zbędny. Zweryfikowane w
przeglądarce mockiem `SpeechRecognition` sterowanym krok po kroku (bez zagnieżdżonych
`setTimeout`, które w tym środowisku testowym nie odpalają się poprawnie) — dwie kolejne
sesje po auto-restarcie dają poprawnie sklejony tekst bez duplikatów.

## [96ba766] 2026-07-18 — Fix powielania słów przy dyktowaniu na Androidzie
**Co:** dyktowanie przepisu na Androidzie nadal wstawiało powielony, narastający tekst
(np. „25 25 25 g 25 g 25 g ryżu 25 g ryżu do sushi” zamiast „25 g ryżu do sushi”) mimo
poprzedniej poprawki tego samego dnia.
**Dlaczego:** poprzedni fix zakładał, że duplikaty to identyczne powtórzone zdarzenia
`onresult` dla tego samego wyniku. Na Androidzie rozpoznawanie mowy w trybie `continuous`
finalizuje ten sam wypowiedziany fragment wielokrotnie jako **osobne, kolejno
doprecyzowywane** wpisy w `event.results` („25” → „25 g” → „25 g ryżu” → „25 g ryżu do
sushi”), więc samo sumowanie wszystkich `isFinal` wpisów nadal je doklejało zamiast
zastępować.
**Pliki:** `js/voice.js`, `sw.js`, `index.html`
**Uwagi:** dodano `mergeFinalChunks()` — jeśli kolejny finalny fragment jest powtórzeniem
lub rozszerzeniem (`startsWith`) poprzedniego, zastępuje go zamiast doklejać. Zweryfikowane
w przeglądarce mockiem `SpeechRecognition` odtwarzającym dokładnie ten wzorzec progresywnych
rewizji, oraz ponownie scenariuszem identycznych duplikatów z poprzedniej poprawki. Przy
okazji wykryto, że pierwszy fix tego dnia nie był widoczny w testach lokalnie, bo service
worker serwował starą wersję `voice.js` z cache `CACHE_NAME` sprzed tej zmiany — przypomnienie,
że bump wersji musi iść w tym samym kroku co edycja JS, inaczej własne testy w przeglądarce
łapią stary kod.

## [83352f9] 2026-07-18 — Fix powielania słów przy dyktowaniu przepisu
**Co:** dyktowanie przepisu głosem przestało wstawiać to samo słowo kilka razy pod rząd
(np. „gruszka gruszka gruszka gruszka”).
**Dlaczego:** `Voice.startContinuous` doklejał (`+=`) każdy finalny fragment mowy do
`finalTranscript`, a Chrome w trybie `continuous`/`interimResults` potrafi wielokrotnie
wywołać `onresult` dla tego samego już-finalnego wyniku — każde powtórzenie dodawało to
samo słowo ponownie.
**Pliki:** `js/voice.js`, `sw.js`
**Uwagi:** naprawa przelicza finalny tekst bieżącej sesji rozpoznawania od zera z całej
tablicy `event.results` (idempotentnie) zamiast doklejać przyrostowo, a przy `onend`
(w tym przy auto-restarcie po ciszy) scala go z tekstem poprzednich sesji, żeby nic się
nie zgubiło. Zweryfikowane w przeglądarce mockiem `SpeechRecognition` symulującym
duplikaty zdarzeń oraz restart sesji.

## [7aeea90] 2026-07-18 — Numer wersji w Ustawieniach
**Co:** obok nagłówka „Ustawienia" (od razu widoczny, bez przewijania) widać teraz „vN" —
pozwala sprawdzić na telefonie, czy po wdrożeniu przeglądarka wczytała już nową wersję,
czy jeszcze serwuje starą.
**Dlaczego:** aplikacja jest PWA z cache'em stale-while-revalidate; bez widocznego numeru
nie było łatwego sposobu odróżnienia „nowa wersja się nie wczytała" od „nic się nie zmieniło".
**Pliki:** `index.html`, `sw.js`, `docs/MAINTENANCE.md`
**Uwagi:** to zwykły statyczny tekst w `index.html`, nie odczyt z service workera — `index.html`
jest jedynym zasobem serwowanym network-first, więc jako jedyny gwarantuje zgodność wyświetlanego
numeru z tym, co faktycznie jest teraz na ekranie. Numer trzeba bumpować ręcznie razem z
`CACHE_NAME` w `sw.js` (dopisane do checklisty C1 w `MAINTENANCE.md`) — świadomie bez
mechanizmu automatycznego, żeby nie dodawać message-passing do service workera dla
jednorazowej, personalnej apki.

## [11da82a] 2026-07-18 — Dyktowanie przepisu: mikrofon tylko nagrywa, wysyłka ręczna
**Co:** przycisk mikrofonu w kreatorze przepisu przełącza wyłącznie nasłuch (start/pauza/
wznowienie) i dopisuje rozpoznaną mowę do pola tekstowego — nie wysyła nic do Gemini
samoczynnie. Wysyłkę do AI wykonuje wyłącznie istniejący przycisk „Przeanalizuj przepis”,
kiedy użytkownik uzna dyktowanie za skończone.
**Dlaczego:** poprzednia wersja (commit `bf33cad`) sama wysyłała tekst do Gemini po każdym
zatrzymaniu nasłuchu, więc przy trzecim z rzędu dyktowaniu do tego samego przepisu ponowna
analiza całego (coraz dłuższego) tekstu przez AI czasem gubiła wcześniej rozpoznane składniki
i nadpisywała listę. Oddzielenie „nagrywania” od „wysyłki” daje użytkownikowi pełną kontrolę
nad tym, kiedy dokładnie tekst trafia do Gemini, i sprowadza to zwykle do jednej wysyłki na
cały przepis zamiast wielu wysyłek narastającego tekstu.
**Pliki:** `js/ui.js`, `sw.js`
**Uwagi:** `Voice.startContinuous()` (dodane w poprzedniej zmianie) zostaje bez zmian —
zmieniło się tylko to, co `js/ui.js` robi w callbacku `onEnd` (aktualizacja statusu zamiast
wywołania `Ocr.analyzeRecipeText`). `parseRecipeWithAi` nadal nadpisuje całą listę składników
wynikiem najnowszej analizy (jak przy wklejaniu tekstu) — jeśli użytkownik świadomie kliknie
„Przeanalizuj przepis” kilka razy z rzędu zamiast raz na końcu, nadal może stracić wcześniej
rozpoznane składniki, jeśli AI inaczej sparsuje dłuższy tekst. To świadomy kompromis: prosty,
przewidywalny model „jedno pole tekstowe → jedna analiza → jedna lista składników”, spójny
z zachowaniem wklejania tekstu i zrzutu ekranu.

## [bf33cad] 2026-07-18 — Dyktowanie przepisu: start/stop zamiast jednorazowego nasłuchu
**Co:** przycisk „Dyktuj przepis" działa teraz jako przełącznik start/stop zamiast
jednorazowego nasłuchu kończącego się po pierwszej pauzie w mowie. Rozpoznana mowa
dokleja się do wcześniej podyktowanego tekstu zamiast go nadpisywać, a zapytanie do
Gemini leci dopiero po kliknięciu stop — raz, z pełnym tekstem.
**Dlaczego:** Chrome kończy rozpoznawanie mowy po chwili ciszy nawet z `continuous=true`;
przy starym jednorazowym `Voice.listenOnce()` każda pauza wysyłała częściowy tekst do
Gemini i nadpisywała już rozpoznane składniki przy kolejnym kliknięciu mikrofonu.
**Pliki:** `js/voice.js`, `js/ui.js`, `sw.js`
**Uwagi:** `Voice.startContinuous()` sam wznawia rozpoznawanie po `onend`, jeśli
użytkownik nie kliknął jawnie stop — dzięki temu pauzy w dyktowaniu są niewidoczne dla
użytkownika. `Voice.listenOnce()` zostaje bez zmian, używany w innych miejscach
(nazwa produktu, etykieta).

## [5ed7eb3] 2026-07-18 — Przepisy z przeliczaniem porcji
**Co:** budowanie przepisów ze składników (skan etykiety, kod kreskowy, głos, AI, ulubione),
przeliczanie makr na 100 g dania po ugotowaniu i dodawanie porcji do dziennika.
**Dlaczego:** dania gotowane w domu wymagały ręcznego liczenia makr przy każdej porcji.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/storage.js`, `js/ocr.js`,
`js/firebase-sync.js`, `js/app.js`, `sw.js`
**Uwagi:** nowa kolekcja `recipes` w localStorage — ma nagrobki, `mergeRecipes`,
`pushRecipes`/`pullRecipes` i obsługę w eksporcie/imporcie. Waga po ugotowaniu jest
opcjonalna; bez niej przelicznik używa sumy wag surowych składników.

## [cc99eaf] 2026-07-17 — Zwijane sekcje ostatnich i ulubionych posiłków
**Co:** produkty ostatnio używane i ulubione jako zwijane sekcje w modalu wpisu, synchronizowane.
**Dlaczego:** lista chipów zajmowała pół ekranu na telefonie.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/storage.js`, `js/firebase-sync.js`, `sw.js`
**Uwagi:** `favoriteProducts` to pierwsza kolekcja globalna (poza dniami) z pełnym cyklem synca.

## [212cb13] 2026-07-16 — Waga ciała, kategorie posiłków, relog, błonnik
**Co:** pole wagi w dzienniku + wykres trendu 90 dni; kategorie śniadanie/obiad/kolacja/przekąska
z grupowaniem; ponowne dodanie wpisu jednym tapnięciem; błonnik jako piąty składnik.
**Dlaczego:** Faza 4 planu.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/storage.js`, `js/ocr.js`,
`js/barcode.js`, `js/firebase-sync.js`, `sw.js`
**Uwagi:** błonnik przeszedł przez wszystkie ścieżki wejścia (formularz, OCR, AI,
Open Food Facts) i cele w ustawieniach — wzorzec do naśladowania przy dodawaniu kolejnego
składnika. Waga używa mapy po dacie zamiast tablicy, z osobnym `mergeWeights`.

## [98b1959] 2026-07-16 — Skaner kodów, zdjęcie posiłku, wykres tygodniowy
**Co:** `BarcodeDetector` + Open Food Facts z fallbackiem ręcznego kodu; szacowanie makr
całej porcji ze zdjęcia przez Gemini; wykres kcal z 7 dni i średnie makr w Historii.
**Pliki:** `index.html`, `css/style.css`, `js/ui.js`, `js/ocr.js`, `js/barcode.js`, `sw.js`
**Uwagi:** `BarcodeDetector` nie istnieje w Safari — ścieżka ręcznego wpisania kodu jest
obowiązkowa, nie ozdobna.

## [4aaddc0] 2026-07-16 — Poprawki synca i SW, ostatnio używane produkty
**Co:** naprawa błędów synchronizacji i service workera; chipy ostatnio używanych produktów
z przeliczaniem wartości na 100 g.
**Uwagi:** tu wprowadzono nagrobki (`deleted: true`) — wcześniej usunięcia wracały po syncu.
Wtedy też ustalono strategię SW: network-first dla nawigacji, stale-while-revalidate dla zasobów.

## [1c5def3 … 2edcc98] 2026-07-15/16 — Wejście przez AI: zrzut ekranu i głos
**Co:** makra ze zrzutu ekranu innej aplikacji lub przepisu; wpis głosowy (dyktowanie makr
albo opisu jedzenia); edycja istniejących wpisów z polem godziny.
**Pliki:** `js/ocr.js`, `js/voice.js`, `js/ui.js`, `index.html`, `sw.js`

## [2a977f9] 2026-07-15 — Odświeżenie wizualne
**Co:** nowy kolor akcentu, awatary wpisów, kropki statusu w historii.

## [f90ec76] 2026-07-15 — Wersja początkowa
**Co:** szkielet PWA, storage na localStorage, widok dzienny, formularz ręczny, OCR etykiet
przez Gemini, ustawienia, historia, eksport/import JSON, synchronizacja Firebase.

---

## Odrzucone i świadomie odłożone

Nie wracaj do tych tematów bez wyraźnej prośby użytkownika:

| Temat | Powód |
|---|---|
| Wielojęzyczność | aplikacja dla jednego polskojęzycznego użytkownika |
| Realtime sync (`onSnapshot`) | sync przy logowaniu i zapisie wystarcza, mniej zapytań do darmowego tieru |
| Framework / bundler / npm | zero kroku budowania to celowa decyzja, deploy = `git push` |
| Backend własny | koszt; Firebase w darmowym tierze pokrywa potrzeby |
| Testy automatyczne (framework, testy UI) | koszt utrzymania większy niż zysk przy tej skali; wyjątek od 2026-12-23: jeden skrypt `tools/check_dane.js` |
| Osobna PWA z dziennikiem treningowym | dziennik działa jako artefakt Claude („Dziennik siłowni”) z własną bazą i kolejką offline (decyzja 2026-12-23) |
| Czyszczenie nagrobków | rozmiar pomijalny, ryzyko regresji synca realne |
