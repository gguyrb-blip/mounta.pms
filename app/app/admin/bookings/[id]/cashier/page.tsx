'use client'
import React, { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { AdminTopbar } from '../../../admin-shell'
import CashierFolio from '@/components/cashier-folio'
import { SannLoader } from '@/components/sann-loader'

interface B {
  id: string; booking_ref: string; booking_source: string; status: string
  check_in_date: string; check_out_date: string; nights: number; num_guests: number
  room_type?: string | null; ota_guest_name?: string | null
  guests?: { full_name?: string } | null; rooms?: { type?: string } | null; properties?: { name?: string } | null
}

const fmtDate = (s?: string) => s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

export default function CashierPage() {
  const params = useParams<{ id: string }>()
  const [b, setB] = useState<B | null>(null)
  const [loading, setLoading] = useState(true)
  const [balance, setBalance] = useState<number | null>(null)
  const [checkingOut, setCheckingOut] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try { const r = await fetch(`/api/admin/bookings/${params.id}`); const { booking } = await r.json(); if (booking) setB(booking) }
    finally { setLoading(false) }
  }, [params.id])
  useEffect(() => { load() }, [load])

  async function checkout() {
    if (!window.confirm('เช็คเอาต์การจองนี้?')) return
    setCheckingOut(true); setMsg('')
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'checked_out' }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'เช็คเอาต์ไม่สำเร็จ')
      setMsg('✓ เช็คเอาต์เรียบร้อย'); await load()
    } catch (e) { setMsg('✗ ' + (e as Error).message) } finally { setCheckingOut(false) }
  }

  if (loading) return (<><AdminTopbar title="Cashier" /><div className="admin-content"><SannLoader label="กำลังโหลดโฟลิโอ…" /></div></>)
  if (!b) return (<><AdminTopbar title="Cashier" /><div className="admin-content"><div style={{ padding: 60, textAlign: 'center', color: '#B91C1C' }}>ไม่พบการจอง</div></div></>)

  const guest = b.guests?.full_name || b.ota_guest_name || '—'
  return (
    <>
      <AdminTopbar title={`Cashier · ${b.booking_ref}`} />
      <div className="admin-content" style={{ maxWidth: 860 }}>
        <div style={{ marginBottom: 14 }}>
          <Link href={`/admin/bookings/${b.id}`} style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-terracotta)', textDecoration: 'none', fontWeight: 600 }}>← กลับไปการจอง</Link>
        </div>

        {/* Booking summary */}
        <div className="admin-card" style={{ padding: '16px 20px', marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: '6px 24px', alignItems: 'baseline' }}>
          <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 700 }}>{b.booking_ref}</div>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{guest}</div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{fmtDate(b.check_in_date)} → {fmtDate(b.check_out_date)} · {b.nights} คืน · {b.num_guests} ท่าน</div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>{(b.room_type ?? b.rooms?.type ?? '').replace('_', ' ')} · {(b.booking_source ?? '').replace('_', ' ')}</div>
        </div>

        <CashierFolio bookingId={b.id} bookingRef={b.booking_ref} onBalance={setBalance} />

        {/* Check-out — enabled once the folio balance is 0 */}
        {b.status === 'checked_out' ? (
          <div className="admin-card" style={{ padding: 18, marginTop: 16, color: '#16A34A', fontWeight: 700, textAlign: 'center' }}>✓ เช็คเอาต์แล้ว</div>
        ) : b.status !== 'cancelled' && (() => {
          const settled = balance !== null && balance <= 0.005
          return (
            <div className="admin-card" style={{ padding: 18, marginTop: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 'var(--fs-small)', color: settled ? '#16A34A' : 'var(--sann-muted)' }}>
                {balance === null ? 'กำลังโหลดยอด…' : settled ? 'ยอดคงเหลือ 0 — พร้อมเช็คเอาต์' : 'ต้องตัดจ่ายให้ยอดคงเหลือเป็น 0 ก่อนถึงจะเช็คเอาต์ได้'}
              </div>
              <button className="sann-btn" disabled={!settled || checkingOut}
                style={{ background: settled ? '#16A34A' : '#9CA3AF', color: '#fff', border: 'none', cursor: settled && !checkingOut ? 'pointer' : 'not-allowed' }}
                onClick={checkout}>
                {checkingOut ? 'กำลังเช็คเอาต์…' : '✓ เช็คเอาต์'}
              </button>
            </div>
          )
        })()}

        {msg && <div style={{ padding: 12, marginTop: 12, borderRadius: 8, fontSize: 'var(--fs-small)', background: msg.startsWith('✓') ? '#F0FDF4' : '#FEF2F2', color: msg.startsWith('✓') ? '#15803D' : '#B91C1C' }}>{msg}</div>}
      </div>
    </>
  )
}
