const CACHE_NAME = 'licznik-kalorii-v87';
const NAVIGATION_TIMEOUT_MS = 3000;
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/storage.js',
  './js/ui.js',
  './js/recipes.js',
  './js/ocr.js',
  './js/barcode.js',
  './js/voice.js',
  './js/firebase-sync.js',
  './manifest.json',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    // cache: 'reload' omija HTTP cache przeglądarki (GitHub Pages: max-age=600) —
    // inaczej nowa wersja cache mogła zostać wypełniona starymi plikami
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Nawigacja: network-first, żeby nowa wersja index.html trafiała do użytkownika od razu. Kopia z cache,
  // gdy nie ma sieci, serwer zwraca błąd albo nie odpowiada w NAVIGATION_TIMEOUT_MS (słaby zasięg).
  // Odpowiedzi celowo nie zapisujemy: kopia pochodzi z instalacji tej wersji, więc pasuje do jej JS,
  // a strona błędu serwera nie może jej nadpisać.
  if (event.request.mode === 'navigate') {
    const network = fetch(event.request);
    const timeout = new Promise((resolve) => setTimeout(resolve, NAVIGATION_TIMEOUT_MS));
    event.respondWith(
      Promise.race([network, timeout]).catch(() => null).then(async (response) => {
        const usable = response && (response.ok || response.type === 'opaqueredirect'); // przekierowanie obsłuży przeglądarka
        return usable ? response : (await caches.match('./index.html')) || response || network;
      })
    );
    return;
  }

  // Zasoby: stale-while-revalidate — serwujemy z cache, w tle odświeżamy,
  // więc zmiany JS/CSS docierają najpóźniej przy następnym otwarciu bez bumpowania wersji
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      return cached || network;
    })
  );
});
