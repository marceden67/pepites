/* Pépites — service worker : l'appli s'ouvre hors ligne et peut remplir la réserve en arrière-plan.
   À chaque mise à jour des fichiers, change VERSION pour que les téléphones récupèrent la nouvelle version. */
const VERSION = '1.0.2';
const CACHE = 'pepites-' + VERSION;
const FONTS = 'pepites-fonts';
const SHELL = ['./', './index.html', './engine.js', './themes.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

try { importScripts('./themes.js', './engine.js'); } catch (e) { /* le moteur reste disponible côté page */ }

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('pepites-') && k !== CACHE && k !== FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) { e.respondWith(shell(req, e)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') e.respondWith(fonts(req));
  // Wikipédia et Google : toujours en direct, jamais en cache.
});

async function shell(req, e) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? './index.html' : req;
  const cached = await cache.match(key, { ignoreSearch: true });
  const net = fetch(req).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(key, res.clone());
    return res;
  }).catch(() => null);
  if (cached) { e.waitUntil(net); return cached; }
  const res = await net;
  return res || (await cache.match('./index.html')) || new Response('Hors ligne', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

async function fonts(req) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  } catch (err) {
    return new Response('', { status: 504 });
  }
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'pepites-refill' || !self.Pepites) return;
  e.waitUntil((async () => {
    const S = await self.Pepites.getSettings(true);
    if (!S.bgRefill) return;
    await self.Pepites.refill({ maxSteps: 6, budgetMs: 150000 });
  })());
});
