/* Mounta service worker — notifications only.
 *
 * Woken by the push service when lib/push.ts sends something, draws the
 * notification, and opens the right page when it is tapped. It has no fetch
 * handler on purpose: nothing is cached and no request is intercepted, so the
 * site behaves exactly as it did before this file existed. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { data = { title: 'Mounta', body: event.data ? event.data.text() : '' } }
  const title = data.title || 'Mounta'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { url: data.url || '/admin' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/admin', self.location.origin).href
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // Reuse an open app window rather than stacking new ones. It is told
    // where to go by message (components/sw-nav.tsx) instead of
    // client.navigate(), which iPhone home-screen apps ignore: the tap used
    // to bring the app forward and leave it on the page it was already on.
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
        try { await c.focus() } catch (e) { /* focus refused: still send it there */ }
        c.postMessage({ type: 'mt-open', url })
        return
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url)
  })())
})
