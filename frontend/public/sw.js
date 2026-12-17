// Solo risorse pubbliche del gioco. Le API e i dati di partita restano fuori dalla cache.
const root = self.registration.scope;
const version = 'v2';
const cacheName = 'lv-shell-' + version + '-' + root;
const bundle = /-[A-Za-z0-9]{8,}\.(js|css)$/;
const precache = [];
const bundledAssets = new Set(precache);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await fetch(root, { cache: 'reload' });
    if (!shell.ok) throw new Error('Las Vegas app shell could not be cached');
    const cache = await caches.open(cacheName);
    await cache.addAll(precache.map(path => new URL(path, root).href));
    await cache.put(root, shell);
  })());
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys
    .filter(key => key.startsWith('lv-shell-') && key.endsWith('-' + root) && key !== cacheName)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(root)) return;
  const path = request.url.slice(root.length);
  const navigation = request.mode === 'navigate' && /^(?:index[.]html|offline\/?|table[/][a-z0-9-]+)?(?:[?].*)?$/i.test(path);
  const hashed = bundle.test(path);
  if (!navigation && !hashed && !path.startsWith('cards/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = navigation ? root : request;
    const saved = await cache.match(key);
    if ((navigation || hashed || bundledAssets.has(path)) && saved) return saved;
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
