const release = '5.0.1'
const version = 'sora-v' + release
const scope = self.registration.scope
const entry = new URL('./?v=' + release, scope).href
const staticFiles = [
  'pollen-2026.json',
  'basemap.json',
  'cities.json',
  'coast.json',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
]
const code = [
  'decision.js',
  'glance.js',
  'glance.css',
  'outlook.js',
  'outlook.css',
  'alerts.js',
  'coverage.js',
  'dashboard.css',
  'mobile.css',
  'pollen.js',
  'kittens.js',
  'pollen-hourly.js',
  'pollen.css',
  'style.css',
  'pressure.css',
  'radar.css',
  'radar.js',
  'radar-view.js',
  'meteo.js',
  'pressure.js',
  'icons.js',
  'app.js',
  'weather.js',
  'chart.js',
  'shared.js',
  'track.js',
]
const assetUrls = new Set(staticFiles.map((name) => new URL(name, scope).href))
const codeUrls = new Set(code.map((name) => new URL(name + '?v=' + release, scope).href))
function isPage(url) {
  return url.origin + url.pathname === scope || url.origin + url.pathname === scope + 'index.html'
}

self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const urls = [entry, ...codeUrls, ...assetUrls]
      await cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })))
      // Do not replace a working offline copy with an older HTML shell during a rollout.
      if (!(await (await cache.match(entry)).text()).includes('app.js?v=' + release + '"')) {
        throw Error('配信中のアプリと更新版が一致しません')
      }
      await self.skipWaiting()
    })(),
  ),
)

function upgrade(client) {
  const url = new URL(client.url)
  if (!isPage(url) || url.searchParams.get('v') === release) return
  url.searchParams.set('v', release)
  // A navigation's fetch may wait for activation to finish. Do not await it here.
  client.navigate(url.href).catch(() => {})
}
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const previous = (await caches.keys()).filter((k) => k.startsWith('sora-v') && k !== version)
      await Promise.all(previous.map((k) => caches.delete(k)))
      const controlled = await self.clients.matchAll({ type: 'window' })
      await self.clients.claim()
      // v1 and v2 never listened for a controller change. Navigate them from
      // the worker itself. A clean install must not issue another forecast.
      if (previous.length || controlled.length) {
        for (const client of await self.clients.matchAll({ type: 'window' })) upgrade(client)
      }
    })(),
  ),
)

async function networkFirst(request, key) {
  try {
    const response = await fetch(request, { cache: 'no-cache' })
    if (response.ok) return response
    return (await caches.match(key, { cacheName: version })) || response
  } catch (e) {
    const offline = await caches.match(key, { cacheName: version })
    if (offline) return offline
    throw e
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin === 'https://api.open-meteo.com' && url.pathname === '/v1/forecast') {
    // An old, suspended tab may resume after activation. Never forward its single-model calls.
    if (!url.searchParams.get('models')?.includes(',')) {
      event.respondWith(Response.error())
      if (event.clientId) event.waitUntil(self.clients.get(event.clientId).then((c) => c && upgrade(c)))
    }
    return
  }
  if (isPage(url)) event.respondWith(networkFirst(request, entry))
  else if (codeUrls.has(url.href)) event.respondWith(networkFirst(request, url.href))
  else if (assetUrls.has(url.href))
    event.respondWith(caches.match(request, { cacheName: version }).then((r) => r || fetch(request)))
})
