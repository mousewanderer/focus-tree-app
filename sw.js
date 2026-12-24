// Service worker: makes the app open offline.
// Network first (so a new version shows up as soon as you're online), cached copy when offline.
// Bump VERSION when the list of files below changes.

const VERSION = 'focustree-v16';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'fonts/fonts.css',
  'fonts/Oswald.woff2', 'fonts/BarlowSemiCondensed-400.woff2', 'fonts/BarlowSemiCondensed-500.woff2', 'fonts/BarlowSemiCondensed-600.woff2',
  'js/ai.js', 'js/android.js', 'js/app.js', 'js/board.js', 'js/device.js', 'js/dialogs.js', 'js/format.js', 'js/guide.js', 'js/helper.js', 'js/helper-ui.js', 'js/icons.js', 'js/logic.js', 'js/music.js', 'js/prefs.js', 'js/sound.js', 'js/store.js', 'js/sync.js', 'js/timer.js', 'js/transfer.js', 'js/views.js',
  'data/seed.json', 'data/templates.json', 'img/map.svg', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
];
const TIMEOUT_MS = 4000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const res = await Promise.race([
        fetch(req),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)),
      ]);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    }
  })());
});
