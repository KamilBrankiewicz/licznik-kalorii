const UI = (() => {
  const toDateStr = Storage.localDateStr;
  let currentDate = toDateStr(new Date());
  let editingEntryId = null;
  let editingEntryDate = null; // dzień edytowanego wpisu — currentDate może się zmienić o północy przy otwartym oknie
  let pendingSource = 'manual';
  let pendingPer100g = null;
  let pendingMeal = 'przekaska';
  let toastTimeout = null;
  let undoTimeout = null;
  let authListenerRegistered = false;
  let historyMetric = Storage.getHistoryMetric();
  let historyCalendarMonth = new Date();
  let historyRange = 'week';
  let historyMeasure = 'raw';
  let productCache = null;
  let autocompleteDebounce = null;
  let lastAutoFilledName = null;

  // judge: 'max' = przekroczenie celu jest złe, 'min' = nieosiągnięcie celu jest złe,
  // 'range' = złe odejście od celu w obie strony, 'none' = wykres tylko poglądowy.
  // Kcal nie ma stałego kierunku — zależy od trybu celu (metricWithGoal).
  const HISTORY_METRICS = {
    kcal: { label: 'Kcal', unit: 'kcal', goalKey: 'kcalGoal', judge: 'max' },
    protein: { label: 'Białko', unit: 'g', goalKey: 'proteinGoal', judge: 'min' },
    carbs: { label: 'Węgle', unit: 'g', goalKey: 'carbsGoal', judge: 'none' },
    fat: { label: 'Tłuszcz', unit: 'g', goalKey: 'fatGoal', judge: 'none' }
  };

  const MEALS = [
    { key: 'sniadanie', label: 'Śniadanie' },
    { key: 'obiad', label: 'Obiad' },
    { key: 'kolacja', label: 'Kolacja' },
    { key: 'przekaska', label: 'Przekąska' }
  ];

  // Domyślna kategoria na podstawie godziny — także dla starych wpisów bez pola meal
  function mealFromTime(time) {
    const h = Number((time || '').split(':')[0]);
    if (!Number.isFinite(h)) return 'przekaska';
    if (h >= 4 && h < 11) return 'sniadanie';
    if (h >= 11 && h < 16) return 'obiad';
    if (h >= 16 && h < 22) return 'kolacja';
    return 'przekaska';
  }

  function formatDateLabel(dateStr) {
    const today = toDateStr(new Date());
    const yesterday = toDateStr(new Date(Date.now() - 86400000));
    const tomorrow = toDateStr(new Date(Date.now() + 86400000));
    if (dateStr === today) return 'Dziś';
    if (dateStr === yesterday) return 'Wczoraj';
    if (dateStr === tomorrow) return 'Jutro';
    const [y, m, d] = dateStr.split('-');
    return `${d}.${m}.${y}`;
  }

  function showToast(msg, duration = 2200) {
    const toast = document.getElementById('toast');
    toast.className = 'toast';
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    clearTimeout(undoTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove('show'), duration);
  }

  // Toast sukcesu akcji AI z doklejonym kosztem zapytań(-a) Gemini, np. "… · ≈0,4 gr · 1,2k tok"
  function showAiToast(msg) {
    const usage = Ocr.takeUsage();
    if (!usage) { showToast(msg); return; }
    showToast(msg, 3500);
    const cost = document.createElement('span');
    cost.className = 'toast-cost';
    cost.textContent = formatUsage(usage);
    document.getElementById('toast').appendChild(cost);
  }

  function formatUsage({ tokens, pln }) {
    const tok = tokens >= 1000 ? `${(tokens / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })}k tok` : `${tokens} tok`;
    return `${formatPln(pln)} · ${tok}`;
  }

  function formatPln(pln) {
    if (pln >= 1) return `≈${pln.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;
    const gr = pln * 100;
    return gr < 0.01 ? '<0,01 gr' : `≈${gr.toLocaleString('pl-PL', { maximumFractionDigits: gr < 1 ? 2 : 1 })} gr`;
  }

  function pluralPl(n, one, few, many) {
    if (n === 1) return one;
    const d = n % 10, dd = n % 100;
    return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
  }

  // Wspólny tekst błędu dla wszystkich ścieżek AI; NOT_RECOGNIZED i ogólny błąd zależą od kontekstu
  function aiErrorText(err, { notRecognized, failed }) {
    switch (err && err.message) {
      case 'NO_API_KEY': return 'Brak klucza Gemini API — dodaj go w Ustawieniach.';
      case 'NETWORK_ERROR': return 'Błąd sieci — sprawdź połączenie z internetem.';
      case 'TIMEOUT': return 'Gemini nie odpowiada — spróbuj ponownie za chwilę.';
      case 'INVALID_API_KEY': return 'Klucz Gemini jest nieprawidłowy albo nieaktywny — sprawdź go w Ustawieniach.';
      case 'QUOTA_EXCEEDED': return 'Wyczerpany limit darmowego Gemini — spróbuj za minutę albo jutro.';
      case 'NOT_RECOGNIZED': return notRecognized || failed;
      default: return failed;
    }
  }

  function showUndoToast(msg, undoCallback) {
    const toast = document.getElementById('toast');
    toast.className = 'toast toast-undo';
    toast.innerHTML = `<span>${msg}</span><button class="toast-undo-btn">Cofnij</button>`;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    clearTimeout(undoTimeout);
    toast.querySelector('.toast-undo-btn').addEventListener('click', () => {
      clearTimeout(undoTimeout);
      toast.classList.remove('show');
      undoCallback();
    });
    undoTimeout = setTimeout(() => { toast.classList.remove('show'); toast.className = 'toast'; }, 5000);
  }

  // Widoczność modułu suplementów — celowo sessionStorage: znika po zamknięciu karty,
  // nie synchronizuje się i nie trafia do eksportu
  function supplementsUnlocked() {
    return sessionStorage.getItem('supplementsUnlocked') === '1';
  }

  function toggleSupplementsUnlocked() {
    const wasUnlocked = supplementsUnlocked();
    if (wasUnlocked) {
      sessionStorage.removeItem('supplementsUnlocked');
    } else {
      sessionStorage.setItem('supplementsUnlocked', '1');
    }
    if (navigator.vibrate) navigator.vibrate(50);
    updateSupplementsNavVisibility();

    if (wasUnlocked) {
      switchView('dziennik');
      showToast('Moduł suplementów ukryty');
      return;
    }

    switchView('suplementy');
    showToast('Moduł suplementów odblokowany');
  }

  function updateSupplementsNavVisibility() {
    const btn = document.getElementById('navSupplementy');
    if (btn) btn.hidden = !supplementsUnlocked();
  }

  function switchView(viewName) {
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById(`view-${viewName}`).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });
    const fabAdd = document.getElementById('fabAdd');
    if (fabAdd) fabAdd.hidden = viewName === 'suplementy';
    if (viewName === 'dziennik') renderNudge(Storage.getSettings()); // np. po dodaniu InBody w Historii
    if (viewName === 'historia') renderHistory();
    if (viewName === 'ustawienia') renderSettings();
    if (viewName === 'przepisy') Recipes.renderRecipeList();
    if (viewName === 'suplementy') renderSupplementsView();
  }

  function changeDay(delta) {
    const d = new Date(currentDate + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    currentDate = toDateStr(d);
    renderCurrentDayView();
  }

  // PWA wraca z tła bez przeładowania — jeśli w międzyczasie minęła północ, a użytkownik
  // był na „dziś", przenosimy go na nowy dzień (inaczej wpis trafiłby na wczoraj)
  let lastKnownToday = currentDate;

  function handleAppResume() {
    refreshFromCloud();
    const today = toDateStr(new Date());
    if (today === lastKnownToday) return;
    if (currentDate === lastKnownToday) currentDate = today;
    lastKnownToday = today;
    renderCurrentDayView();
  }

  // Lekkie odświeżenie przy powrocie z tła (pełny sync jest tylko przy zimnym starcie): ostatnie
  // dni i bieżący miesiąc kolekcji — ~20 odczytów zamiast całej historii. Zmiany z drugiego
  // urządzenia starsze niż RESUME_SYNC_DAYS dni dojdą przy najbliższym zimnym starcie.
  // ponytail: stałe okno dni; sync przyrostowy po znaczniku serwera, gdyby to przestało wystarczać
  const RESUME_SYNC_MIN_MS = 15 * 60 * 1000;
  const RESUME_SYNC_DAYS = 8;
  let lastCloudRefresh = Date.now(); // zimny start i tak robi pełny sync

  function refreshFromCloud() {
    if (!(window.FirebaseSync && FirebaseSync.isSignedIn())) return;
    if (Date.now() - lastCloudRefresh < RESUME_SYNC_MIN_MS) return;
    lastCloudRefresh = Date.now();
    const today = toDateStr(new Date());
    queueCloud(async () => {
      let changed = false;
      for (const date of dateRangeEnding(today, RESUME_SYNC_DAYS)) {
        const remote = await FirebaseSync.pullDay(date);
        const local = Storage.getRawEntries(date);
        const merged = Storage.mergeEntryLists(remote, local);
        if (!sameRecords(merged, local)) { Storage.saveEntries(date, merged); changed = true; }
        if (!sameRecords(merged, remote)) await FirebaseSync.pushDay(date, merged);
      }
      for (const [name, cfg] of Object.entries(META)) {
        const docId = cfg.shard ? `${name}-${today.slice(0, 7)}` : name;
        const remote = (await FirebaseSync.pullMeta(docId))?.[cfg.field] ?? (cfg.field === 'map' ? {} : []);
        const local = cfg.get();
        const merged = cfg.merge(remote, local);
        if (!sameRecords(merged, local)) { cfg.save(merged); changed = true; }
        const mine = cfg.shard ? filterShard(merged, cfg.shard, today.slice(0, 7)) : merged;
        if (!sameRecords(mine, remote)) await FirebaseSync.pushMeta(docId, { [cfg.field]: mine });
      }
      if (await syncSettings(await FirebaseSync.pullMeta('settings'))) changed = true;
      if (changed) renderCurrentDayView();
    }).catch(() => {
      lastCloudRefresh = 0; // spróbuj przy następnym powrocie
      document.getElementById('firebaseStatus').textContent = 'Nie udało się odświeżyć danych z chmury — spróbuję przy następnym otwarciu.';
    });
  }

  // Po zmianie dnia lub danych z chmury: zawsze Dziennik (switchView go nie rysuje, więc zostałby ze starym
  // dniem) oraz widok, który jest na ekranie
  function renderCurrentDayView() {
    renderDiary();
    const view = document.querySelector('.view.active')?.id;
    if (view === 'view-suplementy') renderSupplementsView();
    if (view === 'view-przepisy') Recipes.renderRecipeList();
    if (view === 'view-ustawienia') renderGoalsList();
    // otwarty formularz InBody: przerysowanie skasowałoby wpisywany pomiar
    if (view === 'view-historia' && !document.querySelector('.inbody-manage[open]')) renderHistory(true);
  }

  function goToDate(dateStr) {
    currentDate = dateStr;
    switchView('dziennik');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === 'dziennik');
    });
    renderDiary();
  }

  function pct(value, goal) {
    if (!goal || goal <= 0) return 0;
    return Math.min(100, Math.round((value / goal) * 100));
  }

  function renderDiary() {
    document.getElementById('currentDateLabel').textContent = formatDateLabel(currentDate);

    const settings = Storage.getSettings();
    renderNudge(settings);
    renderHabitRow(settings);
    renderDaySummary(settings);
    renderDiaryBody();
  }

  // Paski kcal/makro — osobno, bo odhaczenie dawki oleju w suplementach też je zmienia
  function renderDaySummary(settings = Storage.getSettings()) {
    const summary = Storage.getDailySummary(currentDate);

    document.getElementById('kcalValue').textContent = Math.round(summary.kcal);
    const kcalMetric = metricWithGoal('kcal', settings);
    const kcalStatus = kcalStatusText(summary, kcalMetric, currentDate);
    const suppNote = summary.suppKcal >= 1 ? ` · w tym ${Math.round(summary.suppKcal)} z suplementów` : '';
    document.getElementById('kcalGoalLabel').textContent = `/ ${settings.kcalGoal} kcal${suppNote}${kcalStatus ? ' · ' + kcalStatus : ''}`;
    const kcalPct = pct(summary.kcal, settings.kcalGoal);
    document.getElementById('kcalBarFill').style.width = kcalPct + '%';
    document.getElementById('kcalBar').classList.toggle('over', isBadHistoryDay(summary, kcalMetric, currentDate));

    document.getElementById('proteinValue').textContent = `${Math.round(summary.protein)} / ${settings.proteinGoal} g`;
    document.getElementById('proteinBarFill').style.width = pct(summary.protein, settings.proteinGoal) + '%';

    document.getElementById('carbsValue').textContent = `${Math.round(summary.carbs)} / ${settings.carbsGoal} g`;
    document.getElementById('carbsBarFill').style.width = pct(summary.carbs, settings.carbsGoal) + '%';

    document.getElementById('fatValue').textContent = `${Math.round(summary.fat)} / ${settings.fatGoal} g`;
    document.getElementById('fatBarFill').style.width = pct(summary.fat, settings.fatGoal) + '%';

    document.getElementById('fiberValue').textContent = `${Math.round(summary.fiber)} / ${settings.fiberGoal} g`;
    document.getElementById('fiberBarFill').style.width = pct(summary.fiber, settings.fiberGoal) + '%';
  }

  // Render po syncu nie może skasować liczby, którą użytkownik właśnie wpisuje — zapis jest dopiero po wyjściu z pola.
  // Po zapisie wołaj measureSaved, żeby pole znów przyjmowało wartości z danych.
  function setMeasureField(el, value) {
    const edited = el.value !== el.dataset.shown || el.validity.badInput;
    if (el === document.activeElement && el.dataset.day === currentDate && edited) return;
    el.value = value;
    el.dataset.shown = el.value;
    el.dataset.day = currentDate;
  }

  function measureSaved(...ids) {
    ids.forEach((id) => { delete document.getElementById(id).dataset.day; });
  }

  function renderDiaryBody() {
    const weightInput = document.getElementById('weightInput');
    const weightHint = document.getElementById('weightLastHint');
    const smmInput = document.getElementById('smmInput');
    const bfInput = document.getElementById('bfInput');
    const bodyCompHint = document.getElementById('bodyCompLastHint');
    const ownFull = Storage.getWeightFull(currentDate);
    if (ownFull) {
      setMeasureField(weightInput, ownFull.kg);
      weightInput.placeholder = '—';
      weightHint.textContent = '';
      setMeasureField(smmInput, ownFull.smm != null ? ownFull.smm : '');
      setMeasureField(bfInput, ownFull.bf != null ? ownFull.bf : '');
    } else {
      const latest = Storage.getLatestWeight(currentDate);
      setMeasureField(weightInput, '');
      weightInput.placeholder = latest ? String(latest.kg) : '—';
      if (latest) {
        const [, m, d] = latest.date.split('-');
        weightHint.textContent = `· ostatni pomiar ${d}.${m}`;
      } else {
        weightHint.textContent = '';
      }
      setMeasureField(smmInput, '');
      setMeasureField(bfInput, '');
    }
    const latestBody = Storage.getLatestBodyComp(currentDate);
    if (latestBody && !(ownFull && (ownFull.smm || ownFull.bf))) {
      const [, m, d] = latestBody.date.split('-');
      bodyCompHint.textContent = `· ostatni pomiar ${d}.${m}`;
      smmInput.placeholder = latestBody.smm ? String(latestBody.smm) : '—';
      bfInput.placeholder = latestBody.bf ? String(latestBody.bf) : '—';
    } else {
      bodyCompHint.textContent = '';
      smmInput.placeholder = '—';
      bfInput.placeholder = '—';
    }
    const fat = fatKg(ownFull);
    document.getElementById('bfUnit').textContent = fat == null ? '%' : `% · ${fat.toFixed(1).replace('.', ',')} kg`;
    const waistInput = document.getElementById('waistInput');
    const lastWaist = Storage.getWaistHistory().filter((w) => w.date <= currentDate).pop();
    const ownWaist = lastWaist && lastWaist.date === currentDate;
    setMeasureField(waistInput, ownWaist ? lastWaist.waist : '');
    waistInput.placeholder = lastWaist && !ownWaist ? String(lastWaist.waist) : '—';

    const entries = Storage.getEntries(currentDate).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const list = document.getElementById('entriesList');
    list.innerHTML = '';

    const filledMeals = new Set();

    if (entries.length === 0) {
      list.innerHTML = '<div class="empty-state">Brak wpisów. Dodaj pierwszy posiłek przyciskiem +</div>';
    } else {
      MEALS.forEach((meal) => {
        const mealEntries = entries.filter((e) => (e.meal || mealFromTime(e.time)) === meal.key);
        if (mealEntries.length === 0) return;
        filledMeals.add(meal.key);

        const mealKcal = mealEntries.reduce((s, e) => s + (Number(e.kcal) || 0), 0);
        const header = document.createElement('div');
        header.className = 'meal-header';
        header.innerHTML = `<span>${meal.label}</span><span class="meal-kcal">${Math.round(mealKcal)} kcal</span>`;
        list.appendChild(header);

        mealEntries.forEach((e) => {
          const card = document.createElement('div');
          card.className = 'entry-card';
          const gramsStr = e.grams ? `${e.grams} g · ` : '';
          const initial = (e.name || '?').trim().charAt(0).toUpperCase();
          card.innerHTML = `
            <div class="entry-avatar">${escapeHtml(initial)}</div>
            <div class="entry-info">
              <div class="name">${escapeHtml(e.name)}</div>
              <div class="meta">${gramsStr}${e.time || ''} · B:${Math.round(e.protein || 0)} W:${Math.round(e.carbs || 0)} T:${Math.round(e.fat || 0)}</div>
            </div>
            <div class="entry-kcal">${Math.round(e.kcal)} kcal</div>
            <button class="entry-relog" data-id="${e.id}" aria-label="Dodaj ponownie dziś" title="Dodaj ponownie dziś">⟳</button>
            <button class="entry-delete" data-id="${e.id}" aria-label="Usuń">×</button>
          `;
          card.addEventListener('click', (ev) => {
            if (ev.target.closest('.entry-delete') || ev.target.closest('.entry-relog')) return;
            openEntryModal(e.id);
          });
          list.appendChild(card);
        });
      });

      list.querySelectorAll('.entry-delete').forEach((btn) => {
        btn.addEventListener('click', () => {
          const deletedEntry = entries.find((e) => e.id === btn.dataset.id);
          const snapshot = deletedEntry ? { ...deletedEntry } : null;
          const deleteDate = currentDate;
          Storage.deleteEntry(deleteDate, btn.dataset.id);
          pushDayToCloud(deleteDate);
          renderDiary();
          if (snapshot) {
            showUndoToast('Usunięto wpis', () => {
              Storage.updateEntry(deleteDate, snapshot.id, { ...snapshot, deleted: false });
              pushDayToCloud(deleteDate);
              renderDiary();
              showToast('Przywrócono wpis');
            });
          } else {
            showToast('Usunięto wpis');
          }
        });
      });

      list.querySelectorAll('.entry-relog').forEach((btn) => {
        btn.addEventListener('click', () => {
          const entry = entries.find((e) => e.id === btn.dataset.id);
          if (entry) relogEntry(entry);
        });
      });
    }

    renderDailyAnalysesSection();
    renderDietAnalysesSection();
  }

  // Relog: kopiuje wpis na dziś z bieżącą godziną (kategoria wg godziny)
  function relogEntry(entry) {
    const today = toDateStr(new Date());
    const time = nowTimeStr();
    Storage.addEntry(today, {
      name: entry.name,
      grams: entry.grams || null,
      kcal: entry.kcal,
      protein: entry.protein || 0,
      carbs: entry.carbs || 0,
      fat: entry.fat || 0,
      fiber: entry.fiber || 0,
      time,
      meal: mealFromTime(time),
      source: entry.source || 'manual',
      per100g: entry.per100g || null
    });
    pushDayToCloud(today);
    if (currentDate === today) renderDiary();
    showToast(currentDate === today ? 'Dodano ponownie' : 'Dodano ponownie — dziś');
  }

  function saveWeightFromInput() {
    const raw = document.getElementById('weightInput').value.trim();
    const rawSmm = document.getElementById('smmInput').value.trim();
    const rawBf = document.getElementById('bfInput').value.trim();
    if (raw === '' && rawSmm === '' && rawBf === '') {
      Storage.setWeight(currentDate, null);
      measureSaved('weightInput', 'smmInput', 'bfInput');
      pushMetaToCloud('weights');
      renderDiary();
      return;
    }
    const kg = raw !== '' ? Number(raw.replace(',', '.')) : null;
    if (raw !== '' && (!Number.isFinite(kg) || kg <= 0 || kg > 500)) {
      showToast('Podaj poprawną wagę w kg');
      return;
    }
    const smm = rawSmm !== '' ? Number(rawSmm.replace(',', '.')) : null;
    if (smm != null && (!Number.isFinite(smm) || smm <= 0 || smm > 200)) {
      showToast('Podaj poprawną masę mięśni (SMM)');
      return;
    }
    const bf = rawBf !== '' ? Number(rawBf.replace(',', '.')) : null;
    if (bf != null && (!Number.isFinite(bf) || bf <= 0 || bf > 100)) {
      showToast('Podaj poprawny % tłuszczu (PBF)');
      return;
    }
    const existingFull = Storage.getWeightFull(currentDate);
    const finalKg = kg != null ? Math.round(kg * 10) / 10 : (existingFull ? existingFull.kg : null);
    if (finalKg == null) {
      showToast('Podaj wagę');
      return;
    }
    const body = {};
    if (smm != null) body.smm = Math.round(smm * 10) / 10;
    if (bf != null) body.bf = Math.round(bf * 10) / 10;
    Storage.setWeight(currentDate, finalKg, body);
    measureSaved('weightInput', 'smmInput', 'bfInput');
    pushMetaToCloud('weights');
    renderDiary();
    showToast('Zapisano wagę');
  }

  function saveWaistFromInput() {
    const raw = document.getElementById('waistInput').value.trim();
    const cm = raw === '' ? null : Math.round(Number(raw.replace(',', '.')) * 10) / 10;
    if (cm != null && !(cm >= 30 && cm <= 250)) {
      showToast('Podaj poprawny obwód pasa w cm');
      return;
    }
    Storage.setWaist(currentDate, cm);
    measureSaved('waistInput');
    pushMetaToCloud('waist');
    renderNudge(Storage.getSettings());
    showToast(cm == null ? 'Usunięto obwód pasa' : 'Zapisano obwód pasa');
  }

  function toggleBodyComp() {
    const section = document.querySelector('.weight-section');
    const panel = document.getElementById('bodyCompPanel');
    const expanded = !panel.hidden;
    panel.hidden = expanded;
    section.classList.toggle('expanded', !expanded);
  }

  // ── Synchronizowane kolekcje users/{uid}/meta/* ──
  // Klucz = id dokumentu w Firestore. Kolekcje ze `shard` rosną bez końca (nagrobki się nie
  // kompaktują), więc żyją w Firestore jako dokumenty per miesiąc `nazwa-YYYY-MM` (limit 1 MB
  // na dokument); `shard(klucz rekordu)` zwraca miesiąc. Lokalnie to zawsze jedna mapa.
  const monthOfDateKey = (key) => key.slice(0, 7);                      // "YYYY-MM-DD__id"
  const monthOfEndDateKey = (key) => (key.split('__')[1] || '').slice(0, 7); // "scope__YYYY-MM-DD"
  const META = {
    weights: { field: 'map', label: 'waga', get: Storage.getWeights, save: Storage.saveWeights, merge: Storage.mergeWeights },
    inbody: { field: 'map', label: 'InBody', get: Storage.getRawInbody, save: Storage.saveInbody, merge: Storage.mergeInbody },
    waist: { field: 'map', label: 'obwód pasa', get: Storage.getRawWaist, save: Storage.saveWaist, merge: Storage.mergeWaist },
    favorites: { field: 'list', label: 'ulubione', get: Storage.getRawFavoriteProducts, save: Storage.saveFavoriteProducts, merge: Storage.mergeFavoriteProducts },
    recipes: { field: 'list', label: 'przepisy', get: Storage.getRawRecipes, save: Storage.saveRecipes, merge: Storage.mergeRecipes },
    goals: { field: 'list', label: 'cele analizy', get: Storage.getRawGoals, save: Storage.saveGoals, merge: Storage.mergeGoals },
    supplements: { field: 'list', label: 'suplementy', get: Storage.getRawSupplements, save: Storage.saveSupplements, merge: Storage.mergeSupplements },
    adhocQuickItems: { field: 'list', label: 'leki doraźne', get: Storage.getRawAdhocQuickItems, save: Storage.saveAdhocQuickItems, merge: Storage.mergeAdhocQuickItems },
    supplementLog: { field: 'map', shard: monthOfDateKey, label: 'log suplementów', get: Storage.getRawSupplementLog, save: Storage.saveRawSupplementLog, merge: Storage.mergeSupplementLog },
    dailyAnalyses: { field: 'map', shard: monthOfDateKey, label: 'raporty dnia', get: Storage.getRawDailyAnalyses, save: Storage.saveRawDailyAnalyses, merge: Storage.mergeDailyAnalyses },
    supplementAnalyses: { field: 'map', shard: monthOfEndDateKey, label: 'analizy suplementów', get: Storage.getRawSupplementAnalyses, save: Storage.saveRawSupplementAnalyses, merge: Storage.mergeSupplementAnalyses },
    dietAnalyses: { field: 'map', shard: monthOfEndDateKey, label: 'analizy diety', get: Storage.getRawDietAnalyses, save: Storage.saveRawDietAnalyses, merge: Storage.mergeDietAnalyses }
  };

  // Porównanie niezależne od kolejności kluczy (Firestore zwraca mapy z posortowanymi kluczami)
  const stableJson = (v) => JSON.stringify(v, (k, val) =>
    (val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : val));

  function sameData(a, b) {
    return stableJson(a) === stableJson(b);
  }

  // Jak sameData, ale kolejność rekordów w liście bez znaczenia (merge zmienia kolejność)
  function sameRecords(a, b) {
    const canon = (v) => (Array.isArray(v) ? v.map(stableJson).sort().join('\n') : stableJson(v));
    return canon(a) === canon(b);
  }

  function filterShard(map, shard, month) {
    return Object.fromEntries(Object.entries(map).filter(([key]) => shard(key) === month));
  }

  // Push w tle: debounce 2 s, zbiera dotknięte kolekcje (i miesiące dla shardowanych),
  // żeby seria szybkich kliknięć nie odpaliła serii zapisów. recordKey = klucz zmienionego
  // rekordu w kolekcji shardowanej; domyślnie miesiąc oglądanego dnia.
  let metaPushTimer = null;
  const pendingMetaPush = new Map();

  function pushMetaToCloud(name, recordKey) {
    const cfg = META[name];
    if (!pendingMetaPush.has(name)) pendingMetaPush.set(name, new Set());
    if (cfg.shard) pendingMetaPush.get(name).add(recordKey ? cfg.shard(recordKey) : currentDate.slice(0, 7));
    clearTimeout(metaPushTimer);
    metaPushTimer = setTimeout(flushMetaPush, 2000);
  }

  // Wszystkie zapisy do chmury (push w tle i pełny sync) idą po kolei przez jedną kolejkę — dwa
  // równoległe „odczyt → scal → zapis” tego samego dokumentu mogłyby się wyprzedzić i zapisać starszy stan.
  // ponytail: jedna globalna kolejka; przy jednym użytkowniku przepustowość nie ma znaczenia
  let cloudQueue = Promise.resolve();
  function queueCloud(fn) {
    const run = cloudQueue.then(fn);
    cloudQueue = run.catch(() => {});
    return run;
  }

  // Lokalny stan po scaleniu z chmurą różni się od tego, co było — odśwież widok dnia
  function rerenderIfChanged(before, after) {
    if (!sameRecords(before, after)) renderCurrentDayView();
  }

  function flushMetaPush() {
    clearTimeout(metaPushTimer);
    metaPushTimer = null;
    const pending = [...pendingMetaPush];
    pendingMetaPush.clear();
    if (pending.length === 0 || !(window.FirebaseSync && FirebaseSync.isSignedIn())) return;
    pending.forEach(([name, months]) => {
      const cfg = META[name];
      const docIds = cfg.shard ? [...months].map((m) => `${name}-${m}`) : [name];
      // Scalenie z chmurą przed zapisem: bez tego urządzenie bez świeżego synca nadpisywało cały
      // dokument swoją (nieaktualną) wersją i gubiło zmiany z drugiego urządzenia
      queueCloud(async () => {
        for (const docId of docIds) {
          const remote = (await FirebaseSync.pullMeta(docId))?.[cfg.field] ?? (cfg.field === 'map' ? {} : []);
          const before = cfg.get();
          const merged = cfg.merge(remote, before);
          cfg.save(merged);
          rerenderIfChanged(before, merged);
          const data = cfg.shard ? filterShard(merged, cfg.shard, docId.slice(name.length + 1)) : merged;
          await FirebaseSync.pushMeta(docId, { [cfg.field]: data });
        }
      }).catch(() => cloudErrorToast(`Błąd synchronizacji: ${cfg.label}`));
    });
  }

  // Pełny sync jednej kolekcji: merge z chmurą, zapis lokalny, push tylko tego, co się różni
  async function syncMetaCollection(name, cfg, remoteMeta) {
    if (!cfg.shard) {
      const remote = remoteMeta[name]?.[cfg.field] ?? (cfg.field === 'map' ? {} : []);
      const merged = cfg.merge(remote, cfg.get());
      cfg.save(merged);
      if (!sameData(merged, remote)) await FirebaseSync.pushMeta(name, { [cfg.field]: merged });
      return;
    }
    // shardy `nazwa-YYYY-MM` + ewentualny stary dokument zbiorczy `nazwa` sprzed shardingu
    const legacy = remoteMeta[name]?.map || {};
    const remoteShards = {};
    Object.entries(remoteMeta).forEach(([id, doc]) => {
      if (id.startsWith(`${name}-`)) remoteShards[id.slice(name.length + 1)] = doc.map || {};
    });
    const remoteAll = Object.assign({}, legacy, ...Object.values(remoteShards));
    const merged = cfg.merge(remoteAll, cfg.get());
    cfg.save(merged);
    const months = new Set(Object.keys(merged).map(cfg.shard));
    for (const m of months) {
      const local = filterShard(merged, cfg.shard, m);
      if (!sameData(local, remoteShards[m] || {})) await FirebaseSync.pushMeta(`${name}-${m}`, { map: local });
    }
    if (Object.keys(legacy).length > 0) await FirebaseSync.pushMeta(name, { map: {} });
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const GOAL_TOLERANCE = 0.05; // ±5% celu liczy się jako „w celu"
  const KCAL_JUDGE_BY_MODE = { cut: 'max', maintain: 'range', bulk: 'min' };

  // Cele obowiązujące danego dnia wg settings.goalHistory; przed początkiem historii — bieżące.
  // Tryb celu (goalMode) nie ma historii — kierunek oceny zawsze z bieżącego (decyzja 2026-11-06).
  function goalsOnDate(date, settings) {
    const history = Array.isArray(settings.goalHistory) ? settings.goalHistory : [];
    return history.filter((h) => h.date <= date).pop() || settings;
  }

  function metricWithGoal(metricKey, settings) {
    const base = HISTORY_METRICS[metricKey];
    const judge = metricKey === 'kcal' ? (KCAL_JUDGE_BY_MODE[settings.goalMode] || 'max') : base.judge;
    const goalOn = (date) => Number(goalsOnDate(date, settings)[base.goalKey]) || 0;
    return { ...base, judge, goal: settings[base.goalKey], goalOn };
  }

  // Jedyne miejsce oceny dnia (Dziennik, słupki, wykres, kalendarz, lista historii).
  // „Za mało" oceniamy dopiero dla minionych dni — w trakcie dnia to normalny stan.
  // Cel = obowiązujący tego dnia (historia celów), nie dzisiejszy.
  function isBadHistoryDay(summary, metric, date) {
    const goal = metric.goalOn ? metric.goalOn(date) : metric.goal;
    if (!summary.kcal || !goal) return false; // dzień bez wpisów / brak celu — nie oceniamy
    const value = summary[metricKeyOf(metric)];
    const tol = goal * GOAL_TOLERANCE;
    const over = value > goal + tol;
    const under = value < goal - tol && date < toDateStr(new Date());
    if (metric.judge === 'max') return over;
    if (metric.judge === 'min') return under;
    if (metric.judge === 'range') return over || under;
    return false;
  }

  // Tekst obok celu kcal w Dzienniku: „zostało 420", „350 ponad cel", „cel osiągnięty ✓"
  function kcalStatusText(summary, metric, date) {
    if (!summary.kcal || !metric.goal) return '';
    const d = Math.round(summary.kcal - metric.goal);
    if (isBadHistoryDay(summary, metric, date)) return d > 0 ? `${d} ponad cel` : `${-d} poniżej celu`;
    if (Math.abs(d) <= metric.goal * GOAL_TOLERANCE) return d === 0 ? 'w celu' : `w celu (${d > 0 ? '+' : '−'}${Math.abs(d)})`;
    if (d > 0) return 'cel osiągnięty ✓'; // tylko masa: nadwyżka nie jest zła
    if (date < toDateStr(new Date())) return `${-d} poniżej celu`;
    return metric.judge === 'min' ? `brakuje ${-d}` : `zostało ${-d}`;
  }

  // ── Regularność logowania: dzień „zaliczony", seria, kropki tygodnia ──
  // Liczone wyłącznie z wpisów — uzupełnienie dnia wstecz samo naprawia serię.

  const LOGGED_DAY_SHARE = 0.5; // dzień zaliczony = zalogowane ≥50% celu kcal

  function isLoggedDay(date, settings, summary = Storage.getDailySummary(date)) {
    return summary.kcal > 0 && summary.kcal >= (Number(goalsOnDate(date, settings).kcalGoal) || 0) * LOGGED_DAY_SHARE;
  }

  // Dzień „pełny” = miniony i zaliczony (≥50% celu kcal). Jedyna podstawa średnich, „dni w celu”,
  // kolorów w Historii, eksportu i danych dla AI — dzień w toku i dni niedologowane nie zaniżają
  // średnich ani nie liczą się jako „w celu” (decyzja 2026-11-06).
  function isJudgedDay(date, settings, summary) {
    return date < toDateStr(new Date()) && isLoggedDay(date, settings, summary);
  }

  // Klasa kropki/słupka: today = oceniamy tylko przekroczenie (isBadHistoryDay pilnuje „za mało”),
  // miniony niepełny = neutralny, reszta wg oceny celu
  function dayJudgeClass(date, summary, metric, settings) {
    if (date !== toDateStr(new Date()) && !isJudgedDay(date, settings, summary)) return 'partial';
    return isBadHistoryDay(summary, metric, date) ? 'bad' : 'good';
  }

  function weekStartOf(dateStr) {
    const dow = new Date(dateStr + 'T00:00:00').getDay(); // 0 = niedziela
    return shiftDateStr(dateStr, -((dow + 6) % 7));
  }

  // Seria wstecz od dziś. Dziś niezaliczone nie przerywa (dzień trwa); 1 brak na tydzień
  // kalendarzowy to „dzień zapasu" — nie dolicza się, ale też nie zrywa serii.
  function computeLoggingStreak(settings) {
    const today = toDateStr(new Date());
    let streak = isLoggedDay(today, settings) ? 1 : 0;
    const reserveUsed = new Set();
    for (let i = 1; i <= 730; i++) { // ponytail: pełny skan przy każdym renderze, cache gdyby zwalniało
      const date = shiftDateStr(today, -i);
      if (isLoggedDay(date, settings)) { streak++; continue; }
      const week = weekStartOf(date);
      if (reserveUsed.has(week)) break;
      reserveUsed.add(week);
    }
    return streak;
  }

  // ── Pasek podpowiedzi w Dzienniku: jeden slot, naraz najwyżej jedna podpowiedź, tylko na „dziś" ──

  const WEEKDAY_NAMES = ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota'];

  // Zachęta do uzupełnienia wczoraj/przedwczoraj; starszych dni nie ruszamy (z pamięci za trudne).
  // Po przerwie ≥3 dni ton „nowego startu" zamiast wyliczania braków.
  function backfillNudge(settings, today) {
    const firstDate = Storage.getFirstDataDate(); // dni sprzed początku używania nie są „niepełne”
    const missing = [shiftDateStr(today, -2), shiftDateStr(today, -1)]
      .filter((d) => firstDate && d >= firstDate && !isLoggedDay(d, settings));
    if (!missing.length) return null;
    let lastLoggedAgo = 0;
    for (let i = 1; i <= 60 && !lastLoggedAgo; i++) if (isLoggedDay(shiftDateStr(today, -i), settings)) lastLoggedAgo = i;
    if (!lastLoggedAgo) return null; // brak historii — nie ma czego uzupełniać
    const yesterday = shiftDateStr(today, -1);
    const dayAction = (d) => ({
      label: d === yesterday ? 'Wczoraj' : WEEKDAY_NAMES[new Date(d + 'T00:00:00').getDay()],
      run: () => goToDate(d)
    });
    if (lastLoggedAgo > 3) {
      if (isLoggedDay(today, settings)) return null;
      return { kind: 'backfill', text: 'Dobrze, że wracasz — zaczynamy od dziś.', actions: [dayAction(yesterday)] };
    }
    return { kind: 'backfill', text: 'Uzupełnisz z pamięci niepełne dni?', actions: missing.map(dayAction) };
  }

  const WAIST_REMIND_DAYS = 7;
  const INBODY_REMIND_DAYS = 42;

  // Przypomnienia o pomiarach — tylko gdy jest już jakiś wcześniejszy pomiar danego rodzaju
  function waistNudge(settings, today) {
    const last = Storage.getWaistHistory().pop();
    const days = last ? Storage.daysBetween(last.date, today) : 0;
    if (days <= WAIST_REMIND_DAYS) return null;
    // liczą się tylko pomiary poranne, więc po południu nie zachęcamy do mierzenia od razu
    if (new Date().getHours() >= 12) return { kind: 'waist', text: `Ostatni pomiar pasa: ${days} dni temu. Zmierz jutro rano, na czczo.`, actions: [] };
    return {
      kind: 'waist',
      text: `Ostatni pomiar pasa: ${days} dni temu. Zmierz dziś na czczo.`,
      actions: [{ label: 'Wpisz', run: () => {
        if (document.getElementById('bodyCompPanel').hidden) toggleBodyComp();
        document.getElementById('waistInput').focus();
      } }]
    };
  }

  function inbodyNudge(settings, today) {
    const last = Storage.getInbodyHistory().pop();
    const days = last ? Storage.daysBetween(last.date, today) : 0;
    if (days <= INBODY_REMIND_DAYS) return null;
    const weeks = Math.floor(days / 7);
    return {
      kind: 'inbody',
      snoozeDays: 7, // wymaga wizyty na siłowni — codzienne przypominanie tylko by męczyło
      text: `Ostatnie InBody: ${weeks} ${pluralPl(weeks, 'tydzień', 'tygodnie', 'tygodni')} temu. Czas na kolejny pomiar.`,
      actions: [{ label: 'Dodaj', run: () => {
        switchView('historia');
        renderWeightStats(true);
        document.querySelector('.inbody-manage').scrollIntoView({ block: 'start' });
      } }]
    };
  }

  // Korekta celu kcal: tylko propozycja, cel zmienia się po kliknięciu
  function goalNudge(settings) {
    const a = goalAdvice(settings);
    if (!a || !a.suggested) return null;
    return {
      kind: 'goal',
      snoozeDays: 7,
      text: goalAdviceText(a, settings),
      actions: [
        { label: `Ustaw ${a.suggested}`, run: () => applyKcalGoal(a.suggested) },
        { label: 'Zobacz', run: () => { switchView('historia'); document.querySelector('.weight-trend').scrollIntoView({ block: 'center' }); } }
      ]
    };
  }

  const NUDGES = [backfillNudge, weeklyNudge, goalNudge, waistNudge, inbodyNudge]; // kolejność = priorytet, pokazujemy pierwszą niepustą

  function renderNudge(settings) {
    const slot = document.getElementById('nudgeSlot');
    const today = toDateStr(new Date());
    const dismissed = Storage.getNudgeDismissed();
    let nudge = null;
    if (currentDate === today) {
      for (const fn of NUDGES) {
        const n = fn(settings, today);
        const hiddenOn = n && dismissed[n.kind];
        if (n && !(hiddenOn && Storage.daysBetween(hiddenOn, today) < (n.snoozeDays || 1))) { nudge = n; break; }
      }
    }
    if (!nudge) {
      slot.innerHTML = '';
      return;
    }
    const buttons = nudge.actions.map((a, i) => `<button type="button" class="nudge-btn" data-i="${i}">${a.label}</button>`).join('');
    slot.innerHTML = `<div class="nudge">
      <div class="nudge-body"><span class="nudge-text">${nudge.text}</span><span class="nudge-actions">${buttons}</span></div>
      <button type="button" class="nudge-close" aria-label="${nudge.snoozeDays ? `Ukryj na ${nudge.snoozeDays} dni` : 'Ukryj do jutra'}">×</button>
    </div>`;
    slot.querySelectorAll('.nudge-btn').forEach((btn) => btn.addEventListener('click', () => nudge.actions[btn.dataset.i].run()));
    slot.querySelector('.nudge-close').addEventListener('click', () => {
      Storage.dismissNudge(nudge.kind);
      renderNudge(settings);
    });
  }

  function renderHabitRow(settings) {
    const row = document.getElementById('habitRow');
    const today = toDateStr(new Date());
    const start = weekStartOf(currentDate);
    const dayNames = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
    const firstDate = Storage.getFirstDataDate() || today;
    let done = 0, counted = 0;
    const dots = dayNames.map((name, i) => {
      const date = shiftDateStr(start, i);
      const logged = date <= today && isLoggedDay(date, settings);
      let cls = 'missed';
      if (date > today || date < firstDate) cls = 'future'; // przed startem aplikacji — nie liczymy jako brak
      else if (logged) cls = 'done';
      else if (date === today) cls = 'today';
      if (logged) done++;
      if ((date < today && date >= firstDate) || logged) counted++;
      const [, m, d] = date.split('-');
      return `<button type="button" class="habit-dot ${cls}${date === currentDate ? ' current' : ''}" data-date="${date}" aria-label="${name} ${d}.${m}"${cls === 'future' ? ' disabled' : ''}></button>`;
    }).join('');
    const streak = computeLoggingStreak(settings);
    const parts = [];
    if (counted) parts.push(`${done}/${counted}`);
    if (streak) parts.push(`seria ${streak} ${pluralPl(streak, 'dzień', 'dni', 'dni')}`);
    row.innerHTML = `<div class="habit-dots">${dots}</div><span class="habit-text">${parts.join(' · ')}</span>`;
    row.querySelectorAll('.habit-dot:not(.future)').forEach((btn) => {
      btn.addEventListener('click', () => goToDate(btn.dataset.date));
    });
  }

  function metricKeyOf(metric) {
    return metric.goalKey.replace('Goal', '');
  }

  function renderWeeklyStats() {
    const container = document.getElementById('weeklyStats');
    document.querySelectorAll('#historyRangeTabs button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.range === historyRange);
    });

    if (historyRange === 'month' || historyRange === 'quarter') {
      renderNutritionRangeChart(container, historyRange);
      return;
    }

    const settings = Storage.getSettings();
    const dayNames = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So'];
    const todayStr = toDateStr(new Date());
    const metricKey = historyMetric;
    const metric = metricWithGoal(metricKey, settings);
    const valueOf = (summary) => summary[metricKeyOf(metric)];

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const date = toDateStr(d);
      days.push({ date, label: dayNames[d.getDay()], summary: Storage.getDailySummary(date) });
    }

    if (!days.some((d) => d.summary.kcal > 0)) {
      container.innerHTML = '';
      return;
    }

    const judged = days.filter((d) => isJudgedDay(d.date, settings, d.summary));
    const maxVal = Math.max(metric.goal, ...days.map((d) => valueOf(d.summary)), 1);
    const goalPct = Math.round((metric.goal / maxVal) * 100);
    const avg = (key) => (judged.length ? Math.round(judged.reduce((s, d) => s + d.summary[key], 0) / judged.length) : '—');
    const inGoal = judged.filter((d) => !isBadHistoryDay(d.summary, metric, d.date)).length;
    const barClass = { good: '', bad: 'over', partial: 'partial' };

    container.innerHTML = `
      <div class="summary-card">
        <h3 class="section-title">Ostatnie 7 dni — ${metric.label}</h3>
        <div class="week-bars">
          <div class="goal-line" style="bottom:${goalPct}%"></div>
          ${days
            .map(
              (d) => `<div class="week-bar ${barClass[dayJudgeClass(d.date, d.summary, metric, settings)]}" data-date="${d.date}" style="height:${Math.round((valueOf(d.summary) / maxVal) * 100)}%"></div>`
            )
            .join('')}
        </div>
        <div class="week-labels">
          ${days
            .map(
              (d) => `<div class="week-label" data-date="${d.date}">
                <div class="week-kcal">${valueOf(d.summary) ? Math.round(valueOf(d.summary)) : ''}</div>
                <div class="week-day ${d.date === todayStr ? 'today' : ''}">${d.label}</div>
              </div>`
            )
            .join('')}
        </div>
        <div class="week-stats">
          <div class="week-stat"><div class="value">${avg('kcal')}</div><div class="label">śr. kcal</div></div>
          <div class="week-stat"><div class="value">${avg('protein')} g</div><div class="label">śr. białko</div></div>
          <div class="week-stat"><div class="value">${avg('carbs')} g</div><div class="label">śr. węgle</div></div>
          <div class="week-stat"><div class="value">${avg('fat')} g</div><div class="label">śr. tłuszcz</div></div>
          <div class="week-stat"><div class="value">${avg('fiber')} g</div><div class="label">śr. błonnik</div></div>
          <div class="week-stat"><div class="value">${metric.judge === 'none' ? judged.length : `${inGoal}/${judged.length}`}</div><div class="label">${metric.judge === 'none' ? 'dni pełne' : 'dni w celu'}</div></div>
        </div>
        <div class="hint stats-hint">${FULL_DAYS_HINT}</div>
      </div>
    `;

    container.querySelectorAll('[data-date]').forEach((el) => {
      el.addEventListener('click', () => goToDate(el.dataset.date));
    });
  }

  const FULL_DAYS_HINT = 'Średnie i „dni w celu” liczone z dni pełnych (≥50% celu kcal), bez dnia dzisiejszego. Dni niepełne — przygaszone.';

  // days = punkty wykresu (sumy albo wygładzone), judgedDays = surowe sumy dni pełnych do „dni w celu”
  function buildNutritionChart(days, metric, judgedDays) {
    const metricKey = metricKeyOf(metric), goal = metric.goal, unit = metric.unit, judge = metric.judge;
    const W = 300, H = 100, PAD = 6;
    const vals = days.map((d) => d.summary[metricKey]);
    const min = Math.min(...vals, goal);
    const max = Math.max(...vals, goal);
    const yMin = min, yMax = max === min ? min + 1 : max;
    const dayMs = 86400000;
    const t0 = new Date(days[0].date + 'T00:00:00').getTime();
    const t1 = new Date(days[days.length - 1].date + 'T00:00:00').getTime();
    const span = Math.max(t1 - t0, dayMs);
    const xy = (d) => {
      const x = PAD + ((new Date(d.date + 'T00:00:00').getTime() - t0) / span) * (W - 2 * PAD);
      const y = PAD + (1 - (d.summary[metricKey] - yMin) / (yMax - yMin)) * (H - 2 * PAD);
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    };
    const coords = days.map(xy);
    const polyline = coords.map((c) => c.join(',')).join(' ');
    const lastDot = coords[coords.length - 1];
    const goalY = Math.round((PAD + (1 - (goal - yMin) / (yMax - yMin)) * (H - 2 * PAD)) * 10) / 10;

    const avg = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
    const min2 = Math.round(Math.min(...vals));
    const max2 = Math.round(Math.max(...vals));
    const inGoal = judgedDays.filter((d) => !isBadHistoryDay(d.summary, metric, d.date)).length;

    return {
      svg: `<svg class="nutrition-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <line x1="${PAD}" y1="${goalY}" x2="${W - PAD}" y2="${goalY}" stroke="var(--warning)" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.7" vector-effect="non-scaling-stroke"/>
        ${days.length > 1 ? `<polyline points="${polyline}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
        <circle cx="${lastDot[0]}" cy="${lastDot[1]}" r="3" fill="var(--accent)"/>
      </svg>`,
      stats: `
        <div class="week-stat"><div class="value">${avg} ${unit}</div><div class="label">średnia</div></div>
        <div class="week-stat"><div class="value">${min2} ${unit}</div><div class="label">min</div></div>
        <div class="week-stat"><div class="value">${max2} ${unit}</div><div class="label">max</div></div>
        ${judge !== 'none' ? `<div class="week-stat"><div class="value">${inGoal}/${judgedDays.length}</div><div class="label">dni w celu</div></div>` : ''}`
    };
  }

  // Średnia krocząca tylko z dni pełnych w oknie — dzień niezalogowany to brak danych, nie 0 kcal
  // (decyzja 2026-11-06; wcześniej zera, c4c9542). Punkt bez żadnego dnia pełnego w oknie pomijamy.
  function computeMovingAverage(days, key, window, isFull) {
    return days.map((d, i) => {
      const slice = days.slice(Math.max(0, i - window + 1), i + 1).filter(isFull);
      if (!slice.length) return null;
      return { date: d.date, summary: { ...d.summary, [key]: slice.reduce((s, x) => s + x.summary[key], 0) / slice.length } };
    });
  }

  function renderNutritionRangeChart(container, range) {
    const settings = Storage.getSettings();
    const metricKey = historyMetric;
    const metric = metricWithGoal(metricKey, settings);
    const key = metricKeyOf(metric);
    const daysCount = range === 'month' ? 30 : 90;

    const days = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const date = toDateStr(d);
      days.push({ date, summary: Storage.getDailySummary(date) });
    }

    const isFull = (d) => isJudgedDay(d.date, settings, d.summary);
    const judged = days.filter(isFull);
    if (judged.length === 0) {
      container.innerHTML = days.some((d) => d.summary.kcal > 0)
        ? `<div class="summary-card"><div class="hint">Brak dni pełnych (≥50% celu kcal) w tym zakresie — wykres pojawi się po pierwszym takim dniu.</div></div>`
        : '';
      return;
    }

    // Punkty tylko dla dni pełnych — dzień w toku i niedologowany nie robią „dołków” na wykresie
    const chartDays = historyMeasure === 'avg7'
      ? computeMovingAverage(days, key, 7, isFull).filter((d, i) => d && isFull(days[i]))
      : judged;

    const chart = buildNutritionChart(chartDays, metric, judged);
    const title = range === 'month' ? 'Ostatnie 30 dni' : 'Ostatnie 90 dni';
    const measureHint = historyMeasure === 'avg7'
      ? 'Średnia 7 dni liczona tylko z dni pełnych w oknie — dni bez wpisów i niepełne są pomijane, nie liczone jako 0.'
      : 'Na wykresie tylko dni pełne (≥50% celu kcal), bez dnia dzisiejszego.';

    container.innerHTML = `
      <div class="summary-card">
        <h3 class="section-title">${title} — ${metric.label}</h3>
        <div class="measure-tabs" id="historyMeasureTabs">
          <span class="measure-label">Miara:</span>
          <button type="button" data-measure="raw" class="${historyMeasure === 'raw' ? 'active' : ''}">Suma dnia</button>
          <button type="button" data-measure="avg7" class="${historyMeasure === 'avg7' ? 'active' : ''}">Średnia 7 dni</button>
        </div>
        ${chart.svg}
        <div class="week-stats">${chart.stats}</div>
        <div class="hint stats-hint">${measureHint} Dni pełne: ${judged.length} z ${daysCount}.</div>
      </div>
    `;

    container.querySelectorAll('#historyMeasureTabs button').forEach((btn) => {
      btn.addEventListener('click', () => setHistoryMeasure(btn.dataset.measure));
    });
  }

  function setHistoryMeasure(measure) {
    historyMeasure = measure;
    renderWeeklyStats();
  }

  function setHistoryRange(range) {
    historyRange = range;
    document.querySelectorAll('#historyRangeTabs button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.range === range);
    });
    renderWeeklyStats();
  }

  // Masa tłuszczu zawsze liczona z wagi i PBF tego samego pomiaru, nigdy zapisywana
  function fatKg(p) {
    return p && p.kg > 0 && p.bf > 0 ? Math.round(p.kg * p.bf / 10) / 10 : null;
  }
  const withFat = (p) => ({ ...p, fat: fatKg(p) });

  let weightChartMetric = 'kg';
  let weightChartRange = '90';
  const WEIGHT_RANGES = { 90: { tab: '90 dni', title: 'ostatnie 90 dni', days: 90 }, 365: { tab: 'Rok', title: 'ostatni rok', days: 365 }, all: { tab: 'Wszystko', title: 'cała historia' } };

  // Średnia z pomiarów z 7 dni kończących się w dniu każdego punktu — tłumi wahania wody.
  // Przy rzadkich pomiarach (przerwy ≥ 7 dni) równa się samemu pomiarowi.
  function rollingWeekAvg(points, key) {
    return points.map((p) => {
      const from = shiftDateStr(p.date, -6);
      const vals = points.filter((q) => q.date >= from && q.date <= p.date).map((q) => Number(q[key]));
      return { date: p.date, [key]: vals.reduce((s, v) => s + v, 0) / vals.length };
    });
  }

  // Tempo liczymy z 28 dni (krótsze okno myli: 14 dni dawało tempo dwa razy wyższe), a zapotrzebowanie
  // z najdłuższego okna z kompletnym logowaniem, do 56 dni — kilka dni wody przesuwało wynik z 28 dni o ~200 kcal.
  const TREND_DAYS = 28;
  const TREND_MIN_POINTS = 8;
  const TREND_MIN_FULL_DAYS = 14;
  const NEEDS_WINDOWS = [56, 42, TREND_DAYS];
  const NEEDS_MIN_FULL_SHARE = 0.75; // okno dłuższe niż 28 dni tylko przy ≥75% pełnych dni
  const NEEDS_MIN_MARGIN = 100; // błędu logowania i przelicznika 7700 kcal/kg nie widać w rozrzucie danych
  const KCAL_PER_KG = 7700;

  // Błąd standardowy nachylenia trendu (kg/dzień), z poprawką na to, że woda trzyma się kilka dni
  function slopeError(pts, slope) {
    const x = pts.map((p) => Storage.daysBetween(pts[0].data, p.data));
    const y = pts.map((p) => Number(p.kg));
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const mx = mean(x);
    const my = mean(y);
    const r = y.map((v, i) => v - my - slope * (x[i] - mx));
    const ss = r.reduce((s, v) => s + v * v, 0);
    if (!ss) return 0;
    const rho = Math.min(0.9, Math.max(0, r.slice(1).reduce((s, v, i) => s + v * r[i], 0) / ss));
    return Math.sqrt(ss / (pts.length - 2) / x.reduce((s, v) => s + (v - mx) ** 2, 0) * (1 + rho) / (1 - rho));
  }

  function trendWindow(days, settings) {
    const today = toDateStr(new Date());
    const pts = Storage.getWeightHistory()
      .filter((w) => w.date >= shiftDateStr(today, -(days - 1)) && w.date <= today && Number(w.kg) > 0)
      .map((w) => ({ data: w.date, kg: w.kg }));
    const balance = pts.length >= TREND_MIN_POINTS ? buildWeightBalance(pts) : null;
    if (!balance) return null;
    // spożycie z tych samych dni, z których jest trend wagi; poranne ważenie nie obejmuje jeszcze
    // jedzenia z tego dnia, więc ostatni dzień odpada
    const range = dateRangeEnding(shiftDateStr(pts[pts.length - 1].data, -1), balance.okresPomiaruDni);
    const kcal = range
      .map((date) => ({ date, summary: Storage.getDailySummary(date) }))
      .filter((d) => isJudgedDay(d.date, settings, d.summary))
      .map((d) => d.summary.kcal);
    return { pts, slope: balance.slopeKgPerDay, span: range.length, kcal };
  }

  function weightTrendStats() {
    const settings = Storage.getSettings();
    const recent = trendWindow(TREND_DAYS, settings);
    if (!recent) return null;
    const stats = {
      lastDate: recent.pts[recent.pts.length - 1].data,
      level: rollingWeekAvg(recent.pts.map((p) => ({ date: p.data, kg: p.kg })), 'kg').pop().kg,
      kgPerWeek: recent.slope * 7,
      paceMargin: 2 * slopeError(recent.pts, recent.slope) * 7,
      surplus: recent.slope * KCAL_PER_KG,
      fullDays: recent.kcal.length,
      needs: null
    };
    const w = NEEDS_WINDOWS.map((days) => (days === TREND_DAYS ? recent : trendWindow(days, settings)))
      .find((t) => t && t.kcal.length >= Math.max(TREND_MIN_FULL_DAYS, t === recent ? 0 : t.span * NEEDS_MIN_FULL_SHARE));
    if (!w) return stats;
    const n = w.kcal.length;
    const intake = w.kcal.reduce((s, v) => s + v, 0) / n;
    const variance = w.kcal.reduce((s, v) => s + (v - intake) ** 2, 0) / (n - 1);
    const intakeError = Math.sqrt(variance * (1 / n - 1 / w.span)); // niepewność tylko z brakujących dni
    const mid = intake - w.slope * KCAL_PER_KG;
    const margin = Math.max(NEEDS_MIN_MARGIN, 2 * Math.hypot(slopeError(w.pts, w.slope) * KCAL_PER_KG, intakeError));
    stats.needs = { mid, low: mid - margin, high: mid + margin, intake, fullDays: n, span: w.span };
    return stats;
  }

  // ── Plan: tempo docelowe, prognoza i korekta celu kcal ──

  const FORECAST_DAYS = 28;
  const FORECAST_MAX_DAYS = 365;
  const GOAL_REVIEW_DAYS = 14; // tyle trzeba odczekać po zmianie celu kcal
  const GOAL_MAX_STEP = 150;
  const GOAL_MIN_KCAL = 1500; // niżej aplikacja sama nie proponuje

  const roundTo50 = (v) => Math.round(v / 50) * 50;

  function plannedPace(settings) {
    return (Number(settings.targetPace) || 0) * ({ cut: -1, maintain: 0, bulk: 1 }[settings.goalMode] ?? -1);
  }

  function paceText(v) {
    const n = Number(v.toFixed(2));
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)} kg/tydz.`;
  }

  // Data ostatniej zmiany celu kcal. Pierwszy wpis historii to stan początkowy, nie zmiana.
  function lastKcalGoalChange(settings) {
    const h = Array.isArray(settings.goalHistory) ? settings.goalHistory : [];
    for (let i = h.length - 1; i > 0; i--) if (h[i].kcalGoal !== h[i - 1].kcalGoal) return h[i].date;
    return null;
  }

  // Czy cel kcal pasuje do planowanego tempa. Porównujemy cel z zapotrzebowaniem, a nie samo tempo
  // z planem: gdy ktoś je inaczej niż cel, odchyłka tempa nic nie mówi o tym, czy cel jest dobry.
  // → { suggested } | { reviewOn } | { ok: true } | null (za mało danych)
  function goalAdvice(settings, t = weightTrendStats()) {
    const goal = Number(settings.kcalGoal) || 0;
    if (!t || !t.needs || !goal) return null;
    const pace = plannedPace(settings);
    const extra = pace / 7 * KCAL_PER_KG;
    const { low, mid, high } = t.needs;
    if (goal >= low + extra && goal <= high + extra) return { ok: true };
    const diff = mid + extra - goal;
    // Cel po złej stronie zapotrzebowania (np. po zmianie trybu z masy na redukcję) to nie korekta,
    // tylko pomyłka — wtedy od razu pełna zmiana. Inaczej małe kroki i 2 tygodnie przerwy.
    const wrongSide = (pace > 0 && goal < low) || (pace < 0 && goal > high);
    if (!wrongSide) {
      const changed = lastKcalGoalChange(settings);
      const reviewOn = changed && shiftDateStr(changed, GOAL_REVIEW_DAYS);
      if (reviewOn && reviewOn > toDateStr(new Date())) return { reviewOn };
    }
    const step = roundTo50(wrongSide ? diff : Math.max(-GOAL_MAX_STEP, Math.min(GOAL_MAX_STEP, diff)));
    const suggested = diff < 0 ? Math.max(Math.min(goal, GOAL_MIN_KCAL), goal + step) : goal + step;
    return suggested === goal ? { ok: true } : { suggested };
  }

  function goalAdviceText(a, settings) {
    const plan = plannedPace(settings) ? `planu ${paceText(plannedPace(settings))}` : 'utrzymania wagi';
    if (a.suggested) return `Do ${plan} lepiej pasuje cel ${a.suggested} kcal (teraz ${settings.kcalGoal})`;
    if (a.reviewOn) return `Cel kcal zmieniony niedawno, ocena od ${fullDatePl(a.reviewOn)}`;
    return `Cel ${settings.kcalGoal} kcal pasuje do ${plan}`;
  }

  // Zmiana kcal idzie w węglowodany, żeby makro nadal sumowało się do celu
  function applyKcalGoal(kcalGoal) {
    const prev = Storage.getSettings();
    const carbsGoal = Number(prev.carbsGoal) > 0
      ? Math.max(0, Math.round((Number(prev.carbsGoal) + (kcalGoal - prev.kcalGoal) / 4) / 5) * 5) : prev.carbsGoal;
    const save = (goals) => {
      const before = Storage.getSettings();
      const next = { ...before, ...goals, updatedAt: new Date().toISOString() };
      next.goalHistory = nextGoalHistory(before, next);
      Storage.saveSettings(next);
      pushSettingsToCloud(before, next);
      renderSettings();
      renderDiary();
      renderNudge(next);
      renderWeightStats();
    };
    save({ kcalGoal, carbsGoal });
    showUndoToast(`Cel ${kcalGoal} kcal, węgle ${carbsGoal} g`, () => save({ kcalGoal: prev.kcalGoal, carbsGoal: prev.carbsGoal }));
  }

  // Waga za 4 tygodnie przy tempie z ostatnich 28 dni: środek i widełki
  function weightForecast(t) {
    const weeks = FORECAST_DAYS / 7;
    const at = (pace) => t.level + pace * weeks;
    return {
      from: { date: t.lastDate, kg: t.level },
      date: shiftDateStr(t.lastDate, FORECAST_DAYS),
      low: at(t.kgPerWeek - t.paceMargin), mid: at(t.kgPerWeek), high: at(t.kgPerWeek + t.paceMargin)
    };
  }

  // Wiersz „kiedy waga docelowa" — przedział dat z niepewności tempa, obok data wg planu
  function goalWeightHtml(t, settings, row) {
    const target = Number(settings.goalWeight);
    if (!target) return '';
    const plan = plannedPace(settings);
    const diff = target - t.level;
    const reached = plan > 0 ? diff <= 0.1 : plan < 0 ? diff >= -0.1 : Math.abs(diff) <= 0.5;
    const label = `Waga ${target} kg`;
    if (reached) return row(label, 'osiągnięta ✓');
    const dir = Math.sign(diff);
    // liczba dni do celu przy danym tempie w stronę celu; null = nigdy albo za ponad rok
    const daysAt = (pace) => {
      const days = pace > 0 ? Math.ceil(Math.abs(diff) / pace * 7) : Infinity;
      return days <= FORECAST_MAX_DAYS ? days : null;
    };
    const dateAt = (days) => new Date(shiftDateStr(t.lastDate, days) + 'T00:00:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
    const toward = dir * t.kgPerWeek;
    const fast = daysAt(toward + t.paceMargin);
    const slow = daysAt(toward - t.paceMargin);
    const value = Number(toward.toFixed(2)) <= 0 ? 'nie przy obecnym tempie'
      : fast == null ? 'za ponad rok'
        : slow == null ? `najwcześniej ${dateAt(fast)}`
          : fast === slow ? `ok. ${dateAt(fast)}` : `${dateAt(fast)} – ${dateAt(slow)}`;
    const planned = daysAt(dir * plan);
    return row(label, value) + (planned == null ? '' : row('Wg planu', `${dateAt(planned)} (${paceText(plan)})`));
  }

  function weightTrendHtml(t, settings) {
    if (!t) return `<div class="hint review-hint">Tempo i zapotrzebowanie pojawią się przy min. ${TREND_MIN_POINTS} pomiarach z ostatnich ${TREND_DAYS} dni, rozpiętych na ≥${BALANCE_MIN_SPAN_DAYS} dni.</div>`;
    const surplus = roundTo50(t.surplus);
    const balanceText = surplus === 0 ? 'bliski zera' : `${surplus > 0 ? 'nadwyżka' : 'deficyt'} ok. ${Math.abs(surplus)} kcal/dzień`;
    const n = t.needs;
    const f = weightForecast(t);
    const advice = goalAdvice(settings, t);
    const row = (label, value) => `<div class="review-row"><span class="review-label">${label}</span><span class="review-value">${value}</span></div>`;
    return `<div class="weight-trend">
      ${row('Tempo', paceText(t.kgPerWeek))}
      ${row('Bilans', balanceText)}
      ${row('Zapotrzebowanie', n
        ? `<strong>${roundTo50(n.low)}–${roundTo50(n.high)} kcal/dzień</strong>`
        : `za mało pełnych dni (${t.fullDays}/${TREND_MIN_FULL_DAYS})`)}
      ${row('Za 4 tygodnie', f.low.toFixed(1) === f.high.toFixed(1) ? `ok. ${f.mid.toFixed(1)} kg` : `${f.low.toFixed(1)}–${f.high.toFixed(1)} kg`)}
      ${goalWeightHtml(t, settings, row)}
      ${advice ? `<div class="goal-advice"><span>${goalAdviceText(advice, settings)}</span>${advice.suggested ? `<button type="button" class="nudge-btn" id="applyGoalBtn">Ustaw ${advice.suggested}</button>` : ''}</div>` : ''}
      <div class="hint review-hint">Tempo, bilans i prognoza z ostatnich ${TREND_DAYS} dni.${n
        ? ` Zapotrzebowanie z ${n.span} dni, najpewniej ok. ${roundTo50(n.mid)} kcal: śr. spożycie ${Math.round(n.intake)} kcal (${n.fullDays} pełnych dni) skorygowane o zmianę wagi.`
        : ''}</div>
    </div>`;
  }

  // ── Jakość masy / redukcji: ile ze zmiany wagi to tłuszcz ──

  const QUALITY_NOISE_KG = 1; // mniejsza zmiana tłuszczu i reszty naraz = błąd pomiaru
  const QUALITY_MIN_GAP_DAYS = 28;
  const QUALITY_HOME_DAYS = 56;
  const WAIST_NOISE_CM = 1;

  // Progi (40/60% przy przybieraniu, 25/40% przy chudnięciu) to praktyczne przybliżenie, nie norma
  function changeVerdict(fat, lean) {
    if (Math.abs(fat) < QUALITY_NOISE_KG && Math.abs(lean) < QUALITY_NOISE_KG) return { cls: '', text: 'Zmiana w granicach błędu pomiaru.' };
    if (fat <= 0 && lean >= 0) return { cls: 'quality-good', text: fat <= -0.5 && lean >= 0.5 ? 'Bardzo dobrze: mniej tłuszczu, więcej reszty.' : fat > -0.5 ? 'Bardzo dobrze: przybyło głównie reszty.' : 'Bardzo dobrze: ubył prawie sam tłuszcz.' };
    if (fat >= 0 && lean <= 0) return { cls: 'quality-warn', text: 'Słabo: przybyło tłuszczu, a nie reszty.' };
    const fatShare = Math.round(fat / (fat + lean) * 100);
    if (fat > 0) {
      const text = `tłuszcz to ok. ${fatShare}% przyrostu.`;
      return fatShare <= 40 ? { cls: 'quality-good', text: `Dobrze: ${text}` }
        : fatShare <= 60 ? { cls: '', text: `Przeciętnie: ${text}` } : { cls: 'quality-warn', text: `Za dużo tłuszczu: ${text}` };
    }
    const text = `tłuszcz to ok. ${fatShare}% spadku.`;
    return fatShare >= 75 ? { cls: 'quality-good', text: `Dobrze: ${text}` }
      : fatShare >= 60 ? { cls: '', text: `Przeciętnie: ${text}` } : { cls: 'quality-warn', text: `Dużo spadku poza tłuszczem: ${text}` };
  }

  // Dwa ostatnie InBody w odstępie ≥28 dni — jedyne porównanie, które oceniamy na serio
  function inbodyChange() {
    const list = Storage.getInbodyHistory().map(withFat).filter((p) => p.fat != null);
    const to = list[list.length - 1];
    const from = to && list.filter((p) => Storage.daysBetween(p.date, to.date) >= QUALITY_MIN_GAP_DAYS).pop();
    return from ? { from: from.date, to: to.date, kg: to.kg - from.kg, fat: to.fat - from.fat } : null;
  }

  // Waga domowa: średnie z pierwszych i ostatnich 7 dni okna, bo pojedynczy pomiar PBF za bardzo skacze
  function homeScaleChange() {
    const today = toDateStr(new Date());
    const pts = Storage.getWeightHistory().map(withFat)
      .filter((p) => p.fat != null && p.date <= today && p.date > shiftDateStr(today, -QUALITY_HOME_DAYS));
    if (!pts.length) return null;
    const from = pts[0].date;
    const to = pts[pts.length - 1].date;
    const first = pts.filter((p) => p.date <= shiftDateStr(from, 6));
    const last = pts.filter((p) => p.date >= shiftDateStr(to, -6));
    if (first.length < 3 || last.length < 3 || Storage.daysBetween(from, to) < QUALITY_MIN_GAP_DAYS) return null;
    const mean = (list, key) => list.reduce((s, p) => s + Number(p[key]), 0) / list.length;
    return { from, to, kg: mean(last, 'kg') - mean(first, 'kg'), fat: mean(last, 'fat') - mean(first, 'fat') };
  }

  // Pas z ostatnich 56 dni na tle zmiany wagi w tym samym czasie
  function waistChange() {
    const today = toDateStr(new Date());
    const pts = Storage.getWaistHistory().filter((p) => p.date <= today && p.date > shiftDateStr(today, -QUALITY_HOME_DAYS));
    const from = pts[0];
    const to = pts[pts.length - 1];
    if (!from || Storage.daysBetween(from.date, to.date) < 14) return null;
    const averages = rollingWeekAvg(Storage.getWeightHistory().filter((p) => Number(p.kg) > 0), 'kg');
    const kgAt = (date) => averages.filter((p) => p.date <= date && Storage.daysBetween(p.date, date) <= 7).pop();
    const a = kgAt(from.date);
    const b = kgAt(to.date);
    const cm = to.waist - from.waist;
    const kg = a && b ? b.kg - a.kg : null;
    let verdict = { cls: '', text: 'Zmiana w granicach błędu pomiaru.' };
    if (cm < -WAIST_NOISE_CM) verdict = { cls: 'quality-good', text: 'Pas maleje, zwykle oznacza to mniej tłuszczu.' };
    else if (cm > WAIST_NOISE_CM) {
      verdict = kg != null && kg > 0 && cm / kg <= 1
        ? { cls: '', text: 'Pas rośnie wolniej niż waga.' }
        : { cls: 'quality-warn', text: 'Pas rośnie szybciej niż waga, zwykle oznacza to przyrost tłuszczu.' };
    }
    return { from: from.date, to: to.date, cm, verdict };
  }

  function bodyQualityHtml(settings) {
    const inbody = inbodyChange();
    const home = homeScaleChange();
    const waist = waistChange();
    if (!inbody && !home && !waist) return '';
    const day = (date) => fullDatePl(date).slice(0, 5);
    const block = (label, c, value, detail, verdict) => `<div class="review-row"><span class="review-label">${label} ${day(c.from)}–${day(c.to)}</span><span class="review-value">${value}</span></div>
      <p>${detail}<span class="${verdict.cls}">${verdict.text}</span></p>`;
    const massBlock = (label, c) => {
      // różnica z zaokrąglonych liczb, żeby tłuszcz + reszta zawsze dawały pokazaną zmianę wagi
      const kg = Math.round(c.kg * 10) / 10;
      const fat = Math.round(c.fat * 10) / 10;
      const lean = kg - fat;
      return block(label, c, `${signedNum(kg)} kg`, `Tłuszcz ${signedNum(fat)} kg, reszta ${signedNum(lean)} kg. `, changeVerdict(fat, lean));
    };
    const title = { cut: 'Jakość redukcji', bulk: 'Jakość masy' }[settings.goalMode] || 'Skład zmiany wagi';
    return `<div class="body-quality">
      <h4>${title}</h4>
      ${inbody ? massBlock('InBody', inbody) : '<p class="hint">Dokładna ocena pojawi się po dwóch pomiarach InBody w odstępie co najmniej 4 tygodni.</p>'}
      ${home ? massBlock('Waga domowa', home) : ''}
      ${waist ? block('Pas', waist, `${signedNum(waist.cm)} cm`, '', waist.verdict) : ''}
      <div class="hint review-hint">Reszta to mięśnie, woda i glikogen.${home ? ' Skład ciała z wagi domowej jest tylko orientacyjny, rozstrzyga InBody.' : ''}</div>
    </div>`;
  }

  // points = waga domowa (linia średniej + kropki), inbody = osobna seria. Kilogramy z obu urządzeń
  // są porównywalne, więc dla 'kg' InBody wchodzi do wspólnej linii; SMM i PBF mają własną linię.
  function buildWeightChart(allPoints, allInbody, key, unit, pad, forecast) {
    const inbody = allInbody.filter((p) => p[key] != null);
    let points = allPoints.filter((p) => p[key] != null);
    if (key === 'kg') {
      const own = new Set(points.map((p) => p.date));
      points = [...points, ...inbody.filter((p) => !own.has(p.date))].sort((x, y) => x.date.localeCompare(y.date));
    }
    const every = [...points, ...inbody];
    if (every.length === 0) return null;
    // prognoza tylko poszerza skalę, nie wchodzi do statystyk
    if (forecast) every.push({ date: forecast.date, kg: forecast.low }, { date: forecast.date, kg: forecast.high });
    const allVals = every.map((p) => Number(p[key]));
    const yMin = Math.min(...allVals) - pad, yMax = Math.max(...allVals) + pad;

    const W = 300, H = 80, PAD = 6;
    const dayMs = 86400000;
    const times = every.map((p) => new Date(p.date + 'T00:00:00').getTime());
    const t0 = Math.min(...times);
    const span = Math.max(Math.max(...times) - t0, dayMs);
    const xy = (p) => {
      const x = PAD + ((new Date(p.date + 'T00:00:00').getTime() - t0) / span) * (W - 2 * PAD);
      const y = PAD + (1 - (p[key] - yMin) / (yMax - yMin)) * (H - 2 * PAD);
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    };
    // kreski zerowej długości z okrągłym końcem = kropki, których nie rozciąga skalowanie SVG
    const dots = (list, attrs) => (list.length
      ? `<path d="${list.map(xy).map(([x, y]) => `M${x},${y}h0`).join('')}" fill="none" stroke-linecap="round" vector-effect="non-scaling-stroke" ${attrs}/>` : '');
    const line = (list, attrs) => (list.length > 1
      ? `<polyline points="${list.map((p) => xy(p).join(',')).join(' ')}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" ${attrs}/>` : '');

    const averages = rollingWeekAvg(points, key);
    let stats = '';
    if (points.length) {
      const vals = points.map((p) => Number(p[key]));
      const lastAvg = averages[averages.length - 1][key];
      const delta = Math.round((lastAvg - averages[0][key]) * 10) / 10;
      stats = `
        <div class="week-stat"><div class="value">${lastAvg.toFixed(1)} ${unit}</div><div class="label">średnia 7 dni</div></div>
        <div class="week-stat"><div class="value">${delta > 0 ? '+' : ''}${delta} ${unit}</div><div class="label">zmiana średniej</div></div>
        <div class="week-stat"><div class="value">${Math.min(...vals)} ${unit}</div><div class="label">min</div></div>
        <div class="week-stat"><div class="value">${Math.max(...vals)} ${unit}</div><div class="label">max</div></div>`;
    }
    return {
      svg: `<svg class="weight-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        ${forecast ? `<polygon points="${[forecast.from, { date: forecast.date, kg: forecast.low }, { date: forecast.date, kg: forecast.high }].map((p) => xy(p).join(',')).join(' ')}" fill="var(--accent)" fill-opacity="0.15"/>
        ${line([forecast.from, { date: forecast.date, kg: forecast.mid }], 'stroke="var(--accent)" stroke-dasharray="4 4"')}` : ''}
        ${dots(points, 'stroke="var(--text-muted)" stroke-opacity="0.55" stroke-width="4"')}
        ${line(averages, 'stroke="var(--accent)"')}
        ${key === 'kg' ? '' : line(inbody, 'stroke="var(--warning)" stroke-dasharray="4 4"')}
        ${dots(inbody, 'stroke="var(--warning)" stroke-width="7"')}
      </svg>`,
      stats,
      inbody
    };
  }

  function signedNum(v) {
    const n = Math.round(v * 10) / 10;
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;
  }

  function fullDatePl(date) {
    return date.split('-').reverse().join('.');
  }

  // Zmiana InBody w zakresie + różnica między urządzeniami z dni, w których są oba pomiary
  function inbodySummaryHtml(inbody, key, unit, label) {
    const rows = [];
    if (inbody.length) {
      const first = inbody[0], last = inbody[inbody.length - 1];
      rows.push(`InBody ${fullDatePl(last.date)}: <strong>${last[key].toFixed(1)} ${unit}</strong>${inbody.length > 1 ? ` (${signedNum(last[key] - first[key])} od ${fullDatePl(first.date)})` : ''}`);
    }
    if (key !== 'kg') {
      const home = new Map(Storage.getWeightHistory().map(withFat).map((w) => [w.date, w[key]]));
      const diffs = Storage.getInbodyHistory().map(withFat).filter((p) => p[key] != null && home.get(p.date) != null).map((p) => p[key] - home.get(p.date));
      if (diffs.length) {
        const avg = diffs.reduce((x, y) => x + y, 0) / diffs.length;
        rows.push(`Tego samego dnia InBody pokazuje ${key === 'fat' ? 'masę tłuszczu' : label} średnio o ${signedNum(avg)} ${key === 'bf' ? 'pkt proc.' : unit} względem wagi domowej (wspólnych pomiarów: ${diffs.length}). Porównuj zmiany tylko w obrębie jednego urządzenia.`);
      }
    }
    return rows.map((r) => `<div class="hint review-hint">${r}</div>`).join('');
  }

  function inbodyManageHtml(open) {
    const list = Storage.getInbodyHistory().reverse().map((p) => `<div class="inbody-row">
        <span>${fullDatePl(p.date)} · ${p.kg.toFixed(1)} kg${p.smm != null ? ` · SMM ${p.smm.toFixed(1)}` : ''}${p.bf != null ? ` · PBF ${p.bf.toFixed(1)}%` : ''}</span>
        <button type="button" class="entry-delete" data-inbody-del="${p.date}" aria-label="Usuń pomiar InBody z ${fullDatePl(p.date)}">×</button>
      </div>`).join('');
    const field = (id, label, attrs) => `<div class="form-group"><label for="${id}">${label}</label><input id="${id}" ${attrs}></div>`;
    const num = 'type="number" inputmode="decimal" step="0.1" min="0"';
    const today = toDateStr(new Date());
    return `<details class="inbody-manage"${open ? ' open' : ''}>
      <summary>Pomiary InBody</summary>
      <button type="button" class="btn btn-secondary" id="inbodyPhotoBtn">📷 Zdjęcie wydruku</button>
      <input type="file" id="inbodyPhotoInput" accept="image/*" style="display:none;">
      <div class="hint">Zdjęcie trafia do Gemini — zakryj imię, nazwisko i ID.</div>
      <div class="hint" id="inbodyPhotoStatus" role="status"></div>
      <div class="form-row-2">
        ${field('inbodyDate', 'Data', `type="date" max="${today}" value="${today}"`)}
        ${field('inbodyKg', 'Waga (kg)', num)}
        ${field('inbodySmm', 'SMM (kg)', num)}
        ${field('inbodyBf', 'PBF (%)', num)}
      </div>
      <button type="button" class="btn btn-secondary" id="inbodySaveBtn">Zapisz pomiar InBody</button>
      ${list}
    </details>`;
  }

  // AI tylko wypełnia formularz — zapis dopiero po zatwierdzeniu przyciskiem
  async function handleInbodyPhoto(file) {
    const statusEl = document.getElementById('inbodyPhotoStatus');
    const btn = document.getElementById('inbodyPhotoBtn');
    statusEl.textContent = 'Odczytuję wydruk...';
    btn.disabled = true;
    try {
      const r = await Ocr.analyzeInbodyPrintout(file, Storage.getSettings().geminiApiKey);
      if (!statusEl.isConnected) { showToast('Formularz został odświeżony — zrób zdjęcie ponownie'); return; }
      const num = (v) => (Number(v) > 0 ? Number(v) : null);
      const kg = num(r.weightKg), smm = num(r.smmKg), bf = num(r.pbfPercent), fatKg = num(r.bodyFatMassKg);
      if (kg == null && smm == null && bf == null) throw new Error('NOT_RECOGNIZED');
      const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && r.date <= toDateStr(new Date());
      document.getElementById('inbodyDate').value = dateOk ? r.date : '';
      document.getElementById('inbodyKg').value = kg ?? '';
      document.getElementById('inbodySmm').value = smm ?? '';
      document.getElementById('inbodyBf').value = bf ?? '';
      const warn = [];
      if (!dateOk) warn.push('wpisz datę z wydruku');
      if (kg == null || smm == null || bf == null) warn.push('uzupełnij brakujące pola');
      // kontrola krzyżowa: kg tłuszczu z wydruku musi zgadzać się z wagą × PBF
      if (kg && bf && fatKg && Math.abs(kg * bf / 100 - fatKg) > 0.3) warn.push('liczby nie zgadzają się ze sobą — możliwy błąd odczytu');
      statusEl.textContent = `${warn.length ? `⚠️ Uwaga: ${warn.join('; ')}. ` : ''}Porównaj z wydrukiem i zapisz.`;
      showAiToast('Odczytano wydruk — sprawdź dane');
    } catch (err) {
      const msg = aiErrorText(err, {
        notRecognized: 'Nie rozpoznano wydruku InBody — wpisz dane ręcznie.',
        failed: 'Nie udało się odczytać wydruku. Wpisz dane ręcznie.'
      });
      if (statusEl.isConnected) statusEl.textContent = msg; else showToast(msg);
    } finally {
      btn.disabled = false;
    }
  }

  function saveInbodyFromForm() {
    const date = document.getElementById('inbodyDate').value;
    const read = (id) => {
      const raw = document.getElementById(id).value.trim();
      return raw === '' ? null : Math.round(Number(raw.replace(',', '.')) * 10) / 10;
    };
    const bad = (v, max) => v != null && !(v > 0 && v <= max); // NaN też jest błędem
    const kg = read('inbodyKg'), smm = read('inbodySmm'), bf = read('inbodyBf');
    if (!date || date > toDateStr(new Date())) { showToast('Podaj datę pomiaru (nie z przyszłości)'); return; }
    if (kg == null || bad(kg, 500)) { showToast('Podaj poprawną wagę w kg'); return; }
    if (bad(smm, 200)) { showToast('Podaj poprawną masę mięśni (SMM)'); return; }
    if (bad(bf, 100)) { showToast('Podaj poprawny % tłuszczu (PBF)'); return; }
    const rec = { kg };
    if (smm != null) rec.smm = smm;
    if (bf != null) rec.bf = bf;
    Storage.setInbody(date, rec);
    pushMetaToCloud('inbody');
    renderWeightStats(true);
    showToast('Zapisano pomiar InBody');
  }

  function deleteInbody(date) {
    const { updatedAt, ...snapshot } = Storage.getRawInbody()[date];
    Storage.setInbody(date, null);
    pushMetaToCloud('inbody');
    renderWeightStats(true);
    showUndoToast('Usunięto pomiar InBody', () => {
      Storage.setInbody(date, snapshot);
      pushMetaToCloud('inbody');
      renderWeightStats(true);
    });
  }

  function renderWeightStats(manageOpen = false) {
    const container = document.getElementById('weightStats');
    // pas to osobna kolekcja, ale wykres i tak wybiera punkty mające dany pomiar
    const allPoints = [...Storage.getWeightHistory().map(withFat), ...Storage.getWaistHistory()];
    const allInbody = Storage.getInbodyHistory().map(withFat);
    if (allPoints.length === 0 && allInbody.length === 0) {
      container.innerHTML = '';
      return;
    }
    const range = WEIGHT_RANGES[weightChartRange];
    const cutoff = range.days ? shiftDateStr(toDateStr(new Date()), -(range.days - 1)) : '';
    const points = allPoints.filter((p) => p.date >= cutoff);
    const inbody = allInbody.filter((p) => p.date >= cutoff);

    const hasBody = [...points, ...inbody].some((p) => p.smm || p.bf || p.waist);
    const configs = { kg: { unit: 'kg', pad: 0.5 }, smm: { unit: 'kg', pad: 0.3 }, bf: { unit: '%', pad: 0.5 }, fat: { unit: 'kg', pad: 0.3 }, waist: { unit: 'cm', pad: 1 } };
    const labels = { kg: 'Waga', smm: 'SMM', bf: 'PBF', fat: 'Tłuszcz kg', waist: 'Pas' };
    const settings = Storage.getSettings();
    const trend = weightTrendStats();
    const forecast = trend && weightForecast(trend);
    const build = (key) => buildWeightChart(points, inbody, key, configs[key].unit, configs[key].pad, key === 'kg' ? forecast : null);
    let chart = build(weightChartMetric);
    if (!chart && weightChartMetric !== 'kg') {
      weightChartMetric = 'kg';
      chart = build('kg');
    }
    const metric = weightChartMetric;

    const tabs = (map, attr, active) => `<div class="weight-metric-tabs">${Object.entries(map).map(([k, label]) =>
      `<button type="button" data-${attr}="${k}" class="${k === active ? 'active' : ''}">${label}</button>`).join('')}</div>`;

    container.innerHTML = `
      <div class="summary-card">
        <h3 class="section-title">${labels[metric]} — ${range.title}</h3>
        ${tabs({ 90: WEIGHT_RANGES[90].tab, 365: WEIGHT_RANGES[365].tab, all: WEIGHT_RANGES.all.tab }, 'wrange', weightChartRange)}
        ${hasBody ? tabs(labels, 'wmetric', metric) : ''}
        ${chart ? `${chart.svg}
        <div class="hint">Linia: średnia 7-dniowa, kropki: pomiary${chart.inbody.length ? ', <span class="inbody-mark">●</span> InBody' : ''}${metric === 'kg' && forecast ? ', przerywana: prognoza na 4 tygodnie' : ''}</div>
        ${chart.stats ? `<div class="week-stats weight-stats-row">${chart.stats}</div>` : ''}
        ${inbodySummaryHtml(chart.inbody, metric, configs[metric].unit, labels[metric])}` : '<div class="hint">Brak pomiarów w tym zakresie.</div>'}
        ${metric === 'kg' ? weightTrendHtml(trend, settings) : ''}
        ${metric === 'kg' || metric === 'fat' ? bodyQualityHtml(settings) : ''}
        ${metric === 'waist' ? '<div class="hint review-hint">Mierz rano, na czczo, na wysokości pępka. Różnica do ok. 1 cm to zwykle błąd pomiaru.</div>' : ''}
        ${inbodyManageHtml(manageOpen === true)}
      </div>
    `;

    const applyGoalBtn = document.getElementById('applyGoalBtn');
    if (applyGoalBtn) applyGoalBtn.addEventListener('click', () => applyKcalGoal(goalAdvice(settings, trend).suggested));
    const isOpen = () => container.querySelector('.inbody-manage').open;
    container.querySelectorAll('[data-wmetric]').forEach((btn) => {
      btn.addEventListener('click', () => { weightChartMetric = btn.dataset.wmetric; renderWeightStats(isOpen()); });
    });
    container.querySelectorAll('[data-wrange]').forEach((btn) => {
      btn.addEventListener('click', () => { weightChartRange = btn.dataset.wrange; renderWeightStats(isOpen()); });
    });
    container.querySelectorAll('[data-inbody-del]').forEach((btn) => {
      btn.addEventListener('click', () => deleteInbody(btn.dataset.inbodyDel));
    });
    document.getElementById('inbodySaveBtn').addEventListener('click', saveInbodyFromForm);
    const photoInput = document.getElementById('inbodyPhotoInput');
    document.getElementById('inbodyPhotoBtn').addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', () => {
      const file = photoInput.files[0];
      photoInput.value = ''; // to samo zdjęcie można wybrać ponownie
      if (file) handleInbodyPhoto(file);
    });
  }

  // ── Podsumowanie zamkniętego tygodnia (Pn–Nd) — liczone w JS, bez AI ──

  function weekReviewStats(start, settings) {
    const dates = dateRangeEnding(shiftDateStr(start, 6), 7);
    const kcalMetric = metricWithGoal('kcal', settings);
    const proteinMetric = metricWithGoal('protein', settings);
    const days = dates.map((date) => ({ date, summary: Storage.getDailySummary(date) }));
    const judged = days.filter((d) => isJudgedDay(d.date, settings, d.summary));
    const avg = (key) => (judged.length ? judged.reduce((s, d) => s + d.summary[key], 0) / judged.length : null);
    const kgs = Storage.getWeightHistory().filter((w) => w.date >= dates[0] && w.date <= dates[6] && w.kg != null).map((w) => Number(w.kg));
    return {
      dates,
      logged: days.map((d) => isLoggedDay(d.date, settings, d.summary)),
      withEntries: days.filter((d) => d.summary.kcal > 0).length,
      judged: judged.length,
      kcal: avg('kcal'),
      protein: avg('protein'),
      kcalInGoal: judged.filter((d) => !isBadHistoryDay(d.summary, kcalMetric, d.date)).length,
      proteinInGoal: judged.filter((d) => !isBadHistoryDay(d.summary, proteinMetric, d.date)).length,
      kg: kgs.length ? kgs.reduce((s, v) => s + v, 0) / kgs.length : null
    };
  }

  function lastClosedWeekStart() {
    return shiftDateStr(weekStartOf(toDateStr(new Date())), -7);
  }

  function renderWeekReview() {
    const container = document.getElementById('weekReview');
    const settings = Storage.getSettings();
    const start = lastClosedWeekStart();
    const week = weekReviewStats(start, settings);
    if (!week.withEntries) {
      container.innerHTML = '';
      return;
    }
    const prev = weekReviewStats(shiftDateStr(start, -7), settings);
    const signed = (v, unit, digits = 0) => {
      const r = Number(v.toFixed(digits));
      return r === 0 ? 'bez zmian' : `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(digits)} ${unit}`;
    };
    const loggedCount = week.logged.filter(Boolean).length;
    const prevLogged = prev.logged.filter(Boolean).length;
    const fmtDate = (d) => `${d.slice(8)}.${d.slice(5, 7)}`;
    const dots = week.dates.map((d, i) => `<button type="button" class="habit-dot ${week.logged[i] ? 'done' : 'missed'}" data-date="${d}" aria-label="${fmtDate(d)}"></button>`).join('');
    const row = (label, value, delta) => `<div class="review-row"><span class="review-label">${label}</span><span class="review-value">${value}</span><span class="review-delta">${delta || ''}</span></div>`;
    const hasPrev = prev.withEntries > 0;
    const hasPrevAvg = prev.judged > 0 && week.judged > 0;
    const avgRow = (label, value, goal, unit, inGoal, delta) => row(label,
      week.judged ? `śr. ${Math.round(value)} / ${goal}${unit} · w celu ${inGoal}/${week.judged}` : 'brak dni pełnych',
      hasPrevAvg ? delta : '');

    container.innerHTML = `
      <div class="summary-card week-review">
        <h3 class="section-title">Poprzedni tydzień · ${fmtDate(week.dates[0])}–${fmtDate(week.dates[6])}</h3>
        ${row('Logowanie', `<span class="habit-dots">${dots}</span> ${loggedCount}/7`, hasPrev ? signed(loggedCount - prevLogged, pluralPl(Math.abs(loggedCount - prevLogged), 'dzień', 'dni', 'dni')) : '')}
        ${avgRow('Kcal', week.kcal, settings.kcalGoal, '', week.kcalInGoal, hasPrevAvg ? signed(week.kcal - prev.kcal, 'kcal') : '')}
        ${avgRow('Białko', week.protein, settings.proteinGoal, ' g', week.proteinInGoal, hasPrevAvg ? signed(week.protein - prev.protein, 'g') : '')}
        ${week.kg != null ? row('Waga', `śr. ${week.kg.toFixed(1)} kg`, prev.kg != null ? signed(week.kg - prev.kg, 'kg', 1) : '') : ''}
        <div class="hint review-hint">Średnie z dni pełnych (≥50% celu kcal)${hasPrev ? '; zmiany względem tygodnia wcześniej' : ''}.</div>
      </div>`;
    container.querySelectorAll('.habit-dot').forEach((btn) => btn.addEventListener('click', () => goToDate(btn.dataset.date)));
  }

  // Zajawka w Dzienniku: w poniedziałek, jeśli poprzedni tydzień ma wpisy (moment „nowego startu")
  function weeklyNudge(settings, today) {
    if (new Date(today + 'T00:00:00').getDay() !== 1) return null;
    if (!dateRangeEnding(shiftDateStr(today, -1), 7).some((d) => Storage.getDailySummary(d).kcal > 0)) return null;
    return {
      kind: 'weekly',
      text: 'Podsumowanie poprzedniego tygodnia jest gotowe.',
      actions: [{ label: 'Zobacz', run: () => { Storage.dismissNudge('weekly'); renderDiary(); switchView('historia'); } }]
    };
  }

  // keepSearch: odświeżenie danych w tle nie kasuje wpisanego szukania
  function renderHistory(keepSearch) {
    document.querySelectorAll('#historyMetricTabs button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.metric === historyMetric);
    });
    if (keepSearch !== true) document.getElementById('historySearchInput').value = '';
    doSearchHistory(); // przywraca też sekcje ukryte na czas szukania
    renderWeekReview();
    renderWeeklyStats();
    renderWeightStats();
    renderMonthCalendar();
    const dates = Storage.getAllDatesWithEntries();
    const container = document.getElementById('historyList');
    container.innerHTML = '';

    if (dates.length === 0) {
      container.innerHTML = '<div class="empty-state">Brak historii wpisów</div>';
      return;
    }

    const settings = Storage.getSettings();
    const metric = metricWithGoal(historyMetric, settings);
    dates.forEach((date) => {
      const summary = Storage.getDailySummary(date);
      const value = summary[metricKeyOf(metric)];
      const judgeClass = dayJudgeClass(date, summary, metric, settings);
      const item = document.createElement('div');
      item.className = 'history-item';
      item.innerHTML = `
        <div>
          <div class="date">${formatDateLabel(date)}</div>
          <div class="hint" style="margin-top:2px;">cel ${metric.goalOn(date)} ${metric.unit}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="history-dot ${judgeClass}"${judgeClass === 'partial' ? ' title="Dzień niepełny (<50% celu kcal)"' : ''}></div>
          <div class="kcal">${Math.round(value)} ${metric.unit}</div>
        </div>
      `;
      item.addEventListener('click', () => goToDate(date));
      container.appendChild(item);
    });
  }

  // ── Wyszukiwarka historii ──

  let searchDebounce = null;

  function searchHistory() {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(doSearchHistory, 200);
  }

  function doSearchHistory() {
    const query = (document.getElementById('historySearchInput').value || '').trim().toLowerCase();
    const resultsContainer = document.getElementById('historySearchResults');
    const normalSections = ['weekReview', 'weeklyStats', 'weightStats', 'monthCalendar', 'historyList'];

    if (query.length < 2) {
      resultsContainer.hidden = true;
      resultsContainer.innerHTML = '';
      normalSections.forEach((id) => { document.getElementById(id).style.display = ''; });
      return;
    }

    normalSections.forEach((id) => { document.getElementById(id).style.display = 'none'; });
    resultsContainer.hidden = false;

    const dates = Storage.getAllDatesWithEntries();
    const matches = [];
    for (const date of dates) {
      if (matches.length >= 50) break;
      const entries = Storage.getEntries(date);
      for (const e of entries) {
        if (matches.length >= 50) break;
        if ((e.name || '').toLowerCase().includes(query)) {
          matches.push({ date, entry: e });
        }
      }
    }

    if (matches.length === 0) {
      resultsContainer.innerHTML = '<div class="empty-state">Brak wyników</div>';
      return;
    }

    resultsContainer.innerHTML = '';
    matches.forEach(({ date, entry }) => {
      const item = document.createElement('div');
      item.className = 'search-result-item';
      item.innerHTML = `
        <div class="result-date">${formatDateLabel(date)}</div>
        <div class="result-name">${escapeHtml(entry.name)}</div>
        <div class="result-meta">${Math.round(entry.kcal || 0)} kcal · B:${Math.round(entry.protein || 0)} W:${Math.round(entry.carbs || 0)} T:${Math.round(entry.fat || 0)}${entry.grams ? ` · ${entry.grams}g` : ''}</div>
      `;
      item.addEventListener('click', () => goToDate(date));
      resultsContainer.appendChild(item);
    });
  }

  // ── Widok miesiąca ──

  const POLISH_MONTHS = ['Styczeń','Luty','Marzec','Kwiecień','Maj','Czerwiec','Lipiec','Sierpień','Wrzesień','Październik','Listopad','Grudzień'];

  function renderMonthCalendar() {
    const container = document.getElementById('monthCalendar');
    const year = historyCalendarMonth.getFullYear();
    const month = historyCalendarMonth.getMonth();
    const todayStr = toDateStr(new Date());

    const settings = Storage.getSettings();
    const metric = metricWithGoal(historyMetric, settings);

    const firstDay = new Date(year, month, 1);
    let startDow = firstDay.getDay();
    if (startDow === 0) startDow = 7;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = [];

    for (let i = 1; i < startDow; i++) {
      const d = new Date(year, month, 1 - (startDow - i));
      cells.push({ day: d.getDate(), dateStr: toDateStr(d), otherMonth: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, dateStr: toDateStr(new Date(year, month, d)), otherMonth: false });
    }
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month, daysInMonth + (cells.length - (startDow - 1) - daysInMonth + 1));
      cells.push({ day: d.getDate(), dateStr: toDateStr(d), otherMonth: true });
    }

    const dayHeaders = ['Pn','Wt','Śr','Cz','Pt','So','Nd'].map((d) => `<div class="cal-header">${d}</div>`).join('');

    const cellsHtml = cells.map((c) => {
      const summary = Storage.getDailySummary(c.dateStr);
      const hasEntries = summary.kcal > 0;
      const isToday = c.dateStr === todayStr;
      const classes = ['cal-day'];
      if (c.otherMonth) classes.push('other-month');
      if (isToday) classes.push('today');

      let dot = '';
      if (hasEntries) {
        dot = `<div class="cal-dot ${dayJudgeClass(c.dateStr, summary, metric, settings)}"></div>`;
      }

      return `<div class="${classes.join(' ')}" data-date="${c.dateStr}">${c.day}${dot}</div>`;
    }).join('');

    container.innerHTML = `
      <div class="summary-card month-calendar">
        <div class="month-nav">
          <button type="button" id="prevMonthBtn" aria-label="Poprzedni miesiąc">‹</button>
          <span class="month-label">${POLISH_MONTHS[month]} ${year}</span>
          <button type="button" id="nextMonthBtn" aria-label="Następny miesiąc">›</button>
        </div>
        <div class="cal-grid">${dayHeaders}${cellsHtml}</div>
      </div>
    `;

    container.querySelectorAll('.cal-day:not(.other-month)').forEach((el) => {
      el.addEventListener('click', () => goToDate(el.dataset.date));
    });
    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      historyCalendarMonth = new Date(year, month - 1, 1);
      renderMonthCalendar();
    });
    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      historyCalendarMonth = new Date(year, month + 1, 1);
      renderMonthCalendar();
    });
  }

  function setHistoryMetric(metric) {
    historyMetric = metric;
    Storage.saveHistoryMetric(metric);
    document.querySelectorAll('#historyMetricTabs button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.metric === metric);
    });
    renderHistory();
  }

  function setTheme(theme) {
    Storage.saveTheme(theme);
    if (theme === 'auto') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
    renderThemeSelect();
  }

  function renderThemeSelect() {
    const current = Storage.getTheme();
    document.querySelectorAll('#themeSelect button').forEach((b) => {
      b.classList.toggle('active', b.dataset.themeValue === current);
    });
  }

  const GOAL_MODE_HINTS = {
    cut: 'Poza celem: dzień powyżej celu kcal (tolerancja ±5%).',
    maintain: 'Poza celem: dzień ponad 5% powyżej lub poniżej celu kcal.',
    bulk: 'Poza celem: miniony dzień poniżej celu kcal (tolerancja ±5%).'
  };

  function renderGoalModeSelect() {
    const mode = Storage.getSettings().goalMode;
    document.querySelectorAll('#goalModeSelect button').forEach((b) => {
      b.classList.toggle('active', b.dataset.goalMode === mode);
    });
    document.getElementById('goalModeHint').textContent = GOAL_MODE_HINTS[mode] || '';
    document.getElementById('targetPaceGroup').hidden = mode === 'maintain'; // utrzymanie = tempo 0
  }

  // Zapis od razu po kliknięciu (jak motyw) — pozostałe pola formularza zostają nietknięte
  function setGoalMode(mode) {
    if (!GOAL_MODE_HINTS[mode]) return;
    const prev = Storage.getSettings();
    const settings = { ...prev, goalMode: mode, updatedAt: new Date().toISOString() };
    Storage.saveSettings(settings);
    pushSettingsToCloud(prev, settings);
    renderGoalModeSelect();
    renderDiary();
  }

  const SETTING_FIELDS = {
    settingKcalGoal: 'kcalGoal',
    settingProteinGoal: 'proteinGoal',
    settingCarbsGoal: 'carbsGoal',
    settingFatGoal: 'fatGoal',
    settingFiberGoal: 'fiberGoal',
    settingTargetPace: 'targetPace',
    settingGoalWeight: 'goalWeight',
    settingApiKey: 'geminiApiKey',
    settingHealthProfile: 'healthProfile',
    settingPartnerUid: 'partnerUid'
  };
  const shownSettings = {}; // wartości wpisane do pól przez aplikację; inna wartość pola = zmienił ją użytkownik

  // keepEdits: ustawienia przyszły z chmury przy otwartym formularzu — odświeżamy tylko pola, których
  // użytkownik nie zmienia. Bez tego „Zapisz” odsyłało do chmury stare cele.
  function fillSettingsFields(keepEdits) {
    const s = Storage.getSettings();
    Object.entries(SETTING_FIELDS).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (keepEdits && el.value !== shownSettings[id]) return;
      el.value = key === 'goalWeight' ? s.goalWeight || '' : s[key] ?? '';
      shownSettings[id] = el.value;
    });
    renderGoalModeSelect();
  }

  function renderSettings() {
    const s = Storage.getSettings();
    renderThemeSelect();
    fillSettingsFields();
    document.getElementById('firebaseConfigInput').value = s.firebaseConfig || '';
    document.getElementById('settingsToast').textContent = '';
    const usage = Storage.getGeminiUsage();
    document.getElementById('geminiUsageInfo').textContent = usage.calls
      ? `Ten miesiąc (to urządzenie): ${usage.calls} ${pluralPl(usage.calls, 'zapytanie', 'zapytania', 'zapytań')}, ${formatPln(Ocr.usdToPln(usage.usd))} wg cennika płatnego (darmowy tier: 0 zł)`
      : '';
    const kb = Storage.getDataSize() / 1000;
    const sizeText = kb < 1000 ? `${Math.max(1, Math.round(kb))} kB` : `${(kb / 1000).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;
    document.getElementById('storageUsageInfo').textContent = `Dane na tym urządzeniu: ${sizeText} z ok. 5 MB dostępnych w przeglądarce.`;
    renderFirebaseAuthBlock();
    renderGoalsList();
  }

  function renderFirebaseAuthBlock() {
    const authBlock = document.getElementById('firebaseAuthBlock');
    const statusEl = document.getElementById('firebaseStatus');
    const hasConfig = !!Storage.getSettings().firebaseConfig;

    if (!hasConfig) {
      authBlock.innerHTML = '';
      statusEl.textContent = '';
      return;
    }

    if (!window.FirebaseSync) {
      authBlock.innerHTML = '';
      statusEl.textContent = 'Moduł Firebase nie jest jeszcze załadowany.';
      return;
    }

    if (FirebaseSync.isSignedIn()) {
      const user = FirebaseSync.getCurrentUser();
      authBlock.innerHTML = `
        <div class="hint" style="margin-bottom:10px;">Zalogowano jako <strong>${escapeHtml(user.email || user.displayName || '')}</strong></div>
        <div class="hint" style="margin-bottom:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span>Twoje UID (do udostępniania przepisów): <code>${escapeHtml(user.uid)}</code></span>
          <button class="btn btn-secondary" id="copyUidBtn" style="padding:4px 10px;font-size:12px;">Kopiuj</button>
        </div>
        <button class="btn btn-secondary" id="firebaseSignOutBtn">Wyloguj</button>
      `;
      document.getElementById('copyUidBtn').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(user.uid);
          showToast('Skopiowano UID');
        } catch (e) {
          showToast('Nie udało się skopiować UID');
        }
      });
      document.getElementById('firebaseSignOutBtn').addEventListener('click', async () => {
        await FirebaseSync.signOutUser();
        renderFirebaseAuthBlock();
        showToast('Wylogowano');
      });
    } else {
      authBlock.innerHTML = '<button class="btn btn-primary" id="firebaseSignInBtn">Zaloguj przez Google</button>';
      document.getElementById('firebaseSignInBtn').addEventListener('click', async () => {
        statusEl.textContent = 'Logowanie...';
        try {
          await FirebaseSync.signIn();
        } catch (e) {
          statusEl.textContent = 'Nie udało się zalogować. Spróbuj ponownie.';
        }
      });
    }
  }

  // Start z zapisanym configiem. SDK idzie z gstatic (poza cache SW) — bez sieci init się nie uda,
  // więc ponawiamy po powrocie połączenia zamiast czekać na kolejny zimny start.
  function initFirebase() {
    const raw = Storage.getSettings().firebaseConfig;
    if (!raw || !window.FirebaseSync) return;
    let parsed;
    try {
      parsed = FirebaseSync.parseFirebaseConfig(raw);
    } catch (e) {
      document.getElementById('firebaseStatus').textContent = 'Nieprawidłowa zapisana konfiguracja Firebase.';
      return;
    }
    FirebaseSync.init(parsed).then(ensureAuthListener).catch(() => {
      document.getElementById('firebaseStatus').textContent = 'Brak połączenia — synchronizacja ruszy po powrocie internetu.';
      window.addEventListener('online', initFirebase, { once: true });
    });
  }

  function ensureAuthListener() {
    if (authListenerRegistered || !window.FirebaseSync) return;
    authListenerRegistered = true;
    FirebaseSync.onAuthChange(() => {
      renderFirebaseAuthBlock();
      if (FirebaseSync.isSignedIn()) syncWithCloud();
    });
  }

  async function saveFirebaseConfigFromForm() {
    const raw = document.getElementById('firebaseConfigInput').value;
    const statusEl = document.getElementById('firebaseStatus');

    if (!raw.trim()) {
      const settings = { ...Storage.getSettings(), firebaseConfig: '' };
      Storage.saveSettings(settings);
      renderFirebaseAuthBlock();
      statusEl.textContent = '';
      return;
    }

    try {
      const parsed = FirebaseSync.parseFirebaseConfig(raw);
      statusEl.textContent = 'Łączenie z Firebase...';
      await FirebaseSync.init(parsed);
      const settings = { ...Storage.getSettings(), firebaseConfig: raw };
      Storage.saveSettings(settings);
      ensureAuthListener();
      statusEl.textContent = 'Połączono ✓';
      renderFirebaseAuthBlock();
    } catch (e) {
      statusEl.textContent = 'Nieprawidłowa konfiguracja Firebase. Sprawdź wklejony obiekt.';
    }
  }

  // Pełny sync przy logowaniu/starcie. Każda kolekcja we własnym try — błąd jednej (np. limit
  // 1 MB dokumentu) nie blokuje pozostałych. Push tylko tam, gdzie wynik merge różni się od
  // chmury: bez tego każde otwarcie aplikacji przepisywało całą historię (koszt O(historia)).
  function syncWithCloud() {
    return queueCloud(runFullSync);
  }

  async function runFullSync() {
    const statusEl = document.getElementById('firebaseStatus');
    statusEl.textContent = 'Synchronizowanie danych...';
    const failed = [];
    const step = async (label, fn) => {
      try { await fn(); } catch (e) { failed.push(label); }
    };

    let remoteMeta = null;
    await step('pobieranie', async () => { remoteMeta = await FirebaseSync.pullAllMeta(); });
    if (!remoteMeta) {
      statusEl.textContent = 'Błąd synchronizacji danych — sprawdź połączenie.';
      return failed;
    }

    await step('dziennik', async () => {
      const remoteDays = await FirebaseSync.pullAllDays();
      const dates = new Set([...Storage.getAllDates(), ...Object.keys(remoteDays)]);
      let failedDays = 0;
      for (const date of dates) {
        // każdy dzień osobno — błąd jednego (np. limit 1 MB) nie zatrzymuje pozostałych
        try {
          const remote = remoteDays[date] || [];
          const merged = Storage.mergeEntryLists(remote, Storage.getRawEntries(date));
          Storage.saveEntries(date, merged);
          if (!sameData(merged, remote)) await FirebaseSync.pushDay(date, merged);
        } catch (e) {
          if (e && e.message === 'STORAGE_FULL') throw e;
          failedDays++;
        }
      }
      if (failedDays) throw new Error('DAYS_FAILED');
    });

    // Skrzynki od partnera przed merge kolekcji — nowe pozycje pójdą w tym samym pushu
    let importedSharedCount = 0;
    let importedSharedSuppCount = 0;
    await step('przepisy od partnera', async () => { importedSharedCount = await importSharedRecipes(); });
    await step('suplementy od partnera', async () => { importedSharedSuppCount = await importSharedSupplements(); });

    for (const [name, cfg] of Object.entries(META)) {
      await step(cfg.label, () => syncMetaCollection(name, cfg, remoteMeta));
    }
    await step('ustawienia', () => syncSettings(remoteMeta.settings));
    lastCloudRefresh = Date.now();

    renderCurrentDayView();
    if (importedSharedCount > 0) {
      showToast(importedSharedCount === 1 ? 'Otrzymano przepis od partnera' : `Otrzymano ${importedSharedCount} ${pluralPl(importedSharedCount, 'przepis', 'przepisy', 'przepisów')} od partnera`);
    }
    if (importedSharedSuppCount > 0) {
      showToast(importedSharedSuppCount === 1 ? 'Otrzymano suplement od partnera' : `Otrzymano ${importedSharedSuppCount} ${pluralPl(importedSharedSuppCount, 'suplement', 'suplementy', 'suplementów')} od partnera`);
    }
    if (failed.length > 0) {
      statusEl.textContent = `Błąd synchronizacji: ${failed.join(', ')}.`;
      showToast(`Błąd synchronizacji: ${failed.join(', ')}`);
    } else {
      statusEl.textContent = 'Zsynchronizowano ✓';
    }
    return failed;
  }

  // Ustawienia: wygrywa nowszy updatedAt. Rekordy sprzed tej zmiany nie mają updatedAt —
  // wtedy jak dawniej wygrywa chmura. firebaseConfig jest per-urządzenie i nie trafia do chmury.
  // Zwraca true, gdy lokalne ustawienia się zmieniły.
  async function syncSettings(remote) {
    const local = Storage.getSettings();
    const localTs = local.updatedAt || '';
    const remoteTs = (remote && remote.updatedAt) || '';
    if (remote && (remoteTs > localTs || !localTs)) {
      Storage.saveSettings({ ...local, ...remote, firebaseConfig: local.firebaseConfig });
      fillSettingsFields(true);
      return true;
    } else if (!remote || localTs > remoteTs) {
      await FirebaseSync.pushMeta('settings', settingsForCloud(local));
    }
  }

  function settingsForCloud(settings) {
    const { firebaseConfig, ...rest } = settings;
    return rest;
  }

  async function importSharedRecipes() {
    const incoming = await FirebaseSync.pullSharedRecipes();
    const seen = new Set(Storage.getSeenSharedRecipeIds());
    let count = 0;
    for (const item of incoming) {
      if (!seen.has(item.id)) {
        Storage.addRecipe({
          name: String(item.name || 'Przepis'),
          ingredients: (Array.isArray(item.ingredients) ? item.ingredients : []).map(Storage.normalizeRecipeIngredient),
          totalWeightCooked: Number(item.totalWeightCooked) || null,
          shared: true
        });
        Storage.addSeenSharedRecipeId(item.id);
        count++;
      }
      // nieudane usunięcie ze skrzynki jest niegroźne — przed duplikatem chroni seenSharedRecipeIds
      await FirebaseSync.deleteSharedRecipe(item.id).catch(() => {});
    }
    return count;
  }

  async function importSharedSupplements() {
    const incoming = await FirebaseSync.pullSharedSupplements();
    const seen = new Set(Storage.getSeenSharedSupplementIds());
    let count = 0;
    for (const item of incoming) {
      if (!seen.has(item.id)) {
        Storage.addSupplement({
          name: String(item.name || 'Suplement'),
          displayName: item.displayName,
          dose: item.dose,
          notes: item.notes,
          timing: item.timing,
          scheduleType: item.scheduleType,
          scheduleDays: Array.isArray(item.scheduleDays) ? item.scheduleDays.map(Number) : undefined,
          scheduleN: Number(item.scheduleN) || undefined,
          cycleOn: Number(item.cycleOn) || undefined,
          cycleOff: item.cycleOff != null ? Number(item.cycleOff) || 0 : undefined,
          timesPerDay: Number(item.timesPerDay) || 1,
          type: item.type,
          form: item.form,
          servingSize: item.servingSize,
          packageSize: Number(item.packageSize) || null,
          brand: item.brand,
          ingredients: (Array.isArray(item.ingredients) ? item.ingredients : []).map(Storage.normalizeSuppIngredient),
          instructions: item.instructions,
          warnings: item.warnings,
          shared: true
        });
        Storage.addSeenSharedSupplementId(item.id);
        count++;
      }
      await FirebaseSync.deleteSharedSupplement(item.id).catch(() => {});
    }
    return count;
  }

  // Historia celów — źródło sekcji „Cele" w eksporcie podsumowania. Pierwszy wpis to stan
  // z chwili pierwszego zapisu Ustawień (= początek historii); kolejne tylko przy zmianie celu.
  const HISTORY_GOAL_KEYS = ['kcalGoal', 'proteinGoal', 'fatGoal', 'carbsGoal'];

  function goalSnapshot(settings, date) {
    const snap = { date };
    HISTORY_GOAL_KEYS.forEach((k) => { snap[k] = Number(settings[k]) || 0; });
    return snap;
  }

  function nextGoalHistory(prev, next) {
    const today = toDateStr(new Date());
    const history = Array.isArray(prev.goalHistory) ? [...prev.goalHistory] : [];
    if (!history.length) history.push(goalSnapshot(prev, today));
    const last = history[history.length - 1];
    if (HISTORY_GOAL_KEYS.some((k) => last[k] !== (Number(next[k]) || 0))) {
      // Kilka zmian jednego dnia = jedna zmiana (wpis początkowy zostaje nietknięty)
      if (history.length > 1 && last.date === today) history.pop();
      history.push(goalSnapshot(next, today));
    }
    return history;
  }

  function saveSettingsFromForm() {
    const prevSettings = Storage.getSettings();
    const targetPace = Number(document.getElementById('settingTargetPace').value) || 0;
    const goalWeight = Number(document.getElementById('settingGoalWeight').value) || 0;
    const problem = targetPace < 0 || targetPace > 1 ? 'Tempo musi być od 0 do 1 kg na tydzień.'
      : goalWeight && (goalWeight < 30 || goalWeight > 250) ? 'Waga docelowa musi być od 30 do 250 kg.' : '';
    if (problem) {
      document.getElementById('settingsToast').textContent = `Nie zapisano. ${problem}`;
      return;
    }
    const settings = {
      ...prevSettings,
      targetPace,
      goalWeight,
      kcalGoal: Number(document.getElementById('settingKcalGoal').value) || 0,
      proteinGoal: Number(document.getElementById('settingProteinGoal').value) || 0,
      carbsGoal: Number(document.getElementById('settingCarbsGoal').value) || 0,
      fatGoal: Number(document.getElementById('settingFatGoal').value) || 0,
      fiberGoal: Number(document.getElementById('settingFiberGoal').value) || 0,
      geminiApiKey: document.getElementById('settingApiKey').value.trim(),
      healthProfile: document.getElementById('settingHealthProfile').value.trim(),
      partnerUid: document.getElementById('settingPartnerUid').value.trim(),
      updatedAt: new Date().toISOString()
    };
    settings.goalHistory = nextGoalHistory(prevSettings, settings);
    Storage.saveSettings(settings);
    fillSettingsFields();
    document.getElementById('settingsToast').textContent = 'Zapisano ✓';
    renderDiary();
    pushSettingsToCloud(prevSettings, settings);
  }

  // UID partnera zapisywany od razu po zmianie (pole leży w innej sekcji niż „Zapisz ustawienia”)
  function savePartnerUid() {
    const partnerUid = document.getElementById('settingPartnerUid').value.trim();
    const prev = Storage.getSettings();
    const settings = { ...prev, partnerUid, updatedAt: new Date().toISOString() };
    Storage.saveSettings(settings);
    shownSettings.settingPartnerUid = partnerUid;
    pushSettingsToCloud(prev, settings);
    showToast(partnerUid ? 'Zapisano UID partnera' : 'Usunięto UID partnera');
  }

  // Push ustawień w tle: najpierw odczyt z chmury. Jeśli drugie urządzenie zapisało ustawienia po
  // stanie, na którym oparta była ta edycja (prev), bierzemy jego wersję i nakładamy tylko pola
  // zmienione tutaj — inaczej stary telefon nadpisywał np. nowe cele z laptopa całym swoim dokumentem.
  function pushSettingsToCloud(prev, settings) {
    if (!(window.FirebaseSync && FirebaseSync.isSignedIn())) return;
    const changes = Object.fromEntries(Object.entries(settings).filter(([k, v]) => !sameData(v, prev[k])));
    queueCloud(async () => {
      const remote = await FirebaseSync.pullMeta('settings');
      const newer = !!remote && (remote.updatedAt || '') > (prev.updatedAt || '');
      const local = Storage.getSettings();
      const out = { ...local, ...(newer ? remote : {}), ...changes, firebaseConfig: local.firebaseConfig };
      if (newer && 'goalHistory' in changes) out.goalHistory = nextGoalHistory(remote, out);
      if (!sameData(out, local)) {
        Storage.saveSettings(out);
        fillSettingsFields(true);
        renderCurrentDayView();
      }
      await FirebaseSync.pushMeta('settings', settingsForCloud(out));
    }).catch(() => cloudErrorToast('Błąd synchronizacji ustawień'));
  }

  // Bez sieci błąd pushu to normalny stan (dane są lokalnie, handleOnline dośle je po powrocie) — bez toastu
  function cloudErrorToast(msg) {
    if (navigator.onLine) showToast(msg);
  }

  // Powrót sieci: od razu dosyłamy to, co zapisało się offline (ostatnie dni, bieżący miesiąc, ustawienia)
  function handleOnline() {
    lastCloudRefresh = 0;
    refreshFromCloud();
  }

  // Push dnia w tle: najpierw scalenie z dokumentem w chmurze (wpisy z drugiego urządzenia), potem zapis
  function pushDayToCloud(date) {
    if (!(window.FirebaseSync && FirebaseSync.isSignedIn())) return Promise.resolve();
    return queueCloud(async () => {
      const remote = await FirebaseSync.pullDay(date);
      const before = Storage.getRawEntries(date);
      const merged = Storage.mergeEntryLists(remote, before);
      Storage.saveEntries(date, merged);
      if (date === currentDate) rerenderIfChanged(before, merged);
      await FirebaseSync.pushDay(date, merged);
    }).catch(() => cloudErrorToast('Błąd synchronizacji z chmurą'));
  }

  function nowTimeStr() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  function fillFormFromProduct(p) {
    document.getElementById('entryName').value = p.name || '';
    document.getElementById('entryGrams').value = p.grams || '';
    document.getElementById('entryKcal').value = p.kcal ?? '';
    document.getElementById('entryProtein').value = p.protein || '';
    document.getElementById('entryCarbs').value = p.carbs || '';
    document.getElementById('entryFat').value = p.fat || '';
    document.getElementById('entryFiber').value = p.fiber || '';
    pendingPer100g = per100gOf(p);
    lastAutoFilledName = (p.name || '').trim().toLowerCase();
  }

  // Buduje jeden "chip" z nazwą (klik = wypełnia formularz) i gwiazdką (klik = przełącza ulubione)
  function createProductChip(p, onToggleFavorite) {
    const item = document.createElement('div');
    item.className = 'chip-item';

    const nameBtn = document.createElement('button');
    nameBtn.type = 'button';
    nameBtn.className = 'chip';
    nameBtn.textContent = p.name;
    nameBtn.addEventListener('click', () => {
      fillFormFromProduct(p);
      pendingSource = p.source || 'manual';
    });

    const isFav = Storage.isFavoriteProduct(p.name);
    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = 'chip-star' + (isFav ? ' active' : '');
    starBtn.setAttribute('aria-pressed', String(isFav));
    starBtn.setAttribute('aria-label', isFav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych');
    starBtn.textContent = isFav ? '★' : '☆';
    starBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onToggleFavorite(p);
    });

    item.appendChild(nameBtn);
    item.appendChild(starBtn);
    return item;
  }

  function renderRecentProducts(show) {
    const container = document.getElementById('recentProducts');
    const section = document.getElementById('recentSection');
    const toggleBtn = document.getElementById('recentToggleBtn');
    container.innerHTML = '';
    container.classList.add('collapsed');
    toggleBtn.setAttribute('aria-expanded', 'false');

    // productCache jest już posortowany po liczbie wystąpień — bez drugiego parsowania całej historii
    const products = show ? (productCache || Storage.getUniqueProducts()).slice(0, 8) : [];
    section.hidden = products.length === 0;
    products.forEach((p) => {
      container.appendChild(createProductChip(p, (product) => {
        Storage.toggleFavoriteProduct(product);
        pushMetaToCloud('favorites');
        renderRecentProducts(true);
        renderFavoriteProducts(true);
      }));
    });
  }

  function renderFavoriteProducts(show) {
    const container = document.getElementById('favoriteProducts');
    const section = document.getElementById('favoriteSection');
    const toggleBtn = document.getElementById('favoriteToggleBtn');
    container.innerHTML = '';
    container.classList.add('collapsed');
    toggleBtn.setAttribute('aria-expanded', 'false');

    const products = show ? Storage.getFavoriteProducts() : [];
    section.hidden = products.length === 0;
    products.forEach((p) => {
      container.appendChild(createProductChip(p, (product) => {
        Storage.toggleFavoriteProduct(product);
        pushMetaToCloud('favorites');
        renderRecentProducts(true);
        renderFavoriteProducts(true);
      }));
    });
  }

  function toggleRecentSection() {
    const container = document.getElementById('recentProducts');
    const toggleBtn = document.getElementById('recentToggleBtn');
    const collapsed = container.classList.toggle('collapsed');
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  }

  function toggleFavoriteSection() {
    const container = document.getElementById('favoriteProducts');
    const toggleBtn = document.getElementById('favoriteToggleBtn');
    const collapsed = container.classList.toggle('collapsed');
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  }

  function buildProductCache() {
    productCache = Storage.getUniqueProducts();
  }

  function searchProducts() {
    clearTimeout(autocompleteDebounce);
    autocompleteDebounce = setTimeout(doSearchProducts, 200);
  }

  function doSearchProducts() {
    const input = document.getElementById('entryName');
    const dropdown = document.getElementById('nameAutocomplete');
    const query = (input.value || '').trim().toLowerCase();

    if (query.length < 2 || !productCache) {
      dropdown.hidden = true;
      dropdown.innerHTML = '';
      return;
    }

    const matches = [];
    for (const p of productCache) {
      if ((p.name || '').toLowerCase().includes(query)) matches.push(p);
      if (matches.length >= 8) break;
    }

    if (matches.length === 0) {
      dropdown.hidden = true;
      dropdown.innerHTML = '';
      return;
    }

    dropdown.innerHTML = '';
    matches.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'autocomplete-item';
      item.innerHTML = `
        <span class="autocomplete-name">${escapeHtml(p.name)}</span>
        <span class="autocomplete-meta">${Math.round(p.kcal || 0)} kcal${p.grams ? ' · ' + p.grams + 'g' : ''}</span>
      `;
      item.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        fillFormFromProduct(p);
        pendingSource = p.source || 'manual';
        dropdown.hidden = true;
        dropdown.innerHTML = '';
      });
      dropdown.appendChild(item);
    });
    dropdown.hidden = false;
  }

  function hideAutocomplete() {
    const dropdown = document.getElementById('nameAutocomplete');
    dropdown.hidden = true;
    dropdown.innerHTML = '';
  }

  function autofillFromName() {
    hideAutocomplete();
    const name = document.getElementById('entryName').value.trim().toLowerCase();
    if (!name) return;
    // Nie nadpisuje kcal wpisanego ręcznie (lastAutoFilledName===null) ani gdy nazwa nie zmieniła się
    // od ostatniego dopasowania — ale pozwala odświeżyć makra po zmianie na inny produkt z listy
    if (document.getElementById('entryKcal').value && (lastAutoFilledName === null || lastAutoFilledName === name)) return;
    if (!productCache) buildProductCache();
    const match = productCache.find((p) => (p.name || '').trim().toLowerCase() === name);
    if (match) fillFormFromProduct(match);
  }

  function recalcFromPer100g() {
    if (!pendingPer100g) return;
    const grams = Number(document.getElementById('entryGrams').value);
    if (!grams || grams <= 0) return;
    const factor = grams / 100;
    document.getElementById('entryKcal').value = Math.round((pendingPer100g.kcal || 0) * factor);
    document.getElementById('entryProtein').value = Math.round((pendingPer100g.protein || 0) * factor * 10) / 10;
    document.getElementById('entryCarbs').value = Math.round((pendingPer100g.carbs || 0) * factor * 10) / 10;
    document.getElementById('entryFat').value = Math.round((pendingPer100g.fat || 0) * factor * 10) / 10;
    if (pendingPer100g.fiber != null) {
      document.getElementById('entryFiber').value = Math.round(pendingPer100g.fiber * factor * 10) / 10;
    }
  }

  // Ręczna zmiana kcal/makr oznacza, że wartości z etykiety już nie obowiązują
  function clearPendingPer100g() {
    pendingPer100g = null;
  }

  // Skład na 100 g dla wpisu, produktu lub wartości z AI: zapisany z etykiety/kodu, a gdy go brak
  // (wpis ręczny, ze zdjęcia, głosowy) — wyliczony z wartości wpisu, żeby zmiana gramatury zawsze
  // przeliczała makra. Zapisany skład, który nie daje kcal wpisu, jest cudzy (do v86 zdjęcie po skanie
  // kodu zostawiało skład poprzedniego produktu) — też liczymy go od nowa.
  function per100gOf(entry) {
    const grams = Number(entry.grams);
    const saved = entry.per100g || null;
    if (!grams || grams <= 0) return saved;
    if (saved && (entry.kcal == null || Math.abs((Number(saved.kcal) || 0) * grams / 100 - Number(entry.kcal)) <= 2)) return saved;
    // zaokrąglenie do 0,01 — pełne 16 cyfr zjadało miejsce w localStorage, a przy 0,1 powrót do
    // tej samej gramatury zmieniał makra (20 g → 20,1 g)
    const per100 = (v) => Math.round((Number(v) || 0) * 10000 / grams) / 100;
    return {
      kcal: per100(entry.kcal),
      protein: per100(entry.protein),
      carbs: per100(entry.carbs),
      fat: per100(entry.fat),
      fiber: entry.fiber != null ? per100(entry.fiber) : null
    };
  }

  // Odpowiedź AI lub bazy kodów może przyjść, gdy okno już zamknięto albo otwarto dla innego rekordu.
  // Otwarcie i zamknięcie okna podbija jego licznik; handler bierze formGuard przed zapytaniem, a po nim
  // sprawdza, czy to wciąż ten sam formularz. Spóźniony wynik pomijamy — zamknięcie okna to rezygnacja.
  const formSessions = {};
  function bumpForm(form) {
    formSessions[form] = (formSessions[form] || 0) + 1;
  }
  function formGuard(form) {
    const session = formSessions[form];
    return () => session === formSessions[form];
  }

  // ── Zamykanie okna gestem Wstecz, klawiszem Escape i dotknięciem obok ──
  // Kolejność = od wierzchu. asks: okno z formularzem — pytamy, zanim przepadną wpisane dane
  // (przycisk „Anuluj” zamyka od razu).
  const MODALS = [
    { id: 'barcodeOverlay', close: () => cancelBarcode() },
    { id: 'ingredientModalOverlay', close: () => Recipes.closeIngredientModal(), asks: true },
    { id: 'recipeModalOverlay', close: () => Recipes.closeRecipeModal(), asks: true },
    { id: 'portionModalOverlay', close: () => Recipes.closePortionModal() },
    { id: 'entryModalOverlay', close: () => closeEntryModal(), asks: true },
    { id: 'goalModalOverlay', close: () => closeGoalModal(), asks: true },
    { id: 'analysisGoalPickerOverlay', close: () => closeGoalPickerModal() },
    { id: 'suppModalOverlay', close: () => closeSupplementModal(), asks: true },
    { id: 'summaryExportOverlay', close: () => closeSummaryExportModal() }
  ];
  const openModals = new Map(); // id otwartego okna → zawartość formularza w chwili otwarcia
  let backWatcher = null;

  const isModalOpen = (id) => document.getElementById(id).classList.contains('active');

  // Oprócz pól: składniki przepisu i napis na przycisku nagrywania (niewysłane nagranie też jest daną)
  function formState(id) {
    const fields = 'input:not([type=file]), textarea, select, #recipeIngredientsList, #recipeVoiceBtn';
    return [...document.getElementById(id).querySelectorAll(fields)]
      .map((el) => (el.type === 'checkbox' ? el.checked : el.value || el.textContent)).join('\n');
  }

  function dismissTopModal() {
    const top = MODALS.find((m) => isModalOpen(m.id));
    if (!top) return;
    if (top.asks && formState(top.id) !== openModals.get(top.id)
      && !confirm('Zamknąć bez zapisywania? Wpisane dane przepadną.')) return;
    top.close();
  }

  // Android: gest Wstecz przy otwartym oknie wychodził z aplikacji. CloseWatcher przejmuje go (oraz Escape)
  // dopóki jakieś okno jest otwarte. Działa jednorazowo, więc po każdym użyciu uzbrajamy go od nowa.
  function syncModals() {
    MODALS.forEach(({ id }) => {
      if (!isModalOpen(id)) openModals.delete(id);
      else if (!openModals.has(id)) openModals.set(id, formState(id));
    });
    if (!('CloseWatcher' in window)) return;
    if (openModals.size && !backWatcher) {
      backWatcher = new CloseWatcher();
      backWatcher.onclose = () => { backWatcher = null; dismissTopModal(); syncModals(); };
    } else if (!openModals.size && backWatcher) {
      backWatcher.destroy();
      backWatcher = null;
    }
  }

  // Okna otwiera i zamyka klasa „active” w wielu miejscach — obserwujemy ją zamiast dopisywać wywołania wszędzie
  function initModals() {
    const observer = new MutationObserver(syncModals);
    MODALS.forEach(({ id }) => observer.observe(document.getElementById(id), { attributeFilter: ['class'] }));
  }

  function openEntryModal(entryId) {
    bumpForm('entry');
    document.getElementById('entryFormError').textContent = '';
    document.getElementById('scanError').textContent = '';
    document.getElementById('scanStatus').textContent = '';
    document.getElementById('voiceError').textContent = '';
    document.getElementById('voiceStatus').textContent = '';
    hideAutocomplete();
    lastAutoFilledName = null;

    const entry = entryId ? Storage.getEntries(currentDate).find((e) => e.id === entryId) : null;
    editingEntryId = entry ? entryId : null;
    editingEntryDate = entry ? currentDate : null;

    document.getElementById('entryModalTitle').textContent = entry ? 'Edytuj posiłek' : 'Dodaj posiłek';
    document.getElementById('entryName').value = entry ? entry.name || '' : '';
    document.getElementById('entryGrams').value = entry ? entry.grams || '' : '';
    document.getElementById('entryKcal').value = entry ? entry.kcal ?? '' : '';
    document.getElementById('entryProtein').value = entry ? entry.protein || '' : '';
    document.getElementById('entryCarbs').value = entry ? entry.carbs || '' : '';
    document.getElementById('entryFat').value = entry ? entry.fat || '' : '';
    document.getElementById('entryFiber').value = entry ? entry.fiber || '' : '';
    const timing = entry ? { time: entry.time || nowTimeStr(), meal: entry.meal || mealFromTime(entry.time) } : defaultEntryTiming();
    document.getElementById('entryTime').value = timing.time;
    pendingSource = entry ? entry.source || 'manual' : 'manual';
    pendingPer100g = entry ? per100gOf(entry) : null;
    selectMeal(timing.meal);
    buildProductCache();
    renderRecentProducts(!entry);
    renderFavoriteProducts(!entry);

    document.getElementById('entryModalOverlay').classList.add('active');
  }

  function selectMeal(mealKey) {
    pendingMeal = MEALS.some((m) => m.key === mealKey) ? mealKey : 'przekaska';
    document.querySelectorAll('#mealSelect button').forEach((b) => {
      b.classList.toggle('active', b.dataset.meal === pendingMeal);
    });
    if (!editingEntryId && isPastCurrentDate()) document.getElementById('entryTime').value = MEAL_DEFAULT_TIME[pendingMeal];
  }

  // Uzupełnianie minionego dnia: „teraz" nie ma sensu — pierwszy niewypełniony posiłek i jego typowa godzina
  const MEAL_DEFAULT_TIME = { sniadanie: '08:00', obiad: '13:00', kolacja: '19:00', przekaska: '16:00' };

  function isPastCurrentDate() {
    return currentDate < toDateStr(new Date());
  }

  function defaultEntryTiming() {
    if (!isPastCurrentDate()) {
      const time = nowTimeStr();
      return { time, meal: mealFromTime(time) };
    }
    const filled = new Set(Storage.getEntries(currentDate).map((e) => e.meal || mealFromTime(e.time)));
    const meal = ['sniadanie', 'obiad', 'kolacja'].find((m) => !filled.has(m)) || 'przekaska';
    return { meal, time: MEAL_DEFAULT_TIME[meal] };
  }

  function entryTimeForMeal(meal) {
    return isPastCurrentDate() ? MEAL_DEFAULT_TIME[meal] : nowTimeStr();
  }

  function closeEntryModal() {
    bumpForm('entry');
    document.getElementById('entryModalOverlay').classList.remove('active');
  }

  function saveEntryFromForm() {
    const name = document.getElementById('entryName').value.trim();
    const kcalRaw = document.getElementById('entryKcal').value.trim();
    const kcal = Number(kcalRaw);
    const errorEl = document.getElementById('entryFormError');

    if (!name) {
      errorEl.textContent = 'Podaj nazwę produktu/posiłku';
      return;
    }
    if (kcalRaw === '' || !Number.isFinite(kcal) || kcal < 0) {
      errorEl.textContent = 'Podaj poprawną wartość kalorii';
      return;
    }

    const entryData = {
      name,
      grams: Number(document.getElementById('entryGrams').value) || null,
      kcal,
      protein: Number(document.getElementById('entryProtein').value) || 0,
      carbs: Number(document.getElementById('entryCarbs').value) || 0,
      fat: Number(document.getElementById('entryFat').value) || 0,
      fiber: Number(document.getElementById('entryFiber').value) || 0,
      time: document.getElementById('entryTime').value || nowTimeStr(),
      meal: pendingMeal,
      source: pendingSource,
      per100g: pendingPer100g
    };

    const date = editingEntryId ? editingEntryDate : currentDate;
    if (!editingEntryId) {
      Storage.addEntry(date, entryData);
    } else if (Storage.getEntries(date).some((e) => e.id === editingEntryId)) {
      Storage.updateEntry(date, editingEntryId, entryData);
    } else {
      errorEl.textContent = 'Nie zapisano — ten wpis został w międzyczasie usunięty na innym urządzeniu.';
      return;
    }

    pushDayToCloud(date);
    closeEntryModal();
    renderDiary();
    showToast(editingEntryId ? 'Zapisano zmiany' : 'Dodano posiłek');
  }

  // Błąd AI w modalu; przy braku klucza link do Ustawień, który najpierw zamyka bieżący modal
  function showAiError(err, errorEl, messages, closeModal = closeEntryModal) {
    if (err.message === 'NO_API_KEY') {
      errorEl.innerHTML = 'Brak klucza Gemini API. Dodaj go w <button type="button" class="link-btn go-settings">Ustawieniach</button>.';
      errorEl.querySelector('.go-settings').addEventListener('click', () => {
        closeModal();
        switchView('ustawienia');
      });
    } else {
      errorEl.textContent = aiErrorText(err, messages);
    }
  }

  function fillFormFromAnalysis(result) {
    if (result.name) document.getElementById('entryName').value = result.name;
    if (result.grams) document.getElementById('entryGrams').value = result.grams;
    if (typeof result.kcal === 'number') document.getElementById('entryKcal').value = Math.round(result.kcal);
    if (typeof result.protein === 'number') document.getElementById('entryProtein').value = Math.round(result.protein * 10) / 10;
    if (typeof result.carbs === 'number') document.getElementById('entryCarbs').value = Math.round(result.carbs * 10) / 10;
    if (typeof result.fat === 'number') document.getElementById('entryFat').value = Math.round(result.fat * 10) / 10;
    if (typeof result.fiber === 'number') document.getElementById('entryFiber').value = Math.round(result.fiber * 10) / 10;
    // skład liczymy z tego, co widać w formularzu — inaczej zostałby skład poprzednio wybranego produktu
    const val = (id) => document.getElementById(id).value;
    pendingPer100g = val('entryKcal') === '' ? null : per100gOf({
      grams: val('entryGrams'), kcal: val('entryKcal'), protein: val('entryProtein'),
      carbs: val('entryCarbs'), fat: val('entryFat'), fiber: val('entryFiber') || null
    });
  }

  // Na czas zapytania AI w modalu wpisu blokujemy przyciski skanu — drugie kliknięcie to drugie
  // zapytanie (koszt) i wyścig dwóch odpowiedzi wypełniających ten sam formularz
  function withEntryScanBusy(fn) {
    return async (...args) => {
      const buttons = document.querySelectorAll('#entryModalOverlay .scan-btn');
      buttons.forEach((b) => { b.disabled = true; });
      try { return await fn(...args); } finally { buttons.forEach((b) => { b.disabled = false; }); }
    };
  }

  function voiceErrorText(err) {
    switch (err && err.message) {
      case 'PERMISSION_DENIED': return 'Brak dostępu do mikrofonu. Zezwól na dostęp w ustawieniach przeglądarki.';
      case 'NO_SPEECH': return 'Nie wykryto mowy. Spróbuj ponownie.';
      case 'NETWORK_ERROR': return 'Rozpoznawanie mowy wymaga internetu — sprawdź połączenie.';
      case 'NO_MIC': return 'Nie znaleziono mikrofonu.';
      default: return 'Rozpoznawanie mowy nie jest obsługiwane w tej przeglądarce.';
    }
  }

  // Waga porcji z etykiety: podana wprost, a gdy jej brak — z proporcji kcal porcji do kcal/100g
  // (etykiety gotowych dań często mają kolumnę "porcja" bez gramatury). Liczymy w kodzie, nie w modelu.
  function labelServingGrams(result) {
    const explicit = Number(result.servingGrams);
    if (explicit > 0) return Math.round(explicit);
    const per100 = Number(result.per100g?.kcal);
    const serving = Number(result.perServing?.kcal);
    if (per100 > 0 && serving > 0) return Math.round((serving / per100) * 100);
    return null;
  }

  async function handleLabelScan(file) {
    pendingSource = 'ocr';
    const settings = Storage.getSettings();
    const statusEl = document.getElementById('scanStatus');
    const errorEl = document.getElementById('scanError');
    errorEl.textContent = '';
    statusEl.textContent = 'Analizuję etykietę...';
    const isCurrent = formGuard('entry');

    try {
      const result = await Ocr.analyzeLabel(file, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';

      if (!result.per100g && !result.perServing) throw new Error('NOT_RECOGNIZED');
      if (result.name) document.getElementById('entryName').value = result.name;

      if (result.per100g) {
        if (!document.getElementById('entryGrams').value) {
          document.getElementById('entryGrams').value = labelServingGrams(result) || 100;
        }
        pendingPer100g = result.per100g;
        recalcFromPer100g();
      } else {
        // Etykieta tylko z kolumną „porcja” (bez 100 g) — wartości wprost dla porcji
        document.getElementById('entryGrams').value = labelServingGrams(result) || '';
        fillFormFromAnalysis(result.perServing);
      }
      showAiToast('Rozpoznano etykietę — sprawdź wartości');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showAiError(err, errorEl, {
        notRecognized: 'Nie rozpoznano etykiety. Wpisz wartości ręcznie.',
        failed: 'Nie udało się przeanalizować zdjęcia. Wpisz wartości ręcznie.'
      });
    }
  }

  async function handleScreenshotScan(file) {
    pendingSource = 'screenshot';
    const settings = Storage.getSettings();
    const statusEl = document.getElementById('scanStatus');
    const errorEl = document.getElementById('scanError');
    errorEl.textContent = '';
    statusEl.textContent = 'Analizuję zrzut ekranu...';
    const isCurrent = formGuard('entry');

    try {
      const result = await Ocr.analyzeScreenshot(file, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';
      fillFormFromAnalysis(result);
      showAiToast('Rozpoznano dane ze zrzutu ekranu — sprawdź wartości');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showAiError(err, errorEl, {
        notRecognized: 'Nie rozpoznano danych na zrzucie ekranu. Wpisz wartości ręcznie.',
        failed: 'Nie udało się przeanalizować zrzutu ekranu. Wpisz wartości ręcznie.'
      });
    }
  }

  async function handleMealPhoto(file) {
    pendingSource = 'photo';
    const settings = Storage.getSettings();
    const statusEl = document.getElementById('scanStatus');
    const errorEl = document.getElementById('scanError');
    errorEl.textContent = '';
    statusEl.textContent = 'Analizuję zdjęcie posiłku...';
    const isCurrent = formGuard('entry');

    try {
      const result = await Ocr.analyzeMealPhoto(file, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';
      fillFormFromAnalysis(result);
      showAiToast('Oszacowano wartości ze zdjęcia — sprawdź i popraw');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showAiError(err, errorEl, {
        notRecognized: 'Nie rozpoznano jedzenia na zdjęciu. Wpisz wartości ręcznie.',
        failed: 'Nie udało się przeanalizować zdjęcia. Wpisz wartości ręcznie.'
      });
    }
  }

  function openBarcodeScanner() {
    const statusEl = document.getElementById('barcodeStatus');
    const video = document.getElementById('barcodeVideo');
    statusEl.textContent = '';
    document.getElementById('barcodeManualInput').value = '';
    document.getElementById('barcodeOverlay').classList.add('active');

    if (Barcode.isSupported()) {
      video.style.display = '';
      Barcode.startCamera(video)
        .then((ready) => { if (ready) Barcode.startDetection(video, onBarcodeDetected); })
        .catch(() => {
          video.style.display = 'none';
          statusEl.textContent = 'Brak dostępu do aparatu. Wpisz kod ręcznie poniżej.';
        });
    } else {
      video.style.display = 'none';
      statusEl.textContent = 'Skanowanie aparatem nie jest obsługiwane w tej przeglądarce. Wpisz kod ręcznie.';
    }
  }

  // Skróty z manifest.json (przytrzymanie ikony na Androidzie) otwierają index.html?action=…
  function handleLaunchAction() {
    const action = new URLSearchParams(location.search).get('action');
    if (!action) return;
    history.replaceState(null, '', location.pathname); // przeładowanie nie powtarza akcji
    if (action === 'add' || action === 'barcode') openEntryModal();
    if (action === 'barcode') openBarcodeScanner();
  }

  function closeBarcodeScanner() {
    Barcode.stop();
    document.getElementById('barcodeOverlay').classList.remove('active');
  }

  // Skaner służy dwóm formularzom (wpis i składnik przepisu) — tu jedno miejsce, które wie, dokąd wrócić
  function cancelBarcode() {
    if (Recipes.cancelIngredientBarcode()) return;
    closeBarcodeScanner();
    bumpForm('entry'); // szukany właśnie kod nie wypełni już formularza
  }

  function submitManualBarcode(code) {
    if (Recipes.isIngredientBarcodeActive()) Recipes.lookupIngredientBarcode(code);
    else lookupBarcode(code, false);
  }

  // Przeładowanie po aktualizacji SW — nie w trakcie wypełniania formularza (otwarty modal)
  function reloadWhenIdle() {
    const idle = () => !document.querySelector('.modal-overlay.active');
    if (idle()) { location.reload(); return; }
    const timer = setInterval(() => { if (idle()) { clearInterval(timer); location.reload(); } }, 1000);
  }

  function onBarcodeDetected(code) {
    if (navigator.vibrate) navigator.vibrate(80);
    lookupBarcode(code, true);
  }

  async function lookupBarcode(code, fromCamera) {
    const statusEl = document.getElementById('barcodeStatus');
    if (!code || !/^\d{6,14}$/.test(code.trim())) {
      statusEl.textContent = 'Kod kreskowy powinien składać się z 6–14 cyfr.';
      return;
    }

    Barcode.pauseDetection();
    statusEl.textContent = `Szukam produktu (${code.trim()})...`;
    const isCurrent = formGuard('entry');

    try {
      const product = await Barcode.fetchProduct(code.trim());
      if (!isCurrent()) return;
      closeBarcodeScanner();
      pendingSource = 'barcode';
      if (product.name) document.getElementById('entryName').value = product.name;
      if (!document.getElementById('entryGrams').value) {
        document.getElementById('entryGrams').value = 100;
      }
      pendingPer100g = product.per100g;
      recalcFromPer100g();
      showToast('Znaleziono produkt — sprawdź wartości');
    } catch (err) {
      if (!isCurrent()) return;
      if (err.message === 'PRODUCT_NOT_FOUND') {
        statusEl.textContent = 'Nie znaleziono produktu w bazie Open Food Facts.';
      } else if (err.message === 'NO_NUTRIMENTS') {
        statusEl.textContent = 'Produkt jest w bazie, ale nie ma danych odżywczych.';
      } else if (err.message === 'NETWORK_ERROR') {
        statusEl.textContent = 'Błąd sieci — sprawdź połączenie z internetem.';
      } else {
        statusEl.textContent = 'Nie udało się pobrać danych produktu.';
      }
      // wracamy do skanowania, żeby dało się spróbować z innym kodem
      if (fromCamera && Barcode.isSupported()) {
        Barcode.startDetection(document.getElementById('barcodeVideo'), onBarcodeDetected);
      }
    }
  }

  async function handleVoiceEntry() {
    const statusEl = document.getElementById('voiceStatus');
    const errorEl = document.getElementById('voiceError');
    errorEl.textContent = '';

    if (!Voice.isSupported()) {
      errorEl.textContent = 'Rozpoznawanie mowy nie jest obsługiwane w tej przeglądarce.';
      return;
    }

    statusEl.textContent = 'Słucham... powiedz co zjadłeś';
    const isCurrent = formGuard('entry');

    let transcript;
    try {
      transcript = await Voice.listenOnce();
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      errorEl.textContent = voiceErrorText(err);
      return;
    }
    if (!isCurrent()) return;

    pendingSource = 'voice';
    statusEl.textContent = `Rozpoznano: „${transcript}” — analizuję...`;
    const settings = Storage.getSettings();

    try {
      const result = await Ocr.analyzeVoiceEntry(transcript, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';
      fillFormFromAnalysis(result);
      showAiToast('Rozpoznano posiłek — sprawdź wartości');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showAiError(err, errorEl, {
        notRecognized: 'Nie rozpoznano jedzenia w wypowiedzi. Wpisz wartości ręcznie.',
        failed: 'Nie udało się przeanalizować wypowiedzi. Wpisz wartości ręcznie.'
      });
    }
  }

  // ── Cele analizy dnia ──

  let editingGoalId = null;
  let editingSuppId = null;
  let pendingSuppSource = 'manual';
  let pendingSuppServingSize = '';

  const SUPP_ING_UNITS = ['mg', 'µg', 'g', 'IU', 'ml', 'inna'];

  function ingredientRowHtml(ing) {
    ing = ing || {};
    const unit = SUPP_ING_UNITS.includes(ing.unit) ? ing.unit : (ing.unit ? 'inna' : 'mg');
    const otherVal = SUPP_ING_UNITS.includes(ing.unit) ? '' : (ing.unit || '');
    return `
      <div class="ingredient-row">
        <input type="text" class="ing-name" placeholder="Nazwa składnika" value="${escapeHtml(ing.name || '')}">
        <div class="form-row ingredient-row-details">
          <input type="number" class="ing-amount" placeholder="Ilość" value="${escapeHtml(ing.amount ?? '')}">
          <select class="ing-unit">
            ${SUPP_ING_UNITS.map((u) => `<option value="${u}"${u === unit ? ' selected' : ''}>${u}</option>`).join('')}
          </select>
          <input type="number" class="ing-rws" placeholder="%RWS" value="${escapeHtml(ing.rws ?? '')}">
        </div>
        <input type="text" class="ing-unit-other ingredient-row-other" placeholder="jednostka" value="${escapeHtml(otherVal)}"${unit === 'inna' ? '' : ' hidden'}>
        <button type="button" class="btn btn-danger ingredient-row-remove">✕ Usuń składnik</button>
      </div>
    `;
  }

  function renderSuppIngredientsRows(list) {
    const container = document.getElementById('suppIngredientsList');
    if (!container) return;
    container.innerHTML = (list || []).map(ingredientRowHtml).join('');
  }

  function addSuppIngredientRow() {
    const container = document.getElementById('suppIngredientsList');
    if (!container) return;
    container.insertAdjacentHTML('beforeend', ingredientRowHtml({}));
    const section = document.getElementById('suppIngredientsSection');
    if (section) section.open = true;
  }

  function removeSuppIngredientRow(rowEl) {
    if (rowEl) rowEl.remove();
  }

  function updateIngredientUnitOther(selectEl) {
    const row = selectEl.closest('.ingredient-row');
    if (!row) return;
    const otherInput = row.querySelector('.ing-unit-other');
    otherInput.hidden = selectEl.value !== 'inna';
  }

  function collectSuppIngredientsFromForm() {
    const rows = [...document.querySelectorAll('#suppIngredientsList .ingredient-row')];
    const result = [];
    rows.forEach((row) => {
      const name = row.querySelector('.ing-name').value.trim();
      if (!name) return;
      const unitSelect = row.querySelector('.ing-unit').value;
      const unit = unitSelect === 'inna' ? (row.querySelector('.ing-unit-other').value.trim() || 'inna') : unitSelect;
      result.push({
        name,
        amount: Number(row.querySelector('.ing-amount').value) || null,
        unit,
        rws: Number(row.querySelector('.ing-rws').value) || null
      });
    });
    return result;
  }

  function renderGoalsList() {
    const container = document.getElementById('goalsList');
    const goals = Storage.getGoals();

    if (goals.length === 0) {
      container.innerHTML = '<div class="hint">Brak zapisanych celów.</div>';
      return;
    }

    container.innerHTML = goals.map((g) => `
      <div class="goal-item">
        <span class="goal-item-name">${escapeHtml(g.name)}</span>
        <div class="goal-item-actions">
          <button class="btn btn-secondary" data-action="edit" data-id="${g.id}" style="font-size:12px;padding:8px 12px;width:auto;">Edytuj</button>
          <button class="btn btn-danger" data-action="delete" data-id="${g.id}" style="font-size:12px;padding:8px;width:auto;">×</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => openGoalModal(btn.dataset.id));
    });
    container.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (confirm('Usunąć ten cel? Zapisane wcześniej raporty pozostaną.')) {
          Storage.deleteGoal(btn.dataset.id);
          pushMetaToCloud('goals');
          renderGoalsList();
          showToast('Usunięto cel');
        }
      });
    });
  }

  function openGoalModal(goalId) {
    editingGoalId = goalId || null;
    const goal = editingGoalId ? Storage.getGoals().find((g) => g.id === editingGoalId) : null;
    document.getElementById('goalModalTitle').textContent = goal ? 'Edytuj cel' : 'Nowy cel';
    document.getElementById('goalName').value = goal ? goal.name : '';
    document.getElementById('goalSystemPrompt').value = goal ? goal.systemPrompt : '';
    document.getElementById('goalFormError').textContent = '';
    document.getElementById('goalModalOverlay').classList.add('active');
  }

  function closeGoalModal() {
    document.getElementById('goalModalOverlay').classList.remove('active');
  }

  function saveGoalFromForm() {
    const name = document.getElementById('goalName').value.trim();
    const systemPrompt = document.getElementById('goalSystemPrompt').value.trim();
    const errorEl = document.getElementById('goalFormError');

    if (!name) { errorEl.textContent = 'Podaj nazwę celu'; return; }
    if (!systemPrompt) { errorEl.textContent = 'Podaj treść system promptu'; return; }

    if (editingGoalId) {
      Storage.updateGoal(editingGoalId, { name, systemPrompt });
    } else {
      Storage.addGoal({ name, systemPrompt });
    }
    pushMetaToCloud('goals');
    closeGoalModal();
    renderGoalsList();
    showToast(editingGoalId ? 'Zapisano zmiany' : 'Cel zapisany');
  }

  // ── Suplementy i leki — zarządzanie listą (zakładka Suplementy) ──

  const SUPP_SCHEDULE_LABELS = {
    daily: 'Codziennie',
    weekdays: 'Wybrane dni',
    everyN: 'Co N dni',
    cycle: 'Cykl'
  };

  function renderSupplementsList() {
    const container = document.getElementById('supplementsList');
    if (!container) return;
    const list = Storage.getSupplements();

    if (list.length === 0) {
      container.innerHTML = '<div class="hint">Brak zapisanych suplementów.</div>';
      return;
    }

    container.innerHTML = list.map((s) => `
      <div class="goal-item">
        <span class="goal-item-name">${escapeHtml(suppLabel(s))}${s.type === 'medication' ? '<span class="supp-type-badge">lek</span>' : ''}${s.active === false ? ' <span class="hint">(pauza)</span>' : ''} — ${SUPP_SCHEDULE_LABELS[s.scheduleType || 'daily']}${s.brand ? ` · ${escapeHtml(s.brand)}` : ''}</span>
        <div class="goal-item-actions">
          <button class="btn btn-secondary" data-action="edit" data-id="${s.id}" style="font-size:12px;padding:8px 12px;width:auto;">Edytuj</button>
          <button class="btn btn-secondary" data-action="share" data-id="${s.id}" style="font-size:12px;padding:8px 12px;width:auto;">Udostępnij</button>
          <button class="btn btn-danger" data-action="delete" data-id="${s.id}" style="font-size:12px;padding:8px;width:auto;">×</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => openSupplementModal(btn.dataset.id));
    });
    container.querySelectorAll('[data-action="share"]').forEach((btn) => {
      btn.addEventListener('click', () => shareSupplementWithPartner(btn.dataset.id));
    });
    container.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (confirm('Usunąć? Historia przyjęć pozostanie.')) {
          Storage.deleteSupplement(btn.dataset.id);
          pushMetaToCloud('supplements');
          renderSupplementsList();
          renderSupplementsSection();
          showToast('Usunięto suplement');
        }
      });
    });
  }

  async function shareSupplementWithPartner(id) {
    if (!window.FirebaseSync || !FirebaseSync.isSignedIn()) {
      showToast('Zaloguj się przez Google w Ustawieniach, aby udostępniać suplementy');
      return;
    }
    const partnerUid = (Storage.getSettings().partnerUid || '').trim();
    if (!partnerUid) {
      showToast('Ustaw UID partnera w Ustawieniach, aby udostępniać suplementy');
      return;
    }
    const supp = Storage.getSupplements().find((s) => s.id === id);
    if (!supp) return;
    try {
      await FirebaseSync.pushSharedSupplement(partnerUid, supp);
      showToast('Udostępniono suplement partnerowi');
    } catch (e) {
      showToast('Błąd udostępniania suplementu');
    }
  }

  function getSuppScheduleType() {
    const active = document.querySelector('#suppScheduleType button.active');
    return active ? active.dataset.schedule : 'daily';
  }

  function updateSuppScheduleRowsVisibility() {
    const type = getSuppScheduleType();
    document.getElementById('suppScheduleDaysRow').hidden = type !== 'weekdays';
    document.getElementById('suppScheduleNRow').hidden = type !== 'everyN';
    document.getElementById('suppCycleRow').hidden = type !== 'cycle';
  }

  function openSupplementModal(suppId) {
    bumpForm('supplement');
    editingSuppId = suppId || null;
    const supp = editingSuppId ? Storage.getSupplements().find((s) => s.id === editingSuppId) : null;
    document.getElementById('suppModalTitle').textContent = supp ? 'Edytuj suplement' : 'Nowy suplement';
    document.getElementById('suppName').value = supp ? supp.name : '';
    document.getElementById('suppDisplayName').value = supp ? (supp.displayName || '') : '';
    document.getElementById('suppDose').value = supp ? (supp.dose || '') : '';
    document.getElementById('suppFatPerDose').value = supp && supp.fatPerDose ? supp.fatPerDose : '';
    document.getElementById('suppNotes').value = supp ? (supp.notes || '') : '';
    const timingVal = supp ? (supp.timing || 'any') : 'morning';
    document.querySelectorAll('#suppTimingSelect button').forEach((b) => {
      b.classList.toggle('active', b.dataset.timing === timingVal);
    });
    const schedVal = supp ? (supp.scheduleType || 'daily') : 'daily';
    document.querySelectorAll('#suppScheduleType button').forEach((b) => {
      b.classList.toggle('active', b.dataset.schedule === schedVal);
    });
    const days = supp && Array.isArray(supp.scheduleDays) ? supp.scheduleDays : [];
    document.querySelectorAll('#suppScheduleDaysRow input[data-dow]').forEach((cb) => {
      cb.checked = days.includes(Number(cb.dataset.dow));
    });
    document.getElementById('suppScheduleN').value = supp && supp.scheduleN != null ? supp.scheduleN : '';
    document.getElementById('suppCycleOn').value = supp && supp.cycleOn != null ? supp.cycleOn : '';
    document.getElementById('suppCycleOff').value = supp && supp.cycleOff != null ? supp.cycleOff : '';
    document.getElementById('suppTimesPerDay').value = supp && supp.timesPerDay > 1 ? supp.timesPerDay : 1;
    document.getElementById('suppActive').checked = supp ? supp.active !== false : true;
    // nowy: domyślnie oglądany dzień, jeśli jest w przeszłości — żeby od razu dało się odhaczyć historię
    const today = toDateStr();
    document.getElementById('suppAnchorDate').value = supp ? (supp.anchorDate || '') : (currentDate < today ? currentDate : today);
    document.getElementById('suppFormError').textContent = '';

    document.getElementById('suppFormSelect').value = supp ? (supp.form || '') : '';
    document.getElementById('suppPackageSize').value = supp && supp.packageSize != null ? supp.packageSize : '';
    document.getElementById('suppBrand').value = supp ? (supp.brand || '') : '';
    document.getElementById('suppInstructions').value = supp ? (supp.instructions || '') : '';
    document.getElementById('suppWarnings').value = supp ? (supp.warnings || '') : '';
    const typeVal = supp ? (supp.type || 'supplement') : 'supplement';
    document.querySelectorAll('#suppTypeSelect button').forEach((b) => {
      b.classList.toggle('active', b.dataset.type === typeVal);
    });
    const ingredients = supp && Array.isArray(supp.ingredients) ? supp.ingredients : [];
    renderSuppIngredientsRows(ingredients);
    document.getElementById('suppIngredientsSection').open = ingredients.length > 0;
    document.getElementById('suppAiButtonsRow').hidden = !!editingSuppId;
    document.getElementById('suppAiStatus').textContent = '';
    document.getElementById('suppAiError').textContent = '';
    document.getElementById('suppSourceHint').hidden = true;
    pendingSuppSource = 'manual';
    pendingSuppServingSize = supp ? (supp.servingSize || '') : '';

    updateSuppScheduleRowsVisibility();
    document.getElementById('suppModalOverlay').classList.add('active');
  }

  function closeSupplementModal() {
    bumpForm('supplement');
    document.getElementById('suppModalOverlay').classList.remove('active');
  }

  function saveSupplementFromForm() {
    const name = document.getElementById('suppName').value.trim();
    const errorEl = document.getElementById('suppFormError');
    if (!name) { errorEl.textContent = 'Podaj nazwę'; return; }

    const scheduleType = getSuppScheduleType();
    const data = {
      name,
      displayName: document.getElementById('suppDisplayName').value.trim(),
      dose: document.getElementById('suppDose').value.trim(),
      fatPerDose: Math.max(0, Number(document.getElementById('suppFatPerDose').value) || 0),
      notes: document.getElementById('suppNotes').value.trim(),
      timing: (document.querySelector('#suppTimingSelect button.active') || {}).dataset?.timing || 'any',
      scheduleType,
      active: document.getElementById('suppActive').checked,
      timesPerDay: Math.max(1, Number(document.getElementById('suppTimesPerDay').value) || 1),
      type: (document.querySelector('#suppTypeSelect button.active') || {}).dataset?.type || 'supplement',
      form: document.getElementById('suppFormSelect').value || '',
      packageSize: document.getElementById('suppPackageSize').value === '' ? null : (Number(document.getElementById('suppPackageSize').value) || null),
      brand: document.getElementById('suppBrand').value.trim(),
      ingredients: collectSuppIngredientsFromForm(),
      instructions: document.getElementById('suppInstructions').value.trim(),
      warnings: document.getElementById('suppWarnings').value.trim(),
      source: pendingSuppSource,
      servingSize: pendingSuppServingSize
    };
    // tylko gdy wpisane — puste pole nie może nadpisać domyślnego anchorDate z addSupplement
    const anchorDate = document.getElementById('suppAnchorDate').value;
    if (anchorDate) data.anchorDate = anchorDate;

    if (scheduleType === 'weekdays') {
      const days = [...document.querySelectorAll('#suppScheduleDaysRow input[data-dow]:checked')].map((cb) => Number(cb.dataset.dow));
      if (days.length === 0) { errorEl.textContent = 'Wybierz przynajmniej jeden dzień tygodnia'; return; }
      data.scheduleDays = days;
    } else if (scheduleType === 'everyN') {
      const n = Number(document.getElementById('suppScheduleN').value);
      if (!n || n < 2) { errorEl.textContent = 'Podaj liczbę dni (minimum 2)'; return; }
      data.scheduleN = n;
    } else if (scheduleType === 'cycle') {
      const on = Number(document.getElementById('suppCycleOn').value);
      const off = Number(document.getElementById('suppCycleOff').value);
      if (!on || on < 1) { errorEl.textContent = 'Podaj liczbę dni brania (minimum 1)'; return; }
      if (off === '' || off < 0 || Number.isNaN(off)) { errorEl.textContent = 'Podaj liczbę dni przerwy (minimum 0)'; return; }
      data.cycleOn = on;
      data.cycleOff = off;
    }

    if (editingSuppId) {
      Storage.updateSupplement(editingSuppId, data);
    } else {
      Storage.addSupplement(data);
    }
    pushMetaToCloud('supplements');
    closeSupplementModal();
    renderSupplementsList();
    renderSupplementsSection();
    showToast(editingSuppId ? 'Zapisano zmiany' : 'Suplement zapisany');
  }

  function fillSuppFormFromAiResult(result) {
    if (result.name) document.getElementById('suppName').value = result.name;
    if (result.brand) document.getElementById('suppBrand').value = result.brand;
    if (result.dose) document.getElementById('suppDose').value = result.dose;
    if (result.type === 'medication' || result.type === 'supplement') {
      document.querySelectorAll('#suppTypeSelect button').forEach((b) => {
        b.classList.toggle('active', b.dataset.type === result.type);
      });
    }
    if (result.form) document.getElementById('suppFormSelect').value = result.form;
    if (result.packageSize != null) document.getElementById('suppPackageSize').value = result.packageSize;
    if (result.instructions) document.getElementById('suppInstructions').value = result.instructions;
    if (result.warnings) document.getElementById('suppWarnings').value = result.warnings;
    if (Array.isArray(result.ingredients) && result.ingredients.length) {
      renderSuppIngredientsRows(result.ingredients);
      document.getElementById('suppIngredientsSection').open = true;
    }
    if (result.suggestedTiming) {
      document.querySelectorAll('#suppTimingSelect button').forEach((b) => {
        b.classList.toggle('active', b.dataset.timing === result.suggestedTiming);
      });
    }
    if (result.note) {
      const notesEl = document.getElementById('suppNotes');
      notesEl.value = notesEl.value ? `${notesEl.value}\n${result.note}` : result.note;
    }
    pendingSuppServingSize = result.servingSize || '';
    document.getElementById('suppSourceHint').hidden = false;
  }

  function showSuppAiError(err) {
    showAiError(err, document.getElementById('suppAiError'), {
      notRecognized: 'Nie rozpoznano produktu — wypełnij dane ręcznie.',
      failed: 'Nie udało się pobrać danych. Wypełnij dane ręcznie.'
    }, closeSupplementModal);
  }

  function setSuppAiButtonsDisabled(disabled) {
    document.getElementById('suppScanLabelBtn').disabled = disabled;
    document.getElementById('suppLookupBtn').disabled = disabled;
  }

  async function handleSuppLabelScan(file) {
    const settings = Storage.getSettings();
    const statusEl = document.getElementById('suppAiStatus');
    const errorEl = document.getElementById('suppAiError');
    errorEl.textContent = '';
    statusEl.textContent = 'Analizuję etykietę...';
    setSuppAiButtonsDisabled(true);
    const isCurrent = formGuard('supplement');

    try {
      const result = await Ocr.analyzeSupplementLabel(file, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';
      fillSuppFormFromAiResult(result);
      pendingSuppSource = 'photo';
      showAiToast('Rozpoznano etykietę — sprawdź dane');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showSuppAiError(err);
    } finally {
      setSuppAiButtonsDisabled(false);
    }
  }

  async function handleSuppLookup() {
    const name = document.getElementById('suppName').value.trim();
    const errorEl = document.getElementById('suppAiError');
    const statusEl = document.getElementById('suppAiStatus');
    errorEl.textContent = '';
    if (!name) { errorEl.textContent = 'Najpierw wpisz nazwę'; return; }

    const settings = Storage.getSettings();
    statusEl.textContent = 'Szukam produktu...';
    setSuppAiButtonsDisabled(true);
    const isCurrent = formGuard('supplement');

    try {
      const result = await Ocr.lookupSupplementByName(name, settings.geminiApiKey);
      if (!isCurrent()) return;
      statusEl.textContent = '';
      fillSuppFormFromAiResult(result);
      pendingSuppSource = 'ai';
      showAiToast('Znaleziono produkt — sprawdź dane');
    } catch (err) {
      if (!isCurrent()) return;
      statusEl.textContent = '';
      showSuppAiError(err);
    } finally {
      setSuppAiButtonsDisabled(false);
    }
  }

  // ── Raport odżywczy (wyniki analizy dnia względem zapisanych celów) ──

  function overallFlag(result) {
    const meals = (result && result.meals) || [];
    if (meals.some((m) => m.flag === 'warning')) return 'warning';
    if (meals.some((m) => m.flag === 'good')) return 'good';
    return 'neutral';
  }

  function flagDot(flag) {
    const f = ['good', 'neutral', 'warning'].includes(flag) ? flag : 'neutral'; // wartość z odpowiedzi AI
    return `<span class="flag-dot flag-${f}"></span>`;
  }

  function renderAnalysisBody(result) {
    if (!result) return '';
    const assumptions = result.assumptions || [];
    const meals = result.meals || [];
    const summary = result.daily_summary || {};
    const gaps = result.data_gaps || [];
    const recommendations = summary.recommendations || [];

    return `
      ${assumptions.length ? `<div class="analysis-block"><strong>Założenia:</strong> ${assumptions.map(escapeHtml).join('; ')}</div>` : ''}
      ${meals.map((m) => `
        <div class="analysis-meal">
          ${flagDot(m.flag)}<strong>${escapeHtml(m.meal_name || '')}</strong>${m.time ? ` · ${escapeHtml(m.time)}` : ''}
          ${m.contribution ? `<div class="analysis-meal-contribution">${escapeHtml(m.contribution)}</div>` : ''}
          ${m.analysis ? `<div class="analysis-meal-text">${escapeHtml(m.analysis)}</div>` : ''}
        </div>
      `).join('')}
      <div class="analysis-block">
        <strong>Podsumowanie dnia</strong>
        ${summary.total_estimate ? `<div>Szacunek: ${escapeHtml(summary.total_estimate)}</div>` : ''}
        ${summary.target ? `<div>Cel: ${escapeHtml(summary.target)}${summary.target_met_pct ? ` (realizacja: ${escapeHtml(summary.target_met_pct)})` : ''}</div>` : ''}
        ${summary.overall_assessment ? `<div style="margin-top:6px;">${escapeHtml(summary.overall_assessment)}</div>` : ''}
        ${recommendations.length ? `<ul class="analysis-recommendations">${recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>` : ''}
      </div>
      ${gaps.length ? `<div class="analysis-block hint">Braki w danych: ${gaps.map(escapeHtml).join('; ')}</div>` : ''}
      ${result.disclaimer ? `<div class="hint" style="margin-top:8px;">${escapeHtml(result.disclaimer)}</div>` : ''}
    `;
  }

  function renderDailyAnalysesSection() {
    const container = document.getElementById('dailyAnalysesSection');
    if (!container) return;
    const results = Storage.getDailyAnalyses(currentDate);

    const listHtml = results.length === 0
      ? '<div class="hint">Brak zapisanych analiz dla tego dnia.</div>'
      : results.map((r) => `
          <div class="analysis-card flag-border-${overallFlag(r.result)}">
            <div class="analysis-card-header" data-action="toggle">
              ${flagDot(overallFlag(r.result))}<span class="analysis-card-title">${escapeHtml(r.goalName)}</span>
              <button class="entry-delete" data-action="delete" data-goal-id="${r.goalId}" aria-label="Usuń raport">×</button>
            </div>
            <div class="analysis-card-body" hidden>${renderAnalysisBody(r.result)}</div>
          </div>
        `).join('');

    container.innerHTML = `
      <div class="section-header-row">
        <h3 class="section-title">Analiza wybranego celu</h3>
        <button class="btn btn-secondary" id="newAnalysisBtn" style="width:auto;padding:8px 14px;font-size:12px;">+ Nowa analiza</button>
      </div>
      <div id="dailyAnalysesList">${listHtml}</div>
    `;

    document.getElementById('newAnalysisBtn').addEventListener('click', () => openGoalPickerModal());

    container.querySelectorAll('[data-action="toggle"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="delete"]')) return;
        const body = el.parentElement.querySelector('.analysis-card-body');
        body.hidden = !body.hidden;
      });
    });
    container.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm('Usunąć ten raport?')) {
          Storage.deleteDailyAnalysis(currentDate, btn.dataset.goalId);
          pushMetaToCloud('dailyAnalyses');
          renderDailyAnalysesSection();
          showToast('Usunięto raport');
        }
      });
    });
  }

  const TIMING_LABELS = { morning: 'Rano', noon: 'Południe', evening: 'Wieczorem', any: 'Dowolna pora' };
  const TIMING_ORDER = ['morning', 'noon', 'evening', 'any'];

  function renderSupplementsView() {
    document.getElementById('suppDateLabel').textContent = formatDateLabel(currentDate);
    renderSupplementsSection();
    renderSupplementsList();
    renderSupplementAnalysesSection();
  }

  function suppLabel(s) {
    return s.displayName || s.name;
  }

  function isValidTimeStr(v) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(v || '');
  }

  // Podmienia span z godziną na <input type="time">, zapisuje raz na change/blur.
  // Escape porzuca zmianę i wraca do renderu bez zapisu.
  function startInlineTimeEdit(timeEl, currentValue, onSave) {
    const input = document.createElement('input');
    input.type = 'time';
    input.className = 'supp-time-input';
    if (isValidTimeStr(currentValue)) input.value = currentValue;
    timeEl.innerHTML = '';
    timeEl.appendChild(input);
    input.focus();
    let done = false;
    function save() {
      if (done) return;
      done = true;
      onSave(input.value);
    }
    input.addEventListener('change', save);
    input.addEventListener('blur', save);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        done = true;
        renderSupplementsSection();
      }
      e.stopPropagation();
    });
    input.addEventListener('click', (e) => e.stopPropagation());
  }

  function renderSupplementsSection() {
    const container = document.getElementById('supplementsSection');
    if (!container) return;

    const allSupps = Storage.getSupplements();
    const logForDate = Storage.getSupplementLogForDate(currentDate);
    const adhoc = logForDate.filter((r) => r.adhoc);
    const timesBySuppId = new Map(
      logForDate.filter((r) => r.suppId).map((r) => [r.suppId, Storage.extractDoseTimes(r)])
    );
    // Planowe na ten dzień + każda pozycja z dawką w logu tego dnia (wstrzymana, usunięta, po zmianie
    // harmonogramu) — historia przyjęć ma być widoczna (decyzja 2026-11-06)
    const planned = allSupps.filter((s) => Storage.isSupplementDueOn(s, currentDate));
    const plannedIds = new Set(planned.map((s) => s.id));
    const offPlan = [...timesBySuppId].filter(([id, times]) => times.length && !plannedIds.has(id))
      .map(([id]) => ({ ...(allSupps.find((s) => s.id === id) || { id, name: '(usunięty suplement)', timing: 'any' }), offPlan: true }));
    const due = [...planned, ...offPlan];

    let itemsHtml = '';
    TIMING_ORDER.forEach((timing) => {
      const group = due.filter((s) => (s.timing || 'any') === timing);
      if (group.length === 0) return;
      itemsHtml += `<div class="supp-group-label">${TIMING_LABELS[timing]}</div>`;
      itemsHtml += group.map((s) => {
        const count = (timesBySuppId.get(s.id) || []).length;
        const target = Number(s.timesPerDay) || 1;
        const taken = count >= target;
        const partial = count > 0 && !taken;
        const countLabel = target > 1 ? `<span class="supp-count">${count}/${target}</span>` : (count > 1 ? `<span class="supp-count">×${count}</span>` : '');
        const initial = suppLabel(s).charAt(0).toUpperCase();
        return `
          <div class="supp-card${taken ? ' taken' : ''}${partial ? ' partial' : ''}" data-supp-id="${s.id}">
            <div class="supp-card-avatar">${escapeHtml(initial)}</div>
            <div class="supp-card-info">
              <div class="supp-card-title">${escapeHtml(suppLabel(s))}${s.dose ? ` <span class="supp-dose">${escapeHtml(s.dose)}</span>` : ''}${countLabel}${s.offPlan ? ' <span class="supp-dose">poza planem</span>' : ''}</div>
            </div>
            <button class="supp-plus-btn" data-action="increment" data-id="${s.id}" aria-label="Dodaj dawkę">+</button>
          </div>`;
      }).join('');
    });

    const adhocHtml = adhoc.map((r) => `
      <div class="supp-card taken adhoc" data-log-key="${r.key}">
        <div class="supp-card-avatar">+</div>
        <div class="supp-card-info">
          <div class="supp-card-title">${escapeHtml(r.name)}${r.time ? ` <span class="supp-dose">${escapeHtml(r.time)}</span>` : ''}</div>
        </div>
        <button class="entry-delete" data-action="delete-adhoc" aria-label="Usuń">×</button>
      </div>`).join('');

    let doseLogHtml = '';
    const doseEntries = [];
    due.forEach((s) => {
      const times = timesBySuppId.get(s.id) || [];
      times.forEach((t, i) => doseEntries.push({ supp: s, time: t, index: i }));
    });
    adhoc.forEach((r) => doseEntries.push({ adhocKey: r.key, name: r.name, time: r.time || '' }));
    doseEntries.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

    if (doseEntries.length > 0) {
      doseLogHtml = `<details class="supp-collapsible">
        <summary class="supp-collapsible-header">Log dawek <span class="supp-collapsible-count">${doseEntries.length}</span></summary>
        ${doseEntries.map((d) => {
          if (d.adhocKey) {
            return `<div class="supp-log-entry adhoc" data-log-key="${d.adhocKey}">
              <span class="supp-log-time">${escapeHtml(d.time) || '—'}</span>
              <span class="supp-log-name">${escapeHtml(d.name)}</span>
              <button class="entry-delete" data-action="delete-adhoc-log" aria-label="Usuń">×</button>
            </div>`;
          }
          return `<div class="supp-log-entry" data-supp-id="${d.supp.id}" data-dose-index="${d.index}">
            <span class="supp-log-time">${escapeHtml(d.time) || '—'}</span>
            <span class="supp-log-name">${escapeHtml(suppLabel(d.supp))}${d.supp.dose ? ` <span class="supp-dose">${escapeHtml(d.supp.dose)}</span>` : ''}</span>
            <button class="entry-delete" data-action="delete-dose" data-supp-id="${d.supp.id}" data-dose-index="${d.index}" aria-label="Usuń">×</button>
          </div>`;
        }).join('')}
      </details>`;
    }

    container.innerHTML = `
      <div class="section-header-row">
        <h3 class="section-title">Suplementy i leki</h3>
      </div>
      ${itemsHtml || '<div class="hint">Brak zaplanowanych na ten dzień.</div>'}
      ${adhocHtml}
      ${doseLogHtml}
    `;

    container.querySelectorAll('.supp-card[data-supp-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="increment"]')) return;
        toggleSupplementCheck(el.dataset.suppId);
      });
    });
    container.querySelectorAll('[data-action="increment"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        incrementSupplementDose(btn.dataset.id);
      });
    });
    container.querySelectorAll('[data-action="delete-adhoc"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        Storage.deleteSupplementLogEntry(btn.closest('.supp-card').dataset.logKey);
        pushMetaToCloud('supplementLog');
        renderSupplementsSection();
      });
    });
    container.querySelectorAll('.supp-log-entry[data-supp-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('.entry-delete')) return;
        if (el.querySelector('.supp-time-input')) return;
        const suppId = el.dataset.suppId;
        const idx = Number(el.dataset.doseIndex);
        const times = Storage.getSupplementDoseTimes(currentDate, suppId);
        const currentTime = times[idx] || '';
        startInlineTimeEdit(el.querySelector('.supp-log-time'), currentTime, (newTime) => {
          Storage.updateSupplementDoseTime(currentDate, suppId, idx, newTime);
          pushMetaToCloud('supplementLog');
          renderSupplementsSection();
        });
      });
    });
    container.querySelectorAll('.supp-log-entry.adhoc').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('.entry-delete')) return;
        if (el.querySelector('.supp-time-input')) return;
        const logKey = el.dataset.logKey;
        const currentTime = el.querySelector('.supp-log-time').textContent.trim();
        startInlineTimeEdit(el.querySelector('.supp-log-time'), currentTime === '—' ? '' : currentTime, (newTime) => {
          Storage.updateSupplementLogEntryTime(logKey, newTime);
          pushMetaToCloud('supplementLog');
          renderSupplementsSection();
        });
      });
    });
    container.querySelectorAll('[data-action="delete-dose"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const suppId = btn.dataset.suppId;
        const idx = Number(btn.dataset.doseIndex);
        Storage.removeSupplementDose(currentDate, suppId, idx);
        pushMetaToCloud('supplementLog');
        renderSupplementsSection();
      });
    });
    container.querySelectorAll('[data-action="delete-adhoc-log"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        Storage.deleteSupplementLogEntry(btn.closest('.supp-log-entry').dataset.logKey);
        pushMetaToCloud('supplementLog');
        renderSupplementsSection();
      });
    });
    renderAdhocSupplementsSection();
    renderDaySummary(); // dawki olejów zmieniają kcal/tłuszcz dnia
  }

  function toggleSupplementCheck(suppId) {
    const supp = Storage.getSupplements().find((s) => s.id === suppId);
    const target = (supp && Number(supp.timesPerDay)) || 1;
    const count = Storage.getSupplementTakenCount(currentDate, suppId);

    if (count >= target) {
      // tap w komplet kasuje wszystkie dawki dnia — z możliwością cofnięcia
      const date = currentDate;
      const prevTimes = Storage.getSupplementDoseTimes(date, suppId);
      Storage.toggleSupplementTaken(date, suppId, nowTimeStr());
      showUndoToast(`Odznaczono: ${escapeHtml(supp ? suppLabel(supp) : '')}`, () => {
        Storage.setSupplementDoseTimes(date, suppId, prevTimes);
        pushMetaToCloud('supplementLog', `${date}__${suppId}`);
        renderSupplementsSection();
      });
    } else if (count === 0) {
      Storage.toggleSupplementTaken(currentDate, suppId, nowTimeStr());
    } else {
      Storage.incrementSupplementDose(currentDate, suppId, nowTimeStr());
    }
    pushMetaToCloud('supplementLog');
    renderSupplementsSection();
  }

  function incrementSupplementDose(suppId) {
    Storage.incrementSupplementDose(currentDate, suppId, nowTimeStr());
    pushMetaToCloud('supplementLog');
    renderSupplementsSection();
  }

  function renderAdhocSupplementsSection() {
    const container = document.getElementById('adhocSupplementsSection');
    if (!container) return;

    const typedName = document.getElementById('adhocNameInput')?.value || ''; // render po syncu nie kasuje wpisywanej nazwy
    const quickItems = Storage.getAdhocQuickItems();
    quickItems.sort((a, b) => (b.usedAt || '').localeCompare(a.usedAt || ''));

    const chipsHtml = quickItems.map((item) => `
      <button class="adhoc-chip" data-adhoc-name="${escapeHtml(item.name)}">
        ${escapeHtml(item.name)}
        <span class="adhoc-chip-delete" data-action="remove-quick" data-name="${escapeHtml(item.name)}" aria-label="Usuń z szybkich">×</span>
      </button>
    `).join('');

    container.innerHTML = `
      <div class="adhoc-section">
        <h3 class="section-title">Leki doraźne</h3>
        <div class="adhoc-input-row">
          <input type="text" id="adhocNameInput" placeholder="np. Ibuprofen 200 mg">
          <button class="btn btn-primary" id="adhocAddBtn">Dodaj</button>
        </div>
        ${quickItems.length ? `<div class="adhoc-chips">${chipsHtml}</div>` : '<div class="hint" style="margin-top:8px;">Dodane leki pojawią się tu jako szybkie przyciski.</div>'}
      </div>
    `;

    const input = document.getElementById('adhocNameInput');
    input.value = typedName;
    const addBtn = document.getElementById('adhocAddBtn');

    function addAdhocFromInput() {
      const name = input.value.trim();
      if (!name) return;
      Storage.addAdhocSupplementLog(currentDate, name, nowTimeStr());
      pushMetaToCloud('supplementLog');
      pushMetaToCloud('adhocQuickItems');
      input.value = '';
      renderSupplementsSection();
      showToast('Zapisano');
    }

    addBtn.addEventListener('click', addAdhocFromInput);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addAdhocFromInput(); }
    });

    container.querySelectorAll('.adhoc-chip').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="remove-quick"]')) return;
        const name = chip.dataset.adhocName;
        Storage.addAdhocSupplementLog(currentDate, name, nowTimeStr());
        pushMetaToCloud('supplementLog');
        pushMetaToCloud('adhocQuickItems');
        renderSupplementsSection();
        showToast(`${name} — zapisano`);
      });
    });

    container.querySelectorAll('[data-action="remove-quick"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        Storage.removeAdhocQuickItem(btn.dataset.name);
        pushMetaToCloud('adhocQuickItems');
        renderAdhocSupplementsSection();
      });
    });
  }

  // ── Analiza AI suplementów (view-suplementy) ──

  const SUPP_ANALYSIS_SCOPES = { day: 'Dzień', week: 'Tydzień', month: 'Miesiąc' };
  const DIET_ANALYSIS_SCOPES = { week: 'Tydzień', month: 'Miesiąc', quarter: 'Kwartał' };
  const DIET_ANALYSIS_MIN_DAYS = { week: 3, month: 7, quarter: 14 };

  function suppListForPrompt() {
    return Storage.getSupplements().filter((s) => s.active !== false).map((s) => {
      const item = {
        // prawdziwa nazwa, nie displayName — pseudonim prywatności uniemożliwiłby wykrycie interakcji
        nazwa: s.name, dawka: s.dose || null, notatki: s.notes || null,
        pora: s.timing || 'any', dawek_dziennie: s.timesPerDay || 1
      };
      if (s.type) item.type = s.type;
      if (Array.isArray(s.ingredients) && s.ingredients.length) item.ingredients = s.ingredients;
      if (s.form) item.form = s.form;
      if (s.instructions) item.instructions = s.instructions;
      return item;
    });
  }

  function shiftDateStr(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  }

  function dateRangeEnding(endDate, days) {
    const arr = [];
    for (let i = days - 1; i >= 0; i--) arr.push(shiftDateStr(endDate, -i));
    return arr;
  }

  function groupAdhocCounts(dates) {
    const counts = {};
    dates.forEach((date) => {
      Storage.getSupplementLogForDate(date).filter((r) => r.adhoc).forEach((r) => {
        const name = (r.name || '').trim();
        if (!name) return;
        const key = name.toLowerCase();
        counts[key] = counts[key] || { nazwa: name, ile_razy: 0 };
        counts[key].ile_razy++;
      });
    });
    return Object.values(counts);
  }

  function mealsForSuppPrompt(date) {
    return Storage.getEntries(date)
      .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
      .map((e) => ({
        nazwa: e.name, godzina: e.time || null,
        kcal: Math.round(Number(e.kcal) || 0),
        bialko_g: Number(e.protein) || 0,
        wegle_g: Number(e.carbs) || 0,
        tluszcz_g: Number(e.fat) || 0
      }));
  }

  // Zwraca { scope, startDate, endDate, periodData, pusty }; daty licz zawsze względem currentDate
  function buildSuppAnalysisPayload(scope) {
    const endDate = currentDate;
    const dorazne30 = groupAdhocCounts(dateRangeEnding(endDate, 30));

    if (scope === 'day') {
      const due = Storage.getSupplements().filter((s) => Storage.isSupplementDueOn(s, endDate));
      // wszystkie przyjęte tego dnia, także poza planem (wstrzymane, zmieniony harmonogram)
      const dawki = Storage.getSupplements()
        .map((s) => ({ nazwa: s.name, godziny: Storage.getSupplementDoseTimes(endDate, s.id) }))
        .filter((d) => d.godziny.length > 0);
      const dorazne = Storage.getSupplementLogForDate(endDate).filter((r) => r.adhoc)
        .map((r) => ({ nazwa: r.name, godzina: r.time || null }));
      const posilki = mealsForSuppPrompt(endDate);
      return {
        scope, startDate: endDate, endDate,
        periodData: { dawki, dorazne, posilki, dorazne_30_dni: dorazne30 },
        pusty: due.length === 0 && dorazne.length === 0 && posilki.length === 0
      };
    }

    const days = scope === 'week' ? 7 : 30;
    const startDate = shiftDateStr(endDate, -(days - 1));
    const range = dateRangeEnding(endDate, days);

    const suplementy = Storage.getSupplements().map((s) => {
      const dueDates = range.filter((d) => Storage.isSupplementDueOn(s, d));
      if (dueDates.length === 0) return null;
      const takenDates = dueDates.filter((d) => Storage.getSupplementTakenCount(d, s.id) > 0);
      const item = { nazwa: s.name, dni_planowych: dueDates.length, dni_wzietych: takenDates.length };
      if (scope === 'week') {
        const allTimes = dueDates.flatMap((d) => Storage.getSupplementDoseTimes(d, s.id)).filter(Boolean);
        item.typowe_godziny = [...new Set(allTimes)].sort();
      } else {
        let maxGap = 0, curGap = 0;
        dueDates.forEach((d) => {
          if (Storage.getSupplementTakenCount(d, s.id) > 0) curGap = 0;
          else { curGap++; maxGap = Math.max(maxGap, curGap); }
        });
        item.najdluzsza_przerwa_dni = maxGap;
      }
      return item;
    }).filter(Boolean);

    const dorazneRange = range.flatMap((d) =>
      Storage.getSupplementLogForDate(d).filter((r) => r.adhoc)
        .map((r) => ({ nazwa: r.name, data: d, godzina: r.time || null }))
    );

    if (scope === 'week') {
      const entriesDays = range.map((d) => Storage.getEntries(d)).filter((e) => e.length > 0);
      const n = entriesDays.length || 1;
      const sum = entriesDays.reduce((acc, dayEntries) => {
        dayEntries.forEach((e) => {
          acc.kcal += Number(e.kcal) || 0;
          acc.protein += Number(e.protein) || 0;
          acc.carbs += Number(e.carbs) || 0;
          acc.fat += Number(e.fat) || 0;
        });
        return acc;
      }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
      const typowePory = [...new Set(entriesDays.flatMap((d) => d.map((e) => e.time).filter(Boolean)))].sort();
      return {
        scope, startDate, endDate,
        periodData: {
          suplementy,
          dorazne: dorazneRange,
          posilki_srednio: {
            kcal: Math.round(sum.kcal / n), bialko_g: Math.round(sum.protein / n),
            wegle_g: Math.round(sum.carbs / n), tluszcz_g: Math.round(sum.fat / n),
            typowe_pory: typowePory
          },
          dorazne_30_dni: dorazne30
        },
        pusty: suplementy.length === 0 && dorazneRange.length === 0 && entriesDays.length === 0
      };
    }

    const doraznezliczone = groupAdhocCounts(range);
    return {
      scope, startDate, endDate,
      periodData: { suplementy, dorazne_zliczone: doraznezliczone, dorazne_30_dni: dorazne30 },
      pusty: suplementy.length === 0 && doraznezliczone.length === 0
    };
  }

  async function runSupplementAnalysis(scope) {
    const apiKey = Storage.getSettings().geminiApiKey;
    const statusEl = document.getElementById('suppAnalysisStatus');
    const errorEl = document.getElementById('suppAnalysisError');
    if (errorEl) errorEl.textContent = '';
    if (!statusEl) return;
    if (!apiKey) { statusEl.textContent = 'Brak klucza Gemini — uzupełnij w Ustawieniach.'; return; }

    const supplements = suppListForPrompt();
    const payload = buildSuppAnalysisPayload(scope);
    if (supplements.length === 0 && payload.pusty) {
      statusEl.textContent = 'Brak danych do analizy.';
      return;
    }

    const cache = Storage.getSuppStaticCache();
    const hasAnyReport = Storage.getSupplementAnalyses().length > 0;
    if (!cache && !hasAnyReport) {
      if (!confirm('Lista suplementów i leków zostanie wysłana do Gemini API (Google). Kontynuować?')) return;
    }

    statusEl.textContent = 'Analizuję…';
    try {
      const parsed = await Ocr.analyzeSupplements(
        scope,
        { supplements, startDate: payload.startDate, endDate: payload.endDate, periodData: payload.periodData },
        Storage.getSettings().healthProfile, !!cache, apiKey
      );

      if (cache) {
        parsed.interactions = cache.interactions;
        parsed.dose_totals = cache.dose_totals;
      } else {
        Storage.saveSuppStaticCache(parsed.interactions, parsed.dose_totals);
      }

      Storage.saveSupplementAnalysis(scope, payload.startDate, payload.endDate, parsed);
      pushMetaToCloud('supplementAnalyses', `${scope}__${payload.endDate}`);
      statusEl.textContent = '';
      renderSupplementAnalysesSection();
      showAiToast('Zapisano raport');
    } catch (e) {
      statusEl.textContent = '';
      if (errorEl) errorEl.textContent = analysisErrorMessage(e.message);
    }
  }

  function suppSeverityBadge(severity) {
    return `<span class="supp-analysis-badge sev-${escapeHtml(severity || 'info')}">${escapeHtml(severity || 'info')}</span>`;
  }

  function suppAnalysisTitle(r) {
    const label = SUPP_ANALYSIS_SCOPES[r.scope] || r.scope;
    if (r.scope === 'day') return `${label} ${r.endDate}`;
    return `${label} ${r.startDate} – ${r.endDate}`;
  }

  function renderSuppAnalysisBody(result) {
    if (!result || typeof result !== 'object') return '<div class="hint">Nie udało się odczytać raportu.</div>';

    const interactions = result.interactions || [];
    const doseTotals = result.dose_totals || [];
    const timingIssues = result.timing_issues || [];
    const compliance = result.compliance || null;
    const adhocPatterns = result.adhoc_patterns || [];
    const recommendations = result.recommendations || [];
    const dataGaps = result.data_gaps || [];

    let html = '';

    if (interactions.length) {
      html += `<div class="analysis-block"><strong>Interakcje</strong>
        ${interactions.map((i) => `
          <div class="supp-analysis-item">
            ${suppSeverityBadge(i.severity)}<span class="supp-analysis-item-title">${escapeHtml((i.items || []).join(' + '))}</span>
            ${i.problem ? `<div class="supp-analysis-item-text">${escapeHtml(i.problem)}</div>` : ''}
            ${i.advice ? `<div class="supp-analysis-item-text">${escapeHtml(i.advice)}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (doseTotals.length) {
      html += `<div class="analysis-block"><strong>Dawki łączne</strong>
        ${doseTotals.map((d) => `
          <div class="supp-analysis-item">
            <span class="supp-analysis-badge status-${escapeHtml(d.status || 'ok')}">${escapeHtml(d.status || 'ok')}</span>
            <span class="supp-analysis-item-title">${escapeHtml(d.substance || '')}</span>
            <div class="supp-analysis-item-text">${escapeHtml(d.daily_total || '')}${d.upper_limit ? ` (limit: ${escapeHtml(d.upper_limit)})` : ''}</div>
            ${d.sources && d.sources.length ? `<div class="supp-analysis-item-text">Źródła: ${escapeHtml(d.sources.join(', '))}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (timingIssues.length) {
      html += `<div class="analysis-block"><strong>Pory przyjmowania</strong>
        ${timingIssues.map((t) => `
          <div class="supp-analysis-item">
            <span class="supp-analysis-item-title">${escapeHtml(t.item || '')}</span>
            ${t.observed ? `<div class="supp-analysis-item-text">${escapeHtml(t.observed)}</div>` : ''}
            ${t.advice ? `<div class="supp-analysis-item-text">${escapeHtml(t.advice)}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (compliance && (compliance.pct || compliance.note)) {
      html += `<div class="analysis-block"><strong>Regularność</strong>
        <div>${escapeHtml(String(compliance.pct != null ? compliance.pct : ''))}${compliance.pct != null ? '%' : ''}</div>
        ${compliance.note ? `<div class="supp-analysis-item-text">${escapeHtml(compliance.note)}</div>` : ''}
      </div>`;
    }

    if (adhocPatterns.length) {
      html += `<div class="analysis-block"><strong>Leki doraźne</strong>
        ${adhocPatterns.map((a) => `
          <div class="supp-analysis-item">
            <span class="supp-analysis-item-title">${escapeHtml(a.name || '')}${a.count ? ` × ${escapeHtml(String(a.count))}` : ''}</span>
            ${a.note ? `<div class="supp-analysis-item-text">${escapeHtml(a.note)}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (result.summary) {
      html += `<div class="analysis-block">${escapeHtml(result.summary)}</div>`;
    }

    if (recommendations.length) {
      html += `<div class="analysis-block"><strong>Zalecenia</strong>
        <ul class="analysis-recommendations">${recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
      </div>`;
    }

    if (dataGaps.length) {
      html += `<div class="analysis-block hint">Braki w danych: ${dataGaps.map(escapeHtml).join('; ')}</div>`;
    }

    html += `<div class="hint" style="margin-top:8px;">${escapeHtml(result.disclaimer || 'To nie jest porada medyczna. W razie wątpliwości skonsultuj się z lekarzem lub farmaceutą.')}</div>`;

    return html;
  }

  function renderSupplementAnalysesSection() {
    const container = document.getElementById('supplementAnalysesSection');
    if (!container) return;

    const reports = Storage.getSupplementAnalyses();
    const listHtml = reports.length === 0
      ? '<div class="hint">Brak zapisanych analiz.</div>'
      : reports.map((r) => `
          <div class="analysis-card">
            <div class="analysis-card-header" data-action="toggle">
              <span class="analysis-card-title">${escapeHtml(suppAnalysisTitle(r))}</span>
              <button class="entry-delete" data-action="delete" data-key="${escapeHtml(r.key)}" aria-label="Usuń raport">×</button>
            </div>
            <div class="analysis-card-body" hidden>${renderSuppAnalysisBody(r.result)}</div>
          </div>
        `).join('');

    container.innerHTML = `
      <div class="section-header-row">
        <h3 class="section-title">Analiza AI</h3>
      </div>
      <div class="supp-analysis-scope-row">
        <button class="btn btn-secondary" data-scope="day">Dzień</button>
        <button class="btn btn-secondary" data-scope="week">Tydzień</button>
        <button class="btn btn-secondary" data-scope="month">Miesiąc</button>
      </div>
      <div id="suppAnalysisStatus" class="hint"></div>
      <div id="suppAnalysisError" class="hint" style="color:var(--danger);"></div>
      <div id="suppAnalysesList">${listHtml}</div>
    `;

    container.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => runSupplementAnalysis(btn.dataset.scope));
    });
    container.querySelectorAll('[data-action="toggle"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="delete"]')) return;
        const body = el.parentElement.querySelector('.analysis-card-body');
        body.hidden = !body.hidden;
      });
    });
    container.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm('Usunąć ten raport?')) {
          Storage.deleteSupplementAnalysis(btn.dataset.key);
          pushMetaToCloud('supplementAnalyses', btn.dataset.key);
          renderSupplementAnalysesSection();
          showToast('Usunięto raport');
        }
      });
    });
  }

  // ── Analiza AI diety (Tydzień/Miesiąc/Kwartał) — trendy wielodniowe i bilans energetyczny ──

  const DIET_DAY_NAMES = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So'];

  function dietDayOfWeek(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return DIET_DAY_NAMES[new Date(y, m - 1, d).getDay()];
  }

  function groupProductCounts(dates, limit) {
    const counts = {};
    dates.forEach((date) => {
      Storage.getEntries(date).forEach((e) => {
        const name = (e.name || '').trim();
        if (!name) return;
        const key = name.toLowerCase();
        counts[key] = counts[key] || { nazwa: name, ile_razy: 0 };
        counts[key].ile_razy++;
      });
    });
    return Object.values(counts).sort((a, b) => b.ile_razy - a.ile_razy).slice(0, limit);
  }

  // Bilans z wagi: nachylenie regresji liniowej ze wszystkich pomiarów (nie pierwszy vs ostatni —
  // pojedynczy pomiar „po wodzie” przestawiał wynik o ±1500 kcal/dzień). Minimum 3 pomiary
  // rozpięte na ≥14 dni; krócej to szum wahań wody.
  const BALANCE_MIN_POINTS = 3;
  const BALANCE_MIN_SPAN_DAYS = 14;

  function buildWeightBalance(pomiaryWagi) {
    if (pomiaryWagi.length < BALANCE_MIN_POINTS) return null;
    const first = pomiaryWagi[0].data;
    const okresPomiaruDni = Storage.daysBetween(first, pomiaryWagi[pomiaryWagi.length - 1].data);
    if (okresPomiaruDni < BALANCE_MIN_SPAN_DAYS) return null;
    const pts = pomiaryWagi.map((p) => ({ t: Storage.daysBetween(first, p.data), kg: Number(p.kg) }));
    const mt = pts.reduce((s, p) => s + p.t, 0) / pts.length;
    const mk = pts.reduce((s, p) => s + p.kg, 0) / pts.length;
    const slope = pts.reduce((s, p) => s + (p.t - mt) * (p.kg - mk), 0) / pts.reduce((s, p) => s + (p.t - mt) ** 2, 0);
    return { slopeKgPerDay: slope, okresPomiaruDni, liczbaPomiarow: pts.length };
  }

  function buildWeekAggregate(weekDates, settings) {
    const summaries = weekDates.map((date) => ({ date, s: Storage.getDailySummary(date) }));
    const full = summaries.filter((d) => isJudgedDay(d.date, settings, d.s)).map((d) => d.s);
    const n = full.length;
    const avg = (key) => (n > 0 ? Math.round(full.reduce((s, d) => s + d[key], 0) / n) : 0);
    return {
      od: weekDates[0], do: weekDates[weekDates.length - 1],
      dni_pelne: n,
      dni_niepelne: summaries.filter((d) => d.s.kcal > 0).length - n,
      sr_kcal: avg('kcal'), sr_bialko_g: avg('protein'), sr_wegle_g: avg('carbs'),
      sr_tluszcz_g: avg('fat'), sr_blonnik_g: avg('fiber')
    };
  }

  // Wiersz dnia dla AI: dzień w toku i niepełny jawnie oznaczone, żeby AI nie brało ich za „dzień odstający”
  function dietDayRow(date, summary, settings, withMeals) {
    if (!(summary.kcal > 0)) return { data: date, dzien_tygodnia: dietDayOfWeek(date), brak_wpisow: true };
    const row = {
      data: date, dzien_tygodnia: dietDayOfWeek(date),
      kcal: Math.round(summary.kcal), bialko_g: Math.round(summary.protein),
      wegle_g: Math.round(summary.carbs), tluszcz_g: Math.round(summary.fat), blonnik_g: Math.round(summary.fiber)
    };
    if (date === toDateStr(new Date())) row.dzien_w_toku = true;
    else if (!isJudgedDay(date, settings, summary)) row.niepelny = true;
    if (withMeals) row.posilki = Storage.getEntries(date).map((e) => e.name);
    return row;
  }

  // Zwraca { scope, startDate, endDate, cele, periodData, dniZWpisami }; daty licz zawsze względem currentDate
  function buildDietAnalysisPayload(scope) {
    const endDate = currentDate;
    const days = { week: 7, month: 30, quarter: 90 }[scope];
    const startDate = shiftDateStr(endDate, -(days - 1));
    const range = dateRangeEnding(endDate, days);

    const settings = Storage.getSettings();
    const cele = {
      kcal: settings.kcalGoal, bialko_g: settings.proteinGoal,
      wegle_g: settings.carbsGoal, tluszcz_g: settings.fatGoal, blonnik_g: settings.fiberGoal,
      tryb_celu: { cut: 'redukcja (deficyt kaloryczny)', maintain: 'utrzymanie wagi', bulk: 'masa (nadwyżka kaloryczna)' }[settings.goalMode] || 'redukcja (deficyt kaloryczny)'
    };
    // Cele zmienione w trakcie okresu — AI ma oceniać dni wg celu obowiązującego wtedy
    const goalChanges = (Array.isArray(settings.goalHistory) ? settings.goalHistory : [])
      .filter((h, i) => i > 0 && h.date >= startDate && h.date <= endDate)
      .map((h) => ({ od: h.date, kcal: h.kcalGoal, bialko_g: h.proteinGoal, wegle_g: h.carbsGoal, tluszcz_g: h.fatGoal }));
    if (goalChanges.length) {
      cele.obowiazujace_przed_zmianami = (({ kcalGoal, proteinGoal, carbsGoal, fatGoal }) =>
        ({ kcal: kcalGoal, bialko_g: proteinGoal, wegle_g: carbsGoal, tluszcz_g: fatGoal }))(goalsOnDate(shiftDateStr(startDate, -1), settings));
      cele.zmiany_w_okresie = goalChanges;
    }

    const allWeights = Storage.getWeightHistory();
    const weightsInRange = allWeights.filter((w) => w.date >= startDate && w.date <= endDate);
    // Pomiar sprzed okresu tylko, jeśli jest najwyżej tydzień wcześniej — starszy mieszałby zmianę
    // wagi z innego okresu ze spożyciem z tego
    const baseline = allWeights.filter((w) => w.date < startDate && w.date >= shiftDateStr(startDate, -7))
      .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
    const pomiary_wagi = [...(baseline ? [baseline] : []), ...weightsInRange].map((w) => {
      const rec = { data: w.date, kg: w.kg };
      if (w.smm != null) rec.smm = w.smm;
      if (w.bf != null) rec.bf = w.bf;
      return rec;
    });

    const dayEntries = range.map((date) => ({ date, summary: Storage.getDailySummary(date) }));
    const fullDays = dayEntries.filter((d) => isJudgedDay(d.date, settings, d.summary));
    const dniPelne = fullDays.length;
    const srKcalDniPelnych = dniPelne > 0
      ? Math.round(fullDays.reduce((s, d) => s + d.summary.kcal, 0) / dniPelne)
      : 0;

    let bilans_wstepny = null;
    const balance = buildWeightBalance(pomiary_wagi);
    if (balance && dniPelne > 0) {
      // dodatni = deficyt (chudnięcie), ujemny = nadwyżka; TDEE = spożycie + deficyt
      const deficyt = Math.round(-balance.slopeKgPerDay * 7700);
      bilans_wstepny = {
        zmiana_wagi_kg: Math.round(balance.slopeKgPerDay * balance.okresPomiaruDni * 10) / 10,
        szacowany_deficyt_dzienny: deficyt,
        szacowana_tdee: srKcalDniPelnych + deficyt,
        okres_pomiaru_dni: balance.okresPomiaruDni,
        metoda: `trend (regresja liniowa) z ${balance.liczbaPomiarow} pomiarów`,
        sr_kcal_dni_pelnych: srKcalDniPelnych,
        dni_pelne: dniPelne,
        dni_okresu: days
      };
    }

    let periodData;
    if (scope === 'week') {
      const dni = dayEntries.map(({ date, summary }) => dietDayRow(date, summary, settings, true));
      periodData = { dni, pomiary_wagi, bilans_wstepny };
    } else if (scope === 'month') {
      const dni = dayEntries.map(({ date, summary }) => dietDayRow(date, summary, settings, false));
      periodData = { dni, najczestsze_produkty: groupProductCounts(range, 10), pomiary_wagi, bilans_wstepny };
    } else {
      const tygodnie = [];
      for (let i = 0; i < range.length; i += 7) tygodnie.push(buildWeekAggregate(range.slice(i, i + 7), settings));
      periodData = { tygodnie, najczestsze_produkty: groupProductCounts(range, 15), pomiary_wagi, bilans_wstepny };
    }
    const pomiary_inbody = Storage.getInbodyHistory().filter((p) => p.date >= startDate && p.date <= endDate)
      .map(({ date, ...rest }) => ({ data: date, ...rest }));
    if (pomiary_inbody.length) {
      periodData.pomiary_inbody = pomiary_inbody;
      periodData.uwaga_o_urzadzeniach = 'pomiary_wagi (waga domowa) i pomiary_inbody (analizator InBody) to różne urządzenia: kg są porównywalne, ale smm i bf NIE — trend składu ciała oceniaj osobno w każdej serii, nigdy między seriami; InBody jest bardziej wiarygodne';
    }
    const obwod_pasa = Storage.getWaistHistory().filter((p) => p.date >= startDate && p.date <= endDate)
      .map((p) => ({ data: p.date, cm: p.waist }));
    if (obwod_pasa.length) {
      periodData.obwod_pasa = obwod_pasa;
      periodData.uwaga_o_pasie = 'pomiary poranne; różnice do ok. 1 cm mieszczą się w błędzie pomiaru — nie wyciągaj z nich wniosków';
    }
    periodData.definicja_dnia_pelnego = 'dzień miniony z ≥50% celu kcal; dni "niepelny" i "dzien_w_toku" nie są reprezentatywne — nie oceniaj ich jak pełnych dni';

    return { scope, startDate, endDate, cele, periodData, dniPelne };
  }

  async function runDietAnalysis(scope) {
    const apiKey = Storage.getSettings().geminiApiKey;
    const statusEl = document.getElementById('dietAnalysisStatus');
    const errorEl = document.getElementById('dietAnalysisError');
    if (errorEl) errorEl.textContent = '';
    if (!statusEl) return;
    if (!apiKey) { statusEl.textContent = 'Brak klucza Gemini — uzupełnij w Ustawieniach.'; return; }

    const payload = buildDietAnalysisPayload(scope);
    const minDays = DIET_ANALYSIS_MIN_DAYS[scope];
    if (payload.dniPelne < minDays) {
      statusEl.textContent = `Za mało danych — dni pełnych (≥50% celu kcal): ${payload.dniPelne} (minimum ${minDays}).`;
      return;
    }

    if (Storage.getDietAnalyses().length === 0) {
      if (!confirm('Podsumowania posiłków, pomiary wagi i cele zostaną wysłane do Gemini API (Google). Kontynuować?')) return;
    }

    statusEl.textContent = 'Analizuję…';
    try {
      const parsed = await Ocr.analyzeDiet(
        scope,
        { startDate: payload.startDate, endDate: payload.endDate, cele: payload.cele, periodData: payload.periodData },
        Storage.getSettings().healthProfile, apiKey
      );

      Storage.saveDietAnalysis(scope, payload.startDate, payload.endDate, parsed);
      pushMetaToCloud('dietAnalyses', `${scope}__${payload.endDate}`);
      statusEl.textContent = '';
      renderDietAnalysesSection();
      showAiToast('Zapisano raport');
    } catch (e) {
      statusEl.textContent = '';
      if (errorEl) {
        errorEl.textContent = e.message === 'NOT_RECOGNIZED'
          ? 'AI uznało, że danych jest za mało do rzetelnej analizy.'
          : analysisErrorMessage(e.message);
      }
    }
  }

  function dietAnalysisTitle(r) {
    const label = DIET_ANALYSIS_SCOPES[r.scope] || r.scope;
    return `${label} ${r.startDate} – ${r.endDate}`;
  }

  function renderDietAnalysisBody(result) {
    if (!result || typeof result !== 'object') return '<div class="hint">Nie udało się odczytać raportu.</div>';

    const balance = result.weight_energy_balance || null;
    const macroReview = result.macro_review || [];
    const patterns = result.patterns || [];
    const recommendations = result.recommendations || [];
    const dataGaps = result.data_gaps || [];

    let html = '';

    if (result.summary) {
      html += `<div class="analysis-block">${escapeHtml(result.summary)}</div>`;
    }

    if (balance) {
      html += `<div class="analysis-block"><strong>Bilans energetyczny</strong>
        <div class="week-stats">
          <div class="week-stat"><div class="value">${escapeHtml(String(balance.zmiana_wagi_kg ?? '—'))} kg</div><div class="label">zmiana wagi</div></div>
          <div class="week-stat"><div class="value">${escapeHtml(String(balance.szacowana_tdee ?? '—'))}</div><div class="label">szac. TDEE</div></div>
          <div class="week-stat"><div class="value">${escapeHtml(String(balance.szacowany_deficyt_dzienny ?? '—'))}</div><div class="label">deficyt/dzień</div></div>
        </div>
        ${balance.ocena ? `<div style="margin-top:8px;">${suppSeverityBadge(balance.ocena)}</div>` : ''}
        ${balance.note ? `<div class="supp-analysis-item-text">${escapeHtml(balance.note)}</div>` : ''}
      </div>`;
    }

    if (macroReview.length) {
      html += `<div class="analysis-block"><strong>Makroskładniki</strong>
        ${macroReview.map((m) => `
          <div class="supp-analysis-item">
            <span class="supp-analysis-badge status-${escapeHtml(m.status || 'ok')}">${escapeHtml(m.status || 'ok')}</span>
            <span class="supp-analysis-item-title">${escapeHtml(m.skladnik || '')}</span>
            <div class="supp-analysis-item-text">${escapeHtml(String(m.srednio ?? ''))} vs cel ${escapeHtml(String(m.cel ?? ''))}</div>
            ${m.note ? `<div class="supp-analysis-item-text">${escapeHtml(m.note)}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (patterns.length) {
      html += `<div class="analysis-block"><strong>Wzorce</strong>
        ${patterns.map((p) => `
          <div class="supp-analysis-item">
            ${suppSeverityBadge(p.severity)}<span class="supp-analysis-item-title">${escapeHtml(p.observation || '')}</span>
            ${p.note ? `<div class="supp-analysis-item-text">${escapeHtml(p.note)}</div>` : ''}
          </div>
        `).join('')}
      </div>`;
    }

    if (recommendations.length) {
      html += `<div class="analysis-block"><strong>Zalecenia</strong>
        <ul class="analysis-recommendations">${recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
      </div>`;
    }

    if (dataGaps.length) {
      html += `<div class="analysis-block hint">Braki w danych: ${dataGaps.map(escapeHtml).join('; ')}</div>`;
    }

    html += `<div class="hint" style="margin-top:8px;">${escapeHtml(result.disclaimer || 'To nie jest porada medyczna ani dietetyczna.')}</div>`;

    return html;
  }

  function renderDietAnalysesSection() {
    const container = document.getElementById('dietAnalysesSection');
    if (!container) return;

    const reports = Storage.getDietAnalyses();
    const listHtml = reports.length === 0
      ? '<div class="hint">Brak zapisanych analiz.</div>'
      : reports.map((r) => `
          <div class="analysis-card">
            <div class="analysis-card-header" data-action="toggle">
              <span class="analysis-card-title">${escapeHtml(dietAnalysisTitle(r))}</span>
              <button class="entry-delete" data-action="delete" data-key="${escapeHtml(r.key)}" aria-label="Usuń raport">×</button>
            </div>
            <div class="analysis-card-body" hidden>${renderDietAnalysisBody(r.result)}</div>
          </div>
        `).join('');

    container.innerHTML = `
      <div class="section-header-row">
        <h3 class="section-title">Analiza wszystkich celów</h3>
      </div>
      <div class="supp-analysis-scope-row">
        <button class="btn btn-secondary" data-scope="week">Tydzień</button>
        <button class="btn btn-secondary" data-scope="month">Miesiąc</button>
        <button class="btn btn-secondary" data-scope="quarter">Kwartał</button>
      </div>
      <div id="dietAnalysisStatus" class="hint"></div>
      <div id="dietAnalysisError" class="hint" style="color:var(--danger);"></div>
      <div id="dietAnalysesList">${listHtml}</div>
    `;

    container.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => runDietAnalysis(btn.dataset.scope));
    });
    container.querySelectorAll('[data-action="toggle"]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="delete"]')) return;
        const body = el.parentElement.querySelector('.analysis-card-body');
        body.hidden = !body.hidden;
      });
    });
    container.querySelectorAll('[data-action="delete"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm('Usunąć ten raport?')) {
          Storage.deleteDietAnalysis(btn.dataset.key);
          pushMetaToCloud('dietAnalyses', btn.dataset.key);
          renderDietAnalysesSection();
          showToast('Usunięto raport');
        }
      });
    });
  }

  function openGoalPickerModal() {
    const goals = Storage.getGoals();
    const container = document.getElementById('analysisGoalPickerList');

    if (goals.length === 0) {
      container.innerHTML = '<div class="hint">Brak zapisanych celów. Dodaj cel w Ustawieniach → Cele analizy dnia.</div>';
    } else {
      container.innerHTML = goals.map((g) => `<button type="button" class="btn scan-btn" data-goal-id="${g.id}">${escapeHtml(g.name)}</button>`).join('');
      container.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => runGoalAnalysis(btn.dataset.goalId));
      });
    }

    document.getElementById('analysisGoalPickerStatus').textContent = '';
    document.getElementById('analysisGoalPickerError').textContent = '';
    document.getElementById('analysisGoalPickerOverlay').classList.add('active');
  }

  function closeGoalPickerModal() {
    document.getElementById('analysisGoalPickerOverlay').classList.remove('active');
  }

  function analysisErrorMessage(code) {
    return aiErrorText({ message: code }, {
      notRecognized: 'AI nie było w stanie przeanalizować danych z tego dnia pod kątem tego celu.',
      failed: code === 'API_ERROR' ? 'Błąd API Gemini. Spróbuj ponownie.' : 'Nie udało się wykonać analizy.'
    });
  }

  async function runGoalAnalysis(goalId) {
    const goal = Storage.getGoals().find((g) => g.id === goalId);
    if (!goal) return;

    const date = currentDate; // w trakcie analizy użytkownik może przejść na inny dzień
    const entries = Storage.getEntries(date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const errorEl = document.getElementById('analysisGoalPickerError');
    const statusEl = document.getElementById('analysisGoalPickerStatus');
    errorEl.textContent = '';

    if (entries.length === 0) {
      errorEl.textContent = 'Brak wpisów w tym dniu do analizy.';
      return;
    }

    const mealsForPrompt = entries.map((e) => ({
      nazwa: e.name,
      gramatura: e.grams || null,
      posilek: (MEALS.find((m) => m.key === (e.meal || mealFromTime(e.time))) || {}).label || null,
      godzina: e.time || null,
      kcal: Math.round(Number(e.kcal) || 0),
      bialko_g: Number(e.protein) || 0,
      wegle_g: Number(e.carbs) || 0,
      tluszcz_g: Number(e.fat) || 0,
      blonnik_g: Number(e.fiber) || 0
    }));

    const apiKey = Storage.getSettings().geminiApiKey;
    const healthProfile = Storage.getSettings().healthProfile;
    statusEl.textContent = 'Analizuję dzień...';

    try {
      const result = await Ocr.analyzeDayAgainstGoal(date, mealsForPrompt, goal.systemPrompt, healthProfile, apiKey,
        date === toDateStr(new Date()));
      Storage.saveDailyAnalysis(date, goal.id, goal.name, result);
      pushMetaToCloud('dailyAnalyses', date);
      showAiToast('Zapisano raport');
      if (date !== currentDate) return; // okno może być już otwarte dla innego dnia
      statusEl.textContent = '';
      closeGoalPickerModal();
      renderDailyAnalysesSection();
    } catch (e) {
      if (date !== currentDate) return;
      statusEl.textContent = '';
      errorEl.textContent = analysisErrorMessage(e.message);
    }
  }

  function exportDataToFile() {
    const data = Storage.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = toDateStr(new Date());
    a.href = url;
    a.download = `licznik-kalorii-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Wyeksportowano dane');
  }

  // ── Eksport podsumowania żywieniowego (Markdown) — dla zewnętrznej aplikacji ──
  // Celowo bez pól meal/time (kategorie i godziny są nierzetelne) i bez błonnika.

  const SUMMARY_FAT_ENTRY_G = 20;
  const GOAL_MODE_LABELS = { cut: 'redukcja', maintain: 'utrzymanie', bulk: 'masa' };
  const SUMMARY_MACROS = [
    { key: 'kcal', goalKey: 'kcalGoal', yaml: 'kcal' },
    { key: 'protein', goalKey: 'proteinGoal', yaml: 'bialko_g' },
    { key: 'fat', goalKey: 'fatGoal', yaml: 'tluszcz_g' },
    { key: 'carbs', goalKey: 'carbsGoal', yaml: 'wegle_g' }
  ];

  function previousMonthRange(now = new Date()) {
    return {
      from: toDateStr(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      to: toDateStr(new Date(now.getFullYear(), now.getMonth(), 0))
    };
  }

  function isoWeekLabel(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + 4 - (dt.getUTCDay() || 7)); // czwartek tego tygodnia
    const week = Math.ceil(((dt - Date.UTC(dt.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  function buildNutritionSummary(from, to, note, now = new Date()) {
    const settings = Storage.getSettings();
    const history = Array.isArray(settings.goalHistory) ? settings.goalHistory : [];
    const historyStart = history.length ? history[0].date : null;
    const goalsOn = (date) => goalsOnDate(date, settings);

    const kc = (n) => String(Math.round(n));
    const gr = (n) => (Math.round(n * 10) / 10).toFixed(1);
    const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
    const fmt = (key, n) => (n == null ? '—' : key === 'kcal' ? kc(n) : gr(n));
    const avg = (list, fn) => (list.length ? list.reduce((s, x) => s + fn(x), 0) / list.length : null);

    const todayStr = toDateStr(now);
    const days = [];
    for (let date = from; date <= to; date = shiftDateStr(date, 1)) {
      const entries = Storage.getEntries(date);
      const sum = Storage.getDailySummary(date); // z olejami z suplementów, jak w aplikacji
      const dow = new Date(date + 'T00:00:00').getDay();
      days.push({
        date, entries, sum, dow,
        inProgress: date === todayStr,
        // ta sama reguła co w aplikacji: miniony dzień z ≥50% celu kcal obowiązującego tego dnia
        complete: date < todayStr && sum.kcal > 0 && sum.kcal >= LOGGED_DAY_SHARE * (Number(goalsOn(date).kcalGoal) || 0)
      });
    }
    const logged = days.filter((d) => d.entries.length);
    const full = days.filter((d) => d.complete);
    const avgOf = (list) => Object.fromEntries(SUMMARY_MACROS.map((m) => [m.key, avg(list, (d) => d.sum[m.key])]));
    const fullAvg = avgOf(full);
    const modeLabel = GOAL_MODE_LABELS[settings.goalMode] || settings.goalMode;
    const incompleteDef = `<${Math.round(LOGGED_DAY_SHARE * 100)}% celu kcal obowiązującego tego dnia albo dzień w toku`;
    const out = [];

    // 0. YAML front matter
    out.push('---', `zakres_od: ${from}`, `zakres_do: ${to}`, `data_eksportu: ${toDateStr(now)}`,
      `dni_w_zakresie: ${days.length}`, `dni_zalogowane: ${logged.length}`, `dni_pelne: ${full.length}`,
      `dni_niepelne: ${logged.length - full.length}`, `dni_bez_wpisow: ${days.length - logged.length}`,
      `definicja_dnia_niepelnego: "${incompleteDef}"`, `tryb_celu: ${settings.goalMode}`, 'cele:');
    SUMMARY_MACROS.forEach((m) => out.push(`  ${m.yaml}: ${Number(settings[m.goalKey]) || 0}`));
    out.push('srednie_dni_pelnych:');
    SUMMARY_MACROS.forEach((m) => out.push(`  ${m.yaml}: ${fullAvg[m.key] == null ? 'null' : fmt(m.key, fullAvg[m.key])}`));
    out.push('---', '');

    // 1. Nagłówek
    out.push(`# Podsumowanie żywieniowe ${from} – ${to}`, '',
      `- Data eksportu: ${toDateStr(now)}`,
      `- Dni w zakresie: ${days.length} (zalogowane ${logged.length}: pełne ${full.length}, niepełne ${logged.length - full.length}; bez żadnego wpisu ${days.length - logged.length})`,
      `- Dzień niepełny: ${incompleteDef} — widoczny w tabeli dziennej, wykluczony ze średnich`,
      `- Tryb celu: ${modeLabel}`,
      `- Średnie z dni pełnych: ${fmt('kcal', fullAvg.kcal)} kcal · B ${fmt('protein', fullAvg.protein)} g · T ${fmt('fat', fullAvg.fat)} g · W ${fmt('carbs', fullAvg.carbs)} g`, '');

    // 2. Cele
    out.push('## Cele', '', `Aktualne: ${settings.kcalGoal} kcal · B ${settings.proteinGoal} g · T ${settings.fatGoal} g · W ${settings.carbsGoal} g`, '');
    if (!historyStart || historyStart > from) {
      out.push(historyStart
        ? `_Historia celów niedostępna przed ${historyStart} — dla wcześniejszych dni % realizacji liczony względem celów aktualnych._`
        : '_Historia celów niedostępna (zapisywana od pierwszego zapisu Ustawień) — % realizacji liczony względem celów aktualnych._', '');
    }
    const labels = { kcalGoal: 'kcal', proteinGoal: 'białko', fatGoal: 'tłuszcz', carbsGoal: 'węgle' };
    const changes = [];
    history.forEach((h, i) => {
      if (i === 0 || h.date < from || h.date > to) return;
      const diff = HISTORY_GOAL_KEYS.filter((k) => h[k] !== history[i - 1][k])
        .map((k) => `${labels[k]} ${history[i - 1][k]}→${h[k]}`);
      if (diff.length) changes.push(`- ${h.date}: ${diff.join(', ')}`);
    });
    out.push(...(changes.length ? changes : ['Brak zmian celów w zakresie.']), '');

    // 3. Tabela dzienna
    out.push('## Dni', '', '| Data | Dzień | kcal | Białko | Tłuszcz | Węgle | Wpisy | Flaga |', '|---|---|---:|---:|---:|---:|---:|---|');
    days.forEach((d) => {
      const flag = d.complete ? '' : d.inProgress && d.entries.length ? 'w toku' : d.entries.length ? 'niepełny' : 'brak wpisów';
      out.push(`| ${d.date} | ${DIET_DAY_NAMES[d.dow]} | ${kc(d.sum.kcal)} | ${gr(d.sum.protein)} | ${gr(d.sum.fat)} | ${gr(d.sum.carbs)} | ${d.entries.length} | ${flag} |`);
    });
    out.push('');

    // 4. Średnie tygodniowe (ISO) — tylko dni pełne
    const weeks = new Map();
    days.forEach((d) => {
      const w = isoWeekLabel(d.date);
      if (!weeks.has(w)) weeks.set(w, []);
      if (d.complete) weeks.get(w).push(d);
    });
    out.push('## Średnie tygodniowe (tydzień ISO, dni pełne)', '',
      '| Tydzień | Dni pełne | kcal | Białko | Tłuszcz | Węgle | % kcal | % B | % T | % W | Dni B ≥ cel | Dni T ≤ cel |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    weeks.forEach((list, w) => {
      const a = avgOf(list);
      const pct = SUMMARY_MACROS.map((m) => {
        const p = avg(list, (d) => (Number(goalsOn(d.date)[m.goalKey]) ? d.sum[m.key] / goalsOn(d.date)[m.goalKey] * 100 : 0));
        return p == null ? '—' : `${Math.round(p)}%`;
      });
      const proteinOk = list.filter((d) => d.sum.protein >= (Number(goalsOn(d.date).proteinGoal) || 0)).length;
      const fatOk = list.filter((d) => d.sum.fat <= (Number(goalsOn(d.date).fatGoal) || 0)).length;
      out.push(`| ${w} | ${list.length} | ${fmt('kcal', a.kcal)} | ${fmt('protein', a.protein)} | ${fmt('fat', a.fat)} | ${fmt('carbs', a.carbs)} | ${pct.join(' | ')} | ${proteinOk}/${list.length} | ${fatOk}/${list.length} |`);
    });
    out.push('');

    // 5. Dni robocze vs weekend
    out.push('## Dni robocze vs weekend (dni pełne)', '', '| Okres | Dni | kcal | Białko | Tłuszcz | Węgle |', '|---|---:|---:|---:|---:|---:|');
    [['Pon–pt', full.filter((d) => d.dow >= 1 && d.dow <= 5)], ['Sob–ndz', full.filter((d) => d.dow === 0 || d.dow === 6)]].forEach(([label, list]) => {
      const a = avgOf(list);
      out.push(`| ${label} | ${list.length} | ${fmt('kcal', a.kcal)} | ${fmt('protein', a.protein)} | ${fmt('fat', a.fat)} | ${fmt('carbs', a.carbs)} |`);
    });
    out.push('');

    // 6. Top 15 produktów (wszystkie zalogowane dni)
    const products = new Map();
    logged.forEach((d) => d.entries.forEach((e) => {
      const key = (e.name || '').trim().toLowerCase();
      if (!key) return;
      const p = products.get(key) || { name: e.name.trim(), count: 0, protein: 0, fat: 0 };
      p.count++;
      p.protein += Number(e.protein) || 0;
      p.fat += Number(e.fat) || 0;
      products.set(key, p);
    }));
    const top = [...products.values()].sort((a, b) => b.count - a.count || b.protein - a.protein).slice(0, 15);
    out.push('## Top 15 produktów (wszystkie zalogowane dni)', '', '| Nazwa | Wystąpienia | Suma białka (g) | Suma tłuszczu (g) |', '|---|---:|---:|---:|');
    top.forEach((p) => out.push(`| ${cell(p.name)} | ${p.count} | ${gr(p.protein)} | ${gr(p.fat)} |`));
    if (!top.length) out.push('| — | 0 | 0.0 | 0.0 |');
    out.push('');

    // 7. Wpisy tłuste
    const fatty = [];
    logged.forEach((d) => d.entries.forEach((e) => {
      if ((Number(e.fat) || 0) >= SUMMARY_FAT_ENTRY_G) fatty.push({ date: d.date, e });
    }));
    out.push(`## Wpisy z ≥${SUMMARY_FAT_ENTRY_G} g tłuszczu`, '');
    if (fatty.length) {
      out.push('| Data | Nazwa | Gramatura | Tłuszcz (g) |', '|---|---|---:|---:|');
      fatty.forEach(({ date, e }) => out.push(`| ${date} | ${cell(e.name || '')} | ${e.grams ? `${e.grams} g` : '—'} | ${gr(Number(e.fat))} |`));
    } else {
      out.push('Brak.');
    }
    out.push('');

    // 8. Waga
    const weights = Storage.getWeightHistory().filter((w) => w.date >= from && w.date <= to);
    out.push('## Waga', '');
    if (weights.length) {
      out.push('| Data | kg | SMM (kg) | BF% |', '|---|---:|---:|---:|');
      weights.forEach((w) => out.push(`| ${w.date} | ${gr(Number(w.kg))} | ${w.smm == null ? '—' : gr(w.smm)} | ${w.bf == null ? '—' : gr(w.bf)} |`));
      const delta = Number(weights[weights.length - 1].kg) - Number(weights[0].kg);
      out.push('', `Zmiana: ${delta > 0 ? '+' : ''}${gr(delta)} kg (${weights[0].date} → ${weights[weights.length - 1].date})`);
    } else {
      out.push('Brak pomiarów w zakresie.');
    }
    out.push('');
    const inbody = Storage.getInbodyHistory().filter((p) => p.date >= from && p.date <= to);
    if (inbody.length) {
      out.push('### InBody (inne urządzenie — SMM i BF% nieporównywalne z tabelą wyżej)', '', '| Data | kg | SMM (kg) | BF% |', '|---|---:|---:|---:|');
      inbody.forEach((p) => out.push(`| ${p.date} | ${gr(p.kg)} | ${p.smm == null ? '—' : gr(p.smm)} | ${p.bf == null ? '—' : gr(p.bf)} |`));
      out.push('');
    }

    const waist = Storage.getWaistHistory().filter((p) => p.date >= from && p.date <= to);
    if (waist.length) {
      out.push('### Obwód pasa (rano)', '', '| Data | cm |', '|---|---:|');
      waist.forEach((p) => out.push(`| ${p.date} | ${gr(p.waist)} |`));
      out.push('');
    }

    // 9. Suplementy
    const supps = new Map(Storage.getRawSupplements().map((s) => [s.id, s]));
    const suppDays = new Map();
    days.forEach((d) => Storage.getSupplementLogForDate(d.date).forEach((r) => {
      let key, name, dose = '';
      if (r.adhoc) {
        name = (r.name || '').trim();
        key = 'adhoc:' + name.toLowerCase();
      } else {
        if (!Storage.extractDoseTimes(r).length) return;
        const s = supps.get(r.suppId);
        key = r.suppId;
        name = s && !s.deleted ? s.name : '(usunięty suplement)';
        dose = (s && s.dose) || '';
      }
      if (!name) return;
      const rec = suppDays.get(key) || { name, dose, dates: new Set() };
      rec.dates.add(d.date);
      suppDays.set(key, rec);
    }));
    out.push('## Suplementy', '');
    if (suppDays.size) {
      out.push('| Nazwa | Dni przyjęcia | Dawka |', '|---|---:|---|');
      [...suppDays.values()].sort((a, b) => b.dates.size - a.dates.size)
        .forEach((s) => out.push(`| ${cell(s.name)} | ${s.dates.size} | ${s.dose ? cell(s.dose) : '—'} |`));
    } else {
      out.push('Brak przyjęć w zakresie.');
    }
    out.push('');

    // 10. Notatka
    out.push('## Notatka', '', note.trim() || '—', '');
    return out.join('\n');
  }

  function openSummaryExportModal() {
    const range = previousMonthRange();
    document.getElementById('summaryFrom').value = range.from;
    document.getElementById('summaryTo').value = range.to;
    document.getElementById('summaryNote').value = '';
    document.getElementById('summaryExportError').textContent = '';
    const probe = new File([''], 'x.md', { type: 'text/markdown' });
    document.getElementById('shareSummaryBtn').hidden = !(navigator.canShare && navigator.canShare({ files: [probe] }));
    document.getElementById('summaryExportOverlay').classList.add('active');
  }

  function closeSummaryExportModal() {
    document.getElementById('summaryExportOverlay').classList.remove('active');
  }

  function summaryExportFile() {
    const from = document.getElementById('summaryFrom').value;
    const to = document.getElementById('summaryTo').value;
    const errorEl = document.getElementById('summaryExportError');
    errorEl.textContent = '';
    if (!from || !to) { errorEl.textContent = 'Wybierz datę początkową i końcową.'; return null; }
    if (from > to) { errorEl.textContent = 'Data początkowa jest późniejsza niż końcowa.'; return null; }
    const md = buildNutritionSummary(from, to, document.getElementById('summaryNote').value);
    return new File([md], `${to}_dane_zywienie.md`, { type: 'text/markdown' });
  }

  function downloadSummaryExport() {
    const file = summaryExportFile();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    closeSummaryExportModal();
    showToast('Wyeksportowano podsumowanie');
  }

  async function shareSummaryExport() {
    const file = summaryExportFile();
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: file.name });
      closeSummaryExportModal();
    } catch (e) {
      if (e.name !== 'AbortError') {
        document.getElementById('summaryExportError').textContent = 'Nie udało się udostępnić pliku — użyj „Pobierz".';
      }
    }
  }

  function importDataFromFile(file) {
    const statusEl = document.getElementById('backupStatus');
    const reader = new FileReader();
    reader.onerror = () => {
      statusEl.textContent = 'Nie udało się odczytać pliku.';
    };
    reader.onload = () => {
      let data;
      try {
        data = JSON.parse(reader.result);
      } catch (e) {
        statusEl.textContent = 'Plik nie jest poprawnym JSON-em.';
        return;
      }
      if (!data || typeof data !== 'object' || (!data.entries && !data.settings)) {
        statusEl.textContent = 'Plik nie ma oczekiwanej struktury kopii zapasowej.';
        return;
      }
      if (!confirm('Zaimportować dane z pliku? Zostaną scalone z obecnymi wpisami (bez usuwania niczego).')) {
        return;
      }
      Storage.importData(data, 'merge');
      renderDiary();
      renderSettings();
      statusEl.textContent = 'Zaimportowano dane ✓';
      showToast('Dane zaimportowane');
      // bez tego zaimportowane dane trafiłyby do chmury dopiero przy następnym zimnym starcie
      if (window.FirebaseSync && FirebaseSync.isSignedIn()) syncWithCloud();
    };
    reader.readAsText(file);
  }

  function afterClear(msg) {
    renderDiary();
    renderSettings();
    showToast(msg, 4000);
  }

  // Wariant 1: tylko to urządzenie. Kopia w chmurze zostaje — wróci po ponownym zalogowaniu.
  async function clearAllData() {
    if (!confirm('Usunąć wszystkie dane z TEGO urządzenia?\n\nKopia w chmurze (jeśli korzystasz z synchronizacji) zostaje — dane wrócą po ponownym zalogowaniu.')) return;
    if (window.FirebaseSync && FirebaseSync.isSignedIn()) await FirebaseSync.signOutUser().catch(() => {});
    Storage.clearAllData();
    afterClear('Dane usunięte z tego urządzenia');
  }

  // Wariant 2: urządzenie i chmura — przez nagrobki, żeby drugie urządzenie nie wypchnęło danych z powrotem
  async function clearAllDataEverywhere() {
    if (!(window.FirebaseSync && FirebaseSync.isSignedIn())) {
      showToast('Zaloguj się przez Google w Ustawieniach → Synchronizacja, aby wyczyścić też chmurę', 4000);
      return;
    }
    if (!confirm('Usunąć wszystkie dane z tego urządzenia I z chmury?\n\nInne zalogowane urządzenia stracą je przy najbliższej synchronizacji. Tej operacji nie można cofnąć.')) return;
    const typed = (prompt('Aby potwierdzić, wpisz: USUŃ') || '').trim().toLowerCase();
    if (typed !== 'usuń' && typed !== 'usun') { showToast('Anulowano'); return; }
    const statusEl = document.getElementById('firebaseStatus');
    // 1. pełny sync — lokalnie mają być także rekordy, które istnieją tylko w chmurze
    if ((await syncWithCloud()).length) {
      showToast('Nie udało się połączyć z chmurą — nic nie usunięto.', 4000);
      return;
    }
    // 2. nagrobki dla wszystkiego, 3. wypchnięcie ich do chmury
    Storage.tombstoneAll();
    const failed = await syncWithCloud();
    if (failed.length) {
      // nagrobki zostają lokalnie i dojdą do chmury przy kolejnej synchronizacji
      afterClear('Usunięto na tym urządzeniu; chmura wyczyści się przy następnej synchronizacji');
      return;
    }
    await FirebaseSync.signOutUser().catch(() => {});
    Storage.clearAllData();
    statusEl.textContent = '';
    afterClear('Dane usunięte z tego urządzenia i z chmury');
  }

  return {
    switchView,
    changeDay,
    renderDiary,
    renderHistory,
    setHistoryMetric,
    setHistoryRange,
    renderSettings,
    setTheme,
    setGoalMode,
    saveSettingsFromForm,
    savePartnerUid,
    openEntryModal,
    closeEntryModal,
    saveEntryFromForm,
    selectMeal,
    toggleRecentSection,
    toggleFavoriteSection,
    saveWeightFromInput,
    saveWaistFromInput,
    toggleBodyComp,
    handleLabelScan: withEntryScanBusy(handleLabelScan),
    handleScreenshotScan: withEntryScanBusy(handleScreenshotScan),
    handleMealPhoto: withEntryScanBusy(handleMealPhoto),
    handleVoiceEntry: withEntryScanBusy(handleVoiceEntry),
    voiceErrorText,
    openBarcodeScanner,
    handleLaunchAction,
    closeBarcodeScanner,
    cancelBarcode,
    submitManualBarcode,
    reloadWhenIdle,
    lookupBarcode,
    clearAllData,
    clearAllDataEverywhere,
    exportDataToFile,
    openSummaryExportModal,
    closeSummaryExportModal,
    downloadSummaryExport,
    shareSummaryExport,
    importDataFromFile,
    saveFirebaseConfigFromForm,
    syncWithCloud,
    renderFirebaseAuthBlock,
    initFirebase,
    recalcFromPer100g,
    per100gOf,
    bumpForm,
    formGuard,
    initModals,
    dismissTopModal,
    clearPendingPer100g,
    autofillFromName,
    searchProducts,
    hideAutocomplete,
    showToast,
    escapeHtml,
    mealFromTime,
    nowTimeStr,
    defaultEntryTiming,
    entryTimeForMeal,
    showAiToast,
    showAiError,
    formatUsage,
    aiErrorText,
    pushDayToCloud,
    pushMetaToCloud,
    searchHistory,
    openGoalModal,
    closeGoalModal,
    saveGoalFromForm,
    openGoalPickerModal,
    closeGoalPickerModal,
    toggleSupplementsUnlocked,
    updateSupplementsNavVisibility,
    openSupplementModal,
    closeSupplementModal,
    saveSupplementFromForm,
    updateSuppScheduleRowsVisibility,
    addSuppIngredientRow,
    removeSuppIngredientRow,
    updateIngredientUnitOther,
    handleSuppLabelScan,
    handleSuppLookup,
    flushMetaPush,
    handleAppResume,
    handleOnline,
    getCurrentDate: () => currentDate
  };
})();
