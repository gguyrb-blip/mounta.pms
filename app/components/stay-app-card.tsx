'use client'
// "Keep SANN on your home screen" + "turn on notifications", on the stay pass.
//
// The point is reach: when the desk replies in the chat, a guest with
// notifications on sees it on their lock screen; one without has to happen to
// open the pass again. So the pass asks — but it cannot do it for them:
//
//   · Every browser requires the guest's own tap on "Allow". No site can turn
//     notifications on by itself. What this does automatically: if the phone
//     already allowed SANN (granted earlier), it re-subscribes silently, and
//     when the pass is opened from the home-screen icon it leads with the
//     one-tap button instead of the instructions.
//   · iPhone only lets a web page notify once it was added to the home screen
//     and opened from that icon (iOS 16.4+). In Safari it shows the steps.
//   · Inside LINE / Facebook / Instagram neither works, so it says to open the
//     link in Safari or Chrome, with a copy button.
//
// The how-to opens as a bottom sheet (the owner's pick, after the way other
// Thai web apps explain it): numbered steps with the button each one is
// about, a note, and "เข้าใจแล้ว". On iPhone Safari and inside LINE/Facebook
// it opens by itself once per booking, after the valuables pop-up; the card
// stays on the pass to open it again.
//
// ✕ hides the card on this phone for this booking.
import React, { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { LineIcon } from '@/components/chat-media'
import { BRAND_NAME } from '@/lib/brand'

type Lang = 'th' | 'en' | 'zh'
type Mode = 'hidden' | 'in-app' | 'ios-steps' | 'ask' | 'denied' | 'install-only'
type Sheet = 'ios' | 'android' | 'in-app'

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

// Chrome fires this once, early — usually before the pass has loaded the data
// this card waits for — so it is caught at module load and kept.
let deferredInstall: InstallEvent | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e as InstallEvent })
}

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent)
const isInApp = () => /FBAN|FBAV|FB_IAB|Instagram|Line\/|LIFF|MicroMessenger/i.test(ua())
const isIOS = () => /iPhone|iPad|iPod/.test(ua()) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => typeof window !== 'undefined' && (
  (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches)
const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** Subscribe this phone (permission already granted) and tie it to the booking. */
async function subscribe(token: string) {
  const k = await fetch('/api/push/key').then(x => x.json())
  if (!k.publicKey) throw new Error('push unavailable')
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.publicKey) })
  const r = await fetch('/api/stay/push', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, subscription: sub.toJSON() }),
  })
  if (!r.ok) throw new Error('save failed')
}

