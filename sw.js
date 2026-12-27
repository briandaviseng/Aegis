/* Aegis service worker — keeps the app opening offline.
   Bump VERSION whenever you ship a new index.html; older "aegis-*" caches are removed on activate. */
const VERSION = 'v29';
const CACHE = 'aegis-' + VERSION;
const SHELL = [
  './', './index.html', './manifest.json',
  './summarize.js', './aegis-commentary.js', './icon-192.png', './icon-512.png', './icon-maskable-1024.png', './apple-touch-icon.png'
];
const NAV_TIMEOUT = 4000;   // on a slow connection, open the cached app after 4 s instead of waiting
const PAGE = new URL('./index.html', self.registration.scope).href;   // the app is one page; every navigation gets it
const sleep = ms => new Promise(r => setTimeout(r, ms, null));
const fresh = r => r && r.ok && r.type === 'basic' && !r.redirected;  // only cache good, same-origin, non-redirected answers

self.addEventListener('install', e => {
  // Cache each file on its own, so one missing file can't stop the rest (cache.addAll is all-or-nothing).
  e.waitUntil(caches.open(CACHE).then(c =>
    Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: 'reload' }))))));
  self.skipWaiting();
});

self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('aegis-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  // Scripture APIs (ESV, API.Bible, …) are cross-origin: left alone, the app keeps its own chapter cache.
  if (req.method !== 'GET' || u.origin !== location.origin || req.headers.has('range')) return;
  e.respondWith(req.mode === 'navigate' ? page(e) : asset(e));
});

// The app itself: network first (so updates arrive), cached copy when offline or slow.
async function page(e) {
  const net = fetch(e.request).then(async r => {
    if (fresh(r)) await (await caches.open(CACHE)).put(PAGE, r.clone());
    return r;
  });
  e.waitUntil(net.catch(() => {}));                         // keep refreshing the cache even if we already answered from it
  const quick = await Promise.race([net.catch(() => null), sleep(NAV_TIMEOUT)]);
  if (quick) return quick;
  return (await caches.match(PAGE)) || net;                 // nothing cached yet: keep waiting on the network
}

// Icons, manifest, anything else: serve the cached copy instantly, refresh it in the background.
async function asset(e) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(e.request);
  const net = fetch(e.request).then(async r => {
    if (fresh(r)) await cache.put(e.request, r.clone());
    return r;
  });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}
