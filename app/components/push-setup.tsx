'use client'
// Turn phone notifications on or off for THIS device, and pick what it hears.
//
// Used in two places: the admin avatar menu (staff) and /clean/today
// (housekeepers). Same screen, different API: lib/push-route decides what each
// may subscribe to.
//
// Most of this file is about the cases where it cannot work yet, because those
// are the ones people get stuck on:
//   · iPhone opened in Safari, not from the home-screen icon — iOS only allows
//     notifications to a home-screen web app, so it shows the three steps.
//   · Opened inside LINE / Facebook — those browsers cannot add to home screen
//     or receive pushes; it says to open in Safari / Chrome.
//   · Permission refused earlier — only the phone's settings can undo that.
import React, { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { BRAND_NAME } from '@/lib/brand'

type Topic = 'booking' | 'checkin' | 'cleaning' | 'housekeeping' | 'checkout' | 'urgent'

const TOPIC_LABEL: Record<Topic, { th: string; sub: string }> = {
  booking:  { th: 'การจองใหม่', sub: 'ทุกช่องทาง รวมถึง Walk-in' },
  checkin:  { th: 'ลูกค้าเช็คอิน', sub: 'เช็คอินที่ตู้ หรือกรอกฟอร์มเช็คอินออนไลน์' },
  cleaning: { th: 'ขอทำความสะอาด / เปลี่ยนผ้า', sub: 'ลูกค้ากดขอจากบัตรเข้าพัก' },
  housekeeping: { th: 'งานแม่บ้าน', sub: 'ห้องเสีย/ซ่อม · รอบวันนี้เสร็จ · Lost & Found' },
  checkout: { th: 'ลูกค้าแจ้งเช็คเอาต์', sub: 'ห้องว่างพร้อมให้เก็บ' },
  urgent:   { th: 'เรื่องด่วน', sub: 'ออกรหัสประตูไม่สำเร็จ · การจองที่ต้องคีย์เอง' },
}

type Env = 'ok' | 'ios-browser' | 'in-app' | 'unsupported'

function detectEnv(): Env {
  if (typeof window === 'undefined') return 'unsupported'
  const ua = navigator.userAgent
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|LIFF|MicroMessenger/i.test(ua)) return 'in-app'
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches
  if (ios && !standalone) return 'ios-browser'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return 'ok'
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? reg.pushManager.getSubscription() : null
}