export function StayAppCard({ token, lang, t, suppressAuto = false }: {
  token: string
  lang: Lang
  t: (th: string, en: string, zh?: string) => string
  /** Another pop-up is up (the valuables notice): hold the automatic sheet. */
  suppressAuto?: boolean
}) {
  const hideKey = `mt_app_card_${token}`
  const shownKey = `mt_a2hs_shown_${token}`
  const [mode, setMode] = useState<Mode>('hidden')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)
  const [canInstall, setCanInstall] = useState(false)

  const decide = useCallback(() => {
    let hidden = false
    try { hidden = localStorage.getItem(hideKey) === '1' } catch { /* show it */ }
    const standalone = isStandalone()
    setCanInstall(!!deferredInstall && !standalone)
    if (isInApp()) return hidden ? 'hidden' : 'in-app'
    if (isIOS() && !standalone) return hidden ? 'hidden' : 'ios-steps'
    if (!pushSupported()) return hidden || standalone ? 'hidden' : 'install-only'
    const p = Notification.permission
    if (p === 'granted') return 'hidden'
    if (p === 'denied') return hidden ? 'hidden' : 'denied'
    // Opened from the home-screen icon: lead with the button even if the card
    // was put away in the browser earlier — this is the moment it can work.
    return hidden && !standalone ? 'hidden' : 'ask'
  }, [hideKey])

  useEffect(() => {
    setMode(decide())
    // Already allowed on this phone: keep the subscription tied to this stay
    // without asking again.
    if (pushSupported() && Notification.permission === 'granted' && (!isIOS() || isStandalone())) {
      subscribe(token).catch(() => null)
    }
  }, [decide, token])

  // The how-to, once per booking, where it is the only way forward.
  useEffect(() => {
    if (suppressAuto || (mode !== 'ios-steps' && mode !== 'in-app')) return
    let shown = false
    try { shown = localStorage.getItem(shownKey) === '1' } catch { /* show it */ }
    if (shown) return
    const id = setTimeout(() => setSheet(mode === 'in-app' ? 'in-app' : 'ios'), 600)
    return () => clearTimeout(id)
  }, [mode, suppressAuto, shownKey])

  const closeSheet = () => {
    try { localStorage.setItem(shownKey, '1') } catch { /* may show again */ }
    setSheet(null)
  }

  const hide = () => {
    try { localStorage.setItem(hideKey, '1') } catch { /* back next visit */ }
    setMode('hidden')
  }

  async function enable() {
    setBusy(true)
    try {
      const p = await Notification.requestPermission()
      if (p === 'granted') { await subscribe(token); setDone(true); setTimeout(() => setMode('hidden'), 2500) }
      else setMode(p === 'denied' ? 'denied' : 'ask')
    } catch { setMode('ask') } finally { setBusy(false) }
  }

  /** Chrome's own install prompt when it offered one; otherwise the steps. */
  async function install() {
    const e = deferredInstall
    if (!e) { setSheet('android'); return }
    deferredInstall = null; setCanInstall(false)
    await e.prompt().catch(() => null)
  }

  const copyLink = () => {
    void navigator.clipboard?.writeText(window.location.href.split('?')[0])
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  if (mode === 'hidden') return null

  const wrap: React.CSSProperties = {
    position: 'relative', background: 'var(--mt-card, #fff)', border: '1px solid var(--mt-terracotta, #B23D1D)',
    borderRadius: 16, padding: '18px 18px 16px', display: 'flex', flexDirection: 'column', gap: 10,
  }
  const title: React.CSSProperties = { fontSize: 'var(--fs-body)', fontWeight: 700, paddingRight: 36, lineHeight: 1.4 }
  const note: React.CSSProperties = { fontSize: 'var(--fs-small)', color: 'var(--mt-muted, #8A7A6D)', lineHeight: 1.6 }
  const btn = (primary = true): React.CSSProperties => ({
    minHeight: 46, padding: '0 18px', borderRadius: 12, fontFamily: 'inherit', fontSize: 'var(--fs-body)', fontWeight: 600,
    cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
    border: primary ? 0 : '1px solid var(--mt-line, #E7DDD3)',
    background: primary ? 'var(--mt-terracotta, #B23D1D)' : 'transparent', color: primary ? '#fff' : 'var(--mt-ink, #3A2A22)',
  })
  const why = t('รับข้อความจากเจ้าหน้าที่ทันที แม้ปิดหน้านี้ไปแล้ว',
    'Get replies from our team straight away, even with this page closed.',
    '即使关闭此页面，也能立即收到工作人员的回复。')
  const notStandalone = !isStandalone()

  return (
    <div style={wrap}>
      <button type="button" onClick={hide} aria-label={t('ปิด', 'Close', '关闭')}
        style={{ position: 'absolute', top: 8, right: 8, width: 40, height: 40, borderRadius: 999, border: 0, background: 'transparent', cursor: 'pointer', fontSize: 16, color: 'var(--mt-muted, #8A7A6D)' }}>✕</button>

      {mode === 'ask' && (<>
        <div style={title}>{done
          ? <><LineIcon name="check" /> {t('เปิดการแจ้งเตือนแล้ว', 'Notifications are on', '已开启通知')}</>
          : <><LineIcon name="bell" /> {t(`เปิดการแจ้งเตือนจาก ${BRAND_NAME}`, `Turn on notifications from ${BRAND_NAME}`, `开启 ${BRAND_NAME} 通知`)}</>}</div>
        {!done && <div style={note}>{why}</div>}
        {!done && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={enable} disabled={busy} style={btn()}>
              {busy ? '…' : t('เปิดการแจ้งเตือน', 'Turn on notifications', '开启通知')}
            </button>
            {notStandalone && (
              <button type="button" onClick={install} style={btn(false)}>{t('เพิ่มไว้ที่หน้าจอโฮม', 'Add to home screen', '添加到主屏幕')}</button>
            )}
          </div>
        )}
      </>)}

      {mode === 'install-only' && (<>
        <div style={title}><LineIcon name="phone" /> {t('บันทึกบัตรเข้าพักไว้ที่หน้าจอโฮม', 'Keep your stay pass on your home screen', '将入住凭证添加到主屏幕')}</div>
        <div style={note}>{t('เปิดรหัสประตูและแชทกับเจ้าหน้าที่ได้ในแตะเดียว', 'Your door code and the chat with our team, one tap away.', '一键打开门锁密码和联系工作人员。')}</div>
        <button type="button" onClick={install} style={btn()}>{canInstall ? t('เพิ่มไว้ที่หน้าจอโฮม', 'Add to home screen', '添加到主屏幕') : t('ดูวิธีติดตั้ง', 'How to install', '查看安装方法')}</button>
      </>)}

      {mode === 'ios-steps' && (<>
        <div style={title}><LineIcon name="phone" /> {t(`เพิ่ม ${BRAND_NAME} ไว้ที่หน้าจอโฮม`, `Add ${BRAND_NAME} to your home screen`, `将 ${BRAND_NAME} 添加到主屏幕`)}</div>
        <div style={note}>{why} {t('บน iPhone ต้องติดตั้งไว้ที่หน้าจอโฮมก่อน', 'On iPhone, install it on your home screen first.', 'iPhone 需先添加到主屏幕。')}</div>
        <button type="button" onClick={() => setSheet('ios')} style={btn()}>{t('ดูวิธีติดตั้ง', 'How to install', '查看安装方法')}</button>
      </>)}

      {mode === 'in-app' && (<>
        <div style={title}><LineIcon name="phone" /> {t('เปิดลิงก์นี้ใน Safari หรือ Chrome', 'Open this link in Safari or Chrome', '请在 Safari 或 Chrome 中打开此链接')}</div>
        <div style={note}>{t('แอปที่เปิดอยู่ตอนนี้ บันทึกไว้หน้าจอโฮมและรับการแจ้งเตือนไม่ได้', 'The app you opened this in cannot add it to your home screen or show notifications.', '当前应用无法添加到主屏幕或显示通知。')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={btn()} onClick={() => setSheet('in-app')}>{t('ดูวิธี', 'Show me how', '查看方法')}</button>
          <button type="button" style={btn(false)} onClick={copyLink}>{copied ? t('คัดลอกแล้ว ✓', 'Copied ✓', '已复制 ✓') : t('คัดลอกลิงก์', 'Copy link', '复制链接')}</button>
        </div>
      </>)}

      {mode === 'denied' && (<>
        <div style={title}><LineIcon name="bell-off" /> {t('การแจ้งเตือนถูกปิดไว้', 'Notifications are blocked', '通知已被关闭')}</div>
        <div style={note}>{t(`เปิดได้ที่การตั้งค่าของเบราว์เซอร์หรือโทรศัพท์ → การแจ้งเตือน → ${BRAND_NAME} ระหว่างนี้ข้อความจากเจ้าหน้าที่จะอยู่ในแชทเมื่อเปิดหน้านี้`,
          `Turn them on in your browser or phone settings → Notifications → ${BRAND_NAME}. Meanwhile, replies wait in the chat on this page.`,
          `可在浏览器或手机设置 → 通知 → ${BRAND_NAME} 中开启。在此之前，回复会保留在本页面的聊天中。`)}</div>
      </>)}

      {sheet && <InstallSheet kind={sheet} lang={lang} onClose={closeSheet} onCopy={copyLink} copied={copied} />}
    </div>
  )
}

