'use client'
// lib/open-file.ts — open a photo, slip or PDF in a NEW tab, never in place.
//
// The admin is installed to the home screen, and an installed app has no back
// button: a file opened in the same window leaves the user stranded on it. A
// new tab opens over the app (on an iPhone, a Safari sheet with Done) and the
// app is still underneath when they close it.
//
// The catch is a file whose address has to be fetched first (a signed storage
// link). A browser only lets a page open a tab in direct answer to a tap, and
// by the time the fetch returns that moment has passed — iPhones drop the
// window.open silently. So the tab is opened FIRST, blank, inside the tap, and
// pointed at the file when the address arrives.

/** Open a known address in a new tab. */
export function openInNewTab(url: string) {
  window.open(url, '_blank', 'noopener')
}

/**
 * Open a file whose address is still being fetched. Call it straight from the
 * click handler, before any await: `openFileAfter(fetchUrl())`.
 * Resolves false (and closes the blank tab) when no address came back.
 */
export async function openFileAfter(getUrl: Promise<string | null | undefined>): Promise<boolean> {
  const w = window.open('', '_blank')
  try {
    const url = await getUrl
    if (!url) { w?.close(); return false }
    if (w && !w.closed) {
      w.opener = null
      w.location.href = url
    } else {
      // The browser refused the blank tab; this is the best that is left.
      window.open(url, '_blank', 'noopener')
    }
    return true
  } catch {
    w?.close()
    return false
  }
}

/** Running as the installed home-screen app (no browser chrome, no back button)? */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}
