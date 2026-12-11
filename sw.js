const CACHE_NAME = 'carinfo-v4';
const ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

// Хостинги, які НІКОЛИ не кешуються — тільки жива мережа
const API_HOSTS = [
  'wikipedia.org',
  'wikimedia.org',
  'googleapis.com',
  'unsplash.com',
  'script.google.com',
  'script.googleusercontent.com'
];

// ============ INSTALL ============
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// ============ ACTIVATE ============
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME)
          .map((k) => {
            console.log('[SW] Видаляю старий кеш:', k);
            return caches.delete(k);
          })
      )
    ).then(() => self.clients.claim())
  );
});

// ============ FETCH ============
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // 1) Зовнішні API — тільки мережа, без кешу
  if (API_HOSTS.some((host) => url.hostname.includes(host))) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).catch(() => {
        // Якщо мережа недоступна — повертаємо порожню відповідь, а не кеш
        return new Response('', { status: 503 });
      })
    );
    return;
  }

  // 2) Власні ресурси сайту — cache-first (швидко + офлайн)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        // Кешуємо тільки успішні відповіді власного сайту
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      });
    })
  );
});