export function PushSetup({ api }: { api: '/api/admin/push' | '/api/clean/push' }) {
  const [env, setEnv] = useState<Env>('ok')
  const [perm, setPerm] = useState<NotificationPermission>('default')
  const [allowed, setAllowed] = useState<Topic[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = useCallback(async () => {
    const e = detectEnv(); setEnv(e)
    if ('Notification' in window) setPerm(Notification.permission)
    const sub = e === 'ok' ? await currentSubscription().catch(() => null) : null
    setEndpoint(sub?.endpoint ?? null)
    const r = await fetch(`${api}${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ''}`).then(x => x.json()).catch(() => null)
    const all = (r?.allowed ?? []) as Topic[]
    setAllowed(all)
    setOn(!!r?.subscribed)
    setTopics((r?.topics as Topic[] | null) ?? all)
  }, [api])
  useEffect(() => { void refresh() }, [refresh])

  async function save(sub: PushSubscription, t: Topic[]) {
    const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), topics: t }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error ?? 'บันทึกไม่สำเร็จ')
  }

  async function enable() {
    setBusy(true); setMsg(null)
    try {
      const p = await Notification.requestPermission()
      setPerm(p)
      if (p !== 'granted') { setMsg({ ok: false, text: 'ยังไม่ได้อนุญาตการแจ้งเตือน' }); return }
      const k = await fetch('/api/push/key').then(x => x.json())
      if (!k.publicKey) throw new Error(k.error ?? 'ระบบแจ้งเตือนยังไม่พร้อม')
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      let sub = await reg.pushManager.getSubscription()
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.publicKey) })
      await save(sub, topics.length ? topics : allowed)
      setEndpoint(sub.endpoint); setOn(true)
      setMsg({ ok: true, text: 'เปิดการแจ้งเตือนบนเครื่องนี้แล้ว' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'เปิดไม่สำเร็จ' })
    } finally { setBusy(false) }
  }

  async function toggleTopic(t: Topic) {
    const next = topics.includes(t) ? topics.filter(x => x !== t) : [...topics, t]
    setTopics(next)
    if (!on) return
    const sub = await currentSubscription()
    if (sub) await save(sub, next).catch(e => setMsg({ ok: false, text: e.message }))
  }

  async function test() {
    setBusy(true); setMsg(null)
    const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint, test: true }) })
    const d = await r.json().catch(() => ({}))
    setMsg(r.ok ? { ok: true, text: 'ส่งแล้ว — ควรเด้งขึ้นภายในไม่กี่วินาที' } : { ok: false, text: d.error ?? 'ส่งไม่สำเร็จ' })
    setBusy(false)
  }

  async function disable() {
    setBusy(true); setMsg(null)
    const sub = await currentSubscription().catch(() => null)
    if (sub) {
      await fetch(api, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) })
      await sub.unsubscribe().catch(() => null)
    }
    setOn(false); setEndpoint(null); setBusy(false)
    setMsg({ ok: true, text: 'ปิดการแจ้งเตือนบนเครื่องนี้แล้ว' })
  }

  const box: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12 }
  const note: React.CSSProperties = { fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.6 }
  const btn = (primary?: boolean): React.CSSProperties => ({
    minHeight: 46, padding: '0 18px', borderRadius: 999, font: 'inherit', fontSize: 'var(--fs-body)', fontWeight: 600, cursor: busy ? 'default' : 'pointer',
    border: primary ? 'none' : '1px solid var(--mt-line)', background: primary ? 'var(--mt-terracotta)' : 'var(--mt-card)',
    color: primary ? '#fff' : 'var(--mt-ink)', opacity: busy ? 0.6 : 1,
  })

  if (env === 'in-app') return (
    <div style={box}>
      <Callout tone="warn">เบราว์เซอร์ในแอป LINE / Facebook รับการแจ้งเตือนไม่ได้</Callout>
      <div style={note}>กดเมนู ⋯ แล้วเลือก <b>เปิดใน Safari</b> (iPhone) หรือ <b>เปิดใน Chrome</b> (Android) จากนั้นเข้าหน้านี้อีกครั้ง</div>
    </div>
  )

  if (env === 'ios-browser') return (
    <div style={box}>
      <div style={{ fontWeight: 600 }}>ติดตั้งบน iPhone / iPad ก่อน</div>
      <Steps items={[
        <>กดปุ่ม <b>แชร์</b> ที่แถบของ Safari</>,
        <>เลื่อนลงแล้วเลือก <b>“เพิ่มไปยังหน้าจอโฮม”</b></>,
        <>กด <b>“เพิ่ม”</b> แล้วเปิดจากไอคอน {BRAND_NAME} บนหน้าจอโฮม แล้วกลับมาที่เมนูนี้</>,
      ]} />
      <Callout tone="warn">ต้องใช้ iOS 16.4 ขึ้นไป และต้อง<b>เปิดจากไอคอนบนหน้าจอโฮม</b>เท่านั้น ถ้าเคยเพิ่มไอคอน {BRAND_NAME} ไว้ก่อนหน้านี้ ให้ลบไอคอนเดิมแล้วเพิ่มใหม่ครั้งหนึ่ง</Callout>
    </div>
  )

  if (env === 'unsupported') return (
    <div style={box}><Callout tone="warn">เบราว์เซอร์นี้ยังไม่รองรับการแจ้งเตือน ลองใช้ Chrome (Android/คอม) หรือ Safari บน iPhone ที่เพิ่มไว้ในหน้าจอโฮม</Callout></div>
  )

  return (
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: on ? 'var(--mt-success)' : 'var(--mt-line)', flexShrink: 0 }} />
        <span style={{ fontWeight: 600 }}>{on ? 'เครื่องนี้รับการแจ้งเตือนอยู่' : 'เครื่องนี้ยังไม่ได้เปิดการแจ้งเตือน'}</span>
      </div>

      {perm === 'denied' && (
        <Callout tone="bad">เครื่องนี้เคยปฏิเสธการแจ้งเตือนไว้ เปิดได้ที่ <b>ตั้งค่า → การแจ้งเตือน → {BRAND_NAME}</b> (iPhone) หรือไอคอนแม่กุญแจข้างที่อยู่เว็บ (Chrome) แล้วกลับมาที่นี่</Callout>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ ...note, marginBottom: 4 }}>แจ้งเตือนเรื่อง</div>
        {allowed.map(t => (
          <label key={t} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 0', borderTop: '1px solid var(--mt-line)', cursor: 'pointer' }}>
            <input type="checkbox" checked={topics.includes(t)} onChange={() => void toggleTopic(t)}
              style={{ width: 20, height: 20, marginTop: 2, accentColor: 'var(--mt-terracotta)', flexShrink: 0 }} />
            <span>
              <span style={{ display: 'block', fontWeight: 500 }}>{TOPIC_LABEL[t].th}</span>
              <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{TOPIC_LABEL[t].sub}</span>
            </span>
          </label>
        ))}
      </div>

      {msg && <Callout tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Callout>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!on ? (
          <button type="button" style={{ ...btn(true), flex: 1 }} disabled={busy || perm === 'denied' || !topics.length} onClick={() => void enable()}>
            {busy ? 'กำลังเปิด…' : 'เปิดการแจ้งเตือน'}
          </button>
        ) : (
          <>
            <button type="button" style={{ ...btn(true), flex: 1 }} disabled={busy} onClick={() => void test()}>ส่งทดสอบ</button>
            <button type="button" style={btn()} disabled={busy} onClick={() => void disable()}>ปิดบนเครื่องนี้</button>
          </>
        )}
      </div>
      <div style={note}>ตั้งค่าแยกตามเครื่อง เปิดบนมือถือเครื่องนี้ ไม่กระทบเครื่องอื่น</div>
    </div>
  )
}

