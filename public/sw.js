const CACHE_NAME = 'hoodmart-v2.5.4';
const urlsToCache = [
  '/pos/',
  '/pos/login',
  '/pos/dashboard',
  '/pos/pos',
  '/pos/inventory',
  '/pos/products',
  '/pos/customers',
  '/pos/branches',
  '/pos/manifest.json',
  '/pos/icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('EMDPOS cache opened');
        return cache.addAll(urlsToCache.map(url => new Request(url, { mode: 'no-cors' })));
      })
      .catch((err) => {
        console.warn('EMDPOS cache prefill skipped:', err);
      })
  );
  self.skipWaiting();
});

/**
 * API responses must NEVER be cached.
 *
 * The app is deployed under /pos, so API calls are /pos/api/... and a check
 * for '/api/' alone missed them. They were cached cache-first, which meant
 * every device kept replaying an old sync snapshot (e.g. 198 products) while
 * the database had hundreds more. Any path containing /api/ is network-only.
 */
function isApiRequest(url) {
  // /supabase/* is the auth + REST backend. Caching those GETs froze logins and
  // data snapshots (for example an employee kept reading an old "deactivated"
  // flag). Treat it exactly like /pos/api/*.
  return url.pathname.includes('/api/') || url.pathname.startsWith('/supabase/');
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls, auth, Next.js internals or the worker itself.
  if (
    isApiRequest(url) ||
    url.pathname.startsWith('/_next/') ||
    url.pathname === '/sw.js' ||
    event.request.headers.get('RSC') === '1'
  ) {
    return;
  }

  // Network-first for navigation (page) requests — always get latest version
  if (event.request.mode === 'navigate' || event.request.destination === 'document') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const responseToCache = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request).then((resp) => {
            return resp || caches.match('/pos/login') || caches.match('/pos/');
          });
        })
    );
    return;
  }

  // Cache-first ONLY for real static assets. Anything else (JSON, RSC, auth,
  // sync) must go straight to the network, never into the cache.
  const staticDestinations = ['image', 'style', 'font', 'manifest'];
  if (!staticDestinations.includes(event.request.destination)) return;

  event.respondWith(
    caches.match(event.request)
      .then((response) => {
        if (response) return response;

        return fetch(event.request)
          .then((response) => {
            if (!response || response.status !== 200 || response.type !== 'basic') {
              return response;
            }
            const responseToCache = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
            return response;
          })
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName.startsWith('hoodmart-') && cacheName !== CACHE_NAME) {
            console.log('Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'background-sync') {
    console.log('Background sync triggered');
  }
});

self.addEventListener('push', (event) => {
  const options = {
    body: event.data ? event.data.text() : 'New notification from EMDPOS',
    icon: '/icons/icon.svg',
    badge: '/icons/icon.svg',
    vibrate: [100, 50, 100],
    data: { dateOfArrival: Date.now(), primaryKey: 1 },
    actions: [
      { action: 'explore', title: 'Explore' },
      { action: 'close', title: 'Close' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification('EMDPOS Notification', options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'explore') {
    event.waitUntil(self.clients.openWindow('/dashboard'));
  }
});
