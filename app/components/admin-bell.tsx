'use client'
// The bell in the admin top bar.
//
// ONE list, and that is the whole point: conditions somebody has to clear — an
// arrival with no door code, an OTA mail nobody could read. If it is in here it
// wants a hand; if it wants a hand it is in here. So the badge can be trusted,
// and an empty panel genuinely means there is nothing to do.
//
// It used to carry a second section beneath the alerts, the recent activity
// log. The owner had it removed on 9 Oct 2026: a log is to look back at, not to
// act on, and the three things that mattered were sitting under twenty bookings
// nobody needed to touch. The log still lives at /admin/activity-log, in the
// sidebar. Do not put it back here.
//
// Every row has an ✕, and the header a "clear all". Some alerts outlive their
// usefulness — a guest-page crash already fixed, an OTA email already handled
// by hand — and a badge that cannot be emptied stops being read. Clearing is
// logged, so the activity log says who cleared what.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useChatPing } from '@/lib/use-chat-ping'
import { BELL_EVENT } from '@/lib/bell-actions'

interface Alert {
  id: string; severity: 'urgent' | 'warn'
  title: string; detail: string; href: string | null; at: string | null
}
interface Feed {
  date: string
  alerts: Alert[]
  counts: { urgent: number; total: number }
  /** Realtime channel for this feed — see SWEEP_MS. */
  channel?: string | null
}

/**
 * How the bell finds out, and why there is still a timer at all.
 *
 * It used to ask the server every three minutes, open tab or not, and that
 * poll was the largest single share of the server CPU bill — twenty requests
 * an hour per desk, almost all of them answering "still nothing". So the
 * server now broadcasts on the staff Realtime channel the moment it logs
 * anything the bell is built from (lib/bell-actions), and this listens.
 * Anything that is logged therefore appears at once, not up to three minutes
 * later.
 *
 * The timer stays, at a fifth of the rate, because not every alert comes from
 * a logged event. "Arrives today and still has no door code", "laundry still
 * out", "last night was never audited" are read from the state of the
 * database and from what time it is — nothing fires when they become true, so
 * without a slow sweep they would wait for the next unrelated ping or for
 * somebody to switch tabs. Fifteen minutes is the compromise, and only while
 * the tab is actually in front of someone.
 */
const SWEEP_MS = 900_000

