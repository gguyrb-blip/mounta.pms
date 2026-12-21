'use client'
// The search box in the admin top bar.
//
// It was markup: an input with a placeholder and a ⌘K chip bound to nothing.
// This is the working version — one box that takes whichever identifier the
// person in front of staff happens to be reading out, whether that is our
// booking number, the OTA's own code, a name, a phone number or a room.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

interface Hit {
  kind: 'booking' | 'guest' | 'unit'
  title: string; sub: string; href: string; badge?: string | null
}

const KIND_ICON: Record<Hit['kind'], string> = { booking: '🗂', guest: '👤', unit: '🚪' }

const STATUS_TH: Record<string, string> = {
  confirmed: 'ยืนยันแล้ว', checked_in: 'เช็คอินแล้ว', checked_out: 'เช็คเอาต์แล้ว',
  cancelled: 'ยกเลิก', no_show: 'ไม่มา',
}

export function AdminSearch({ propertyId }: { propertyId: string | null }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // ⌘K / Ctrl-K, which the chip has been promising all along.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const run = useCallback((term: string) => {
    if (term.trim().length < 2) { setHits(null); setBusy(false); return }
    setBusy(true)
    const qs = new URLSearchParams({ q: term.trim() })
    if (propertyId) qs.set('property_id', propertyId)
    fetch(`/api/admin/search?${qs}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { setHits(d?.hits ?? []); setCursor(0) })
      .catch(() => setHits([]))
      .finally(() => setBusy(false))
  }, [propertyId])

  // Typed, not submitted — but a keystroke is not a query, so it waits for the
  // hand to stop.
  useEffect(() => {
    const t = setTimeout(() => run(q), 250)
    return () => clearTimeout(t)
  }, [q, run])

  const go = (h: Hit) => {
    setOpen(false); setQ(''); setHits(null)
    inputRef.current?.blur()
    router.push(h.href)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur(); return }
    if (!hits?.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => (c + 1) % hits.length) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => (c - 1 + hits.length) % hits.length) }
    if (e.key === 'Enter') { e.preventDefault(); go(hits[cursor] ?? hits[0]) }
  }

  const show = open && q.trim().length >= 2

  return (
    <div style={{ position: 'relative' }}>
      <div className="admin-search">
        <span style={{ color: 'var(--sann-muted)', display: 'inline-flex' }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>
        </span>
        <input
          ref={inputRef}
          value={q}
          onChange={e => { setQ(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="ค้นหาชื่อ เลขการจอง เลข OTA เบอร์โทร ห้อง"
        />
        <span className="kbd">⌘K</span>
      </div>

      {show && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />
          <div style={{
            position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 51,
            width: 420, maxWidth: 'calc(100vw - 24px)', maxHeight: '64vh', overflowY: 'auto',
            background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
            borderRadius: 12, boxShadow: '0 8px 28px rgba(0,0,0,.10)',
          }}>
            {busy && !hits && <Note>กำลังค้นหา…</Note>}
            {hits && hits.length === 0 && !busy && (
              <Note>ไม่พบ &ldquo;{q.trim()}&rdquo; — ลองเลขการจอง ชื่อ เบอร์โทร หรือเลขห้อง</Note>
            )}
            {(hits ?? []).map((h, i) => (
              <div key={`${h.kind}:${h.href}:${i}`}
                onMouseDown={e => { e.preventDefault(); go(h) }}
                onMouseEnter={() => setCursor(i)}
                style={{
                  display: 'flex', gap: 10, padding: '10px 13px', cursor: 'pointer',
                  borderTop: i === 0 ? 0 : '1px solid var(--sann-line)',
                  background: i === cursor ? 'var(--sann-bg-2, #F6F3EE)' : 'transparent',
                }}>
                <span style={{ fontSize: 'var(--fs-body)', lineHeight: 1.3, flexShrink: 0 }}>{KIND_ICON[h.kind]}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, lineHeight: 1.4 }}>{h.title}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2, lineHeight: 1.45 }}>{h.sub}</div>
                </div>
                {h.badge && (
                  <span style={{
                    flexShrink: 0, alignSelf: 'center', fontSize: 'var(--fs-micro)', fontWeight: 700,
                    padding: '2px 7px', borderRadius: 999,
                    background: 'var(--sann-bg-2, #F1EEE9)', color: 'var(--sann-muted)',
                  }}>{STATUS_TH[h.badge] ?? h.badge}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <div style={{ padding: '14px 13px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>{children}</div>
)
