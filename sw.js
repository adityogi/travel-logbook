// Caches the entire app shell on install so it opens with zero connectivity.
// This is the only thing that makes offline use possible — everything else
// (data, photos) already lives in IndexedDB, not behind a network call.
const CACHE = 'travel-logbook-v22-linked-albums';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/experience.css',
  './js/appearance.js',
  './assets/fonts/dm-sans.woff2',
  './assets/fonts/fraunces.woff2',
  './assets/alpine.webp',
  './assets/highlands.webp',
  './assets/japan.webp',
  './assets/italy.webp',
  './assets/iceland.webp',
  './assets/install-qr.png',
  './assets/music/coast.mp3',
  './assets/music/pulse.mp3',
  './assets/music/metro.mp3',
  './icons/sprite.svg',
  './assets/maps/places.json',
  './assets/maps/world.json',
  './js/vendor/geo.min.js',
  './js/travel.js',
  './js/globe.js',
  './js/stats.js',
  './js/profile.js',
  './js/accounts.js',
  './js/moments.js',
  './js/wrapped.js',
  './js/journal.js',
  './js/samples.js',
  './js/tags.js',
  './js/planner.js',
  './js/views.js',
  './js/entries.js',
  './js/vendor/dexie.min.js',
  './js/db.js',
  './js/recent.js',
  './js/components.js',
  './js/crypto.js',
  './js/sync.js',
  './js/exif.js',
  './js/cluster.js',
  './js/location-history.js',
  './js/csv-export.js',
  './js/app.js',
  './js/native.js',
  './js/install.js',
  './js/updates.js',
  './js/publish.js',
  './js/storage.js',
  './js/album.js',
  './js/album-links.js',
  './js/archive.js',
  './js/places.js',
  './js/vendor/zip.min.js',
  './js/vendor/zip-LICENSE.txt',
  './js/vendor/leaflet.js',
  './js/vendor/leaflet-LICENSE.txt',
  './css/leaflet.css',
  './css/places.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// Defense in depth for the privacy architecture: any outgoing write to a
// sync endpoint must be opaque ciphertext, never the app's own plaintext
// trip schema. This doesn't replace the client-side syncMode routing — it's
// a second, independent check so a bug in that routing can't silently leak
// plaintext onto the wire undetected.
const PLAINTEXT_TELLS = ['"text"', '"lat"', '"lng"', '"photo"', '"destinations"', '"amenities"'];

async function looksLikePlaintextTripData(body) {
  if (!body) return false;
  return PLAINTEXT_TELLS.some((tell) => body.includes(tell));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(
      ASSETS.map(path => new Request(path, { cache: 'reload' }))
    )).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('travel-logbook-') && k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const isSyncWrite = req.method === 'PUT' && req.url.includes('/trips/');

  if (isSyncWrite) {
    event.respondWith((async () => {
      const body = await req.clone().text().catch(() => '');
      if (await looksLikePlaintextTripData(body)) {
        return new Response(
          JSON.stringify({ error: 'blocked: outgoing sync payload did not look like ciphertext' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return fetch(req);
    })());
    return;
  }

  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  // Installer requests and release metadata must bypass the offline shell.
  if (req.url.startsWith(self.registration.scope + 'downloads/')) return;
  event.respondWith(
    caches.open(CACHE)
      .then(cache => cache.match(req, { ignoreSearch: req.mode === 'navigate' }))
      .then(cached => cached || fetch(req))
  );
});
