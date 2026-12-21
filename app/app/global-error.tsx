'use client'

import { useEffect, useState } from 'react'
import { BRAND_NAME, HOTEL_WA_LINK } from '@/lib/brand'

/**
 * Shown when a render throws and nothing below caught it.
 *
 * A global-error replaces the whole document, so it cannot rely on the root
 * layout: it renders its own <html> and <body>, and its styles are inline
 * because globals.css is not loaded at this point. Without this file the
 * viewer got Next's own error screen, which in production says only
 * "Application error: a client-side exception has occurred".
 *
 * Every size and colour here is a LITERAL, deliberately. The project-wide
 * sweep onto --fs-* tokens reached this file in Oct 2026 and silently broke
 * it: with globals.css unloaded the custom properties resolve to nothing, so
 * the whole page fell back to the browser's default 16px — the one screen a
 * guest sees when everything else has already gone wrong. Do not tokenise it.
 */

/**
 * Something a guest can read down a phone line. No 0/O or 1/I, because this
 * number's whole job is to survive being spoken aloud by somebody who is
 * already annoyed.
 */
function makeRef(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = ''
  for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)]
  return s
}

/**
 * The app ships as hashed chunk files. Deploying replaces them, and the old
 * names stop being served — so a guest holding a page from ten minutes ago
 * asks for a file that is gone the moment they navigate. That is not a bug in
 * anything; the fix is simply to load the page again.
 *
 * Matched narrowly ON PURPOSE. Everything caught here gets reloaded instead of
 * shown, so a loose pattern would hide real faults behind a refresh loop.
 * These are the exact phrasings the engines use for a module that would not
 * load — nothing else.
 */
function isStaleChunk(e: Error): boolean {
  const s = `${e.name} ${e.message}`
  return /ChunkLoadError/i.test(s)
    || /Loading chunk [\w-]+ failed/i.test(s)
    // The engines disagree on the verb and a test caught it: Chrome says
    // "Failed to FETCH dynamically imported module", Firefox "error LOADING
    // dynamically imported module". Matching only one let Chrome's version
    // through to the apology screen.
    || /(fetch|load(ing)?) dynamically imported module/i.test(s)
    || /Importing a module script failed/i.test(s)   // Safari
}

