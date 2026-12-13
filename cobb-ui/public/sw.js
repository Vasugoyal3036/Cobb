const CACHE_NAME = 'cobb-pos-cache-20261208-v19';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/cobb-icon-192.png?v=20261115_COBB',
  '/cobb-icon-512.png?v=20261115_COBB',
  '/cobb-icon-1024.png?v=20261115_COBB',
  '/cobb-logo.png',
  '/apple-touch-icon.png?v=20261115_COBB',
  '/favicon.ico?v=20261115_COBB',
  '/manifest.webmanifest?v=20261115_COBB',
  '/manifest.json?v=20261115_COBB',
  '/manifest-stock.json?v=20261115_COBB',
  '/manifest-stock.webmanifest?v=20261115_COBB'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Cobb CRM SW] Pre-caching core shell assets...');
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            console.log('[Cobb CRM SW] Removing old cache version:', name);
            return caches.delete(name);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Exclude API requests, ngrok tunnels, or Cloudflare streams from cache
  if (
    url.pathname.startsWith('/api') ||
    url.hostname.includes('ngrok') ||
    url.hostname.includes('trycloudflare') ||
    url.hostname.includes('firestore.googleapis.com') ||
    event.request.method !== 'GET'
  ) {
    return;
  }

  // 1. Navigation requests (HTML pages & SPA routes like /crm):
  // ALWAYS Network-First so users get latest updates instantly, with offline/launch fallback to /index.html
  if (
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/crm' ||
    url.pathname.startsWith('/crm/') ||
    url.pathname.endsWith('.html')
  ) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          return (await caches.match('/index.html')) || (await caches.match('/'));
        })
    );
    return;
  }

  // 2. Static hashed assets: Stale-While-Revalidate
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

async function shouldSuppressPushOnStaffDevice() {
  try {
    const modeCache = await caches.open('cobb-device-mode');
    const silentMarker = await modeCache.match('/staff-silent');
    if (silentMarker) return true;
  } catch (e) {}

  try {
    const clientList = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (clientList.length > 0) {
      const hasSilentRoute = clientList.some((c) => /\/(stock|checker|staff|feedback|review)/i.test(c.url || ''));
      const hasOwnerRoute = clientList.some((c) => {
        try {
          const u = new URL(c.url);
          return !/\/(stock|checker|staff|feedback|review)/i.test(`${u.pathname}${u.search}${u.hash}`);
        } catch (e) {
          return false;
        }
      });
      if (hasSilentRoute && !hasOwnerRoute) return true;
    }
  } catch (e) {}

  return false;
}

// --- Checkout Web Push Notification Handler ---
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (e) {
      payload = {
        notification: {
          title: '🧾 New Sale Alert',
          body: event.data.text()
        }
      };
    }
  }

  const notificationData = payload.notification || {};
  const customData = payload.data || {};

  const billNumber = customData.billNumber || '';
  const billId = customData.billId || '';
  const rawAmt = customData.amount || customData.netAmount || 0;
  const amtStr = rawAmt ? `₹${Number(rawAmt).toLocaleString('en-IN')}` : '';
  const cust = customData.customer || customData.customerName || (customData.customerPhone ? `Cust (${customData.customerPhone})` : 'Walk-in');

  let title = notificationData.title || customData.title;
  if (!title || title.includes('New Sale Recorded') || title.includes('New Sale Alert') || title.startsWith('🧾 New Sale:')) {
    title = amtStr ? `🧾 ${amtStr} — ${cust}` : `🧾 New Sale — ${cust}`;
  }

  let body = notificationData.body || customData.body;
  if (!body || body.startsWith('🛍️') || body.includes('A new checkout')) {
    body = `👤 Customer: ${cust} • Bill #${billNumber || billId || 'N/A'}\n💳 Amount: ${amtStr || 'Processed'}`;
  }

  const targetUrl = customData.url || (billNumber ? `/?tab=livebills&bill=${encodeURIComponent(billNumber)}` : '/?tab=livebills');

  const options = {
    body: body,
    icon: notificationData.icon || '/ors-logo.png',
    badge: '/ors-logo.png',
    silent: false,
    vibrate: [300, 100, 300, 100, 300],
    requireInteraction: true,
    tag: `cobb-sale-${billNumber || Date.now()}`,
    renotify: true,
    data: {
      url: targetUrl,
      billNumber: billNumber,
      billId: billId,
      dateOfArrival: Date.now()
    }
  };

  event.waitUntil((async () => {
    if (await shouldSuppressPushOnStaffDevice()) return;
    return self.registration.showNotification(title, options);
  })());
});

// Deep link to bill breakdown on notification tap
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const customData = event.notification.data || {};
  const relativeUrl = customData.url || '/?tab=livebills';
  const destinationUrl = new URL(relativeUrl, self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            client.navigate(destinationUrl);
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(destinationUrl);
      }
    })
  );
});

