const version = 'sora-v2'
const assets = [
  './',
  'index.html',
  'style.css',
  'pressure.css',
  'radar.css',
  'radar.js',
  'radar-view.js',
  'basemap.json',
  'meteo.js',
  'pressure.js',
  'icons.js',
  'app.js',
  'weather.js',
  'chart.js',
  'shared.js',
  'track.js',
  'cities.json',
  'coast.json',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
]
const urls = assets.map((a) => new URL(a, self.registration.scope).href)
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('sora-') && k !== version) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !urls.includes(event.request.url)) return
  event.respondWith(
    caches.open(version).then(async (c) => (await c.match(event.request)) || fetch(event.request)),
  )
})
