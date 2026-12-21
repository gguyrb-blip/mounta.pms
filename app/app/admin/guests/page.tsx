'use client'
// The guest book.
//
// It was a list of names with a passport number beside them, and the question
// the desk actually asks it — "have we had this person before, and when did
// they last leave?" — took a separate search of the bookings list to answer.
// So each row now carries the identity in full, the document on file, and the
// last stay: its booking number and the date they checked out. The row is a
// link; everything else is on the profile behind it.
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { UserIcon, SearchIcon } from '@/components/kiosk/icons'

interface LastBooking {
  id: string; ref: string; check_in: string; check_out: string
  left_on: string | null; status: string
}
interface GuestRow {
  id: string
  full_name: string
  nationality: string | null
  passport_number: string | null
  phone: string | null
  email: string | null
  date_of_birth: string | null
  gender: string | null
  tm30_consent: boolean
  is_vip: boolean
  notes: string | null
  has_photo: boolean
  stays: number
  upcoming: number
  total_spent: number
  last_booking: LastBooking | null
}

const fmt = (s: string | null | undefined) => s
  ? new Date(s.length > 10 ? s : s + 'T00:00:00+07:00')
      .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' })
  : '—'
const GENDER: Record<string, string> = { M: 'ชาย', F: 'หญิง' }
const retry: React.CSSProperties = {
  padding: '6px 14px', borderRadius: 8, fontSize: 'var(--fs-caption)', cursor: 'pointer',
  fontFamily: 'inherit', background: '#fff', border: '1px solid #E8C4BA', color: '#8C3A28',
}
/** Thirteen digits is a Thai ID card; anything else is a passport. */
const docKind = (n: string | null) => !n ? null : /^\d{13}$/.test(n.trim()) ? 'บัตร ปชช.' : 'Passport'

// Reads the query string, so it sits inside a Suspense boundary: without one
// this page cannot be built once and served static (see app/layout.tsx).
// The boundary shows nothing for the instant before the query is read.
export default function GuestsPage() {
  return <Suspense fallback={null}><GuestsPageBody /></Suspense>
}

