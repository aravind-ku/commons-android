// Makes the site installable and keeps the app shell available when the connection drops.
// Private data is never stored here: /api and live chat requests always go straight to the server.
const VERSION = 'commons-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (/^\/(api|socket\.io|vendor)\//.test(url.pathname)) return;
  event.respondWith((async () => {
    try { // newest version first, so updates show up straight away
      const res = await fetch(req);
      if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
      return res;
    } catch {
      return (await caches.match(req)) || (req.mode === 'navigate' ? await caches.match('/') : Response.error());
    }
  })());
});
