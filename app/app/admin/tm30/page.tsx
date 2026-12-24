'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import NationalityPicker from '@/components/NationalityPicker'

interface Row {
  booking_ref: string
  guest_index: number
  is_primary: boolean
  first_name: string
  middle_name: string
  last_name: string
  gender: string
  passport_no: string
  nationality: string
  nationality_raw: string
  birth_date: string
  checkout_date: string
  phone: string
  include: boolean
}

const ymd = (d: Date) => d.toISOString().slice(0, 10)
const firstOfMonth = () => { const d = new Date(); return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))) }
const isCode = (s: string) => /^[A-Z0-9]{3}$/.test(s)
const rowReady = (r: Row) => !!(r.first_name.trim() && (r.gender === 'M' || r.gender === 'F') && r.passport_no.trim() && isCode(r.nationality))

export default function Tm30Page() {
  // TM-30 is filed per property, each with its own registered address — the
  // report has to follow the property picker, not blend both.
  const { activeId, properties } = useAdminProperty()
  const activeName = properties?.find(p => p.id === activeId)?.name ?? null
  const [from, setFrom] = useState(firstOfMonth())
  const [to, setTo] = useState(ymd(new Date()))
  const [field, setField] = useState<'checkin' | 'checkout'>('checkin')
  const [rows, setRows] = useState<Row[]>([])
  /** Stays that have begun with fewer registrations than guests. */
  const [missing, setMissing] = useState<{ booking_ref: string; check_in_date: string; expected: number; registered: number }[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3500) }

  // Rows on screen belong to the property they were loaded for. Switching the
  // picker must not leave the other property's guests sitting there ready to be
  // exported under this one's address.
  useEffect(() => { setRows([]); setMissing([]); setLoaded(false) }, [activeId])

  async function load() {
    if (!activeId) return
    setLoading(true); setLoaded(false)
    try {
      const r = await fetch(`/api/admin/tm30/guests?property_id=${activeId}&from=${from}&to=${to}&field=${field}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'โหลดข้อมูลไม่สำเร็จ')
      setRows((d.rows as Omit<Row, 'include'>[]).map((x) => ({ ...x, include: true })))
      setMissing(d.missing ?? [])
      setLoaded(true)
    } catch (e) {
      flash(e instanceof Error ? e.message : 'error')
    } finally { setLoading(false) }
  }

  function patch(i: number, p: Partial<Row>) {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...p } : r)))
  }

  const included = useMemo(() => rows.filter((r) => r.include), [rows])
  const readyCount = useMemo(() => included.filter(rowReady).length, [included])

  async function download() {
    const payload = included.map((r) => ({
      first_name: r.first_name, middle_name: r.middle_name, last_name: r.last_name,
      gender: r.gender, passport_no: r.passport_no, nationality: r.nationality,
      birth_date: r.birth_date, checkout_date: r.checkout_date, phone: r.phone,
    }))
    if (payload.length === 0) return flash('ยังไม่มีรายการที่เลือก')
    setBusy(true)
    try {
      const res = await fetch('/api/admin/tm30/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: payload, filename: `TM30-${from}_${to}` }),
      })
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'สร้างไฟล์ไม่สำเร็จ') }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `TM30-${from}_${to}.xls`
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
      flash('ดาวน์โหลดไฟล์แล้ว — นำเข้าได้ที่ tm30.immigration.go.th')
    } catch (e) {
      flash(e instanceof Error ? e.message : 'error')
    } finally { setBusy(false) }
  }

  const inp: React.CSSProperties = { width: '100%', border: '1px solid var(--mt-line)', borderRadius: 6, padding: '6px 8px', fontSize: 'var(--fs-small)', background: '#fff' }
  const th: React.CSSProperties = { textAlign: 'left', fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', padding: '8px 6px', whiteSpace: 'nowrap', position: 'sticky', top: 0, background: 'var(--mt-cream, #F4F7FB)', borderBottom: '1px solid var(--mt-line)' }
  const td: React.CSSProperties = { padding: '4px 6px', verticalAlign: 'middle' }

  return (
    <>
      <AdminTopbar breadcrumb={{ current: 'รายงาน ตม.30 (TM30)' }} title="TM30 — แจ้งที่พักคนต่างด้าว" />

      <div style={{ padding: 20, maxWidth: 1280, margin: '0 auto' }}>
        {/* Intro */}
        <div style={{ background: '#fff', border: '1px solid var(--mt-line)', borderRadius: 14, padding: '16px 18px', marginBottom: 16 }}>
          {/* Which property this report covers, stated where it cannot be missed:
              each one files TM-30 against its own registered address. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase', fontWeight: 700 }}>ที่พัก</span>
            <span style={{ fontSize: 'var(--fs-body)', fontWeight: 700, color: 'var(--mt-terracotta)' }}>{activeName ?? '—'}</span>
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>· เปลี่ยนที่พักได้จากเมนูด้านซ้าย</span>
          </div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>
            ดึงข้อมูลแขกที่กรอกผ่าน <strong>Online Check-in</strong> มาสร้างไฟล์ Excel ตามแบบฟอร์มของกรมตรวจคนเข้าเมือง
            แล้วนำไป import ที่ <a href="https://tm30.immigration.go.th/tm30" target="_blank" rel="noreferrer" style={{ color: 'var(--mt-terracotta)' }}>tm30.immigration.go.th</a>.
            ตรวจ/แก้ข้อมูลในตารางให้ครบก่อนดาวน์โหลด — ช่องที่ต้องมีคือ <strong>ชื่อ · เพศ · เลขพาสปอร์ต · สัญชาติ</strong>
          </div>
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 700 }}>
            กรองตาม
            <select value={field} onChange={(e) => setField(e.target.value as 'checkin' | 'checkout')} style={{ ...inp, width: 150 }}>
              <option value="checkin">วันเช็กอิน</option>
              <option value="checkout">วันเช็กเอาต์</option>
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 700 }}>
            ตั้งแต่
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...inp, width: 160 }} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 700 }}>
            ถึง
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ ...inp, width: 160 }} />
          </label>
          <button onClick={load} disabled={loading}
            style={{ background: 'var(--mt-terracotta)', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 20px', fontSize: 'var(--fs-small)', fontWeight: 700, cursor: 'pointer', opacity: loading ? 0.6 : 1 }}>
            {loading ? 'กำลังโหลด…' : 'ดึงข้อมูล'}
          </button>
          <a href={activeId ? `/api/admin/rr4?property_id=${activeId}&from=${from}&to=${to}` : undefined} target="_blank" rel="noreferrer"
            title="ทะเบียนผู้เข้าพักในโรงแรม (ร.ร.4) ของผู้ที่เข้าพักในช่วงวันที่นี้ ทั้งคนไทยและต่างชาติ พิมพ์ ลงชื่อ แล้วส่งนายทะเบียน"
            style={{ border: '1px solid var(--mt-line)', background: '#fff', color: 'var(--mt-ink, #0D294A)', borderRadius: 8, padding: '8px 18px', fontSize: 'var(--fs-small)', fontWeight: 700, textDecoration: 'none', pointerEvents: activeId ? 'auto' : 'none', opacity: activeId ? 1 : 0.5 }}>
            🖨 พิมพ์ ร.ร.4 (ทะเบียนผู้เข้าพัก)
          </a>
        </div>

        {/* Summary + download */}
        {loaded && (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
            <span style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-ink, #3F2B22)' }}>
              เลือก <strong>{included.length}</strong> รายการ · พร้อมส่ง <strong style={{ color: '#15803D' }}>{readyCount}</strong>
              {included.length - readyCount > 0 && <span style={{ color: '#C0392B' }}> · ข้อมูลไม่ครบ {included.length - readyCount}</span>}
            </span>
            <button onClick={download} disabled={busy || included.length === 0}
              style={{ background: '#15803D', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 20px', fontSize: 'var(--fs-small)', fontWeight: 700, cursor: 'pointer', opacity: busy || included.length === 0 ? 0.6 : 1 }}>
              {busy ? 'กำลังสร้างไฟล์…' : '⬇ ดาวน์โหลด Excel (.xls)'}
            </button>
            {included.length - readyCount > 0 && (
              <span style={{ fontSize: 'var(--fs-caption)', color: '#C0392B' }}>* แถวที่เป็นสีแดงยังกรอกไม่ครบ — ยังดาวน์โหลดได้ แต่ TM30 อาจไม่รับ</span>
            )}
          </div>
        )}

        {/* Holes in the register.
            Shown ABOVE the export, because a list of what was filed is worth
            less than knowing who is not on it — and this table is built from
            booking_guests, so a stay with no registration at all leaves no
            row here to notice. */}
        {loaded && missing.length > 0 && (
          <div style={{
            background: '#EEF5FF', border: '1px solid #C9DDF5', borderRadius: 14,
            padding: '14px 16px', marginBottom: 14, color: '#0958AE',
          }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              ⚠ มีผู้เข้าพัก {missing.reduce((n, m) => n + (m.expected - m.registered), 0)} คน จาก {missing.length} การจอง ที่เช็คอินแล้วแต่ยังไม่มีทะเบียนผู้พัก
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.65, marginBottom: 8 }}>
              ตม.30 และบัตร ร.ร.3 ยื่นจากทะเบียนนี้ — ถ้าไม่มี แปลว่าคนเหล่านี้ไม่ได้ถูกแจ้ง
              โดยมากเกิดจากอัปโหลดรูปเอกสารไม่สำเร็จตอนเช็คอิน กรุณาเพิ่มด้วยมือจากหน้าการจอง
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {missing.map((m) => (
                <a key={m.booking_ref} href={`/admin/bookings?q=${encodeURIComponent(m.booking_ref)}`}
                  style={{
                    fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', textDecoration: 'none',
                    background: '#fff', border: '1px solid #E8C4BA', borderRadius: 8,
                    padding: '5px 9px', color: '#0958AE',
                  }}>
                  {m.booking_ref} · {m.check_in_date} · {m.registered}/{m.expected}
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Table */}
        {loaded && rows.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid var(--mt-line)', borderRadius: 14, padding: 40, textAlign: 'center', color: 'var(--mt-muted)' }}>
            ไม่พบแขกที่กรอก Online Check-in ในช่วงวันที่นี้
          </div>
        )}

        {rows.length > 0 && (
          <div style={{ background: '#fff', border: '1px solid var(--mt-line)', borderRadius: 14, overflow: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 1100 }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: 34 }}></th>
                  <th style={th}>เลขจอง</th>
                  <th style={th}>First Name *</th>
                  <th style={th}>Middle</th>
                  <th style={th}>Last Name</th>
                  <th style={th}>เพศ *</th>
                  <th style={th}>Passport *</th>
                  <th style={th}>สัญชาติ *</th>
                  <th style={th}>วันเกิด</th>
                  <th style={th}>Check-out</th>
                  <th style={th}>โทร</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const bad = r.include && !rowReady(r)
                  return (
                    <tr key={`${r.booking_ref}-${r.guest_index}`} style={{ background: !r.include ? '#F7F5F2' : bad ? '#EEF5FF' : '#fff', borderBottom: '1px solid var(--mt-line)' }}>
                      <td style={{ ...td, textAlign: 'center' }}>
                        <input type="checkbox" checked={r.include} onChange={(e) => patch(i, { include: e.target.checked })} />
                      </td>
                      <td style={{ ...td, fontSize: 'var(--fs-caption)', fontFamily: 'monospace', whiteSpace: 'nowrap', color: 'var(--mt-muted)' }}>
                        {r.booking_ref}{!r.is_primary && <span title="ผู้ร่วมเข้าพัก"> ·{r.guest_index + 1}</span>}
                      </td>
                      <td style={{ ...td, minWidth: 130 }}><input value={r.first_name} onChange={(e) => patch(i, { first_name: e.target.value })} style={{ ...inp, ...(bad && !r.first_name.trim() ? { borderColor: '#C0392B' } : {}) }} /></td>
                      <td style={{ ...td, minWidth: 100 }}><input value={r.middle_name} onChange={(e) => patch(i, { middle_name: e.target.value })} style={inp} /></td>
                      <td style={{ ...td, minWidth: 130 }}><input value={r.last_name} onChange={(e) => patch(i, { last_name: e.target.value })} style={inp} /></td>
                      <td style={{ ...td, width: 80 }}>
                        <select value={r.gender} onChange={(e) => patch(i, { gender: e.target.value })} style={{ ...inp, ...(bad && r.gender !== 'M' && r.gender !== 'F' ? { borderColor: '#C0392B' } : {}) }}>
                          <option value="">—</option>
                          <option value="M">M ชาย</option>
                          <option value="F">F หญิง</option>
                        </select>
                      </td>
                      <td style={{ ...td, minWidth: 120 }}><input value={r.passport_no} onChange={(e) => patch(i, { passport_no: e.target.value })} style={{ ...inp, ...(bad && !r.passport_no.trim() ? { borderColor: '#C0392B' } : {}) }} /></td>
                      <td style={{ ...td, minWidth: 150 }}>
                        <NationalityPicker
                          value={r.nationality}
                          onChange={(code) => patch(i, { nationality: code })}
                          style={inp}
                          invalid={bad && !isCode(r.nationality)}
                          placeholder={r.nationality_raw ? `? ${r.nationality_raw}` : '— เลือก —'}
                        />
                      </td>
                      <td style={{ ...td, width: 120 }}><input value={r.birth_date} onChange={(e) => patch(i, { birth_date: e.target.value })} placeholder="DD/MM/YYYY" style={inp} /></td>
                      <td style={{ ...td, width: 120 }}><input value={r.checkout_date} onChange={(e) => patch(i, { checkout_date: e.target.value })} placeholder="DD/MM/YYYY" style={inp} /></td>
                      <td style={{ ...td, minWidth: 120 }}><input value={r.phone} onChange={(e) => patch(i, { phone: e.target.value })} style={inp} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loaded && !loading && (
          <div style={{ background: '#fff', border: '1px dashed var(--mt-line)', borderRadius: 14, padding: 40, textAlign: 'center', color: 'var(--mt-muted)' }}>
            เลือกช่วงวันที่แล้วกด “ดึงข้อมูล”
          </div>
        )}
      </div>

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: '#3F2B22', color: '#fff', padding: '12px 22px', borderRadius: 10, fontSize: 'var(--fs-small)', zIndex: 50, boxShadow: '0 8px 24px rgba(0,0,0,.2)' }}>
          {toast}
        </div>
      )}
    </>
  )
}
