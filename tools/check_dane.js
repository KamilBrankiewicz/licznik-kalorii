// Sprawdza reguły danych z js/storage.js: scalanie, nagrobki, eksport/import.
// Uruchom: node tools/check_dane.js  (bez npm; aplikacja nie ładuje tego pliku)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const storageSrc = read('js/storage.js');

// Wspólny zegar: każde `new Date()` jest o sekundę późniejsze, więc updatedAt nigdy się nie powtarza
let now = Date.parse('2026-01-15T10:00:00Z');
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now += 1000])); }
}

// Każde wywołanie = osobne urządzenie z własnym localStorage
function device() {
  const m = new Map();
  const localStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; }
  };
  return new Function('localStorage', 'Date', `${storageSrc}\nreturn Storage;`)(localStorage, Clock);
}

const D = '2026-01-15';
// Klucz = nazwa w eksporcie JSON. Nowa kolekcja → nowy wiersz (skrypt sam wykryje jej brak).
const COLLECTIONS = {
  entries: { get: (s) => s.getRawEntries(D), save: 'saveEntries', merge: 'mergeEntryLists',
    add: (s) => s.addEntry(D, { name: 'Owsianka', kcal: 300 }), del: (s) => s.deleteEntry(D, s.getEntries(D)[0].id) },
  weights: { get: (s) => s.getWeights(), save: 'saveWeights', merge: 'mergeWeights',
    add: (s) => s.setWeight(D, 80), del: (s) => s.setWeight(D, null) },
  inbody: { get: (s) => s.getRawInbody(), save: 'saveInbody', merge: 'mergeInbody',
    add: (s) => s.setInbody(D, { kg: 80, bf: 20 }), del: (s) => s.setInbody(D, null) },
  waist: { get: (s) => s.getRawWaist(), save: 'saveWaist', merge: 'mergeWaist',
    add: (s) => s.setWaist(D, 85), del: (s) => s.setWaist(D, null) },
  favoriteProducts: { get: (s) => s.getRawFavoriteProducts(), save: 'saveFavoriteProducts', merge: 'mergeFavoriteProducts',
    add: (s) => s.addFavoriteProduct({ name: 'Skyr', kcal: 60 }), del: (s) => s.removeFavoriteProduct('Skyr') },
  recipes: { get: (s) => s.getRawRecipes(), save: 'saveRecipes', merge: 'mergeRecipes',
    add: (s) => s.addRecipe({ name: 'Zupa' }), del: (s) => s.deleteRecipe(s.getRecipes()[0].id) },
  analysisGoals: { get: (s) => s.getRawGoals(), save: 'saveGoals', merge: 'mergeGoals',
    add: (s) => s.addGoal({ name: 'Cel' }), del: (s) => s.deleteGoal(s.getGoals()[0].id) },
  dailyAnalyses: { get: (s) => s.getRawDailyAnalyses(), save: 'saveRawDailyAnalyses', merge: 'mergeDailyAnalyses',
    add: (s) => s.saveDailyAnalysis(D, 'g1', 'Cel', 'ok'), del: (s) => s.deleteDailyAnalysis(D, 'g1') },
  supplements: { get: (s) => s.getRawSupplements(), save: 'saveSupplements', merge: 'mergeSupplements',
    add: (s) => s.addSupplement({ name: 'D3' }), del: (s) => s.deleteSupplement(s.getSupplements()[0].id) },
  supplementLog: { get: (s) => s.getRawSupplementLog(), save: 'saveRawSupplementLog', merge: 'mergeSupplementLog',
    add: (s) => s.toggleSupplementTaken(D, 's1', '08:00'), del: (s) => s.toggleSupplementTaken(D, 's1') },
  supplementAnalyses: { get: (s) => s.getRawSupplementAnalyses(), save: 'saveRawSupplementAnalyses', merge: 'mergeSupplementAnalyses',
    add: (s) => s.saveSupplementAnalysis('week', D, D, 'ok'), del: (s) => s.deleteSupplementAnalysis(`week__${D}`) },
  dietAnalyses: { get: (s) => s.getRawDietAnalyses(), save: 'saveRawDietAnalyses', merge: 'mergeDietAnalyses',
    add: (s) => s.saveDietAnalysis('week', D, D, 'ok'), del: (s) => s.deleteDietAnalysis(`week__${D}`) },
  adhocQuickItems: { get: (s) => s.getRawAdhocQuickItems(), save: 'saveAdhocQuickItems', merge: 'mergeAdhocQuickItems',
    add: (s) => s.addAdhocQuickItem('Ibuprofen'), del: (s) => s.removeAdhocQuickItem('Ibuprofen') }
};

const records = (c) => (Array.isArray(c) ? c : Object.values(c));
const mapRecords = (c, fn) => (Array.isArray(c) ? c.map(fn) : Object.fromEntries(Object.entries(c).map(([k, r]) => [k, fn(r)])));
const allDeleted = (c) => records(c).length > 0 && records(c).every((r) => r.deleted === true && r.updatedAt);
const filled = () => { const s = device(); Object.values(COLLECTIONS).forEach((c) => c.add(s)); return s; };
const eachCollection = (fn) => Object.entries(COLLECTIONS).forEach(([name, c]) => fn(name, c));
const collectionsOf = (s) => { const { exportedAt, settings, ...rest } = s.exportData(); return rest; };

