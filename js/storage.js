const Storage = (() => {
  const SETTINGS_KEY = 'settings';
  const ENTRY_PREFIX = 'entries_';
  const WEIGHTS_KEY = 'weights';
  const INBODY_KEY = 'inbody';
  const WAIST_KEY = 'waist';
  const FAVORITES_KEY = 'favoriteProducts';
  const RECIPES_KEY = 'recipes';
  const GOALS_KEY = 'analysisGoals';
  const DAILY_ANALYSES_KEY = 'dailyAnalyses';
  const SUPPLEMENTS_KEY = 'supplements';
  const SUPPLEMENT_LOG_KEY = 'supplementLog';
  const SUPPLEMENT_ANALYSES_KEY = 'supplementAnalyses';
  const DIET_ANALYSES_KEY = 'dietAnalyses';
  const SUPP_STATIC_CACHE_KEY = 'suppAnalysisStaticCache';
  const ADHOC_QUICK_KEY = 'adhocQuickItems';
  const SEEN_SHARED_RECIPES_KEY = 'seenSharedRecipeIds';
  const SEEN_SHARED_SUPPLEMENTS_KEY = 'seenSharedSupplementIds';
  const THEME_KEY = 'themePreference';
  const HISTORY_METRIC_KEY = 'historyMetricPreference';
  const GEMINI_USAGE_KEY = 'geminiUsage';
  const NUDGE_DISMISSED_KEY = 'nudgeDismissed';

  // Każdy zapis JSON-a przez tę funkcję: pełny localStorage (~5 MB) zamieniamy na czytelny
  // kod błędu STORAGE_FULL, który app.js pokazuje jako komunikat (zamiast cichej porażki).
  // Wyjątek przerywa akcję przed zmianą stanu — nic nie zapisuje się połowicznie.
  function setJSON(key, value) {
    suppFatByDate = null;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      if (e && e.name === 'QuotaExceededError') throw new Error('STORAGE_FULL');
      throw e;
    }
  }

  const DEFAULT_SETTINGS = {
    kcalGoal: 2000,
    proteinGoal: 150,
    carbsGoal: 200,
    fatGoal: 70,
    fiberGoal: 30,
    goalMode: 'cut', // 'cut' (redukcja) | 'maintain' (utrzymanie) | 'bulk' (masa) — kierunek oceny kcal
    targetPace: 0.2, // planowane tempo kg/tydz., bez znaku — kierunek wynika z goalMode
    goalWeight: 0, // waga docelowa w kg, 0 = brak
    geminiApiKey: '',
    firebaseConfig: '',
    healthProfile: '',
    partnerUid: ''
  };

  function getSettings() {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  }

  function saveSettings(settings) {
    setJSON(SETTINGS_KEY, settings);
  }

  // Preferencja motywu jest per-urządzenie — celowo nie wchodzi do settings/sync
  function getTheme() {
    return localStorage.getItem(THEME_KEY) || 'auto';
  }

  function saveTheme(theme) {
    localStorage.setItem(THEME_KEY, theme);
  }

  // Wybrana metryka wykresu w Historii — per-urządzenie, celowo nie wchodzi do settings/sync
  function getHistoryMetric() {
    return localStorage.getItem(HISTORY_METRIC_KEY) || 'kcal';
  }

  function saveHistoryMetric(metric) {
    localStorage.setItem(HISTORY_METRIC_KEY, metric);
  }

  // Ukryte podpowiedzi w Dzienniku { rodzaj: 'YYYY-MM-DD' ukrycia } — per-urządzenie, poza sync/eksportem
  function getNudgeDismissed() {
    try {
      return JSON.parse(localStorage.getItem(NUDGE_DISMISSED_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function dismissNudge(kind) {
    localStorage.setItem(NUDGE_DISMISSED_KEY, JSON.stringify({ ...getNudgeDismissed(), [kind]: localDateStr() }));
  }

  // Zużycie Gemini w bieżącym miesiącu — per-urządzenie, statystyka poglądowa, poza sync/eksportem
  function getGeminiUsage() {
    const month = localDateStr().slice(0, 7);
    const raw = JSON.parse(localStorage.getItem(GEMINI_USAGE_KEY) || 'null');
    return raw && raw.month === month ? raw : { month, calls: 0, usd: 0 };
  }

  function addGeminiUsage(usd) {
    const u = getGeminiUsage();
    setJSON(GEMINI_USAGE_KEY, { month: u.month, calls: u.calls + 1, usd: u.usd + usd });
  }

  // Surowa lista zawiera także nagrobki (deleted: true) potrzebne do synchronizacji
  function getRawEntries(date) {
    const raw = localStorage.getItem(ENTRY_PREFIX + date);
    return raw ? JSON.parse(raw) : [];
  }

  function getEntries(date) {
    return getRawEntries(date).filter((e) => !e.deleted);
  }

  function saveEntries(date, entries) {
    setJSON(ENTRY_PREFIX + date, entries);
  }

  function addEntry(date, entry) {
    const entries = getRawEntries(date);
    const newEntry = { ...entry, id: crypto.randomUUID(), date, updatedAt: new Date().toISOString() };
    entries.push(newEntry);
    saveEntries(date, entries);
    return newEntry;
  }

  function updateEntry(date, id, data) {
    const entries = getRawEntries(date);
    const idx = entries.findIndex((e) => e.id === id);
    if (idx === -1) return null;
    entries[idx] = { ...entries[idx], ...data, updatedAt: new Date().toISOString() };
    saveEntries(date, entries);
    return entries[idx];
  }

  function deleteEntry(date, id) {
    const entries = getRawEntries(date).map((e) =>
      e.id === id ? { id: e.id, deleted: true, updatedAt: new Date().toISOString() } : e
    );
    saveEntries(date, entries);
  }

  // ── Merge do synca/importu: przy konflikcie wygrywa nowszy updatedAt (string compare ISO).
  // Dzięki nagrobkom usunięcie na jednym urządzeniu nie "zmartwychwstaje" po syncu.
  // Kolejność: rekordy z listA zachowują pozycje, nowe z listB są dopisywane na końcu.
  function mergeListBy(listA, listB, keyOf, tsOf = (r) => r.updatedAt || '') {
    const byKey = new Map();
    [...listA, ...listB].forEach((r) => {
      const key = keyOf(r);
      const prev = byKey.get(key);
      if (!prev || tsOf(r) > tsOf(prev)) byKey.set(key, r);
    });
    return [...byKey.values()];
  }

  function mergeMaps(mapA, mapB) {
    const merged = { ...mapA };
    Object.entries(mapB).forEach(([key, r]) => {
      const prev = merged[key];
      if (!prev || (r.updatedAt || '') > (prev.updatedAt || '')) merged[key] = r;
    });
    return merged;
  }

  const byId = (r) => r.id;
  const mergeEntryLists = (a, b) => mergeListBy(a, b, byId);

  // Tłuszcz z odhaczonych dawek suplementów z fatPerDose (oleje) — 9 kcal/g.
  // ponytail: usunięty suplement (nagrobek bez fatPerDose) przestaje się liczyć także wstecz
  // Sumy wszystkich dni liczymy raz i trzymamy w pamięci: Dziennik pyta o setki dni, a parsowanie całego
  // logu przy każdym zajmowało większość czasu rysowania. Kasuje je każdy zapis (setJSON) i czyszczenie
  // danych, a zapis z drugiej karty — zdarzenie storage.
  let suppFatByDate = null;
  globalThis.addEventListener?.('storage', () => { suppFatByDate = null; });

  function getSupplementFat(date) {
    if (!suppFatByDate) {
      suppFatByDate = {};
      const oily = new Map(getSupplements().filter((s) => Number(s.fatPerDose) > 0).map((s) => [s.id, Number(s.fatPerDose)]));
      Object.entries(oily.size ? getRawSupplementLog() : {}).forEach(([key, rec]) => {
        const fat = oily.get(key.slice(12)); // klucz: "YYYY-MM-DD__id"
        if (fat) suppFatByDate[key.slice(0, 10)] = (suppFatByDate[key.slice(0, 10)] || 0) + fat * getSupplementTimes(rec).length;
      });
    }
    return suppFatByDate[date] || 0;
  }

  function getDailySummary(date) {
    const entries = getEntries(date);
    const suppFat = getSupplementFat(date);
    const suppKcal = suppFat * 9;
    const sum = { kcal: suppKcal, protein: 0, carbs: 0, fat: suppFat, fiber: 0, suppKcal };
    entries.forEach((e) => {
      sum.kcal += Number(e.kcal) || 0;
      sum.protein += Number(e.protein) || 0;
      sum.carbs += Number(e.carbs) || 0;
      sum.fat += Number(e.fat) || 0;
      sum.fiber += Number(e.fiber) || 0;
    });
    return sum;
  }

  // Waga: mapa { "YYYY-MM-DD": { kg, updatedAt } }, usunięcia jako nagrobki
  // (deleted: true) — ten sam mechanizm merge co przy wpisach
  function getWeights() {
    const raw = localStorage.getItem(WEIGHTS_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveWeights(map) {
    setJSON(WEIGHTS_KEY, map);
  }


  function getWeightFull(date) {
    const w = getWeights()[date];
    if (!w || w.deleted) return null;
    return { kg: w.kg, smm: Number(w.smm) || null, bf: Number(w.bf) || null };
  }

  function setWeight(date, kg, body) {
    const map = getWeights();
    if (kg == null) {
      if (!map[date]) return;
      map[date] = { deleted: true, updatedAt: new Date().toISOString() };
    } else {
      const rec = { kg, updatedAt: new Date().toISOString() };
      if (body && body.smm != null) rec.smm = body.smm;
      if (body && body.bf != null) rec.bf = body.bf;
      map[date] = rec;
    }
    saveWeights(map);
  }

  // Ostatni pomiar z dnia <= date — waga "obowiązuje" do następnego pomiaru
  function getLatestWeight(date) {
    let latest = null;
    Object.entries(getWeights()).forEach(([d, w]) => {
      if (w.deleted || d > date) return;
      if (!latest || d > latest.date) latest = { date: d, kg: w.kg, smm: Number(w.smm) || null, bf: Number(w.bf) || null };
    });
    return latest;
  }

  function getLatestBodyComp(date) {
    let latest = null;
    Object.entries(getWeights()).forEach(([d, w]) => {
      if (w.deleted || d > date || (!w.smm && !w.bf)) return;
      if (!latest || d > latest.date) latest = { date: d, smm: Number(w.smm) || null, bf: Number(w.bf) || null };
    });
    return latest;
  }

  function getWeightHistory() {
    return Object.entries(getWeights())
      .filter(([, w]) => !w.deleted)
      .map(([date, w]) => ({ date, kg: w.kg, smm: Number(w.smm) || null, bf: Number(w.bf) || null }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const mergeWeights = mergeMaps;

  // Pomiary z analizatora InBody: mapa { "YYYY-MM-DD": { kg, smm?, bf?, updatedAt } } z nagrobkami.
  // Osobno od `weights`, bo skład ciała z dwóch urządzeń nie jest porównywalny, a tego samego dnia
  // mogą istnieć oba pomiary (i wagę domową dopisuje tools/push_waga.py).
  function getRawInbody() {
    const raw = localStorage.getItem(INBODY_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveInbody(map) {
    setJSON(INBODY_KEY, map);
  }

  // rec = { kg, smm?, bf? }, null = usuń
  function setInbody(date, rec) {
    const map = getRawInbody();
    const updatedAt = new Date().toISOString();
    map[date] = rec ? { ...rec, updatedAt } : { deleted: true, updatedAt };
    saveInbody(map);
  }

  function getInbodyHistory() {
    return Object.entries(getRawInbody())
      .filter(([, r]) => !r.deleted && Number(r.kg) > 0)
      .map(([date, r]) => ({ date, kg: Number(r.kg), smm: Number(r.smm) || null, bf: Number(r.bf) || null }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const mergeInbody = mergeMaps;

  // Obwód pasa: mapa { "YYYY-MM-DD": { cm, updatedAt } } z nagrobkami. Osobno od `weights`, bo tam
  // rekord dnia podmienia w całości ręczny zapis albo tools/push_waga.py.
  function getRawWaist() {
    const raw = localStorage.getItem(WAIST_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveWaist(map) {
    setJSON(WAIST_KEY, map);
  }

  function setWaist(date, cm) {
    const map = getRawWaist();
    if (cm == null && !map[date]) return;
    const updatedAt = new Date().toISOString();
    map[date] = cm == null ? { deleted: true, updatedAt } : { cm, updatedAt };
    saveWaist(map);
  }

  function getWaistHistory() {
    return Object.entries(getRawWaist())
      .filter(([, r]) => !r.deleted && Number(r.cm) > 0)
      .map(([date, r]) => ({ date, waist: Number(r.cm) }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const mergeWaist = mergeMaps;

  function getAllDatesWithEntries() {
    const dates = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith(ENTRY_PREFIX)) {
        const date = key.slice(ENTRY_PREFIX.length);
        const entries = getEntries(date);
        if (entries.length > 0) dates.push(date);
      }
    }
    return dates.sort((a, b) => b.localeCompare(a));
  }

  function getAllDates() {
    const dates = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith(ENTRY_PREFIX)) dates.push(key.slice(ENTRY_PREFIX.length));
    }
    return dates;
  }

  // Najwcześniejszy dzień z jakimkolwiek zapisem — początek używania aplikacji. Same klucze, bez
  // parsowania (tani przy każdym renderze); dzień z samymi nagrobkami też się liczy — świadome uproszczenie.
  function getFirstDataDate() {
    return getAllDates().reduce((min, d) => (!min || d < min ? d : min), null);
  }

  function buildProductIndex() {
    const byName = new Map();
    getAllDates().forEach((date) => {
      getEntries(date).forEach((e) => {
        if (!e.name) return;
        const key = e.name.trim().toLowerCase();
        const item = byName.get(key);
        if (!item) {
          byName.set(key, { count: 1, lastDate: date, entry: e });
        } else {
          item.count++;
          if (date > item.lastDate) {
            item.lastDate = date;
            item.entry = e;
          }
        }
      });
    });
    return [...byName.values()]
      .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate));
  }

  function getUniqueProducts() {
    return buildProductIndex().map((i) => i.entry);
  }

  // Surowa lista zawiera także nagrobki (deleted: true) potrzebne do synchronizacji
  function getRawFavoriteProducts() {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function getFavoriteProducts() {
    return getRawFavoriteProducts().filter((p) => !p.deleted);
  }

  function saveFavoriteProducts(list) {
    setJSON(FAVORITES_KEY, list);
  }

  function isFavoriteProduct(name) {
    const key = (name || '').trim().toLowerCase();
    if (!key) return false;
    return getFavoriteProducts().some((p) => p.key === key);
  }

  function addFavoriteProduct(product) {
    const key = (product.name || '').trim().toLowerCase();
    if (!key) return;
    const list = getRawFavoriteProducts().filter((p) => p.key !== key);
    list.push({
      key,
      name: product.name,
      grams: product.grams,
      kcal: product.kcal,
      protein: product.protein,
      carbs: product.carbs,
      fat: product.fat,
      fiber: product.fiber,
      per100g: product.per100g || null,
      source: product.source || 'manual',
      updatedAt: new Date().toISOString()
    });
    saveFavoriteProducts(list);
  }

  function removeFavoriteProduct(name) {
    const key = (name || '').trim().toLowerCase();
    const list = getRawFavoriteProducts();
    const idx = list.findIndex((p) => p.key === key);
    if (idx === -1) return;
    list[idx] = { key, deleted: true, updatedAt: new Date().toISOString() };
    saveFavoriteProducts(list);
  }

  // Przełącza status ulubionego; zwraca nowy stan (true = dodano, false = usunięto)
  function toggleFavoriteProduct(product) {
    if (isFavoriteProduct(product.name)) {
      removeFavoriteProduct(product.name);
      return false;
    }
    addFavoriteProduct(product);
    return true;
  }

  const mergeFavoriteProducts = (a, b) => mergeListBy(a, b, (p) => p.key);

  // ── Przepisy ──

  function getRawRecipes() {
    const raw = localStorage.getItem(RECIPES_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function getRecipes() {
    return getRawRecipes().filter((r) => !r.deleted);
  }

  function saveRecipes(list) {
    setJSON(RECIPES_KEY, list);
  }

  function addRecipe(recipe) {
    const list = getRawRecipes();
    const newRecipe = { ...recipe, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
    list.push(newRecipe);
    saveRecipes(list);
    return newRecipe;
  }

  function updateRecipe(id, data) {
    const list = getRawRecipes();
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    saveRecipes(list);
    return list[idx];
  }

  function deleteRecipe(id) {
    const list = getRawRecipes().map((r) =>
      r.id === id ? { id: r.id, deleted: true, updatedAt: new Date().toISOString() } : r
    );
    saveRecipes(list);
  }

  function getRecipeById(id) {
    return getRecipes().find((r) => r.id === id) || null;
  }

  const mergeRecipes = (a, b) => mergeListBy(a, b, byId);

  // Normalizacja składników z niezaufanych źródeł (odpowiedź AI, skrzynka od partnera) —
  // liczby na pewno liczbami, żeby nie wstrzyknąć HTML ani nie wywalić renderu
  function normalizeRecipeIngredient(ing) {
    const p = (ing && ing.per100g) || {};
    return {
      name: String((ing && ing.name) || 'Składnik'),
      grams: Number(ing && ing.grams) || 0,
      per100g: {
        kcal: Number(p.kcal) || 0,
        protein: Number(p.protein) || 0,
        carbs: Number(p.carbs) || 0,
        fat: Number(p.fat) || 0,
        fiber: p.fiber != null ? Number(p.fiber) || 0 : null
      }
    };
  }

  function normalizeSuppIngredient(ing) {
    return {
      name: String((ing && ing.name) || ''),
      amount: Number(ing && ing.amount) || null,
      unit: String((ing && ing.unit) || 'mg'),
      rws: Number(ing && ing.rws) || null
    };
  }

  // Lokalny guard przed duplikatem importu udostępnionego przepisu — czysto lokalny,
  // nie synchronizowany, na wypadek gdyby usunięcie ze skrzynki Firestore się nie udało
  function getSeenSharedRecipeIds() {
    const raw = localStorage.getItem(SEEN_SHARED_RECIPES_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function addSeenSharedRecipeId(id) {
    const ids = getSeenSharedRecipeIds();
    if (!ids.includes(id)) {
      ids.push(id);
      setJSON(SEEN_SHARED_RECIPES_KEY, ids);
    }
  }

  // ── Cele analizy dnia (własne system prompty do oceny posiłków przez Gemini) ──

  function getRawGoals() {
    const raw = localStorage.getItem(GOALS_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function getGoals() {
    return getRawGoals().filter((g) => !g.deleted);
  }

  function saveGoals(list) {
    setJSON(GOALS_KEY, list);
  }

  function addGoal(goal) {
    const list = getRawGoals();
    const newGoal = { ...goal, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
    list.push(newGoal);
    saveGoals(list);
    return newGoal;
  }

  function updateGoal(id, data) {
    const list = getRawGoals();
    const idx = list.findIndex((g) => g.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    saveGoals(list);
    return list[idx];
  }

  function deleteGoal(id) {
    const list = getRawGoals().map((g) =>
      g.id === id ? { id: g.id, deleted: true, updatedAt: new Date().toISOString() } : g
    );
    saveGoals(list);
  }

  const mergeGoals = (a, b) => mergeListBy(a, b, byId);

  // ── Suplementy i leki — definicje; nagrobki + merge jak przy celach ──

  function getRawSupplements() {
    const raw = localStorage.getItem(SUPPLEMENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function getSupplements() {
    return getRawSupplements().filter((s) => !s.deleted);
  }

  function saveSupplements(list) {
    setJSON(SUPPLEMENTS_KEY, list);
  }

  function addSupplement(supp) {
    const list = getRawSupplements();
    const newSupp = {
      active: true,
      anchorDate: localDateStr(),
      ...supp,
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString()
    };
    list.push(newSupp);
    saveSupplements(list);
    return newSupp;
  }

  function updateSupplement(id, data) {
    const list = getRawSupplements();
    const idx = list.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    saveSupplements(list);
    return list[idx];
  }

  function deleteSupplement(id) {
    const list = getRawSupplements().map((s) =>
      s.id === id ? { id: s.id, deleted: true, updatedAt: new Date().toISOString() } : s
    );
    saveSupplements(list);
  }

  const mergeSupplements = (a, b) => mergeListBy(a, b, byId);

  // Lokalny guard przed duplikatem importu udostępnionego suplementu — jak przy przepisach
  function getSeenSharedSupplementIds() {
    const raw = localStorage.getItem(SEEN_SHARED_SUPPLEMENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  }

  function addSeenSharedSupplementId(id) {
    const ids = getSeenSharedSupplementIds();
    if (!ids.includes(id)) {
      ids.push(id);
      setJSON(SEEN_SHARED_SUPPLEMENTS_KEY, ids);
    }
  }

  // Data lokalna YYYY-MM-DD — NIE toISOString(), które daje datę UTC (w Polsce między
  // 0:00 a 1:00/2:00 to jeszcze wczoraj)
  function localDateStr(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Różnica pełnych dni między datami YYYY-MM-DD (UTC, odporne na zmianę czasu)
  function daysBetween(dateA, dateB) {
    const [ya, ma, da] = dateA.split('-').map(Number);
    const [yb, mb, db] = dateB.split('-').map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
  }

  // Czy wg harmonogramu suplement ma być wzięty w dniu `date` (YYYY-MM-DD)
  function isSupplementDueOn(supp, date) {
    if (supp.deleted || supp.active === false) return false;
    // przed dodaniem suplementu nic nie było planowe (inaczej „Codziennie” liczył się wstecz w compliance)
    if (supp.anchorDate && date < supp.anchorDate) return false;
    const type = supp.scheduleType || 'daily';
    if (type === 'daily') return true;
    if (type === 'weekdays') {
      const [y, m, d] = date.split('-').map(Number);
      const dow = new Date(y, m - 1, d).getDay();
      return Array.isArray(supp.scheduleDays) && supp.scheduleDays.includes(dow);
    }
    const anchor = supp.anchorDate || date;
    const diff = daysBetween(anchor, date);
    if (diff < 0) return false;
    if (type === 'everyN') {
      const n = Number(supp.scheduleN) || 1;
      return diff % n === 0;
    }
    if (type === 'cycle') {
      const on = Number(supp.cycleOn) || 1;
      const off = Number(supp.cycleOff) || 0;
      return diff % (on + off) < on;
    }
    return true;
  }

  // ── Zapisane raporty analizy dnia — mapa { "YYYY-MM-DD__goalId": {...} },
  // usunięcia jako nagrobki, ten sam mechanizm merge co przy wadze/ulubionych ──

  function analysisMapKey(date, goalId) {
    return `${date}__${goalId}`;
  }

  function getRawDailyAnalyses() {
    const raw = localStorage.getItem(DAILY_ANALYSES_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveRawDailyAnalyses(map) {
    setJSON(DAILY_ANALYSES_KEY, map);
  }

  function getDailyAnalyses(date) {
    return Object.values(getRawDailyAnalyses())
      .filter((a) => a.date === date && !a.deleted)
      .sort((a, b) => (a.goalName || '').localeCompare(b.goalName || ''));
  }

  function saveDailyAnalysis(date, goalId, goalName, result) {
    const map = getRawDailyAnalyses();
    const key = analysisMapKey(date, goalId);
    map[key] = { date, goalId, goalName, result, updatedAt: new Date().toISOString() };
    saveRawDailyAnalyses(map);
  }

  function deleteDailyAnalysis(date, goalId) {
    const map = getRawDailyAnalyses();
    const key = analysisMapKey(date, goalId);
    if (!map[key]) return;
    map[key] = { date, goalId, deleted: true, updatedAt: new Date().toISOString() };
    saveRawDailyAnalyses(map);
  }

  const mergeDailyAnalyses = mergeMaps;

  // ── Dziennik przyjęć suplementów — mapa { "YYYY-MM-DD__id": {...} },
  // nagrobki + merge jak przy raportach analizy dnia ──

  function supplementLogKey(date, id) {
    return `${date}__${id}`;
  }

  function getRawSupplementLog() {
    const raw = localStorage.getItem(SUPPLEMENT_LOG_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveRawSupplementLog(map) {
    setJSON(SUPPLEMENT_LOG_KEY, map);
  }

  // Wpisy z danego dnia (bez nagrobków)
  function getSupplementLogForDate(date) {
    return Object.entries(getRawSupplementLog())
      .filter(([, r]) => r.date === date && !r.deleted)
      .map(([key, r]) => ({ key, ...r }));
  }

  function getSupplementTimes(rec) {
    if (!rec || rec.deleted || !rec.taken) return [];
    if (Array.isArray(rec.times)) return rec.times;
    const count = Number(rec.count) || 1;
    return Array.from({ length: count }, () => rec.time || '');
  }

  function getSupplementTakenCount(date, suppId) {
    const rec = getRawSupplementLog()[supplementLogKey(date, suppId)];
    return getSupplementTimes(rec).length;
  }

  function getSupplementDoseTimes(date, suppId) {
    const rec = getRawSupplementLog()[supplementLogKey(date, suppId)];
    return getSupplementTimes(rec);
  }


  function toggleSupplementTaken(date, suppId, time) {
    const map = getRawSupplementLog();
    const key = supplementLogKey(date, suppId);
    const now = new Date().toISOString();
    const wasTaken = getSupplementTimes(map[key]).length > 0;
    map[key] = wasTaken
      ? { date, suppId, deleted: true, updatedAt: now }
      : { date, suppId, taken: true, times: [time || ''], updatedAt: now };
    saveRawSupplementLog(map);
    return !wasTaken;
  }

  function incrementSupplementDose(date, suppId, time) {
    const map = getRawSupplementLog();
    const key = supplementLogKey(date, suppId);
    const now = new Date().toISOString();
    const times = getSupplementTimes(map[key]);
    times.push(time || '');
    map[key] = { date, suppId, taken: true, times, updatedAt: now };
    saveRawSupplementLog(map);
    return times.length;
  }

  // Przywrócenie listy godzin dawek (cofnięcie odznaczenia)
  function setSupplementDoseTimes(date, suppId, times) {
    const map = getRawSupplementLog();
    map[supplementLogKey(date, suppId)] = { date, suppId, taken: true, times, updatedAt: new Date().toISOString() };
    saveRawSupplementLog(map);
  }

  function updateSupplementDoseTime(date, suppId, index, newTime) {
    const map = getRawSupplementLog();
    const key = supplementLogKey(date, suppId);
    const times = getSupplementTimes(map[key]);
    if (index < 0 || index >= times.length) return;
    times[index] = newTime;
    map[key] = { ...map[key], times, updatedAt: new Date().toISOString() };
    saveRawSupplementLog(map);
  }

  function removeSupplementDose(date, suppId, index) {
    const map = getRawSupplementLog();
    const key = supplementLogKey(date, suppId);
    const times = getSupplementTimes(map[key]);
    if (index < 0 || index >= times.length) return 0;
    times.splice(index, 1);
    if (times.length === 0) {
      map[key] = { date, suppId, deleted: true, updatedAt: new Date().toISOString() };
    } else {
      map[key] = { ...map[key], times, updatedAt: new Date().toISOString() };
    }
    saveRawSupplementLog(map);
    return times.length;
  }

  function addAdhocSupplementLog(date, name, time) {
    const map = getRawSupplementLog();
    const id = crypto.randomUUID();
    map[supplementLogKey(date, id)] = {
      date, adhoc: true, name, time: time || '', updatedAt: new Date().toISOString()
    };
    saveRawSupplementLog(map);
    addAdhocQuickItem(name);
  }

  function getRawAdhocQuickItems() {
    try { return JSON.parse(localStorage.getItem(ADHOC_QUICK_KEY)) || []; }
    catch { return []; }
  }

  function getAdhocQuickItems() {
    return getRawAdhocQuickItems().filter((i) => !i.deleted);
  }

  function saveAdhocQuickItems(items) {
    setJSON(ADHOC_QUICK_KEY, items);
  }

  function addAdhocQuickItem(name) {
    const normalized = name.trim();
    if (!normalized) return;
    const items = getRawAdhocQuickItems();
    const now = new Date().toISOString();
    const idx = items.findIndex((i) => i.name.toLowerCase() === normalized.toLowerCase());
    if (idx !== -1) {
      items[idx] = { name: items[idx].deleted ? normalized : items[idx].name, usedAt: now, updatedAt: now };
    } else {
      items.push({ name: normalized, usedAt: now, updatedAt: now });
    }
    saveAdhocQuickItems(items);
  }

  function removeAdhocQuickItem(name) {
    const now = new Date().toISOString();
    const items = getRawAdhocQuickItems().map((i) =>
      i.name.toLowerCase() === name.toLowerCase() ? { name: i.name, deleted: true, updatedAt: now } : i
    );
    saveAdhocQuickItems(items);
  }

  // Chipy po name (bez wielkości liter); stare rekordy bez updatedAt mają tylko usedAt
  const mergeAdhocQuickItems = (a, b) => mergeListBy(a, b,
    (i) => (i.name || '').toLowerCase(), (i) => i.updatedAt || i.usedAt || '');

  function updateSupplementLogEntryTime(key, time) {
    const map = getRawSupplementLog();
    if (!map[key] || map[key].deleted) return;
    map[key] = { ...map[key], time, updatedAt: new Date().toISOString() };
    saveRawSupplementLog(map);
  }

  function deleteSupplementLogEntry(key) {
    const map = getRawSupplementLog();
    if (!map[key]) return;
    map[key] = { date: map[key].date, deleted: true, updatedAt: new Date().toISOString() };
    saveRawSupplementLog(map);
  }

  const mergeSupplementLog = mergeMaps;

  // ── Raporty analizy suplementów — mapa { "scope__endDate": {...} },
  // nagrobki + merge jak przy dailyAnalyses ──

  function getRawSupplementAnalyses() {
    const raw = localStorage.getItem(SUPPLEMENT_ANALYSES_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveRawSupplementAnalyses(map) {
    setJSON(SUPPLEMENT_ANALYSES_KEY, map);
  }

  function getSupplementAnalyses() {
    return Object.entries(getRawSupplementAnalyses())
      .filter(([, r]) => !r.deleted)
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  function saveSupplementAnalysis(scope, startDate, endDate, result) {
    const map = getRawSupplementAnalyses();
    map[`${scope}__${endDate}`] = {
      scope, startDate, endDate, result, updatedAt: new Date().toISOString()
    };
    saveRawSupplementAnalyses(map);
  }

  function deleteSupplementAnalysis(key) {
    const map = getRawSupplementAnalyses();
    if (!map[key]) return;
    map[key] = { deleted: true, updatedAt: new Date().toISOString() };
    saveRawSupplementAnalyses(map);
  }

  const mergeSupplementAnalyses = mergeMaps;

  // ── Raporty analizy AI diety — mapa { "scope__endDate": {...} },
  // nagrobki + merge jak przy supplementAnalyses ──

  function getRawDietAnalyses() {
    const raw = localStorage.getItem(DIET_ANALYSES_KEY);
    return raw ? JSON.parse(raw) : {};
  }

  function saveRawDietAnalyses(map) {
    setJSON(DIET_ANALYSES_KEY, map);
  }

  function getDietAnalyses() {
    return Object.entries(getRawDietAnalyses())
      .filter(([, r]) => !r.deleted)
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }

  function saveDietAnalysis(scope, startDate, endDate, result) {
    const map = getRawDietAnalyses();
    map[`${scope}__${endDate}`] = {
      scope, startDate, endDate, result, updatedAt: new Date().toISOString()
    };
    saveRawDietAnalyses(map);
  }

  function deleteDietAnalysis(key) {
    const map = getRawDietAnalyses();
    if (!map[key]) return;
    map[key] = { deleted: true, updatedAt: new Date().toISOString() };
    saveRawDietAnalyses(map);
  }

  const mergeDietAnalyses = mergeMaps;

  // ── Cache sekcji statycznych analizy (interakcje, sumy dawek) — lokalny, odtwarzalny ──

  // Prefiks wersji unieważnia stary cache (v1 liczył interakcje na nazwach wyświetlanych)
  function getSupplementsFingerprint() {
    return 'v2|' + getSupplements()
      .filter((s) => s.active !== false)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((s) => `${s.id}:${s.updatedAt || ''}`)
      .join('|');
  }

  function getSuppStaticCache() {
    const raw = localStorage.getItem(SUPP_STATIC_CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw);
    return cache.fingerprint === getSupplementsFingerprint() ? cache : null;
  }

  function saveSuppStaticCache(interactions, doseTotals) {
    setJSON(SUPP_STATIC_CACHE_KEY, {
      fingerprint: getSupplementsFingerprint(),
      interactions: interactions || [],
      dose_totals: doseTotals || [],
      updatedAt: new Date().toISOString()
    });
  }

  // Przybliżony rozmiar localStorage w znakach (limit przeglądarki ~5 mln) — do podglądu w Ustawieniach
  function getDataSize() {
    let chars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      chars += key.length + (localStorage.getItem(key) || '').length;
    }
    return chars;
  }

  function exportData() {
    const entries = {};
    getAllDates().forEach((date) => {
      entries[date] = getRawEntries(date);
    });
    return {
      exportedAt: new Date().toISOString(),
      // bez klucza Gemini i configu Firebase — plik kopii łatwo trafia poza urządzenie (decyzja 2026-11-06)
      settings: { ...getSettings(), geminiApiKey: '', firebaseConfig: '' },
      entries,
      weights: getWeights(),
      inbody: getRawInbody(),
      waist: getRawWaist(),
      favoriteProducts: getRawFavoriteProducts(),
      recipes: getRawRecipes(),
      analysisGoals: getRawGoals(),
      dailyAnalyses: getRawDailyAnalyses(),
      supplements: getRawSupplements(),
      supplementLog: getRawSupplementLog(),
      supplementAnalyses: getRawSupplementAnalyses(),
      dietAnalyses: getRawDietAnalyses(),
      adhocQuickItems: getRawAdhocQuickItems()
    };
  }

  // Plik importu to dane spoza aplikacji: tylko daty jako klucze dni, tylko bezpieczne id/klucze
  // (trafiają do atrybutów data-* w renderze), tylko obiekty jako rekordy.
  const SAFE_ID = /^[\w.:-]{1,120}$/;
  const isDateKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k);
  const isObj = (r) => r && typeof r === 'object' && !Array.isArray(r);
  const safeList = (list, needsId) => (Array.isArray(list) ? list.filter((r) => isObj(r) && (!needsId || SAFE_ID.test(String(r.id)))) : []);
  const safeMap = (map, keyOk) => (isObj(map)
    ? Object.fromEntries(Object.entries(map).filter(([k, r]) => keyOk(k) && isObj(r) && (r.goalId == null || SAFE_ID.test(String(r.goalId)))))
    : {});

  function sanitizeImport(data) {
    const entries = {};
    Object.entries(isObj(data.entries) ? data.entries : {}).forEach(([date, list]) => {
      if (isDateKey(date)) entries[date] = safeList(list, true);
    });
    const ids = (k) => SAFE_ID.test(k);
    return {
      settings: isObj(data.settings) ? data.settings : null,
      entries,
      weights: data.weights && safeMap(data.weights, isDateKey),
      inbody: data.inbody && safeMap(data.inbody, isDateKey),
      waist: data.waist && safeMap(data.waist, isDateKey),
      favoriteProducts: data.favoriteProducts && safeList(data.favoriteProducts, false),
      recipes: data.recipes && safeList(data.recipes, true),
      analysisGoals: data.analysisGoals && safeList(data.analysisGoals, true),
      dailyAnalyses: data.dailyAnalyses && safeMap(data.dailyAnalyses, ids),
      supplements: data.supplements && safeList(data.supplements, true),
      supplementLog: data.supplementLog && safeMap(data.supplementLog, ids),
      supplementAnalyses: data.supplementAnalyses && safeMap(data.supplementAnalyses, ids),
      dietAnalyses: data.dietAnalyses && safeMap(data.dietAnalyses, ids),
      adhocQuickItems: data.adhocQuickItems && safeList(data.adhocQuickItems, false)
    };
  }

  function importData(rawData, mode) {
    const data = sanitizeImport(rawData);
    const localSettings = getSettings();
    if (mode === 'replace') clearAllData();
    if (data.settings) {
      const incoming = { ...data.settings };
      delete incoming.firebaseConfig; // per-urządzenie, nigdy z pliku
      if (!incoming.geminiApiKey) delete incoming.geminiApiKey; // eksport od v68 nie zawiera klucza
      // „scal” nie cofa nowszych ustawień starą kopią; wygrywa nowszy updatedAt, jak w syncu
      if (mode === 'replace' || (incoming.updatedAt || '') > (localSettings.updatedAt || '')) {
        saveSettings({ ...DEFAULT_SETTINGS, ...localSettings, ...incoming, firebaseConfig: localSettings.firebaseConfig });
      }
    }
    if (data.favoriteProducts) {
      saveFavoriteProducts(
        mode === 'replace'
          ? data.favoriteProducts
          : mergeFavoriteProducts(getRawFavoriteProducts(), data.favoriteProducts)
      );
    }
    if (data.entries) {
      Object.entries(data.entries).forEach(([date, importedEntries]) => {
        if (mode === 'replace') {
          saveEntries(date, importedEntries);
          return;
        }
        saveEntries(date, mergeEntryLists(getRawEntries(date), importedEntries));
      });
    }
    if (data.weights) {
      saveWeights(mode === 'replace' ? data.weights : mergeWeights(getWeights(), data.weights));
    }
    if (data.inbody) {
      saveInbody(mode === 'replace' ? data.inbody : mergeInbody(getRawInbody(), data.inbody));
    }
    if (data.waist) {
      saveWaist(mode === 'replace' ? data.waist : mergeWaist(getRawWaist(), data.waist));
    }
    if (data.recipes) {
      saveRecipes(mode === 'replace' ? data.recipes : mergeRecipes(getRawRecipes(), data.recipes));
    }
    if (data.analysisGoals) {
      saveGoals(mode === 'replace' ? data.analysisGoals : mergeGoals(getRawGoals(), data.analysisGoals));
    }
    if (data.dailyAnalyses) {
      saveRawDailyAnalyses(
        mode === 'replace' ? data.dailyAnalyses : mergeDailyAnalyses(getRawDailyAnalyses(), data.dailyAnalyses)
      );
    }
    if (data.supplements) {
      saveSupplements(
        mode === 'replace' ? data.supplements : mergeSupplements(getRawSupplements(), data.supplements)
      );
    }
    if (data.supplementLog) {
      saveRawSupplementLog(
        mode === 'replace' ? data.supplementLog : mergeSupplementLog(getRawSupplementLog(), data.supplementLog)
      );
    }
    if (data.supplementAnalyses) {
      saveRawSupplementAnalyses(mode === 'replace'
        ? data.supplementAnalyses
        : mergeSupplementAnalyses(getRawSupplementAnalyses(), data.supplementAnalyses));
    }
    if (data.dietAnalyses) {
      saveRawDietAnalyses(mode === 'replace'
        ? data.dietAnalyses
        : mergeDietAnalyses(getRawDietAnalyses(), data.dietAnalyses));
    }
    if (data.adhocQuickItems) {
      saveAdhocQuickItems(mode === 'replace'
        ? data.adhocQuickItems
        : mergeAdhocQuickItems(getRawAdhocQuickItems(), data.adhocQuickItems));
    }
  }

  // Każdy rekord każdej synchronizowanej kolekcji → nagrobek z bieżącym updatedAt (zasada 1).
  // Do „wyczyść też w chmurze”: samo kasowanie dokumentów nie wystarczy — drugie urządzenie
  // wypchnęłoby dane z powrotem; nagrobki wygrywają u niego przy najbliższym syncu.
  function tombstoneAll() {
    const now = new Date().toISOString();
    const tomb = (r) => (r.deleted ? r : { id: r.id, deleted: true, updatedAt: now });
    const tombMap = (map, keep) => Object.fromEntries(Object.entries(map)
      .map(([k, r]) => [k, r.deleted ? r : { ...keep(r), deleted: true, updatedAt: now }]));
    getAllDates().forEach((date) => saveEntries(date, getRawEntries(date).map(tomb)));
    saveWeights(tombMap(getWeights(), () => ({})));
    saveInbody(tombMap(getRawInbody(), () => ({})));
    saveWaist(tombMap(getRawWaist(), () => ({})));
    saveFavoriteProducts(getRawFavoriteProducts().map((p) => (p.deleted ? p : { key: p.key, deleted: true, updatedAt: now })));
    saveRecipes(getRawRecipes().map(tomb));
    saveGoals(getRawGoals().map(tomb));
    saveSupplements(getRawSupplements().map(tomb));
    saveAdhocQuickItems(getRawAdhocQuickItems().map((i) => (i.deleted ? i : { name: i.name, deleted: true, updatedAt: now })));
    saveRawSupplementLog(tombMap(getRawSupplementLog(), (r) => ({ date: r.date, suppId: r.suppId })));
    saveRawDailyAnalyses(tombMap(getRawDailyAnalyses(), (r) => ({ date: r.date, goalId: r.goalId })));
    saveRawSupplementAnalyses(tombMap(getRawSupplementAnalyses(), () => ({})));
    saveRawDietAnalyses(tombMap(getRawDietAnalyses(), () => ({})));
    saveSettings({ ...DEFAULT_SETTINGS, firebaseConfig: getSettings().firebaseConfig, updatedAt: now });
  }

  function clearAllData() {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key === SETTINGS_KEY ||
        key === WEIGHTS_KEY ||
        key === INBODY_KEY ||
        key === WAIST_KEY ||
        key === FAVORITES_KEY ||
        key === RECIPES_KEY ||
        key === GOALS_KEY ||
        key === DAILY_ANALYSES_KEY ||
        key === SUPPLEMENTS_KEY ||
        key === SUPPLEMENT_LOG_KEY ||
        key === SUPPLEMENT_ANALYSES_KEY ||
        key === DIET_ANALYSES_KEY ||
        key === SUPP_STATIC_CACHE_KEY ||
        key === ADHOC_QUICK_KEY ||
        key.startsWith(ENTRY_PREFIX)
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    suppFatByDate = null;
  }

  return {
    getSettings,
    saveSettings,
    getTheme,
    saveTheme,
    getHistoryMetric,
    saveHistoryMetric,
    getNudgeDismissed,
    dismissNudge,
    getGeminiUsage,
    addGeminiUsage,
    getEntries,
    getRawEntries,
    saveEntries,
    mergeEntryLists,
    getWeights,
    saveWeights,
    getWeightFull,
    setWeight,
    getLatestWeight,
    getLatestBodyComp,
    getWeightHistory,
    mergeWeights,
    getRawInbody,
    saveInbody,
    setInbody,
    getInbodyHistory,
    mergeInbody,
    getRawWaist,
    saveWaist,
    setWaist,
    getWaistHistory,
    mergeWaist,
    getFavoriteProducts,
    getRawFavoriteProducts,
    saveFavoriteProducts,
    isFavoriteProduct,
    addFavoriteProduct,
    removeFavoriteProduct,
    toggleFavoriteProduct,
    mergeFavoriteProducts,
    addEntry,
    updateEntry,
    deleteEntry,
    getDailySummary,
    getAllDatesWithEntries,
    getAllDates,
    getFirstDataDate,
    getRecipes,
    getRawRecipes,
    saveRecipes,
    addRecipe,
    updateRecipe,
    deleteRecipe,
    getRecipeById,
    mergeRecipes,
    normalizeRecipeIngredient,
    normalizeSuppIngredient,
    getSeenSharedRecipeIds,
    addSeenSharedRecipeId,
    getSeenSharedSupplementIds,
    addSeenSharedSupplementId,
    getGoals,
    getRawGoals,
    saveGoals,
    addGoal,
    updateGoal,
    deleteGoal,
    mergeGoals,
    getDailyAnalyses,
    getRawDailyAnalyses,
    saveRawDailyAnalyses,
    saveDailyAnalysis,
    deleteDailyAnalysis,
    mergeDailyAnalyses,
    getSupplements,
    getRawSupplements,
    saveSupplements,
    addSupplement,
    updateSupplement,
    deleteSupplement,
    mergeSupplements,
    localDateStr,
    daysBetween,
    isSupplementDueOn,
    getRawSupplementLog,
    saveRawSupplementLog,
    getSupplementLogForDate,
    getSupplementTakenCount,
    getSupplementDoseTimes,
    toggleSupplementTaken,
    incrementSupplementDose,
    updateSupplementDoseTime,
    setSupplementDoseTimes,
    removeSupplementDose,
    addAdhocSupplementLog,
    updateSupplementLogEntryTime,
    extractDoseTimes: getSupplementTimes,
    getAdhocQuickItems,
    getRawAdhocQuickItems,
    saveAdhocQuickItems,
    addAdhocQuickItem,
    removeAdhocQuickItem,
    mergeAdhocQuickItems,
    deleteSupplementLogEntry,
    mergeSupplementLog,
    getRawSupplementAnalyses,
    saveRawSupplementAnalyses,
    getSupplementAnalyses,
    saveSupplementAnalysis,
    deleteSupplementAnalysis,
    mergeSupplementAnalyses,
    getRawDietAnalyses,
    saveRawDietAnalyses,
    getDietAnalyses,
    saveDietAnalysis,
    deleteDietAnalysis,
    mergeDietAnalyses,
    getSupplementsFingerprint,
    getSuppStaticCache,
    saveSuppStaticCache,
    getUniqueProducts,
    getDataSize,
    exportData,
    importData,
    tombstoneAll,
    clearAllData
  };
})();
