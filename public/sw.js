// Portal Uang Progressive Web App Service Worker
// Koordinator: sesuaikan nomor versi bila head repo sudah lebih tinggi
// dari v14 live; nama cache wajib berubah agar cache lama dibersihkan.
const CACHE_NAME = 'portaluang-pwa-v16-public-sw-qc';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg?v=12',
  '/favicon.ico',
  '/icon-192.png',
  '/icon-512.png',
  '/robots.txt'
];

// Install Event: Cache Core App Shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // cache.addAll atomik: satu aset 404 (favicon/robots hilang)
      // menggagalkan seluruh precache sehingga shell offline kosong.
      // Tambah per aset; yang gagal dilewati, sisanya tetap tersimpan.
      return Promise.allSettled(
        STATIC_ASSETS.map((asset) => cache.add(asset))
      );
    })
  );
  self.skipWaiting();
});

// Activate Event: Cleanup Old Caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          // Hanya cache Portal Uang sendiri; cache aplikasi lain di
          // origin yang sama tidak boleh ikut terhapus.
          if (key !== CACHE_NAME && key.startsWith('portaluang-pwa-')) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Respons offline jujur bila cache kosong: respondWith yang resolve
// undefined membuat browser menampilkan error jaringan mentah.
function offlineResponse() {
  return new Response(
    'Portal Uang sedang offline. Periksa koneksi lalu coba lagi.',
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
}

// Fetch Event: Network-First for API, Stale-While-Revalidate for Static Assets
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Skip non-GET, cross-origin, API calls, and Vite dev/HMR/module chunk requests
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/@') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t')
  ) {
    return;
  }

  // HTML navigation fallback for SPA
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        // Segarkan shell tersimpan dari navigasi sukses agar mode
        // offline sesudah deploy tidak membuka index.html lama.
        const ct = networkResponse?.headers?.get('content-type') || '';
        if (networkResponse && networkResponse.status === 200 && ct.includes('text/html')) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
        }
        return networkResponse;
      }).catch(async () => {
        return (await caches.match('/index.html'))
          || (await caches.match('/'))
          || offlineResponse();
      })
    );
    return;
  }

  // Aset tanpa hash (logo, favicon, manifest, brand) wajib network-first:
  // perubahan logo/favicon harus langsung terlihat, bukan cache lama.
  const hashedAsset = /^\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css|woff2?)$/.test(url.pathname);
  if (!hashedAsset) {
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        const ct = networkResponse?.headers?.get('content-type') || '';
        if (networkResponse && networkResponse.status === 200 && !ct.includes('text/html')) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return networkResponse;
      }).catch(async () => (await caches.match(event.request)) || offlineResponse())
    );
    return;
  }

  // Stale-while-revalidate hanya aset ber-hash (immutable aman)
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        const ct = networkResponse?.headers?.get('content-type') || '';
        if (networkResponse && networkResponse.status === 200 && !ct.includes('text/html')) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => cachedResponse || offlineResponse());

      return cachedResponse || fetchPromise;
    })
  );
});

// Push notification listener (for future web push sync)
self.addEventListener('push', (event) => {
  let data = { title: 'Portal Uang Notifikasi', body: 'Pengingat tagihan keuangan Anda' };
  if (event.data) {
    try {
      const parsed = event.data.json();
      // Payload rusak (null/array/skalar) tidak boleh menimpa bawaan
      // lalu crash di data.title.
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = { ...data, ...parsed };
      }
    } catch (e) {
      data.body = event.data.text();
    }
  }

  // Judul/isi non-string tampil [object Object]; paksa string wajar.
  const title = typeof data.title === 'string' && data.title.trim()
    ? data.title.slice(0, 120) : 'Portal Uang Notifikasi';
  const body = typeof data.body === 'string' && data.body.trim()
    ? data.body.slice(0, 300) : 'Pengingat tagihan keuangan Anda';
  // URL tujuan hanya rute internal: payload push tidak boleh membuka
  // situs luar menyamar notifikasi Portal Uang.
  let targetUrl = '/app/dashboard';
  if (typeof data.url === 'string') {
    try {
      const parsedUrl = new URL(data.url, self.location.origin);
      if (parsedUrl.origin === self.location.origin) {
        targetUrl = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
      }
    } catch (e) { /* URL rusak: pakai bawaan */ }
  }

  const options = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [100, 50, 100],
    data: {
      url: targetUrl
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Validasi ulang saat klik: notifikasi lama bisa menyimpan URL luar.
  let urlToOpen = '/app/dashboard';
  const storedUrl = event.notification.data?.url;
  if (typeof storedUrl === 'string') {
    try {
      const parsedUrl = new URL(storedUrl, self.location.origin);
      if (parsedUrl.origin === self.location.origin) {
        urlToOpen = parsedUrl.pathname + parsedUrl.search + parsedUrl.hash;
      }
    } catch (e) { /* URL rusak: pakai bawaan */ }
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let client of windowClients) {
        // Cocokkan pathname persis, bukan substring: '/app' lama cocok
        // ke URL mana pun yang mengandung teks itu.
        let clientPath = '';
        try { clientPath = new URL(client.url).pathname; } catch (e) { /* abaikan */ }
        if (clientPath === urlToOpen.split(/[?#]/)[0] && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});