const checks = {
  'lista kolekcji: eksport, synchronizacja (META) i ten skrypt są zgodne': () => {
    assert.deepEqual(Object.keys(collectionsOf(device())).sort(), Object.keys(COLLECTIONS).sort());
    const synced = [...read('js/ui.js').matchAll(/field: '(?:map|list)'.*?save: Storage\.(\w+)/g)].map((x) => x[1]);
    const expected = Object.values(COLLECTIONS).map((c) => c.save).filter((n) => n !== 'saveEntries'); // wpisy idą przez days/
    assert.deepEqual(synced.sort(), expected.sort());
  },
  'usunięty rekord nie wraca po scaleniu ze starą kopią': () => eachCollection((name, c) => {
    const s = device();
    c.add(s);
    const stale = c.get(s);
    c.del(s);
    assert.ok(allDeleted(s[c.merge](c.get(s), stale)), `${name}: lokalne + chmura`);
    assert.ok(allDeleted(s[c.merge](stale, c.get(s))), `${name}: chmura + lokalne`);
  }),
  'przy konflikcie wygrywa nowszy updatedAt, niezależnie od kolejności': () => eachCollection((name, c) => {
    const s = device();
    c.add(s);
    const older = c.get(s);
    const newer = mapRecords(older, (r) => ({ ...r, updatedAt: new Clock().toISOString(), nowszy: true }));
    [s[c.merge](older, newer), s[c.merge](newer, older)].forEach((m) => {
      assert.equal(records(m).length, 1, `${name}: duplikat`);
      assert.equal(records(m)[0].nowszy, true, `${name}: wygrał starszy`);
    });
  }),
  'wpisy dodane na dwóch urządzeniach zostają oba': () => {
    const a = device(), b = device();
    a.addEntry(D, { name: 'A', kcal: 1 });
    b.addEntry(D, { name: 'B', kcal: 2 });
    assert.equal(a.mergeEntryLists(a.getRawEntries(D), b.getRawEntries(D)).length, 2);
  },
  'eksport i import na puste urządzenie zachowują wszystkie kolekcje': () => {
    const a = filled(), b = device();
    b.importData(JSON.parse(JSON.stringify(a.exportData())), 'merge');
    assert.deepEqual(collectionsOf(b), collectionsOf(a));
  },
  'import starej kopii nie przywraca usuniętych rekordów': () => {
    const s = filled(), backup = s.exportData();
    eachCollection((name, c) => c.del(s));
    s.importData(backup, 'merge');
    eachCollection((name, c) => assert.ok(allDeleted(c.get(s)), name));
  },
  '„wyczyść w chmurze” zostawia nagrobek po każdym rekordzie': () => {
    const s = filled();
    s.tombstoneAll();
    eachCollection((name, c) => assert.ok(allDeleted(c.get(s)), name));
  },
  'klucze nie trafiają do eksportu, a import ich nie nadpisuje': () => {
    const s = device();
    s.saveSettings({ ...s.getSettings(), geminiApiKey: 'moj', firebaseConfig: 'moj', kcalGoal: 2100, updatedAt: '2026-01-01' });
    const out = s.exportData().settings;
    assert.deepEqual([out.geminiApiKey, out.firebaseConfig], ['', '']);
    s.importData({ settings: { ...out, firebaseConfig: 'obcy', kcalGoal: 1900, updatedAt: '2026-02-01' } }, 'merge');
    const { geminiApiKey, firebaseConfig, kcalGoal } = s.getSettings();
    assert.deepEqual([geminiApiKey, firebaseConfig, kcalGoal], ['moj', 'moj', 1900]);
    s.importData({ settings: { kcalGoal: 1500, updatedAt: '2025-01-01' } }, 'merge');
    assert.equal(s.getSettings().kcalGoal, 1900, 'starsze ustawienia nadpisały nowsze');
  },
  'import odrzuca niebezpieczne id i błędne daty': () => {
    const s = device();
    s.importData({ entries: { [D]: [{ id: '"><img src=x>' }, { id: 'ok' }], 'nie-data': [{ id: 'x' }] }, weights: { zla: { kg: 1 } } }, 'merge');
    assert.deepEqual(s.getRawEntries(D).map((e) => e.id), ['ok']);
    assert.deepEqual([s.getAllDates(), s.getWeights()], [[D], {}]);
  },
  'stary wpis bez nowych pól nie daje NaN': () => {
    const s = device();
    s.saveEntries(D, [{ id: 'stary', name: 'Chleb', kcal: '250' }]);
    const sum = s.getDailySummary(D);
    assert.equal(sum.kcal, 250);
    assert.ok(Object.values(sum).every(Number.isFinite));
  }
};

let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  try {
    run();
    console.log(`OK    ${name}`);
  } catch (e) {
    failed++;
    console.log(`BŁĄD  ${name}\n      ${e.message.split('\n').join('\n      ')}`);
  }
}
console.log(failed ? `\nNie przeszło: ${failed} z ${Object.keys(checks).length}` : `\nWszystkie ${Object.keys(checks).length} sprawdzeń przeszły`);
process.exitCode = failed ? 1 : 0;
