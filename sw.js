/**
 * Service Worker — Himnos de la Vida Cristiana (PWA Offline)
 * Estrategia:
 * - Precache del App Shell y bases JSON locales (~880 KB) para apertura instantánea sin señal.
 * - Navegación HTML: Network-First con respaldo offline a index.html (soporta ?himno=N).
 * - Recursos estáticos, JSON, Google Fonts y PDF.js: Stale-While-Revalidate.
 * - Peticiones Range, pistas MP3 y PDF pesado (himnario.pdf): directo a red sin bloquear streaming.
 */

const CACHE_NAME = 'himnario-hvc-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './icon.png',
  './himnos.json',
  './canticos.json'
];

const OPTIONAL_ASSETS = [
  './himnos_pistas.json'
];

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map((url) => cache.add(url)));
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key.startsWith('himnario-hvc-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // No interceptar peticiones parciales (Range), audio MP3 ni el PDF completo de 31 MB
  if (
    request.headers.has('range') ||
    url.pathname.endsWith('.mp3') ||
    url.pathname.endsWith('himnario.pdf')
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isAllowedExternal = ALLOWED_EXTERNAL_HOSTS.has(url.hostname);

  if (!isSameOrigin && !isAllowedExternal) return;

  // Navegación principal (HTML / deep links como ?himno=14): Network-First con fallback a caché
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match(request)) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./'))
          );
        })
    );
    return;
  }

  // Activos estáticos, datos JSON, fuentes y PDF.js: Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(request);

      const networkFetch = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            (networkResponse.status === 200 || networkResponse.type === 'opaque')
          ) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || networkFetch;
    })
  );
});
