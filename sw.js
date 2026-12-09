const CACHE_NAME = 'site-facade-tracker-v28';
const ASSETS = [
  './',
  './index.html',
  './report.html',
  './report-card.js',
  './report-history.js',
  './manifest.json',
  './manifest-report.json',
  './icon.svg',
  './icon-report.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (event.request.url.includes('script.google.com')) return; // 雲端同步請求不快取
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
