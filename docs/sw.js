const CACHE_PREFIX = 'mon-plein-potentiel-';
const CACHE_NAME = CACHE_PREFIX + 'v25';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './fonts/figtree-normal-400-700.woff2',
  './fonts/spectral-normal-500.woff2',
  './fonts/spectral-normal-600.woff2',
  './fonts/spectral-italic-500.woff2',
  './js/icones.js',
  './js/ciel.js',
  './js/stayfree.js',
  './js/demo-data.js',
  './js/finance.js',
  './js/vie.js',
  './js/voeux.js',
  './js/meditation.js',
  './js/api.js',
  './js/cuisine.js',
  './js/app.js',
  './donnees/estimations-repas.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      // Ne supprimer que nos propres anciens caches : d'autres apps peuvent partager la même origine (fractalbuddha.github.io)
      Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Ne jamais mettre en cache les appels extérieurs (script Google, météo) : seulement l'interface
  if (new URL(req.url).origin !== self.location.origin) {
    return;
  }

  // Cache-first pour l'interface (ouverture instantanée), puis mise à jour silencieuse en arrière-plan
  event.respondWith(
    caches.match(req).then((cached) => {
      // « no-cache » : toujours revalider auprès du serveur, pour ne jamais garder une vieille version.
      const networkFetch = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      }).catch(() => cached);
      return cached || networkFetch;
    })
  );
});