/** One reload, ever, per tab per minute — a guest must never be put in a loop. */
const RELOAD_KEY = 'mt_chunk_reload_at'
function mayReload(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    return true
  } catch {
    // Private mode, blocked storage: without somewhere to remember the attempt
    // there is no way to promise it happens once, so it does not happen.
    return false
  }
}

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // `digest` only exists for errors thrown while rendering on the server. The
  // ones guests actually hit are client-side and arrive with nothing at all,
  // which is why this screen used to show no reference most of the time — the
  // one case where a guest reads a code out is the one case we had none.
  const [ref] = useState(() => error.digest?.slice(0, 10).toUpperCase() ?? makeRef())

  // Three states, not two, and the reason is a bug this had on the first
  // attempt. React REMOUNTS an error boundary while it retries, so anything
  // decided in a useState initialiser runs again on a fresh instance, and
  // anything cancelled in an effect cleanup is cancelled by that unmount — the
  // reload was scheduled, the old instance tore down, its cleanup killed the
  // timer, and the new instance found the once-only guard already spent. It
  // reported, set the guard, and then did nothing at all.
  //
  //   deciding  · a stale chunk. Show the quiet screen; the effect will say
  //               whether a reload is actually allowed. Never flashes the
  //               apology for a crash we are about to reload through.
  //   reloading · a reload is on its way.
  //   show      · the apology, for everything else and for a stale chunk that
  //               has already used its one reload.
  const stale = isStaleChunk(error)
  const [phase, setPhase] = useState<'deciding' | 'reloading' | 'show'>(stale ? 'deciding' : 'show')

  useEffect(() => {
    // Whether this reload is allowed is decided here, once, and the answer is
    // consumed immediately — mayReload() spends the guard when it says yes.
    const willReload = stale && mayReload()
    setPhase(willReload ? 'reloading' : 'show')

    // Reported BEFORE reloading, and that ordering is the whole argument for
    // reloading at all: the guest is spared the screen and the count still
    // reaches the bell. sendBeacon is what makes it survive the navigation.
    try {
      const body = JSON.stringify({
        ref,
        digest: error.digest ?? null,
        message: error.message,
        stack: error.stack,
        url: window.location.href,
        ua: navigator.userAgent,
        recovered: willReload,
      })
      const sent = navigator.sendBeacon?.('/api/client-error', new Blob([body], { type: 'application/json' }))
      if (!sent) {
        void fetch('/api/client-error', {
          method: 'POST', body, keepalive: true,
          headers: { 'Content-Type': 'application/json' },
        }).catch(() => null)
      }
    } catch { /* reporting is never worth a crash */ }

    // A beat, so the beacon is away before the document goes — and NO cleanup
    // cancelling it. A remount must not be able to call off a reload that has
    // already spent the one chance to do it.
    if (willReload) {
      setTimeout(() => { try { window.location.reload() } catch { /* nothing left to try */ } }, 250)
    }
  }, [error, ref, stale])

  // What a guest sees for the half-second before the page comes back. Not the
  // apology: nothing has gone wrong from where they are standing.
  if (phase !== 'show') {
    return (
      <html lang="th">
        <body style={{ margin: 0, background: '#F1F5FA', color: '#0D294A', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
          <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '32px 20px' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 28, color: '#1774ED', letterSpacing: '.02em' }}>{BRAND_NAME}</div>
              <p style={{ fontSize: 14, color: '#5B6B82', marginTop: 18 }}>
                กำลังโหลดหน้าใหม่…<br />
                <span lang="en">Refreshing…</span>
              </p>
            </div>
          </main>
        </body>
      </html>
    )
  }

  return (
    <html lang="th">
      <body style={{ margin: 0, background: '#F1F5FA', color: '#0D294A', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
        <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '32px 20px' }}>
          <div style={{ textAlign: 'center', maxWidth: 420 }}>
            <div style={{ fontSize: 28, color: '#1774ED', letterSpacing: '.02em' }}>{BRAND_NAME}</div>

            <h1 style={{ fontSize: 21, fontWeight: 600, margin: '22px 0 0' }}>ระบบขัดข้องชั่วคราว</h1>
            <p style={{ fontSize: 14, color: '#5B6B82', margin: '8px 0 0', lineHeight: 1.65 }}>
              ขออภัย หน้านี้โหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง<br />
              ถ้ายังไม่ได้ กรุณาติดต่อเรา เราช่วยท่านได้ทันที
            </p>
            <p lang="en" style={{ fontSize: 13, color: '#5B6B82', margin: '14px 0 0', lineHeight: 1.6 }}>
              Something went wrong loading this page. Try again, and if it still fails, message us.
            </p>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 26 }}>
              <button onClick={reset} style={{
                font: 'inherit', fontSize: 14, fontWeight: 700, padding: '12px 22px', borderRadius: 10,
                border: 'none', background: '#1774ED', color: '#fff', cursor: 'pointer',
              }}>ลองใหม่ · Try again</button>
              <a href={HOTEL_WA_LINK || undefined} style={{
                font: 'inherit', fontSize: 14, fontWeight: 600, padding: '12px 22px', borderRadius: 10,
                border: '1px solid #E2E9F2', background: '#fff', color: '#0D294A', textDecoration: 'none',
              }}>ทักแผนกต้อนรับ · Message us</a>
            </div>

            {/* Always shown now, not only when the server handed us a digest.
                It is what ties the guest in front of you to the report that
                reached the inbox, so staff can say "read me the code". */}
            <p style={{ fontSize: 11, color: '#8497B0', marginTop: 22, lineHeight: 1.7 }}>
              รหัสอ้างอิง · Reference<br />
              <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '.14em', color: '#0D294A', fontFamily: 'ui-monospace, monospace' }}>{ref}</span>
            </p>
          </div>
        </main>
      </body>
    </html>
  )
}
