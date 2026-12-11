/* The installed app uses the live site. Keep financial data out of worker caches. */
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return
  if (new URL(event.request.url).origin !== self.location.origin) return
  event.respondWith(fetch(event.request).catch(() => new Response(
    'Budge could not connect. Check your internet connection and reload.',
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } },
  )))
})
