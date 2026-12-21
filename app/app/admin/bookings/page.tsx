'use client'
import { useModal } from '@/lib/use-modal'
import { tooBig } from '@/lib/photo-shrink'
import React, { useEffect, useState } from 'react'
import { LikelySame, type SameAs } from '@/components/likely-same'
import { OtaPill, OtaBadge, otaBrand } from '@/lib/ota-brand'
import { SPECIAL_REQUESTS, RequestTags } from '@/lib/special-requests'
import { VehicleTag } from '@/lib/vehicle'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { guestDisplayName } from '@/lib/guest-name'
import { RateBreakdownEditor } from '@/components/rate-breakdown-editor'
import { ExtraFeesEditor, type ExtraFee, defaultExtraFees } from '@/components/extra-fees-editor'
import { SannLoader } from '@/components/sann-loader'
import { SasaniTag } from '@/components/sasani-tag'

interface BookingRow {
  id: string
  booking_ref: string
  ota_reservation_number?: string | null
  booked_at?: string | null
  created_at?: string | null
  check_in_date: string
  check_out_date: string
  nights: number
  num_guests: number
  room_type: string | null
  total_amount: number
  paid_amount: number
  payment_status: string
  paid_via_beam?: boolean
  /** When the guest pressed "I am checking out" on their own stay pass. */
  guest_said_checkout_at?: string | null
  booking_source: string
  /** Booked or checked in by Sasani (the API reads her mark, not sending the notes). */
  sasani?: boolean
  special_requests?: string[] | null
  vehicle_plates?: string[] | null
  status: string
  ota_guest_name: string | null
  checkin_form_sent_at: string | null
  checkin_form_completed_at: string | null
  door_code: string | null
  guests?: { full_name: string; phone?: string; nationality?: string; email?: string }
  rooms?: { room_number: string; type: string; key_box_number?: string | null }
  beds?: { bed_code: string; position?: string | null } | null
  /** Set when this booking shares an OTA reservation with other beds — a
   *  party that one channel sold as several bookings. */
  group?: { size: number; units: string[]; index: number; ref: string } | null
}

/** A guest the search box found, with the history that makes them worth picking. */
interface GuestHit {
  id: string; full_name: string; phone: string | null; email: string | null
  nationality: string | null; passport_number: string | null
  date_of_birth: string | null; gender: string | null
  is_vip?: boolean; notes?: string | null
  /** Their most recent registration card — the document itself, and its photo. */
  registration: { id: string; full_name: string | null; has_photo: boolean } | null
  stays: number; lastStay: string | null; totalSpent: number
  recent: { ref: string; checkIn: string; checkOut: string; status: string }[]
  sameAs?: SameAs[]
}

// 'active' is every booking that is still happening. "All" includes the
// cancelled ones, which is right for a search and wrong for "who arrives today".
const ACTIVE_STATUSES = 'pending,open_date,confirmed,checked_in,checked_out'
const STATUSES = ['all', 'active', 'open_date', 'pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled']
const STATUS_LABEL: Record<string, string> = {
  all: 'All statuses', active: 'Active (excl. cancelled)',
  open_date: 'Open date · รอลูกค้าแจ้งวัน',
}
const SOURCES = ['all', 'walk_in', 'direct', 'travel_agent', 'airbnb', 'booking_com', 'agoda', 'trip_com', 'line_oa', 'complimentary']

const COMMON_NATIONALITIES = [
  'Thai', 'Malaysian', 'Singaporean', 'Chinese', 'Hong Kong', 'Taiwanese',
  'Indonesian', 'Vietnamese', 'Filipino', 'Japanese', 'Korean', 'Indian',
  'American', 'British', 'Australian', 'Canadian', 'French', 'German',
  'Spanish', 'Italian', 'Russian', 'Dutch', 'Swedish', 'Israeli',
  'Saudi', 'Emirati', 'Pakistani', 'Bangladeshi', 'Sri Lankan', 'Nepali',
]

function fmtDate(s: string) { return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }
function fmtDateY(s: string) { return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }
// Show the year so bookings across 2026/2027 read correctly. Year appears once
// (at the end) when both dates share a year, otherwise on both.
function fmtStay(ci: string, co: string) {
  const sameYear = new Date(ci).getUTCFullYear() === new Date(co).getUTCFullYear()
  return `${sameYear ? fmtDate(ci) : fmtDateY(ci)} → ${fmtDateY(co)}`
}
function fmtMoney(n: number) { return '฿ ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) }

/**
 * The number staff say out loud: a dorm booking is its bed (107), a private
 * room is the number on the door (111/112) rather than its sales name, and a
 * whole-house booking has no number at all.
 */
function unitLabel(b: BookingRow): { main: string; sub: string | null } {
  if (b.beds?.bed_code) {
    return {
      main: b.beds.bed_code,
      sub: b.beds.position === 'upper' ? 'เตียงบน' : b.beds.position === 'lower' ? 'เตียงล่าง' : null,
    }
  }
  const r = b.rooms
  if (!r) return { main: '—', sub: null }
  if (r.key_box_number) return { main: r.key_box_number, sub: r.room_number }
  return { main: r.room_number, sub: null }
}

const PAY_TEXT: Record<string, string> = {
  paid: 'Paid', paid_online: 'Paid online', partial: 'Partial', pending: 'Unpaid', refunded: 'Refunded',
}
const PAY_TONE: Record<string, string> = {
  paid: '#16A34A', paid_online: '#0E7490', partial: '#CA8A04', pending: '#B45309', refunded: '#94A3B8',
}

// Bangkok-day helpers: the server runs in UTC, so a plain toISOString() rolls
// the date over 7 hours early and "today" would start at 17:00 the day before.
const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const shiftDays = (ymd: string, n: number) => {
  const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const monthEdges = (offset = 0): [string, string] => {
  const [y, m] = bkkToday().split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1 + offset, 1))
  const end = new Date(Date.UTC(y, m + offset, 0))
  return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)]
}
const DATE_PRESETS: { label: string; range: () => [string, string] }[] = [
  { label: 'วันนี้',     range: () => [bkkToday(), bkkToday()] },
  { label: '7 วัน',      range: () => [bkkToday(), shiftDays(bkkToday(), 6)] },
  { label: 'เดือนนี้',   range: () => monthEdges(0) },
  { label: 'เดือนหน้า',  range: () => monthEdges(1) },
]