const timeAgo = (iso: string) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (mins < 1) return 'เมื่อกี้'
  if (mins < 60) return `${mins} นาทีที่แล้ว`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs} ชม.ที่แล้ว`
  return `${Math.round(hrs / 24)} วันที่แล้ว`
}

export function AdminBell({ propertyId }: { propertyId: string | null }) {
  const [open, setOpen] = useState(false)
  const [feed, setFeed] = useState<Feed | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    const qs = propertyId ? `?property_id=${encodeURIComponent(propertyId)}` : ''
    fetch(`/api/admin/notifications${qs}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d && !d.error) setFeed(d) })
      .catch(() => null)
  }, [propertyId])

  /** Optimistic: the row goes at once, and a failed save brings it back. */
  const clear = useCallback((alerts: Alert[]) => {
    if (!alerts.length) return
    const ids = new Set(alerts.map(a => a.id))
    setFeed(f => {
      if (!f) return f
      const left = f.alerts.filter(a => !ids.has(a.id))
      return { ...f, alerts: left, counts: { urgent: left.filter(a => a.severity === 'urgent').length, total: left.length } }
    })
    fetch('/api/admin/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [...ids], titles: Object.fromEntries(alerts.map(a => [a.id, a.title])) }),
    })
      .then(r => { if (!r.ok) throw new Error(String(r.status)) })
      .catch(() => { alert('เคลียร์การแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง'); load() })
  }, [load])

  const clearAll = () => {
    if (!feed?.alerts.length) return
    const urgentLeft = feed.alerts.filter(a => a.severity === 'urgent').length
    // Clearing an urgent one hides something that may still be true (a guest
    // with no door code), so all-at-once asks first.
    const msg = urgentLeft
      ? `เคลียร์ทั้งหมด ${feed.alerts.length} รายการ? (มีเรื่องด่วน ${urgentLeft} รายการ)`
      : `เคลียร์ทั้งหมด ${feed.alerts.length} รายการ?`
    if (window.confirm(msg)) clear(feed.alerts)
  }

  useEffect(() => { load() }, [load])

  // Instant: the server pings after logging anything the bell shows. The hook
  // also re-reads when the tab comes back into view, and falls back to asking
  // periodically only if the channel cannot connect at all.
  useChatPing(feed?.channel ?? null, load, SWEEP_MS, BELL_EVENT)

  // Slow sweep for the alerts no event announces. See SWEEP_MS.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) load() }, SWEEP_MS)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const urgent = feed?.counts.urgent ?? 0
  const total = feed?.counts.total ?? 0

  return (
    <div style={{ position: 'relative' }} ref={boxRef}>
      <button className="admin-icon-btn" aria-label="การแจ้งเตือน"
        onClick={() => { setOpen(o => !o); if (!open) load() }}
        style={{ position: 'relative' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6.5 6.5 0 0 0-6.5 6.5V13l-2 3v1h17v-1l-2-3V9.5A6.5 6.5 0 0 0 12 3Zm-2 17.5a2 2 0 0 0 4 0"/></svg>
        {total > 0 && (
          // Red only when something is genuinely urgent; the rest is amber, so
          // a red dot keeps meaning "now" instead of "there is a list".
          <span style={{
            position: 'absolute', top: 1, right: 1, minWidth: 15, height: 15, padding: '0 3px',
            borderRadius: 999, background: urgent > 0 ? '#B91C1C' : '#B45309', color: '#fff',
            fontSize: 'var(--fs-micro)', fontWeight: 800, lineHeight: '15px', textAlign: 'center',
          }}>{total > 9 ? '9+' : total}</span>
        )}
      </button>

      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
          {/* admin-bell-panel: on a phone this becomes fixed and spans the
              viewport — see admin.css. Anchored to the bell it ran off the
              left edge, because the bell is not the rightmost thing in the
              topbar (the avatar is), so `right: 0` starts ~46px inboard while
              the width assumed the full 100vw. And .admin-main is
              overflow:hidden, so what spilled was clipped rather than
              scrollable. Fixed positioning escapes both. */}
          <div className="admin-bell-panel" style={{
            position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 51,
            width: 380, maxWidth: 'calc(100vw - 24px)', maxHeight: '70vh', overflowY: 'auto',
            background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
            borderRadius: 12, boxShadow: '0 8px 28px rgba(0,0,0,.10)',
          }}>
            <div style={{
              display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8,
              padding: '12px 14px', borderBottom: '1px solid var(--sann-line)',
              position: 'sticky', top: 0, background: 'var(--sann-card)',
            }}>
              <span style={{ fontSize: 'var(--fs-small)', fontWeight: 700 }}>การแจ้งเตือน</span>
              <span style={{ display: 'flex', gap: 12 }}>
                {feed && feed.alerts.length > 0 && (
                  <button onClick={clearAll} style={headerBtn}>เคลียร์ทั้งหมด</button>
                )}
                <button onClick={load} style={headerBtn}>↻ รีเฟรช</button>
              </span>
            </div>

            {!feed && <Empty>กำลังโหลด…</Empty>}

            {feed && feed.alerts.length === 0 && (
              <div style={{ padding: '18px 14px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>
                ✓ ไม่มีอะไรต้องจัดการตอนนี้
              </div>
            )}

            {feed && feed.alerts.length > 0 && (
              <Section title={`ต้องจัดการ · ${feed.alerts.length}`}>
                {feed.alerts.map(a => (
                  <Row key={a.id} href={a.href} onGo={() => setOpen(false)}
                    onClear={() => clear([a])}
                    accent={a.severity === 'urgent' ? '#B91C1C' : '#B45309'}>
                    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, lineHeight: 1.45 }}>{a.title}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2, lineHeight: 1.5 }}>
                      {a.detail}{a.at ? ` · ${timeAgo(a.at)}` : ''}
                    </div>
                  </Row>
                ))}
              </Section>
            )}

          </div>
        </>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{
        padding: '9px 14px 5px', fontSize: 'var(--fs-micro)', fontWeight: 700, letterSpacing: '.09em',
        textTransform: 'uppercase', color: 'var(--sann-muted)',
      }}>{title}</div>
      {children}
    </div>
  )
}

const headerBtn: React.CSSProperties = {
  background: 'none', border: 0, padding: 0, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)',
  cursor: 'pointer', fontFamily: 'inherit',
}

function Row({ href, onGo, onClear, accent, children }: {
  href: string | null; onGo: () => void; onClear: () => void; accent: string | null; children: React.ReactNode
}) {
  const inner = (
    <div style={{ display: 'flex', gap: 9, padding: '9px 0 9px 14px', minWidth: 0, flex: 1 }}>
      {accent && <span style={{ width: 3, borderRadius: 2, background: accent, flexShrink: 0 }} />}
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  )
  // The ✕ sits beside the link, not inside it, so clearing never navigates.
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', borderTop: '1px solid var(--sann-line)' }}>
      {href
        ? <Link href={href} onClick={onGo} style={{ textDecoration: 'none', color: 'inherit', display: 'flex', minWidth: 0, flex: 1 }}>{inner}</Link>
        : inner}
      <button onClick={onClear} aria-label="เคลียร์การแจ้งเตือนนี้" title="เคลียร์" style={{
        background: 'none', border: 0, cursor: 'pointer', color: 'var(--sann-muted)',
        fontSize: 16, lineHeight: 1, padding: '10px 14px 10px 10px', flexShrink: 0, fontFamily: 'inherit',
      }}>✕</button>
    </div>
  )
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <div style={{ padding: '18px 14px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{children}</div>
)
