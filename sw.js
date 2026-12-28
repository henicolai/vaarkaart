// VaarKaart Service Worker
// Altijd eerst het netwerk (zodat updates meteen zichtbaar zijn); alleen zonder verbinding uit de cache.
const CACHE = 'vaarkaart-v115';
const SCHIL = ['./', './index.html', './enc.js', './enc-ml.js', './brtn.js', './ais.js', './layout.js', './android.js', './qrcode.js', './layout.css', './bediening.js', './handleiding.html', './icon-192.png', './icon-512.png', './app.webmanifest'];
const CDN = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SCHIL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Bibliotheken (Leaflet e.d.) hebben een vast versienummer: cache eerst
  if (CDN.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok) { const k = res.clone(); caches.open(CACHE).then(c => c.put(req, k)); }
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  // Grote kaartbestanden niet in deze cache (die regelt de browser zelf)
  // Stem Ciska: geluidjes eenmaal ophalen en daarna uit de cache (ook zonder internet)
  if (/\/stem\/[^/]+\.mp3$/.test(url.pathname)) {
    const sl = url.origin + url.pathname;
    e.respondWith(caches.match(sl).then(r => r || fetch(sl).then(res => {
      if (res.ok) { const k = res.clone(); caches.open(CACHE).then(c => c.put(sl, k)); }
      return res;
    })));
    return;
  }
  if (/\/(enc|kaarten)\//.test(url.pathname) && !/index\.json$|manifest\.json$/.test(url.pathname)) return;
  const appBestand = req.mode === 'navigate' || /\.(html|js|webmanifest|png)$/.test(url.pathname) || /\/(data|route)\/.*\.json$/.test(url.pathname);
  if (!appBestand) return;
  const sleutel = req.mode === 'navigate' ? './index.html' : url.origin + url.pathname;
  // altijd bij de server navragen (ETag), zodat een nieuwe versie meteen zichtbaar is en niet pas na de browsercache
  const vers = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' });
  e.respondWith(fetch(vers).then(res => {
    if (res.ok) { const k = res.clone(); caches.open(CACHE).then(c => c.put(sleutel, k)); }
    return res;
  }).catch(() => caches.match(sleutel).then(r => r || caches.match(req))));
});

// Tik op de VaarKaart-melding (ook op het horloge): app openen
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cl => {
    for (const c of cl) if ('focus' in c) return c.focus();
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || './');
  }));
});
