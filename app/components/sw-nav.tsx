'use client'
// Opens the page a tapped notification points at.
//
// public/sw.js used to call WindowClient.navigate() on the window it brought
// forward. iPhone home-screen apps ignore that: the tap focused SANN and left
// it on whatever page it was already showing, so a chat reply opened onto the
// door code instead of the chat. The service worker now posts the URL here and
// the page navigates itself, which works the same on iOS and Android.
import { useEffect } from 'react'

export function SwNav() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null
      if (d?.type !== 'sann-open' || typeof d.url !== 'string') return
      try {
        const to = new URL(d.url, window.location.origin)
        if (to.origin !== window.location.origin) return
        window.location.assign(to.href)
      } catch { /* malformed URL: stay put */ }
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    // Messages that arrived while the page was still loading wait for this.
    navigator.serviceWorker.startMessages?.()
    // A phone holding the previous sw.js swaps it now rather than whenever
    // the browser next gets round to checking (sw.js skips waiting).
    navigator.serviceWorker.getRegistration('/').then(r => r?.update()).catch(() => null)
    return () => navigator.serviceWorker.removeEventListener('message', onMsg)
  }, [])
  return null
}