function Callout({ tone, children }: { tone: 'ok' | 'warn' | 'bad'; children: React.ReactNode }) {
  const c = tone === 'ok' ? { bg: 'rgba(92,122,79,.12)', fg: 'var(--mt-success)' }
    : tone === 'bad' ? { bg: 'rgba(168,69,59,.1)', fg: 'var(--mt-danger, #A8453B)' }
    : { bg: 'var(--mt-warning-soft, #F6E9D4)', fg: 'var(--mt-warning-ink, #845D1E)' }
  return <div role="status" style={{ padding: '12px 14px', borderRadius: 14, background: c.bg, color: c.fg, fontSize: 'var(--fs-small)', lineHeight: 1.6 }}>{children}</div>
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {items.map((it, i) => (
        <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--mt-ink)', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
          <span style={{ fontSize: 'var(--fs-body)', lineHeight: 1.5 }}>{it}</span>
        </li>
      ))}
    </ol>
  )
}

/** The same screen as a sheet over the page, for the admin avatar menu.
 *  Portalled to <body>: it is opened from inside the sticky topbar, and a
 *  backdrop-filter there (v2 on a phone) would otherwise become the box a
 *  position:fixed child is measured against, squeezing the sheet into the bar. */
export function PushSetupSheet({ api, onClose }: { api: '/api/admin/push' | '/api/clean/push'; onClose: () => void }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  if (!mounted) return null
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="push-title" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(27,23,20,.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 460, maxHeight: '88dvh', overflowY: 'auto', background: 'var(--mt-card)', color: 'var(--mt-ink)', borderRadius: '24px 24px 0 0', padding: '20px 20px calc(24px + env(safe-area-inset-bottom, 0px))', boxShadow: '0 -20px 50px -20px rgba(0,0,0,.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div id="push-title" style={{ fontSize: 'var(--fs-title)', fontWeight: 700 }}>การแจ้งเตือนบนเครื่องนี้</div>
          <button type="button" onClick={onClose} aria-label="ปิด"
            style={{ width: 44, height: 44, borderRadius: 22, border: 0, background: 'var(--mt-bg-2)', cursor: 'pointer', color: 'var(--mt-ink)', fontSize: 18 }}>✕</button>
        </div>
        <PushSetup api={api} />
      </div>
    </div>,
    document.body,
  )
}
