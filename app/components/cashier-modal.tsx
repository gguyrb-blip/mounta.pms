'use client'
// CashierModal — the folio, over the board, without leaving it.
//
// The Cashier used to be a page, which is right when you go looking for one
// booking and wrong when you are working a board: taking payment on 109 threw
// away the whole morning's view, and coming back meant re-finding the day, the
// property and the scroll position. Money gets collected during turnover, in
// among nine other units, so it has to open in front of the work rather than
// instead of it.
//
// The folio itself is the same component the page uses. Only the frame is new,
// so there is one implementation of what a charge and a settlement mean.
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import CashierFolio from '@/components/cashier-folio'

interface B {
  id: string; booking_ref: string; booking_source: string; status: string
  check_in_date: string; check_out_date: string; nights: number; num_guests: number
  ota_guest_name?: string | null
  guests?: { full_name?: string } | null
}

const fmtDate = (s?: string) => s
  ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  : '—'

export default function CashierModal({
  bookingId, onClose, onChanged,
}: {
  bookingId: string
  onClose: () => void
  /** Fired when something happened that the page behind should reload for. */
  onChanged?: () => void
}) {
  const [b, setB] = useState<B | null>(null)
  const [loading, setLoading] = useState(true)
  const [balance, setBalance] = useState<number | null>(null)
  const [checkingOut, setCheckingOut] = useState(false)
  const [msg, setMsg] = useState('')
  // Anything settled in here changes the balance the board prints, so the
  // board is refreshed once on close rather than on every keystroke.
  const [dirty, setDirty] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}`)
      const { booking } = await r.json()
      if (booking) setB(booking)
    } finally { setLoading(false) }
  }, [bookingId])
  useEffect(() => { load() }, [load])

  const close = useCallback(() => {
    if (dirty) onChanged?.()
    onClose()
  }, [dirty, onChanged, onClose])

  // Escape closes, and the page behind must not scroll while it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [close])

  async function checkout() {
    if (!window.confirm(`Check out ${b?.booking_ref}?`)) return
    setCheckingOut(true); setMsg('')
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'checked_out' }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Check-out failed')
      setMsg('✓ Checked out'); setDirty(true); await load()
    } catch (e) { setMsg('✗ ' + (e as Error).message) } finally { setCheckingOut(false) }
  }

  const guest = b?.guests?.full_name || b?.ota_guest_name || '—'
  const settled = balance !== null && balance <= 0.005

  return (
    <div className="mt-dialog"
      onClick={close}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(24,20,16,.45)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        padding: '4vh 16px', overflowY: 'auto',
      }}
    >
      <div
        role="dialog" aria-modal="true" aria-label="Cashier"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 720, background: 'var(--mt-cream, #fff)',
          borderRadius: 16, boxShadow: '0 24px 60px rgba(0,0,0,.28)', overflow: 'hidden',
        }}
      >
        {/* Header — sticky, because the folio can run long */}
        <div style={{
          position: 'sticky', top: 0, zIndex: 1, background: '#fff',
          borderBottom: '1px solid var(--mt-line)', padding: '13px 18px',
          display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mt-muted)' }}>
              Cashier
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 700 }}>
                {b?.booking_ref ?? '…'}
              </span>
              <span style={{ fontSize: 'var(--fs-small)' }}>{guest}</span>
              {b && (
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
                  {fmtDate(b.check_in_date)} → {fmtDate(b.check_out_date)} · {b.nights} night{b.nights > 1 ? 's' : ''} · {b.num_guests} guest{b.num_guests > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
          <button onClick={close} aria-label="Close" style={{
            border: '1px solid var(--mt-line)', background: '#fff', borderRadius: 9,
            width: 32, height: 32, cursor: 'pointer', fontSize: 16, lineHeight: 1,
            color: 'var(--mt-muted)',
          }}>✕</button>
        </div>

        <div style={{ padding: 16 }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--mt-muted)', fontSize: 'var(--fs-body)' }}>
              Loading folio…
            </div>
          ) : !b ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#B91C1C' }}>Booking not found</div>
          ) : (
            <>
              <CashierFolio
                bookingId={b.id}
                bookingRef={b.booking_ref}
                onBalance={v => {
                  setBalance(prev => {
                    // The first balance is what the folio already was, not a
                    // change someone made — only later ones dirty the board.
                    if (prev !== null && Math.abs(prev - v) > 0.005) setDirty(true)
                    return v
                  })
                }}
              />

              {/* Check-out lives here too: a zero balance is the whole reason
                  the desk opened this, and making them close the modal to act
                  on it is the step that gets skipped. */}
              {b.status === 'checked_out' ? (
                <div className="admin-card" style={{ padding: 15, marginTop: 14, color: '#16A34A', fontWeight: 700, textAlign: 'center' }}>
                  ✓ Checked out
                </div>
              ) : b.status !== 'cancelled' && (
                <div className="admin-card" style={{
                  padding: 15, marginTop: 14, display: 'flex', alignItems: 'center',
                  justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
                }}>
                  <div style={{ fontSize: 'var(--fs-small)', color: settled ? '#16A34A' : 'var(--mt-muted)' }}>
                    {balance === null ? 'Loading balance…'
                      : settled ? 'Balance is 0 — ready to check out'
                      : 'Settle the folio to 0 before checking out'}
                  </div>
                  <button className="mt-btn" disabled={!settled || checkingOut}
                    style={{
                      background: settled ? '#16A34A' : '#9CA3AF', color: '#fff', border: 'none',
                      cursor: settled && !checkingOut ? 'pointer' : 'not-allowed',
                    }}
                    onClick={checkout}>
                    {checkingOut ? 'Checking out…' : '✓ Check out'}
                  </button>
                </div>
              )}

              {msg && (
                <div style={{
                  padding: 11, marginTop: 12, borderRadius: 8, fontSize: 'var(--fs-small)',
                  background: msg.startsWith('✓') ? '#F0FDF4' : '#FEF2F2',
                  color: msg.startsWith('✓') ? '#15803D' : '#B91C1C',
                }}>{msg}</div>
              )}

              <div style={{ marginTop: 14, textAlign: 'center' }}>
                <Link href={`/admin/bookings/${b.id}`} style={{
                  fontSize: 'var(--fs-small)', color: 'var(--mt-terracotta)', textDecoration: 'none', fontWeight: 600,
                }}>Open the full booking →</Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