export default function AdminBookingsPage() {
  const { activeId } = useAdminProperty()
  const [bookings, setBookings] = useState<BookingRow[]>([])
  const [loading, setLoading] = useState(true)
  // Opens on confirmed reservations sorted by check-in, so the next guest to
  // arrive is at the top. All three controls stay switchable below.
  const [statusFilter, setStatusFilter] = useState('confirmed')
  const [sourceFilter, setSourceFilter] = useState('all')
  const [sortBy, setSortBy] = useState<'check_in' | 'booked'>('check_in')
  // Which date the range filters on. Normally it follows the sort, but the
  // quick views need check_out, which nothing sorts by.
  const [dateField, setDateField] = useState<'check_in' | 'check_out' | 'booked'>('check_in')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('asc')
  const [search, setSearch] = useState('')
  // Range applies to whichever date the list is sorted by, so one control
  // answers both "who arrives this week" and "what did we sell this month".
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  // Opening a booking and coming back must not silently drop the view staff
  // were working through — it stays until they turn it off. sessionStorage,
  // not state, because the page unmounts on the way to the detail screen.
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('sann.bookings.view')
      if (raw) {
        const v = JSON.parse(raw) as { from?: string; to?: string; field?: string; status?: string }
        if (v.from) setDateFrom(v.from)
        if (v.to) setDateTo(v.to)
        if (v.field === 'check_in' || v.field === 'check_out' || v.field === 'booked') setDateField(v.field)
        if (v.status) setStatusFilter(v.status)
      }
    } catch { /* a blocked storage must not break the page */ }
    setRestored(true)
  }, [])
  useEffect(() => {
    if (!restored) return
    try {
      sessionStorage.setItem('sann.bookings.view',
        JSON.stringify({ from: dateFrom, to: dateTo, field: dateField, status: statusFilter }))
    } catch { /* ignore */ }
  }, [restored, dateFrom, dateTo, dateField, statusFilter])
  // An OTA's new-booking email carries no detail, so staff save the channel's
  // reservation page as PDF and drop it here instead of keying five units. One
  // control for every channel — the server decides which one the file came from.
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function importPdf(file: File) {
    if (!activeId) return
    setImporting(true); setImportMsg(null)
    try {
      // Nothing can shrink a PDF, so this is a plain refusal rather than a
      // fix: Vercel drops a request body over 4.5 MB before the route runs,
      // and without this the screen would show its plain-text 413 as a bare
      // 'นำเข้าไม่สำเร็จ'. See lib/photo-shrink.
      if (tooBig(file)) {
        setImportMsg({ ok: false, text: 'ไฟล์ PDF ใหญ่เกินไป (เกิน 4 MB) — ลองแยกไฟล์หรือบีบอัดก่อน' })
        return
      }
      const fd = new FormData()
      fd.append('file', file)
      fd.append('property_id', activeId)
      const r = await fetch('/api/admin/bookings/import-pdf', { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setImportMsg({ ok: false, text: j.error ?? 'นำเข้าไม่สำเร็จ' }); return }
      const refs = (j.booking_refs ?? []).join(', ')
      setImportMsg({
        ok: true,
        text: j.action === 'created'
          ? `สร้าง ${j.booking_refs.length} การจอง: ${refs}` + (j.units ? ' · ' + j.units.map((u: { room: string; bed: string | null; amount: number }) => `${u.bed ? 'เตียง ' + u.bed : u.room} ฿${u.amount}`).join(' · ') : '')
          : j.action === 'reconciled' ? `อัปเดตการจองเดิม: ${refs}`
          : `การจองนี้มีอยู่แล้วและถูกต้อง: ${refs}`,
      })
      load()
    } catch {
      setImportMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' })
    } finally { setImporting(false) }
  }

  function load() {
    if (!activeId) return
    setLoading(true)
    const params = new URLSearchParams({
      property_id: activeId,
      status: statusFilter === 'active' ? ACTIVE_STATUSES : statusFilter,
      source: sourceFilter,
    })
    if (search) params.set('q', search)
    if (dateFrom) params.set('from', dateFrom)
    if (dateTo) params.set('to', dateTo)
    if (dateFrom || dateTo) params.set('date_field', dateField)
    fetch('/api/admin/bookings?' + params.toString())
      .then(r => r.json())
      .then(({ bookings: data }) => { setBookings(data ?? []); setLoading(false) })
      .catch(() => setLoading(false))
  }
  useEffect(load, [activeId, statusFilter, sourceFilter, search, dateFrom, dateTo, dateField])

  // Which quick view is on, read back OUT of the filters rather than stored
  // beside them — one source of truth, and it survives the trip into a booking
  // for free because the range already does.
  const todayStr = bkkToday()
  const quick: 'in' | 'out' | null =
    dateFrom === todayStr && dateTo === todayStr && dateField === 'check_in' ? 'in'
    : dateFrom === todayStr && dateTo === todayStr && dateField === 'check_out' ? 'out'
    : null
  function toggleQuick(which: 'in' | 'out') {
    if (quick === which) {
      setDateFrom(''); setDateTo(''); setDateField(sortBy); setStatusFilter('confirmed')
      return
    }
    // Every status, or an arrival that already checked in would drop out of
    // the list the moment staff processed it — exactly when they still want
    // to see it.
    setStatusFilter('active')
    setDateField(which === 'in' ? 'check_in' : 'check_out')
    setDateFrom(todayStr); setDateTo(todayStr)
  }

  // Sort by the chosen date (soonest arrival first, or newest booking first)
  const sortedBookings = [...bookings].sort((a, b) => {
    // Falling back to check_in_date put a booking with no booked_at above one
    // made today, purely because its stay is further out. created_at is when
    // the reservation actually reached us, so it answers "newest booking".
    const bookedKey = (x: BookingRow) =>
      x.booked_at ?? ((x.created_at ?? '').slice(0, 10) || x.check_in_date)
    const av = sortBy === 'booked' ? bookedKey(a) : a.check_in_date
    const bv = sortBy === 'booked' ? bookedKey(b) : b.check_in_date
    return sortDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv)
  })

  return (
    <>
      <AdminTopbar title="Bookings" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Bookings</h1>
            <div className="sub">
              {statusFilter === 'all' ? 'All reservations' : statusFilter === 'active' ? 'Active reservations' : statusFilter.replace('_', ' ')} · {bookings.length} shown
              {(dateFrom || dateTo) && ` · ${dateField === 'booked' ? 'booked' : dateField === 'check_out' ? 'check-out' : 'check-in'} ${dateFrom || '…'} → ${dateTo || '…'}`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="sann-btn secondary" style={{ cursor: importing ? 'progress' : 'pointer', margin: 0 }}
              title="บันทึกหน้ารายละเอียดการจองจาก OTA เป็น PDF แล้วเลือกไฟล์ที่นี่ — ระบบจะดูเองว่าเป็นของช่องทางไหน">
              {importing ? '⏳ กำลังอ่านไฟล์…' : '📄 นำเข้า PDF'}
              <input type="file" accept="application/pdf,.pdf" disabled={importing} style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importPdf(f) }} />
            </label>
            <button className="sann-btn" onClick={() => setShowCreate(true)}>+ New booking</button>
          </div>
        </div>

      {/* The two questions the desk asks all day. They stay on until turned
          off, including after opening one of the bookings and coming back. */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        {([['in', 'Check-in today'], ['out', 'Check-out today']] as const).map(([k, label]) => {
          const on = quick === k
          return (
            <button key={k} onClick={() => toggleQuick(k)}
              style={{
                padding: '9px 16px', borderRadius: 999, cursor: 'pointer', fontSize: 'var(--fs-small)', fontWeight: 600,
                border: `1px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                background: on ? 'var(--sann-terracotta)' : 'var(--sann-card)',
                color: on ? '#fff' : 'var(--sann-ink)',
              }}>
              {label}{on ? '  ✕' : ''}
            </button>
          )
        })}
        {quick && (
          <span style={{ alignSelf: 'center', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
            {bookings.length} shown · {todayStr}
          </span>
        )}
      </div>

      {/* Pending web bookings banner */}
      {(() => {
        const pending = bookings.filter(b => b.status === 'pending')
        if (pending.length === 0 || statusFilter === 'pending') return null
        return (
          <div
            onClick={() => setStatusFilter('pending')}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
              background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E40AF',
              borderRadius: 12, padding: '12px 16px', marginBottom: 14, fontSize: 'var(--fs-body)',
            }}
          >
            <span style={{ fontSize: 20 }}>🌐</span>
            <div style={{ flex: 1 }}>
              <b>{pending.length} การจองใหม่จากเว็บไซต์</b> รอยืนยัน — แตะเพื่อดู
            </div>
            <span style={{ fontSize: 18 }}>→</span>
          </div>
        )
      })()}

      {importMsg && (
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 14, padding: '12px 16px',
          borderRadius: 12, fontSize: 'var(--fs-small)', lineHeight: 1.6,
          background: importMsg.ok ? '#ECFDF3' : '#FEF2F2',
          border: `1px solid ${importMsg.ok ? '#A7F3D0' : '#FECACA'}`,
          color: importMsg.ok ? '#065F46' : '#991B1B',
        }}>
          <span style={{ fontSize: 'var(--fs-heading)' }}>{importMsg.ok ? '✓' : '⚠'}</span>
          <div style={{ flex: 1 }}>{importMsg.text}</div>
          <button onClick={() => setImportMsg(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', fontSize: 16, lineHeight: 1 }}>✕</button>
        </div>
      )}

      {/* Filters */}
      <div className="admin-card" style={{ padding: 16, marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="admin-input"
          style={{ flex: 1, minWidth: 220 }}
          placeholder="Search booking ref or guest name…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select className="admin-select" style={{ width: 160 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABEL[s] ?? s.replace('_', ' ')}</option>)}
        </select>
        <select className="admin-select" style={{ width: 160 }} value={sourceFilter} onChange={e => setSourceFilter(e.target.value)}>
          {SOURCES.map(s => <option key={s} value={s}>{s === 'all' ? 'All sources' : s.replace('_',' ')}</option>)}
        </select>
        <select className="admin-select" style={{ width: 150 }} value={sortBy} onChange={e => { const v = e.target.value as 'check_in' | 'booked'; setSortBy(v); setDateField(v) }} title="Sort by">
          <option value="check_in">Check-in date</option>
          <option value="booked">Booked date</option>
        </select>
        <button
          className="admin-select"
          onClick={() => setSortDir(d => (d === 'desc' ? 'asc' : 'desc'))}
          title={sortDir === 'desc' ? 'Newest first — tap for oldest first' : 'Oldest first — tap for newest first'}
          style={{ width: 44, cursor: 'pointer', fontWeight: 700, fontSize: 'var(--fs-heading)', lineHeight: 1, textAlign: 'center' }}
        >
          {sortDir === 'desc' ? '↓' : '↑'}
        </button>

        {/* Date range — on the same axis as the sort above */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
          <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600 }}>
            {dateField === 'booked' ? 'Booked between' : dateField === 'check_out' ? 'Check-out between' : 'Check-in between'}
          </span>
          <input type="date" className="admin-input" style={{ width: 160 }} value={dateFrom}
            max={dateTo || undefined} onChange={e => setDateFrom(e.target.value)} />
          <span style={{ color: 'var(--sann-muted)' }}>→</span>
          <input type="date" className="admin-input" style={{ width: 160 }} value={dateTo}
            min={dateFrom || undefined} onChange={e => setDateTo(e.target.value)} />
          {DATE_PRESETS.map(p => (
            <button key={p.label} className="admin-select" style={{ width: 'auto', padding: '0 12px', cursor: 'pointer', fontSize: 'var(--fs-caption)' }}
              onClick={() => { const [f, t] = p.range(); setDateFrom(f); setDateTo(t) }}>
              {p.label}
            </button>
          ))}
          {(dateFrom || dateTo) && (
            <button className="admin-select" style={{ width: 'auto', padding: '0 12px', cursor: 'pointer', fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)' }}
              onClick={() => { setDateFrom(''); setDateTo('') }}>
              ✕ ล้างช่วงวันที่
            </button>
          )}
        </div>
      </div>

      <div className="admin-card" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <SannLoader label="กำลังโหลดการจอง…" />
        ) : bookings.length === 0 ? (
          <div className="admin-table"><div className="empty" style={{ padding: 60 }}>No bookings match filters</div></div>
        ) : (
          <table className="admin-table admin-table--cards" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Ref</th>
                <th>Guest</th>
                <th>Stay</th>
                <th>Room / bed</th>
                <th>Nights</th>
                <th>Source</th>
                <th>Status</th>
                <th>Form</th>
                <th>Paid</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sortedBookings.map(b => {
                const name = guestDisplayName(b, 'Awaiting info')
                const formStatus = b.checkin_form_completed_at ? 'completed' : b.checkin_form_sent_at ? 'sent' : 'not_sent'
                return (
                  <tr key={b.id}>
                    <td data-label="" style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}>
                      {b.booking_ref}
                      {b.ota_reservation_number && (
                        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-terracotta)', marginTop: 2 }}>
                          {b.ota_reservation_number}
                        </div>
                      )}
                    </td>
                    <td data-label="Guest">
                      <div>
                        {name}
                        {/* The stay pass does not close a stay any more, so a
                            guest who says they have gone leaves no trace in
                            the status column. This is that trace, and it sits
                            next to the name because the name is what staff
                            scan this list by. */}
                        {b.guest_said_checkout_at && b.status === 'checked_in' && (
                          <span title={`ลูกค้าแจ้งเช็คเอาต์เมื่อ ${new Date(b.guest_said_checkout_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} — ยังไม่ได้เช็คเอาต์ในระบบ`}
                            style={{
                              marginLeft: 6, fontSize: 'var(--fs-micro)', padding: '1px 6px', borderRadius: 5,
                              background: '#DBEAFE', color: '#1E40AF', fontWeight: 700, whiteSpace: 'nowrap',
                            }}>🔔 แจ้งเช็คเอาต์</span>
                        )}
                      </div>
                      {/* One OTA reservation, several beds. Without this the
                          desk reads three strangers arriving at once; with it,
                          one party, and which of its beds this row is. */}
                      {b.group && (
                        <div title={`เลขจอง ${b.group.ref} · ${b.group.size} เตียง: ${b.group.units.join(', ')}`}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 3,
                            fontSize: 'var(--fs-micro)', padding: '1px 7px',
                            borderRadius: 5, background: 'var(--sann-warning-soft, #F6E9D4)',
                            color: 'var(--sann-warning-ink, #845D1E)', fontWeight: 700, whiteSpace: 'nowrap',
                          }}><span aria-hidden>👥</span>มาด้วยกัน {b.group.index}/{b.group.size} · {b.group.units.join(' · ')}</div>
                      )}
                      {b.guests?.phone && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{b.guests.phone}</div>}
                    </td>
                    <td data-label="Stay">
                      <div style={{ fontSize: 'var(--fs-small)' }}>{fmtStay(b.check_in_date, b.check_out_date)}</div>
                      {b.booked_at && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>booked {fmtDateY(b.booked_at)}</div>}
                    </td>
                    <td data-label="Room / bed">
                      {(() => {
                        const u = unitLabel(b)
                        return (
                          <>
                            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                              {b.beds?.bed_code ? '🛏 ' : ''}{u.main}
                            </div>
                            {u.sub && (
                              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {u.sub}
                              </div>
                            )}
                          </>
                        )
                      })()}
                    </td>
                    <td data-label="Nights">{b.nights ?? '—'}</td>
                    <td data-label="Source">
                      <OtaPill source={b.booking_source} />
                      {b.sasani && <div style={{ marginTop: 4 }}><SasaniTag full size={18} /></div>}
                      {b.special_requests?.length ? <div style={{ marginTop: 4 }}><RequestTags requests={b.special_requests} /></div> : null}
                      {/* Short form here: the count is what a list needs, and
                          the plates themselves are on the booking page. */}
                      {b.vehicle_plates?.length ? <div style={{ marginTop: 4 }}><VehicleTag plates={b.vehicle_plates} /></div> : null}
                    </td>
                    <td data-label="Status">
                      <span className={`admin-pill ${b.status}`}>{b.status.replace('_',' ')}</span>
                      {b.door_code && (
                        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, fontFamily: 'var(--ff-mono)', letterSpacing: '.12em', whiteSpace: 'nowrap' }}>
                          🔑 {b.door_code}
                        </div>
                      )}
                    </td>
                    <td data-label="Form">
                      {formStatus === 'completed' && <span style={{ color: 'var(--sann-success)', fontSize: 'var(--fs-caption)' }}>✓ Filled</span>}
                      {formStatus === 'sent' && <span style={{ color: 'var(--sann-warning)', fontSize: 'var(--fs-caption)' }}>⋯ Sent</span>}
                      {formStatus === 'not_sent' && <span style={{ color: 'var(--sann-muted)', fontSize: 12 }}>—</span>}
                    </td>
                    <td data-label="Paid" style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)' }}>
                      {fmtMoney(b.paid_amount)}
                      {b.paid_amount < b.total_amount && (
                        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-warning)' }}>of {fmtMoney(b.total_amount)}</div>
                      )}
                      {/* The amount alone never said whether the money is ours
                          yet, nor how it arrived. */}
                      <div style={{ fontSize: 'var(--fs-micro)', marginTop: 3, fontFamily: 'var(--ff-sans)', color: PAY_TONE[b.payment_status] ?? 'var(--sann-muted)' }}>
                        ● {PAY_TEXT[b.payment_status] ?? b.payment_status}
                        {b.paid_via_beam && <span style={{ marginLeft: 4, color: 'var(--sann-muted)' }}>· Beam</span>}
                      </div>
                    </td>
                    <td data-label="" style={{ textAlign: 'right' }}>
                      <Link href={`/admin/bookings/${b.id}`} className="admin-btn ghost">Open →</Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      </div>

      {showCreate && activeId && (
        <CreateBookingModal
          propertyId={activeId}
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); load() }}
        />
      )}
    </>
  )
}

// ─── Create-booking modal ─────────────────────────────────────────────
type AvailBed = { id: string; bed_code: string; key_box_code: string | null; free: boolean; occupied_by: string | null }
type AvailRoom = {
  id: string; room_number: string; type: string; capacity: number; key_box_code: string | null
  kind: 'private' | 'dorm'
  free?: boolean; occupied_by?: string | null
  beds?: AvailBed[]; beds_free?: number; beds_total?: number
}

const ROOM_TYPE_LABEL: Record<string, string> = {
  private_twin: 'เตียงคู่', private_queen: 'เตียงควีน', private_king: 'เตียงคิง',
  mixed_dorm: 'Dorm รวม', female_dorm: 'Dorm หญิง', male_dorm: 'Dorm ชาย',
}

function CreateBookingModal({
  propertyId, onClose, onCreated,
}: {
  propertyId: string
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const dialog = useModal(true, onClose)
  const router = useRouter()
  const today = new Date().toISOString().slice(0, 10)
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

  type Src = 'direct' | 'walk_in' | 'airbnb' | 'booking_com' | 'agoda' | 'trip_com' | 'line_oa' | 'travel_agent' | 'complimentary'

  // ── Returning guest ──────────────────────────────────────────────────
  const [guestQ, setGuestQ] = useState('')
  const [guestHits, setGuestHits] = useState<GuestHit[]>([])
  const [pickedGuest, setPickedGuest] = useState<GuestHit | null>(null)
  const [searching, setSearching] = useState(false)

  async function searchGuests(q: string) {
    setGuestQ(q); setPickedGuest(null)
    if (q.trim().length < 2) { setGuestHits([]); return }
    setSearching(true)
    try {
      const r = await fetch(`/api/admin/guests/search?q=${encodeURIComponent(q.trim())}`)
      const j = await r.json()
      setGuestHits(j.guests ?? [])
    } catch { setGuestHits([]) }
    finally { setSearching(false) }
  }

  /** Take the returning guest's details into the form, then get out of the way. */
  function pickGuest(g: GuestHit) {
    setPickedGuest(g); setGuestHits([]); setGuestQ('')
    setForm(f => ({
      ...f,
      full_name: g.full_name ?? f.full_name,
      // Only fill what the form has not got: the desk may already have keyed a
      // newer phone number than the one on file.
      phone: f.phone || g.phone || '',
      email: f.email || g.email || '',
      nationality: f.nationality || g.nationality || '',
      passport_number: f.passport_number || g.passport_number || '',
    }))
  }

  const [form, setForm] = useState({
    booking_source: 'booking_com' as Src,
    booked_at: today,           // ← actual reservation date
    check_in_date: today,
    check_out_date: tomorrow,
    num_guests: 2,
    room_id: '',
    bed_id: '',
    full_name: '',
    phone: '',
    email: '',
    nationality: '',
    passport_number: '',
    total_amount: '',
    paid_amount: '',
    payment_status: 'paid' as 'pending' | 'partial' | 'paid' | 'paid_online' | 'refunded',
    door_code: '',
    internal_notes: '',
    special_requests: [] as string[],
    ota_guest_name: '',
    ota_reservation_number: '',
    agent_id: '' as string,
    agent_voucher_number: '',
    agent_commission_amount: '',
  })

  const [basePrice, setBasePrice] = useState<number>(0)
  const [channelPrices, setChannelPrices] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [agents, setAgents] = useState<{ id: string; name: string; commission_rate: number }[]>([])
  const [avail, setAvail] = useState<AvailRoom[]>([])
  // One reservation can cover several rooms/beds. Each selected unit becomes its
  // own booking row (a bed is only ever sold on its own), exactly as the website
  // booking engine already does — staff no longer repeat the form per room.
  const [units, setUnits] = useState<{ room_id: string; bed_id: string; label: string }[]>([])
  const unitKey = (u: { room_id: string; bed_id: string }) => u.bed_id || u.room_id
  const toggleUnit = (room_id: string, bed_id: string, label: string) =>
    setUnits(prev => {
      const key = bed_id || room_id
      return prev.some(u => unitKey(u) === key)
        ? prev.filter(u => unitKey(u) !== key)
        : [...prev, { room_id, bed_id, label }]
    })
  const [availLoading, setAvailLoading] = useState(false)

  type RateLine = { date: string; rate: number }
  const [rateLines, setRateLines] = useState<RateLine[]>([])
  const [extraFees, setExtraFees] = useState<ExtraFee[]>(() => defaultExtraFees('booking_com'))

  // Load property + channel pricing
  useEffect(() => {
    fetch(`/api/admin/properties?property_id=${propertyId}`)
      .then(r => r.json())
      .then(d => {
        const bp = Number(d.property?.base_price_per_night ?? 0)
        setBasePrice(bp)
        setChannelPrices(d.property?.channel_prices ?? {})
      })
      .catch(() => {})
  }, [propertyId])

  // Check room/bed availability whenever the property or dates change. Clears the
  // current pick if it becomes unavailable; auto-picks the room when there's only one.
  useEffect(() => {
    const { check_in_date: ci, check_out_date: co } = form
    if (!propertyId || !ci || !co || co <= ci) { setAvail([]); return }
    setAvailLoading(true)
    fetch(`/api/admin/rooms/availability?property_id=${propertyId}&check_in=${ci}&check_out=${co}`)
      .then(r => r.json())
      .then((d: { rooms?: AvailRoom[] }) => {
        const rooms = d.rooms ?? []
        setAvail(rooms)
        setForm(f => {
          // auto-pick when a single private room (e.g. a whole-house property)
          if (rooms.length === 1 && rooms[0].kind === 'private') return { ...f, room_id: rooms[0].id, bed_id: '' }
          // clear a pick that's no longer free
          // Dates changed → drop any unit that is no longer free.
          setUnits(prev => prev.filter(u => u.bed_id
            ? rooms.flatMap(r => r.beds ?? []).find(b => b.id === u.bed_id)?.free
            : rooms.find(r => r.id === u.room_id)?.free))
          if (f.bed_id) {
            const bed = rooms.flatMap(r => r.beds ?? []).find(b => b.id === f.bed_id)
            if (!bed?.free) return { ...f, room_id: '', bed_id: '' }
          } else if (f.room_id) {
            const room = rooms.find(r => r.id === f.room_id && r.kind === 'private')
            if (room && !room.free) return { ...f, room_id: '', bed_id: '' }
          }
          return f
        })
      })
      .catch(() => setAvail([]))
      .finally(() => setAvailLoading(false))
  }, [propertyId, form.check_in_date, form.check_out_date])

  // Load active agents (only when needed)
  useEffect(() => {
    if (form.booking_source !== 'travel_agent') return
    fetch('/api/admin/agents?active_only=1')
      .then(r => r.json())
      .then(d => setAgents(d.agents ?? []))
      .catch(() => {})
  }, [form.booking_source])

  // Reset extra fees to defaults when source changes
  useEffect(() => {
    setExtraFees(defaultExtraFees(form.booking_source))
  }, [form.booking_source])

  // Calculate nights + suggested total (using channel-specific rate)
  const nights = (() => {
    const ci = new Date(form.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(form.check_out_date + 'T00:00:00Z').getTime()
    return Math.max(0, Math.round((co - ci) / 86_400_000))
  })()
  // A giveaway has no rate to suggest. Without this the form filled in the
  // base price and the stay was keyed at full value — which is how a comp ends
  // up counted as revenue it never earned.
  const channelRate = form.booking_source === 'complimentary'
    ? 0
    : (channelPrices[form.booking_source] ?? basePrice)

  // Regenerate rate lines when dates or channel rate change
  useEffect(() => {
    if (nights <= 0) { setRateLines([]); return }
    setRateLines(prev => {
      const ciDate = new Date(form.check_in_date + 'T00:00:00Z')
      const next: RateLine[] = []
      for (let i = 0; i < nights; i++) {
        const d = new Date(ciDate.getTime() + i * 86_400_000).toISOString().slice(0, 10)
        const existing = prev.find(r => r.date === d)
        next.push({ date: d, rate: existing ? existing.rate : channelRate })
      }
      return next
    })
  }, [nights, form.check_in_date, channelRate])

  const rateLinesTotal = rateLines.reduce((s, r) => s + (Number(r.rate) || 0), 0)
  const extraFeesTotal = extraFees.reduce((s, f) => s + (Number(f.amount) || 0), 0)
  // The rate breakdown prices a SINGLE room/bed — that is what the channel rate
  // prefills — so a 7-bed reservation is that figure times seven, not the same
  // figure sliced into seven.
  const unitCount = Math.max(1, units.length)
  const perUnitTotal = rateLinesTotal + extraFeesTotal
  const grandTotal = perUnitTotal * unitCount
  const suggestedTotal = grandTotal || channelRate * nights

  // Auto-calculate commission when agent or total changes
  const selectedAgent = agents.find(a => a.id === form.agent_id)
  const effectiveTotal = grandTotal || suggestedTotal
  const suggestedCommission = selectedAgent ? Math.round(effectiveTotal * Number(selectedAgent.commission_rate) / 100) : 0

  function update<K extends keyof typeof form>(key: K, value: typeof form[K]) {
    setForm(f => ({ ...f, [key]: value }))
  }

  async function submit(openAfter: boolean) {
    setSaving(true); setError(null)
    if (form.booking_source === 'travel_agent' && !form.agent_id) {
      setError('Please select a travel agent or change source')
      setSaving(false)
      return
    }
    // Require a room/bed pick when the property has more than one option.
    if (avail.length > 1 && units.length === 0 && !form.room_id) {
      setError('กรุณาเลือกห้อง/เตียงก่อน')
      setSaving(false)
      return
    }
    // Not required here on purpose. Staff key bookings that arrive by phone or
    // from a channel that hands over no contact details at all, and blocking
    // the save would mean inventing a number to get past the form. The guest's
    // own check-in still insists on both, which is where the details actually
    // have to be right.
    try {
      const payload = {
        property_id: propertyId,
        booking_source: form.booking_source,
        booked_at: form.booked_at,
        check_in_date: form.check_in_date,
        check_out_date: form.check_out_date,
        num_guests: form.num_guests,
        room_id: units[0]?.room_id || form.room_id || null,
        bed_id: units[0]?.bed_id || form.bed_id || null,
        units: units.length ? units.map(u => ({ room_id: u.room_id || null, bed_id: u.bed_id || null })) : undefined,
        rate_lines: rateLines,
        extra_fees: extraFees,
        total_amount: grandTotal,
        paid_amount: form.paid_amount ? Number(form.paid_amount) : 0,
        payment_status: form.payment_status,
        door_code: form.door_code || null,
        internal_notes: form.internal_notes || null,
        special_requests: form.special_requests,
        ota_guest_name: form.ota_guest_name || form.full_name || null,
        ota_reservation_number: form.ota_reservation_number || null,
        agent_id: form.booking_source === 'travel_agent' ? form.agent_id : null,
        agent_voucher_number: form.booking_source === 'travel_agent' ? (form.agent_voucher_number || null) : null,
        agent_commission_amount: form.booking_source === 'travel_agent'
          ? (form.agent_commission_amount ? Number(form.agent_commission_amount) : suggestedCommission)
          : null,
        // The guest the desk picked from the search box, if any. The server
        // verifies it and never overwrites a returning guest's details with
        // whatever was typed today.
        guest_id: pickedGuest?.id ?? null,
        guest: form.full_name || form.phone || form.email ? {
          full_name: form.full_name,
          phone: form.phone,
          email: form.email,
          nationality: form.nationality,
          passport_number: form.passport_number,
        } : null,
      }

      const r = await fetch('/api/admin/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Failed to create booking')

      // A returning guest arrives with a document we already hold. Copying
      // their last registration onto the new booking brings the sex, the date
      // of birth and the ID photo across — the three things the form never
      // asks for and TM.30 and the ร.ร.3 card both need — and the import
      // endpoint then fills whatever the guest record still has blank.
      //
      // Never fatal: the booking exists, and a card that failed to copy is a
      // card the desk can import by hand from the booking page.
      if (pickedGuest?.registration?.id && j.booking?.id) {
        await fetch(`/api/admin/bookings/${j.booking.id}/passports/previous`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guest_ids: [pickedGuest.registration.id] }),
        }).catch(() => null)
      }

      if (openAfter && j.booking?.id) {
        router.push(`/admin/bookings/${j.booking.id}`)
      } else {
        onCreated(j.booking?.id ?? '')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div {...dialog} aria-label="New booking" onClick={onClose} style={overlay}>
      <div onClick={e => e.stopPropagation()} style={modal}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 18 }}>
          <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', color: 'var(--sann-terracotta)', margin: 0 }}>
            New reservation
          </h2>
          <button onClick={onClose} style={closeBtn}>×</button>
        </div>

        {/* Source picker (chips) */}
        <Section label="Booking source / segment">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['walk_in', 'direct', 'travel_agent', 'booking_com', 'airbnb', 'agoda', 'trip_com', 'line_oa', 'complimentary'] as const)
              .map(v => ({ v, l: v === 'direct' ? 'Direct (FIT)' : otaBrand(v).label, c: otaBrand(v).color }))
              .map(s => (
              <button
                key={s.v}
                onClick={() => update('booking_source', s.v as Src)}
                style={{
                  padding: '7px 12px',
                  borderRadius: 18,
                  border: '1px solid ' + (form.booking_source === s.v ? s.c : 'var(--sann-line)'),
                  background: form.booking_source === s.v ? s.c + '15' : 'var(--sann-bg)',
                  color: form.booking_source === s.v ? s.c : 'var(--sann-ink)',
                  cursor: 'pointer',
                  fontSize: 'var(--fs-caption)',
                  fontWeight: 600,
                }}>
                {s.l}
              </button>
            ))}
          </div>
        </Section>

        {/* Auto-generate hint — every booking gets a SANN##### number */}
        {true && (
          <div style={{
            padding: '8px 12px',
            background: 'var(--sann-bg-2)',
            border: '1px dashed var(--sann-line)',
            borderRadius: 8,
            fontSize: 'var(--fs-caption)',
            color: 'var(--sann-muted)',
            marginBottom: 12,
            lineHeight: 1.5,
          }}>
            🔢 Reservation # will be auto-generated:
            <strong style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)', marginLeft: 4 }}>
              SANN#####
            </strong>
            &nbsp;(next sequential number)
          </div>
        )}

        {/* OTA: their own reservation/confirmation code */}
        {!['direct', 'walk_in', 'travel_agent'].includes(form.booking_source) && (
          <Section label="OTA Reservation No. (optional)">
            <input style={input} value={form.ota_reservation_number}
              onChange={e => update('ota_reservation_number', e.target.value)}
              placeholder="e.g. HMABC123 / 1234567890" />
          </Section>
        )}

        {/* TA: Agent selector + voucher + commission */}
        {form.booking_source === 'travel_agent' && (
          <div style={{
            background: '#0891B215',
            border: '1px solid #0891B2',
            borderRadius: 10,
            padding: 14,
            marginBottom: 12,
          }}>
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#0891B2', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 10 }}>
              Travel Agent details
            </div>

            {agents.length === 0 ? (
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', padding: '8px 0' }}>
                No active agents yet. <a href="/admin/agents" target="_blank" style={{ color: '#0891B2', fontWeight: 600 }}>Add agent profile →</a>
              </div>
            ) : (
              <>
                <Section label="Agent">
                  <select style={input} value={form.agent_id} onChange={e => update('agent_id', e.target.value)}>
                    <option value="">— Select agent —</option>
                    {agents.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({Number(a.commission_rate).toFixed(1)}% commission)
                      </option>
                    ))}
                  </select>
                </Section>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Section label="Voucher / TA booking ref">
                    <input style={input} value={form.agent_voucher_number} onChange={e => update('agent_voucher_number', e.target.value)} placeholder="e.g. VCH-2026-001" />
                  </Section>
                  <Section label={`Commission (suggested: ฿${suggestedCommission.toLocaleString()})`}>
                    <input type="number" style={input} value={form.agent_commission_amount}
                      placeholder={String(suggestedCommission || '')}
                      onChange={e => update('agent_commission_amount', e.target.value)} />
                  </Section>
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                  Net to hotel: <strong style={{ color: 'var(--sann-ink)', fontFamily: 'var(--ff-mono)' }}>
                    ฿{(effectiveTotal - (form.agent_commission_amount ? Number(form.agent_commission_amount) : suggestedCommission)).toLocaleString()}
                  </strong>
                </div>
              </>
            )}
          </div>
        )}

        {/* Booked date + Book Window indicator */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Section label="Booked on">
            <input type="date" style={input} value={form.booked_at}
              max={form.check_in_date}
              onChange={e => update('booked_at', e.target.value)} />
          </Section>
          <Section label="Book window (lead time)">
            <div style={{
              padding: '9px 12px',
              border: '1px solid var(--sann-line)',
              borderRadius: 8,
              fontSize: 'var(--fs-small)',
              background: 'var(--sann-bg-2)',
              fontFamily: 'var(--ff-mono)',
              color: 'var(--sann-ink)',
            }}>
              {(() => {
                const ba = new Date(form.booked_at + 'T00:00:00Z').getTime()
                const ci = new Date(form.check_in_date + 'T00:00:00Z').getTime()
                const days = Math.round((ci - ba) / 86_400_000)
                if (days < 0)   return <span style={{ color: '#B91C1C' }}>⚠ Booked after check-in</span>
                if (days === 0) return 'Same-day booking'
                if (days === 1) return '1 day ahead'
                return `${days} days ahead`
              })()}
            </div>
          </Section>
        </div>

        {/* Dates + guests */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <Section label="Check-in">
            <input type="date" style={input} value={form.check_in_date}
              onChange={e => update('check_in_date', e.target.value)} />
          </Section>
          <Section label="Check-out">
            <input type="date" style={input} value={form.check_out_date}
              onChange={e => update('check_out_date', e.target.value)} />
          </Section>
          <Section label={`Guests (${nights} ${nights === 1 ? 'night' : 'nights'})`}>
            <input type="number" min={1} max={8} style={input} value={form.num_guests}
              onChange={e => update('num_guests', parseInt(e.target.value) || 1)} />
          </Section>
        </div>

        {/* Room / bed selection */}
        <div style={{ marginTop: 4 }}>
          <div style={{ marginBottom: 6, fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
            เลือกห้อง / เตียง <span style={{ fontWeight: 400, textTransform: 'none' }}>· เลือกได้มากกว่า 1</span>
            {availLoading && <span style={{ fontWeight: 400, textTransform: 'none' }}> · กำลังเช็คว่าง…</span>}
          </div>
          {units.length > 0 && (
            <div style={{ background: '#FEF3F0', border: '1px solid var(--sann-terracotta)', borderRadius: 8, padding: '9px 12px', marginBottom: 8, fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
              <b>เลือกไว้ {units.length} ห้อง/เตียง:</b> {units.map(u => u.label).join(' · ')}
              {units.length > 1 && (
                <><br />ระบบจะสร้าง <b>{units.length} การจอง</b> (เลข SANN คนละเลข) ·
                  ห้องละ {fmtMoney(perUnitTotal)} · รวม {fmtMoney(grandTotal)}</>
              )}
            </div>
          )}
          {avail.length === 0 ? (
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>เลือกวันเข้าพักก่อน แล้วห้องว่างจะแสดงที่นี่</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {avail.map(room => {
                if (room.kind === 'dorm') {
                  const picked = form.room_id === room.id
                  return (
                    <div key={room.id} style={{ border: '1px solid var(--sann-line)', borderRadius: 8, padding: 10 }}>
                      <div style={{ fontSize: 'var(--fs-small)' }}>
                        <b>Dorm</b> · {ROOM_TYPE_LABEL[room.type] ?? room.type} · <span style={{ color: (room.beds_free ?? 0) > 0 ? '#15803D' : '#B91C1C' }}>{room.beds_free}/{room.beds_total} เตียงว่าง</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                        {room.beds?.map(bed => {
                          const sel = units.some(u => u.bed_id === bed.id)
                          return (
                            <button key={bed.id} type="button" disabled={!bed.free}
                              onClick={() => toggleUnit(room.id, bed.id, `เตียง ${bed.bed_code}`)}
                              title={bed.free ? (bed.key_box_code ? `key box ${bed.key_box_code}` : '') : bed.occupied_by === 'ปิดห้อง' ? 'ปิดห้องไว้ — เปิดในตาราง Timeline ก่อน' : `จองแล้ว · ${bed.occupied_by}`}
                              style={{
                                minWidth: 40, padding: '6px 10px', borderRadius: 8, fontSize: 'var(--fs-caption)',
                                cursor: bed.free ? 'pointer' : 'not-allowed',
                                border: sel ? '2px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
                                background: sel ? '#FEF3F0' : bed.free ? '#fff' : '#F3F4F6',
                                color: bed.free ? 'var(--sann-ink)' : '#9CA3AF',
                                textDecoration: bed.free ? 'none' : 'line-through',
                              }}>
                              {bed.bed_code}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                }
                const sel = units.some(u => u.room_id === room.id && !u.bed_id)
                  || (units.length === 0 && form.room_id === room.id && !form.bed_id)
                return (
                  <button key={room.id} type="button" disabled={!room.free}
                    onClick={() => toggleUnit(room.id, '', room.room_number)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', width: '100%',
                      padding: '10px 12px', borderRadius: 8, cursor: room.free ? 'pointer' : 'not-allowed',
                      border: sel ? '2px solid var(--sann-terracotta)' : '1px solid var(--sann-line)',
                      background: sel ? '#FEF3F0' : room.free ? '#fff' : '#F9FAFB',
                    }}>
                    <span style={{ fontSize: 'var(--fs-small)', flex: 1 }}>
                      <b>ห้อง {room.room_number}</b> · {ROOM_TYPE_LABEL[room.type] ?? room.type} · {room.capacity} คน
                    </span>
                    {room.free
                      ? <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#15803D' }}>ว่าง</span>
                      : <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#B91C1C' }}>ไม่ว่าง · {room.occupied_by}</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Guest info */}
        <div style={{ marginTop: 8, marginBottom: 4, fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
          Guest information
        </div>
        {/* Has this guest stayed before?
            Searching is a choice the desk makes, not something inferred: a name
            match is a suggestion, never a merge, because two guests joined by
            mistake cannot be separated again. */}
        <Section label="ค้นหาผู้เข้าพักเดิม · ชื่อ / เบอร์ / เลขเอกสาร">
          <div style={{ position: 'relative' }}>
            <input style={input} value={guestQ} placeholder="พิมพ์อย่างน้อย 2 ตัวอักษร"
              onChange={e => searchGuests(e.target.value)} autoComplete="off" />
            {guestHits.length > 0 && (
              <div style={{
                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 40, marginTop: 4,
                maxHeight: 280, overflowY: 'auto', background: 'var(--sann-card)',
                border: '1px solid var(--sann-line)', borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,.16)',
              }}>
                {guestHits.map(g => (
                  <button key={g.id} type="button" onClick={() => pickGuest(g)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left', padding: '9px 12px',
                      border: 0, borderBottom: '1px solid var(--sann-line-2)', background: 'transparent',
                      cursor: 'pointer', font: 'inherit',
                    }}>
                    <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-ink)' }}>
                      {g.is_vip && <span title="ลูกค้าคนสำคัญ" style={{ color: '#B23D1D', marginRight: 5 }}>★</span>}
                      {g.full_name}
                      {g.stays > 0 && (
                        <span style={{ marginLeft: 8, fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#B23D1D' }}>
                          เคยพัก {g.stays} ครั้ง
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                      {[g.passport_number, g.phone, g.nationality].filter(Boolean).join(' · ') || 'ไม่มีข้อมูลติดต่อ'}
                      {g.lastStay && ` · ล่าสุด ${g.lastStay}`}
                    </div>
                    <LikelySame sameAs={g.sameAs} />
                  </button>
                ))}
              </div>
            )}
            {searching && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>กำลังค้นหา…</div>}
            {!searching && guestQ.trim().length >= 2 && guestHits.length === 0 && (
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>
                ไม่พบผู้เข้าพักเดิม — กรอกข้อมูลด้านล่างเพื่อสร้างใหม่
              </div>
            )}
          </div>
        </Section>

        {pickedGuest && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', marginBottom: 10,
            borderRadius: 10, background: '#FDF6F3', border: '1px solid #E8D3C4', fontSize: 'var(--fs-caption)',
          }}>
            <span style={{ flex: 1 }}>
              ผูกกับผู้เข้าพักเดิม {pickedGuest.is_vip && <span style={{ color: '#B23D1D' }}>★ </span>}
              <b>{pickedGuest.full_name}</b>
              {pickedGuest.stays > 0 && <> · เคยพัก {pickedGuest.stays} ครั้ง
                {pickedGuest.recent.length > 0 && ` (${pickedGuest.recent.map(r => r.ref).join(', ')})`}</>}
              {/* Say what else comes across, because it is not on this form and
                  the desk should not have to wonder whether to key it again. */}
              {pickedGuest.registration && (() => {
                const carried = [
                  pickedGuest.date_of_birth ? 'วันเกิด' : null,
                  pickedGuest.gender ? 'เพศ' : null,
                  pickedGuest.registration.has_photo ? 'รูปเอกสาร' : null,
                ].filter(Boolean)
                return (
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                    จะคัดลอกบัตรทะเบียนครั้งก่อนมาด้วย{carried.length ? ` (${carried.join(' · ')})` : ''}
                  </div>
                )
              })()}
              {pickedGuest.notes && (
                <div style={{ fontSize: 'var(--fs-caption)', color: '#7A5520', marginTop: 3 }}>📝 {pickedGuest.notes}</div>
              )}
            </span>
            <button type="button" onClick={() => setPickedGuest(null)}
              style={{ border: 0, background: 'none', color: 'var(--sann-terracotta)', cursor: 'pointer', fontSize: 'var(--fs-caption)' }}>
              ยกเลิกการผูก
            </button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Section label="Full name">
            <input style={input} value={form.full_name} onChange={e => update('full_name', e.target.value)} placeholder="As on passport" />
          </Section>
          <Section label="Nationality · for reports">
            <input
              style={input}
              value={form.nationality}
              onChange={e => update('nationality', e.target.value)}
              placeholder="e.g. Thai, Malaysian, Chinese"
              list="nationality-list"
            />
            <datalist id="nationality-list">
              {COMMON_NATIONALITIES.map(n => <option key={n} value={n} />)}
            </datalist>
          </Section>
          <Section label="Phone">
            <input style={input} value={form.phone} onChange={e => update('phone', e.target.value)} placeholder="+66…" />
          </Section>
          <Section label="Email">
            <input type="email" style={input} value={form.email} onChange={e => update('email', e.target.value)} />
          </Section>
          <Section label="Passport / ID number">
            <input style={input} value={form.passport_number} onChange={e => update('passport_number', e.target.value)} />
          </Section>
          {(form.booking_source === 'booking_com' || form.booking_source === 'airbnb' || form.booking_source === 'agoda' || form.booking_source === 'trip_com' || form.booking_source === 'travel_agent') && (
            <Section label={form.booking_source === 'travel_agent' ? 'Name as on voucher (optional)' : 'OTA name (optional)'}>
              <input style={input} value={form.ota_guest_name} onChange={e => update('ota_guest_name', e.target.value)} placeholder="Name as shown in source" />
            </Section>
          )}
        </div>

        {/* Rate breakdown — per night */}
        <div style={{ marginTop: 8, marginBottom: 4, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
            Rate breakdown · per night
          </span>
          {rateLines.length > 0 && (
            <button
              type="button"
              onClick={() => setRateLines(rateLines.map(r => ({ ...r, rate: channelRate })))}
              style={{
                padding: '3px 8px',
                fontSize: 'var(--fs-caption)',
                background: 'none',
                border: '1px solid var(--sann-line)',
                borderRadius: 6,
                cursor: 'pointer',
                color: 'var(--sann-muted)',
              }}>
              ↻ Reset to channel rate ฿{channelRate.toLocaleString()}
            </button>
          )}
        </div>

        <RateBreakdownEditor
          rateLines={rateLines}
          channelRate={channelRate}
          onChange={setRateLines}
        />

        <div style={{ marginTop: 12 }}>
          <ExtraFeesEditor fees={extraFees} onChange={setExtraFees} />
        </div>

        {/* Grand total */}
        {(rateLinesTotal > 0 || extraFeesTotal > 0) && (
          <div style={{
            marginTop: 12,
            padding: '12px 16px',
            background: 'var(--sann-ink)',
            color: '#fff',
            borderRadius: 10,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
          }}>
            <div>
              <div style={{ fontSize: 'var(--fs-caption)', opacity: .7, textTransform: 'uppercase', letterSpacing: '.06em' }}>Grand total</div>
              <div style={{ fontSize: 'var(--fs-caption)', opacity: .6, marginTop: 2 }}>
                Rooms ฿{rateLinesTotal.toLocaleString()}
                {extraFeesTotal > 0 && ` + Fees ฿${extraFeesTotal.toLocaleString()}`}
                {unitCount > 1 && ` × ${unitCount} ห้อง/เตียง`}
              </div>
            </div>
            <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, fontFamily: 'var(--ff-mono)' }}>
              ฿{grandTotal.toLocaleString()}
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <Section label="Paid amount (฿)">
            <input type="number" style={input} value={form.paid_amount}
              onChange={e => update('paid_amount', e.target.value)} />
          </Section>
          <Section label="Status">
            <select style={input} value={form.payment_status} onChange={e => update('payment_status', e.target.value as typeof form.payment_status)}>
              <option value="paid">Paid (received)</option>
              <option value="paid_online">Paid online (awaiting collection)</option>
              <option value="partial">Partial</option>
              <option value="pending">Unpaid</option>
            </select>
          </Section>
        </div>

        {/* Extras */}
        <Section label="Door code (optional)">
          <input style={{ ...input, fontFamily: 'var(--ff-mono)', letterSpacing: '.2em' }} value={form.door_code}
            onChange={e => update('door_code', e.target.value)} placeholder="e.g. 4892" />
        </Section>
        {/* Above the notes box on purpose: anything on this list has somebody
            waiting on it, and a request typed into free text is a request the
            room board cannot show. */}
        <Section label="Special requests">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
            {SPECIAL_REQUESTS.map(r => {
              const on = form.special_requests.includes(r.key)
              return (
                <button key={r.key} type="button" title={r.who}
                  onClick={() => update('special_requests', on
                    ? form.special_requests.filter(x => x !== r.key)
                    : [...form.special_requests, r.key])}
                  style={{
                    padding: '7px 13px', borderRadius: 999, cursor: 'pointer',
                    fontSize: 'var(--fs-caption)', fontWeight: 700, fontFamily: 'inherit',
                    background: on ? r.color : 'var(--sann-card)',
                    color: on ? '#fff' : 'var(--sann-muted)',
                    border: `1px solid ${on ? r.color : 'var(--sann-line)'}`,
                  }}>
                  {on ? '✓ ' : ''}{r.label}
                </button>
              )
            })}
          </div>
        </Section>

        <Section label="Internal notes (not shown to guest)">
          <textarea rows={2} style={{ ...input, resize: 'vertical', fontFamily: 'inherit' }} value={form.internal_notes}
            onChange={e => update('internal_notes', e.target.value)} placeholder="Anything important for staff…" />
        </Section>

        {error && (
          <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', padding: '9px 12px', borderRadius: 8, marginTop: 8 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--sann-line)' }}>
          <button onClick={onClose} style={btnGhost} disabled={saving}>Cancel</button>
          <button onClick={() => submit(false)} style={btnGhost} disabled={saving || nights === 0}>
            {saving ? 'Saving…' : 'Save & close'}
          </button>
          <button onClick={() => submit(true)} style={btnPrimary} disabled={saving || nights === 0}>
            {saving ? 'Saving…' : 'Save & open'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 12 }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</span>
      {children}
    </label>
  )
}


const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }
const modal: React.CSSProperties = { width: '100%', maxWidth: 600, maxHeight: '92vh', overflowY: 'auto', background: 'var(--sann-card)', borderRadius: 14, padding: 26, border: '1px solid var(--sann-line)' }
const input: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)', width: '100%' }
const btnPrimary: React.CSSProperties = { padding: '9px 16px', background: 'var(--sann-terracotta)', color: '#fff', border: 'none', borderRadius: 8, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer' }
const btnGhost: React.CSSProperties = { padding: '9px 16px', background: 'none', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', fontWeight: 500, cursor: 'pointer', color: 'var(--sann-ink)' }
const closeBtn: React.CSSProperties = { width: 32, height: 32, borderRadius: '50%', background: 'transparent', border: 'none', fontSize: 24, cursor: 'pointer', color: 'var(--sann-muted)', lineHeight: 1 }
