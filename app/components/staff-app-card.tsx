'use client'
// "Put SANN on the home screen, then turn notifications on" — for /clean/today.
//
// Every piece of this already worked. The staff manifest gives /clean
// display:standalone, so the icon opens as an app; PushSetup subscribes the
// phone; and a guest asking for a clean room or towels from their stay pass
// already sends a `cleaning` push, which lib/push routes to housekeepers and
// lands them on /clean/today. What was missing was anyone finding it.
//
// The only way in was a grey "การแจ้งเตือน" button the size of the refresh
// button beside it. In the eleven days after it shipped, not one housekeeper
// phone subscribed: all nine rows in push_subscriptions belong to guests and
// to the two owners. A housekeeper on a round is not going to hunt for a
// setting, so the setting has to come to her.
//
// Hence a card at the top of the round, with the two steps in order. On iPhone
// the second is locked until the first is done, because iOS allows Web Push
// only to a home-screen web app — that is Apple's rule, and the usual way
// people fail here is turning on notifications in Safari and hearing nothing
// ever again. The card removes itself once the phone is set up, and ✕ puts it
// away for a week rather than for good.
import React, { useCallback, useEffect, useState } from 'react'
import { PushSetupSheet } from '@/components/push-setup'
import { BRAND_NAME } from '@/lib/brand'

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

// Chrome fires this once, early — before this card has asked the server
// anything — so it is caught at module load and kept.
let deferredInstall: InstallEvent | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e as InstallEvent })
}

const SNOOZE_KEY = 'mt_clean_appcard_snoozed'
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent)
const isInApp = () => /FBAN|FBAV|FB_IAB|Instagram|Line\/|LIFF|MicroMessenger/i.test(ua())
const isIOS = () => /iPhone|iPad|iPod/.test(ua())
  || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => typeof window !== 'undefined' && (
  (navigator as unknown as { standalone?: boolean }).standalone === true
  || window.matchMedia?.('(display-mode: standalone)').matches)