// ── the how-to sheet ────────────────────────────────────────────────────
// Two languages at once (owner's request), and here English leads whatever
// the rest of the pass is set to.
//
// The steps name menu items — "Share", "Add to Home Screen" — and the guest is
// about to go hunting for those words in Safari's own menu. Most guests here
// are foreign and have their phone in English, so the English wording is the
// one they can match against the screen; translating it first sends a Malay or
// Chinese guest looking for a Thai label their phone will never show. The
// guest's own language stays underneath, so nothing is lost — a Thai guest
// still reads Thai, one line down. English-reading guests get Thai second, as
// before, since there is nothing else to offer them.
type T = (th: string, en: string, zh?: string) => string
const inLang = (l: Lang): T => (th, en, zh) => (l === 'th' ? th : l === 'zh' ? (zh || en) : en)

function InstallSheet({ kind, lang, onClose, onCopy, copied }: {
  kind: Sheet
  lang: Lang
  onClose: () => void
  onCopy: () => void
  copied: boolean
}) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey) }
  }, [onClose])

  const t = inLang('en')
  const t2 = inLang(lang === 'en' ? 'th' : lang)
  const c = build(kind, t)
  const c2 = build(kind, t2)
  const both = (a: string, b: string) => `${a} · ${b}`
  const second: React.CSSProperties = { display: 'block', marginTop: 2, fontSize: 'var(--fs-small)', lineHeight: 1.45, opacity: 0.8 }


  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={both(c.title, c2.title)} onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        background: 'rgba(30,22,18,.38)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
        animation: 'mtFade .2s ease',
      }}>
      <style>{'@keyframes mtFade{from{opacity:0}to{opacity:1}}@keyframes mtUp{from{transform:translateY(40px);opacity:.6}to{transform:none;opacity:1}}'}</style>
      <div onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 520, boxSizing: 'border-box', background: 'var(--mt-card, #fff)', color: 'var(--mt-ink, #3A2A22)',
          borderRadius: '28px 28px 0 0', padding: '10px 20px calc(20px + env(safe-area-inset-bottom))',
          boxShadow: '0 -10px 40px rgba(30,22,18,.18)', animation: 'mtUp .26s cubic-bezier(.2,.8,.2,1)',
        }}>
        <div style={{ width: 44, height: 5, borderRadius: 999, background: 'var(--mt-line, #E7DDD3)', margin: '0 auto 14px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <div style={{ flex: 1, fontSize: 22, fontWeight: 700, lineHeight: 1.3 }}>
            {c.title}
            <span style={{ display: 'block', fontSize: 'var(--fs-body)', fontWeight: 500, color: 'var(--mt-muted, #6E6862)', marginTop: 2 }}>{c2.title}</span>
          </div>
          <button type="button" onClick={onClose} aria-label={both(t('ปิด', 'Close', '关闭'), t2('ปิด', 'Close', '关闭'))}
            style={{ width: 44, height: 44, borderRadius: 999, border: 0, background: 'var(--mt-bg-2, #F3EDE4)', cursor: 'pointer', fontSize: 17, color: 'inherit', flexShrink: 0 }}>✕</button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {c.steps.map(([icon, text], i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{
                flexShrink: 0, width: 34, height: 34, borderRadius: 999, background: 'var(--mt-terracotta, #B23D1D)', color: '#fff',
                fontSize: 15, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}>{i + 1}</span>
              <span style={{
                flexShrink: 0, width: 46, height: 46, borderRadius: 999, background: '#FDF3EE', border: '1px solid #F1D9CF',
                color: 'var(--mt-terracotta, #B23D1D)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}>{icon}</span>
              <span style={{ fontSize: 'var(--fs-body)', lineHeight: 1.5, color: 'var(--mt-muted, #6E6862)' }}>
                {text}
                <span style={second}>{c2.steps[i][1]}</span>
              </span>
            </div>
          ))}
        </div>

        <div style={{
          marginTop: 18, padding: '12px 14px', borderRadius: 14, background: '#FDF6E3', color: '#8A5A00',
          fontSize: 'var(--fs-small)', lineHeight: 1.6,
        }}>{c.note}<span style={second}>{c2.note}</span></div>

        {kind === 'in-app' && (
          <button type="button" onClick={onCopy}
            style={{ width: '100%', marginTop: 12, minHeight: 48, borderRadius: 14, border: '1px solid var(--mt-line, #E7DDD3)', background: 'transparent', fontFamily: 'inherit', fontSize: 'var(--fs-body)', fontWeight: 600, color: 'inherit', cursor: 'pointer' }}>
            {copied
              ? both(t('คัดลอกแล้ว ✓', 'Copied ✓', '已复制 ✓'), t2('คัดลอกแล้ว ✓', 'Copied ✓', '已复制 ✓'))
              : both(t('คัดลอกลิงก์', 'Copy link', '复制链接'), t2('คัดลอกลิงก์', 'Copy link', '复制链接'))}
          </button>
        )}
        <button type="button" onClick={onClose}
          style={{ width: '100%', marginTop: 12, minHeight: 52, borderRadius: 14, border: 0, background: 'var(--mt-terracotta, #B23D1D)', color: '#fff', fontFamily: 'inherit', fontSize: 17, fontWeight: 700, cursor: 'pointer' }}>
          {both(t('เข้าใจแล้ว', 'Got it', '知道了'), t2('เข้าใจแล้ว', 'Got it', '知道了'))}
        </button>
      </div>
    </div>,
    document.body,
  )
}

const B = ({ children }: { children: React.ReactNode }) => <b style={{ color: 'var(--mt-ink, #3A2A22)' }}>{children}</b>

/** The sheet's words in one language; rendered twice, once per language. */
function build(kind: Sheet, t: T): { title: string; steps: [React.ReactNode, React.ReactNode][]; note: React.ReactNode } {
  const content: Record<Sheet, { title: string; steps: [React.ReactNode, React.ReactNode][]; note: React.ReactNode }> = {
    ios: {
      title: t('ติดตั้งบน iPhone / iPad', 'Install on iPhone / iPad', '在 iPhone / iPad 上安装'),
      steps: [
        [<GShare key="i" />, <>{t('กดปุ่ม ', 'Tap ', '点击 ')}<B>{t('แชร์', 'Share', '分享')}</B>{t(' ที่แถบด้านล่าง (หรือด้านบน) ของ Safari', ' in the bar at the bottom (or top) of Safari', '按钮（位于 Safari 底部或顶部）')}</>],
        [<GPlusSquare key="i" />, <>{t('เลื่อนลงแล้วเลือก ', 'Scroll down and choose ', '向下滑动并选择')}<B>{t('“เพิ่มไปยังหน้าจอโฮม”', '“Add to Home Screen”', '“添加到主屏幕”')}</B></>],
        [<GPlus key="i" />, <>{t('กด ', 'Tap ', '点击')}<B>{t('“เพิ่ม”', '“Add”', '“添加”')}</B>{t(` แล้วเปิด ${BRAND_NAME} จากไอคอนบนหน้าจอโฮม`, `, then open ${BRAND_NAME} from the icon on your home screen`, `，然后从主屏幕图标打开 ${BRAND_NAME}`)}</>],
      ],
      note: <>{t('ต้องใช้ iOS 16.4 ขึ้นไป และต้อง ', `Needs iOS 16.4 or later, and ${BRAND_NAME} must be `, '需要 iOS 16.4 或更高版本，并且必须')}<b>{t('เปิดจากไอคอนบนหน้าจอโฮม', 'opened from the home-screen icon', '从主屏幕图标打开')}</b>{t(' เท่านั้น จึงจะเปิดการแจ้งเตือนได้', ' to turn on notifications.', '才能开启通知。')}</>,
    },
    android: {
      title: t('ติดตั้งบน Android', 'Install on Android', '在 Android 上安装'),
      steps: [
        [<GDotsV key="i" />, <>{t('กดปุ่ม ', 'Tap the ', '点击 Chrome 右上角的')}<B>{t('เมนู ⋮', 'menu ⋮', '菜单 ⋮')}</B>{t(' มุมขวาบนของ Chrome', ' at the top right of Chrome', '')}</>],
        [<GPhonePlus key="i" />, <>{t('เลือก ', 'Choose ', '选择')}<B>{t('“เพิ่มลงในหน้าจอหลัก”', '“Add to Home screen”', '“添加到主屏幕”')}</B>{t(' หรือ ', ' or ', '或')}<B>{t('“ติดตั้งแอป”', '“Install app”', '“安装应用”')}</B></>],
        [<GPlus key="i" />, <>{t('กด ', 'Tap ', '点击')}<B>{t('“เพิ่ม” / “ติดตั้ง”', '“Add” / “Install”', '“添加” / “安装”')}</B>{t(` แล้วเปิด ${BRAND_NAME} จากไอคอนบนหน้าจอ`, `, then open ${BRAND_NAME} from its icon`, `，然后从图标打开 ${BRAND_NAME}`)}</>],
      ],
      note: <>{t('บน Android ', 'On Android you can ', '在 Android 上，')}<b>{t('เปิดการแจ้งเตือนได้เลย', 'turn on notifications right away', '无需安装即可直接开启通知')}</b>{t(' ในหน้านี้ ไม่ต้องติดตั้งก่อนก็ได้', ' on this page — installing is optional.', '。')}</>,
    },
    'in-app': {
      title: t('เปิดใน Safari หรือ Chrome', 'Open in Safari or Chrome', '在 Safari 或 Chrome 中打开'),
      steps: [
        [<GDotsH key="i" />, <>{t('กดปุ่ม ', 'Tap ', '点击屏幕角落的')}<B>⋯</B>{t(' หรือ ', ' or ', '或')}<B>⋮</B>{t(' ที่มุมจอ', ' in a corner of the screen', '')}</>],
        [<GExternal key="i" />, <>{t('เลือก ', 'Choose ', '选择')}<B>{t('“เปิดในเบราว์เซอร์”', '“Open in browser”', '“在浏览器中打开”')}</B>{t(' หรือ ', ' or ', '或')}<B>“Open in Safari”</B></>],
        [<GPlus key="i" />, <>{t('จากนั้น ', 'Then ', '然后')}<B>{t(`เพิ่ม ${BRAND_NAME} ไว้ที่หน้าจอโฮม`, `add ${BRAND_NAME} to your home screen`, `将 ${BRAND_NAME} 添加到主屏幕`)}</B>{t(' ตามขั้นตอนที่ขึ้นมา', ' using the steps shown there', '')}</>],
      ],
      note: <>{t('แอป LINE, Facebook และ Instagram ', 'LINE, Facebook and Instagram ', 'LINE、Facebook 和 Instagram ')}<b>{t('บันทึกไว้หน้าจอโฮมและรับการแจ้งเตือนไม่ได้', 'cannot add to the home screen or show notifications', '无法添加到主屏幕或显示通知')}</b></>,
    },
  }
  return content[kind]
}

// Line glyphs for the steps, drawn like the buttons they point at.
const G = ({ children }: { children: React.ReactNode }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ display: 'block' }}>{children}</svg>
)
const GShare = () => <G><path d="M12 3v12M8 7l4-4 4 4M5 11v9h14v-9" /></G>
const GPlusSquare = () => <G><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></G>
const GPlus = () => <G><path d="M12 5v14M5 12h14" /></G>
const GDotsV = () => <G><path d="M12 5.5h.01M12 12h.01M12 18.5h.01" strokeWidth="3" /></G>
const GDotsH = () => <G><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="3" /></G>
const GPhonePlus = () => <G><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M12 9v6M9 12h6" /></G>
const GExternal = () => <G><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></G>
