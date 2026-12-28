/* Built file list and version are filled in by vite.config.ts. */
const CACHE = 'wm-v2-__VERSION__';
const FILES = __FILES__;
const ours = (k) => k.startsWith('wm-');
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    // The old app's worker cannot serve these files offline, so replace it at once. A newer v2 waits for his tap.
    if ((await caches.keys()).some((k) => ours(k) && !k.startsWith('wm-v2-'))) await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  // This address is shared with other sites, so only this app's caches are touched.
  e.waitUntil((async () => { for (const k of await caches.keys()) if (ours(k) && k !== CACHE) await caches.delete(k); await self.clients.claim(); })());
});
self.addEventListener('message', (e) => { if (e.data === 'apply') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const home = e.request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html');
  // A missing file fails as a missing file. It is never answered with the page.
  e.respondWith((async () => (await (await caches.open(CACHE)).match(home ? './' : e.request, { ignoreSearch: true })) ?? fetch(e.request))());
});