export function StaffAppCard({ api }: { api: '/api/admin/push' | '/api/clean/push' }) {
  const [ready, setReady] = useState(false)
  const [installed, setInstalled] = useState(false)
  const [ios, setIos] = useState(false)
  const [inApp, setInApp] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [canPrompt, setCanPrompt] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [hidden, setHidden] = useState(true)

  // Whether this phone is already subscribed is the server's answer about this
  // browser's own endpoint, not just the permission flag: a phone can have
  // said "Allow" and still have no row, which is exactly the silent half-set-up
  // state this card exists to finish.
  const refresh = useCallback(async () => {
    setInstalled(isStandalone())
    setIos(isIOS())
    setInApp(isInApp())
    setCanPrompt(!!deferredInstall)
    let on = false
    try {
      const reg = await navigator.serviceWorker?.getRegistration('/')
      const sub = reg ? await reg.pushManager.getSubscription() : null
      if (sub) {
        const r = await fetch(`${api}?endpoint=${encodeURIComponent(sub.endpoint)}`).then(x => x.json())
        on = !!r?.subscribed
      }
    } catch { /* no service worker, no subscription — the card is for exactly that */ }
    setSubscribed(on)
    setReady(true)
  }, [api])

  useEffect(() => { void refresh() }, [refresh])

  // Snoozing is per device, so it can come back empty or throw in a locked-down
  // browser; either way the card should show rather than disappear.
  useEffect(() => {
    let until = 0
    try { until = Number(localStorage.getItem(SNOOZE_KEY) ?? 0) } catch { /* show it */ }
    setHidden(Date.now() < until)
  }, [])

  const snooze = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)) } catch { /* this session only */ }
    setHidden(true)
  }

  async function install() {
    const ev = deferredInstall
    if (!ev) return
    deferredInstall = null
    setCanPrompt(false)
    await ev.prompt().catch(() => null)
    await ev.userChoice.catch(() => null)
    void refresh()
  }

  // Nothing to ask for: the phone is set up, or the card was put away.
  const done = subscribed && (installed || !ios)
  if (!ready || hidden || done) {
    return sheet ? <PushSetupSheet api={api} onClose={() => { setSheet(false); void refresh() }} /> : null
  }

  // iOS refuses Web Push outside a home-screen app, so step 2 is not offered
  // until step 1 is done. Android can subscribe straight from the browser, so
  // there the home screen is a convenience and notifications are not blocked.
  const stepOneDone = installed
  const stepTwoLocked = ios && !installed

  const card: React.CSSProperties = {
    margin: '0 0 14px', padding: '16px 16px 14px', borderRadius: 16,
    background: 'var(--mt-warning-soft, #F6E9D4)', color: 'var(--mt-warning-ink, #845D1E)',
    border: '1px solid rgba(132,93,30,.18)', position: 'relative',
  }
  const btn = (primary: boolean, disabled = false): React.CSSProperties => ({
    minHeight: 44, padding: '0 16px', borderRadius: 999, font: 'inherit',
    fontSize: 'var(--fs-small)', fontWeight: 700, cursor: disabled ? 'default' : 'pointer',
    border: primary ? 'none' : '1px solid rgba(132,93,30,.35)',
    background: primary ? 'var(--mt-terracotta)' : 'transparent',
    color: primary ? '#fff' : 'var(--mt-warning-ink, #845D1E)',
    opacity: disabled ? 0.45 : 1, whiteSpace: 'nowrap',
  })

  if (inApp) {
    return (
      <div style={card}>
        <Title>เปิดในเบราว์เซอร์ก่อน</Title>
        <Body>
          หน้านี้กำลังเปิดอยู่ในแอป LINE หรือ Facebook ซึ่งรับการแจ้งเตือนไม่ได้
          กดเมนู <b>⋯</b> มุมขวาบน แล้วเลือก <b>เปิดใน Safari</b> (iPhone) หรือ <b>เปิดใน Chrome</b> (Android)
        </Body>
      </div>
    )
  }

  return (
    <>
      <div style={card}>
        <button type="button" onClick={snooze} aria-label="ซ่อนไว้ก่อน"
          style={{ position: 'absolute', top: 8, right: 8, width: 32, height: 32, borderRadius: 16, border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit', opacity: .6, fontSize: 15 }}>✕</button>

        <Title>รับแจ้งเตือนเวลาแขกกดขอ</Title>
        <Body>
          เวลาแขกกดขอทำความสะอาดหรือขอผ้าจากบัตรเข้าพัก จะเด้งขึ้นที่หน้าจอมือถือทันที
          ทำครั้งเดียวต่อเครื่อง
        </Body>

        {/* Three ways in, because the phone decides which one exists. Chrome
            hands over a real install prompt; iPhone has none, so the sheet
            shows Apple's own three steps; and a Chrome that has not offered
            the prompt (already dismissed, or not eligible yet) leaves only the
            browser's own menu, which is a sentence, not a button. Offering a
            button that opens the wrong screen is worse than offering none. */}
        <Step n={1} done={stepOneDone} label={`เพิ่ม ${BRAND_NAME} ลงหน้าจอโฮม`}
          note={stepOneDone ? 'เพิ่มแล้ว'
            : ios ? 'จำเป็นบน iPhone ถ้าไม่เพิ่ม จะไม่มีเสียงแจ้งเตือนเลย'
            : canPrompt ? 'เปิดงานได้เร็วขึ้น ไม่ต้องพิมพ์ที่อยู่เว็บ'
            : 'กดเมนู ⋮ ของ Chrome แล้วเลือก “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”'}>
          {!stepOneDone && canPrompt && (
            <button type="button" style={btn(true)} onClick={() => void install()}>เพิ่มเลย</button>
          )}
          {!stepOneDone && !canPrompt && ios && (
            <button type="button" style={btn(true)} onClick={() => setSheet(true)}>ดูวิธีเพิ่ม</button>
          )}
        </Step>

        <Step n={2} done={subscribed} label="เปิดการแจ้งเตือน"
          note={subscribed ? 'เปิดแล้วบนเครื่องนี้' : stepTwoLocked ? `ทำขั้นที่ 1 ก่อน แล้วเปิดจากไอคอน ${BRAND_NAME} บนหน้าจอโฮม` : 'เลือกได้ว่าจะรับเรื่องอะไรบ้าง'}>
          {!subscribed && (
            <button type="button" style={btn(!stepTwoLocked, stepTwoLocked)} disabled={stepTwoLocked}
              onClick={() => setSheet(true)}>เปิดเลย</button>
          )}
        </Step>
      </div>
      {sheet && <PushSetupSheet api={api} onClose={() => { setSheet(false); void refresh() }} />}
    </>
  )
}

const Title = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 800, lineHeight: 1.3, paddingRight: 28 }}>{children}</div>
)

const Body = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.6, marginTop: 4, opacity: .92 }}>{children}</div>
)

function Step({ n, done, label, note, children }: {
  n: number; done: boolean; label: string; note: string; children?: React.ReactNode
}) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(132,93,30,.18)' }}>
      <span aria-hidden style={{
        width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center',
        fontSize: 'var(--fs-caption)', fontWeight: 800,
        background: done ? 'var(--mt-success, #5C7A4F)' : 'var(--mt-warning-ink, #845D1E)', color: '#fff',
      }}>{done ? '✓' : n}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 'var(--fs-body)', fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? .65 : 1 }}>{label}</span>
        <span style={{ display: 'block', fontSize: 'var(--fs-caption)', lineHeight: 1.5, opacity: .85, marginTop: 1 }}>{note}</span>
      </span>
      {children}
    </div>
  )
}
