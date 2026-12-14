// Solo risorse pubbliche del gioco. Le API e i dati di partita restano fuori dalla cache.
const root = self.registration.scope;
const cacheName = 'lv-shell-v1-' + root;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.add(root)));
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(root)) return;
  const path = request.url.slice(root.length);
  const navigation = request.mode === 'navigate' && /^(?:index[.]html|table[/][a-z0-9-]+)?(?:[?].*)?$/i.test(path);
  const hashed = /-[A-Za-z0-9]{8,}[.](js|css)$/.test(path);
  if (!navigation && !hashed && !path.startsWith('cards/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = navigation ? root : request;
    const saved = await cache.match(key);
    if (hashed && saved) return saved;
    try {
      const response = await fetch(navigation ? root : request);
      if (response.ok && !response.redirected) await cache.put(key, response.clone()).catch(() => {});
      return response.ok ? response : saved || response;
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  })());
});