function GuestsPageBody() {
  const { activeId } = useAdminProperty()
  const router = useRouter()
  const [guests, setGuests] = useState<GuestRow[]>([])
  const [loading, setLoading] = useState(true)
  // A failed request used to land in the same empty state as a property with no
  // guests, so "the migration has not been run" read as "you have no guests".
  // Those two are never the same answer and must never look alike.
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [vipOnly, setVipOnly] = useState(false)

  // Seeded from ?q=, because the top-bar search sends people here by name and
  // an unfiltered list of every guest we have ever had is not an answer.
  const searchParams = useSearchParams()
  useEffect(() => { const q = searchParams.get('q'); if (q) setQuery(q) }, [searchParams])

  const load = useCallback(() => {
    if (!activeId) return
    setLoading(true); setError(null)
    fetch(`/api/admin/guests?property_id=${activeId}`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok || d.error) { setError(d.error ?? `โหลดไม่สำเร็จ (${r.status})`); setGuests([]) }
        else setGuests(d.guests ?? [])
      })
      .catch(() => setError('เชื่อมต่อไม่สำเร็จ'))
      .finally(() => setLoading(false))
  }, [activeId])
  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return guests.filter(g => {
      if (vipOnly && !g.is_vip) return false
      if (!q) return true
      return g.full_name.toLowerCase().includes(q)
        || (g.passport_number ?? '').toLowerCase().includes(q)
        || (g.phone ?? '').includes(q)
        || (g.email ?? '').toLowerCase().includes(q)
        || (g.last_booking?.ref ?? '').toLowerCase().includes(q)
    })
  }, [guests, query, vipOnly])

  const vipCount = guests.filter(g => g.is_vip).length

  return (
    <>
      <AdminTopbar title="Guests" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Guests</h1>
            <div className="sub">ทุกคนที่เคยเข้าพัก · คลิกเพื่อดูประวัติและข้อมูลเอกสาร</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 300px', maxWidth: 380 }}>
            <SearchIcon size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--sann-muted)' }} />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="ค้นหาชื่อ เลขเอกสาร เบอร์โทร อีเมล เลขการจอง…"
              style={{
                width: '100%', padding: '9px 12px 9px 34px', border: '1px solid var(--sann-line)',
                borderRadius: 10, background: 'var(--sann-card)', fontSize: 'var(--fs-small)', outline: 'none',
                color: 'var(--sann-ink)', fontFamily: 'inherit',
              }}
            />
          </div>
          <button onClick={() => setVipOnly(v => !v)} style={{
            padding: '8px 14px', borderRadius: 999, fontSize: 'var(--fs-caption)', cursor: 'pointer', fontFamily: 'inherit',
            background: vipOnly ? 'var(--sann-terracotta)' : 'var(--sann-card)',
            border: `1px solid ${vipOnly ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
            color: vipOnly ? '#fff' : 'var(--sann-ink)', whiteSpace: 'nowrap',
          }}>★ ลูกค้าคนสำคัญ {vipCount ? `(${vipCount})` : ''}</button>
        </div>

        {loading ? (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>กำลังโหลด…</div>
        ) : error ? (
          <div className="sann-card" style={{ padding: 24, background: '#FEF3F0', border: '1px solid #F5D5CB', color: '#8C3A28' }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>โหลดรายชื่อลูกค้าไม่สำเร็จ</div>
            <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.6 }}>{error}</div>
            <button onClick={load} style={{ ...retry, marginTop: 10 }}>ลองใหม่</button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="sann-card" style={{ padding: 40, textAlign: 'center' }}>
            <UserIcon size={32} style={{ color: 'var(--sann-muted)', marginBottom: 12 }} />
            <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>
              {query || vipOnly ? 'ไม่พบลูกค้าที่ตรงกับที่ค้นหา' : 'ยังไม่มีลูกค้า'}
            </div>
          </div>
        ) : (
          <div className="sann-card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--sann-line)' }}>
                  {['ชื่อ', 'สัญชาติ / เพศ', 'เอกสาร', 'ติดต่อ', 'เข้าพัก', 'การจองล่าสุด', 'เช็คเอาต์ล่าสุด'].map(h => (
                    <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 600, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', letterSpacing: '.04em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((g, i) => (
                  <tr key={g.id}
                    onClick={() => router.push(`/admin/guests/${g.id}`)}
                    style={{
                      borderBottom: i < filtered.length - 1 ? '1px solid var(--sann-line)' : 'none',
                      cursor: 'pointer', transition: 'background .1s',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--sann-bg)')}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}>
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                        {g.is_vip && <span title="ลูกค้าคนสำคัญ" style={{ color: 'var(--sann-terracotta)' }}>★</span>}
                        {g.full_name}
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', display: 'flex', gap: 8 }}>
                        {g.date_of_birth && <span>เกิด {fmt(g.date_of_birth)}</span>}
                        {g.notes && <span title={g.notes}>📝</span>}
                        {g.upcoming > 0 && <span style={{ color: 'var(--sann-terracotta)' }}>มีจองล่วงหน้า {g.upcoming}</span>}
                      </div>
                    </td>
                    <td style={{ padding: '12px 14px', color: 'var(--sann-muted)', whiteSpace: 'nowrap' }}>
                      {g.nationality ?? '—'}{g.gender ? ` · ${GENDER[g.gender] ?? g.gender}` : ''}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>{g.passport_number ?? '—'}</div>
                      {g.passport_number && (
                        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>
                          {docKind(g.passport_number)}{g.has_photo ? ' · มีรูป' : ''}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <div>{g.phone ?? '—'}</div>
                      {g.email && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{g.email}</div>}
                    </td>
                    <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{g.stays} ครั้ง</div>
                      {g.total_spent > 0 && (
                        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)' }}>
                          ฿{g.total_spent.toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                      {g.last_booking ? (
                        <Link href={`/admin/bookings/${g.last_booking.id}`} onClick={e => e.stopPropagation()}
                          style={{ color: 'var(--sann-terracotta)', textDecoration: 'none', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>
                          {g.last_booking.ref}
                        </Link>
                      ) : '—'}
                    </td>
                    <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                      {g.last_booking ? fmt(g.last_booking.left_on ?? g.last_booking.check_out) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ marginTop: 12, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
          {filtered.length} คน{filtered.length !== guests.length ? ` จากทั้งหมด ${guests.length}` : ''}
        </div>
      </div>
    </>
  )
}
