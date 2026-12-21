const CACHE_NAME = 'body-tracker-v1';
const ASSETS = ['./', './index.html', './app.js', './manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('fetch', e => {
  if (e.request.url.includes('https://google.com')) return;
  e.respondWith(
    caches.match(e.request).then(res => res || fetch(e.request))
  );
});
