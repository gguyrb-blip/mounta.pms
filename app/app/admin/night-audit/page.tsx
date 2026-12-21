'use client'
import React, { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import { BRAND_PREFIX } from '@/lib/brand'

interface Row { id: string; booking_ref: string; guest: string; source: string; is_ota: boolean; rate: number; room_posted: boolean; fees_unposted: number; fee_labels: string[] }
interface Preview { date: string; bookings: Row[]; to_post: number; total: number }

const THB = (n: number) => '฿' + (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })
const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const SRC: Record<string, string> = { direct: 'Direct', airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda', trip_com: 'Trip.com', line_oa: 'LINE OA', walk_in: 'Walk-in', travel_agent: 'Travel agent' }

// Reads the query string, so it sits inside a Suspense boundary: without one
// this page cannot be built once and served static (see app/layout.tsx).
// The boundary shows nothing for the instant before the query is read.
export default function NightAuditPage() {
  return <Suspense fallback={null}><NightAuditPageBody /></Suspense>
}

function NightAuditPageBody() {
  const { activeId, activeProperty } = useAdminProperty()
  // ?date= so the bell's "this night was never closed" opens on that night
  // rather than on today, which is the one night that is never the problem.
  const searchParams = useSearchParams()
  const [date, setDate] = useState(() => {
    const d = searchParams.get('date')
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : bkkToday()
  })
  const [data, setData] = useState<Preview | null>(null)
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setMsg('')
    try {
      const qs = new URLSearchParams({ date }); if (activeId) qs.set('property_id', activeId)
      const r = await fetch(`/api/admin/night-audit?${qs}`); const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error'); setData(j)
    } catch (e) { setMsg((e as Error).message) } finally { setLoading(false) }
  }, [date, activeId])
  useEffect(() => { load() }, [load])

  async function runClose() {
    if (!data || data.to_post === 0) return
    setRunning(true); setMsg('')
    try {
      const r = await fetch('/api/admin/night-audit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, property_id: activeId || undefined }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error')
      setMsg(`✓ ปิดรอบวันแล้ว — โพสต์ค่าห้อง ${j.posted} รายการ${j.fees_posted ? ` + ค่าบริการ ${j.fees_posted} การจอง` : ''} เข้า folio`)
      await load()
    } catch (e) { setMsg('✗ ' + (e as Error).message) } finally { setRunning(false) }
  }

  const card: React.CSSProperties = { background: 'var(--mt-card)', border: '1px solid var(--mt-line)', borderRadius: 14, padding: 20 }

  return (
    <>
      <AdminTopbar title="ปิดรอบวัน · Night audit" />
      <div className="admin-content" style={{ maxWidth: 900 }}>
        <div className="admin-page-header">
          <div>
            <h1>ปิดรอบวัน (Night audit)</h1>
            <div className="sub">โพสต์ค่าห้องของคืนนั้นเข้า folio ให้ทุกห้องที่เข้าพัก · {activeProperty?.name?.replace(BRAND_PREFIX, '') ?? 'ทุกสาขา'}</div>
          </div>
        </div>

        <div style={{ ...card, marginBottom: 18, display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div>
            <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, display: 'block', marginBottom: 5 }}>คืนของวันที่</label>
            <input type="date" value={date} max={bkkToday()} onChange={e => e.target.value && setDate(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--mt-line)', fontSize: 'var(--fs-body)', fontFamily: 'inherit', color: 'var(--mt-ink)', background: '#fff' }} />
          </div>
          <div style={{ flex: 1, minWidth: 160, fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>
            {data && <>มี <b style={{ color: 'var(--mt-ink)' }}>{data.bookings.length}</b> ห้องเข้าพัก · ยังไม่โพสต์ <b style={{ color: data.to_post > 0 ? '#CA8A04' : '#16A34A' }}>{data.to_post}</b> · ยอดค่าห้องที่จะโพสต์ <b style={{ color: 'var(--mt-ink)' }}>{THB(data.total)}</b></>}
          </div>
          <button className="mt-btn" style={{ background: data && data.to_post > 0 ? 'var(--mt-terracotta)' : '#9CA3AF', color: '#fff', border: 'none' }}
            onClick={runClose} disabled={running || !data || data.to_post === 0}>
            {running ? 'กำลังปิดรอบ…' : `🌙 ปิดรอบวัน (${data?.to_post ?? 0})`}
          </button>
        </div>

        {msg && <div style={{ padding: 12, background: msg.startsWith('✓') ? '#F0FDF4' : '#FEF2F2', color: msg.startsWith('✓') ? '#15803D' : '#B91C1C', borderRadius: 8, marginBottom: 16, fontSize: 'var(--fs-small)' }}>{msg}</div>}

        <div style={card}>
          {loading && !data ? <div style={{ color: 'var(--mt-muted)' }}>กำลังโหลด…</div> : !data || data.bookings.length === 0 ? (
            <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-small)' }}>ไม่มีห้องเข้าพักในคืนนี้ (ต้องเป็นการจองที่เช็คอินแล้ว/ยืนยันแล้ว และคืนนี้อยู่ในช่วงเข้าพัก)</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table--wide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                <thead>
                  <tr style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px 8px 0', fontWeight: 600 }}>เลขจอง</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px 8px', fontWeight: 600 }}>แขก</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px 8px', fontWeight: 600 }}>ช่องทาง</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px 8px', fontWeight: 600 }}>ค่าห้อง/คืน</th>
                    <th style={{ textAlign: 'right', padding: '4px 0 8px 6px', fontWeight: 600 }}>สถานะ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bookings.map(r => (
                    <tr key={r.id} style={{ borderTop: '1px solid var(--mt-line)' }}>
                      <td style={{ padding: '9px 6px 9px 0', fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{r.booking_ref}</td>
                      <td style={{ padding: '9px 6px' }}>{r.guest}</td>
                      <td style={{ padding: '9px 6px' }}>{SRC[r.source] ?? r.source}</td>
                      <td style={{ padding: '9px 6px', textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>
                        {THB(r.rate)}
                        {r.fees_unposted > 0 && (
                          <div style={{ fontSize: 'var(--fs-caption)', color: '#7C3AED', fontFamily: 'inherit' }} title={r.fee_labels.join(', ')}>+ ค่าบริการ {THB(r.fees_unposted)}</div>
                        )}
                      </td>
                      <td style={{ padding: '9px 0 9px 6px', textAlign: 'right' }}>
                        {r.room_posted && r.fees_unposted === 0
                          ? <span style={{ color: '#16A34A', fontWeight: 600 }}>✓ โพสต์แล้ว</span>
                          : <span style={{ color: '#CA8A04', fontWeight: 600 }}>{r.room_posted ? 'รอโพสต์ fee' : 'รอโพสต์'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 14, lineHeight: 1.6 }}>
          💡 กด <b>ปิดรอบวัน</b> ทุกวัน → ระบบโพสต์ <b>ค่าห้อง (รายคืน) + ค่าบริการที่คีย์ไว้</b> เข้า Cashier/folio ให้แต่ละห้อง · การตัดจ่าย (รวม City Ledger ของ OTA) ทำเองใน Cashier ทุกใบ · กดซ้ำวันเดิมไม่โพสต์เบิ้ล
        </div>
      </div>
    </>
  )
}
