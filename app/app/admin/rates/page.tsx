'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import BookingTimeline from '@/components/booking-timeline'
import { roomLabel } from '@/lib/room-label'
import { OTA_BRAND } from '@/lib/ota-brand'

// Three ways a date can be open: to everyone, to nobody, or to everyone except
// the OTAs — the last one for days when there is no time to key an incoming
// channel reservation into the system before it double-books a bed.
const CLOSE_MODES = [
  { v: 'open' as const, label: 'เปิดรับจอง',     sub: 'ทุกช่องทาง',              color: '#067647', bg: '#ECFDF3' },
  { v: 'ota'  as const, label: 'ปิดเฉพาะ OTA',   sub: 'Direct / Walk-in ยังจองได้', color: '#B45309', bg: '#FFFBEB' },
  { v: 'all'  as const, label: 'ปิดทุกช่องทาง',  sub: 'เช่น ปิดปรับปรุง',         color: '#B91C1C', bg: '#FEF2F2' },
]

interface RateRow { date: string; price: number | null; min_nights: number; closed: boolean; closed_source?: string | null; closed_ota?: boolean }
interface BookedDay { date: string; source: string; ref: string; guest: string | null }
interface Peak { from: string; to: string; rate: number; label?: string }
interface Unit { id: string; room_number: string; floor: number; type: string; capacity: number; price_per_night: number | null; beds: number }

// Friendly per-unit label for the hostel rate panel (Dorm sold per bed).
function unitLabel(u: Unit): string {
  if (u.beds > 0) return `${u.room_number} · ${u.beds} เตียง (ต่อเตียง)`
  return `${roomLabel(u.room_number, 'th')} · นอน ${u.capacity}`
}

// Colours from lib/ota-brand, the palette every screen shares. The names are
// shortened here only because a rate cell has room for about eight letters.
const SHORT_LABEL: Record<string, string> = { booking_com: 'Booking', travel_agent: 'TA', line_oa: 'LINE', complimentary: 'Comp' }
function sourceMeta(src: string): { label: string; color: string; bg: string } {
  const b = OTA_BRAND[src]
  if (!b) return { label: 'จองแล้ว', color: '#475569', bg: '#E8EDF2' }
  return { label: SHORT_LABEL[src] ?? b.label, color: b.ink, bg: b.tint }
}

const THB = (n: number) => '฿' + n.toLocaleString('th-TH', { maximumFractionDigits: 0 })
function ymd(d: Date) { return d.toISOString().slice(0, 10) }
function firstOfMonth(y: number, m: number) { return new Date(Date.UTC(y, m, 1)) }
function lastOfMonth(y: number, m: number) { return new Date(Date.UTC(y, m + 1, 0)) }
const DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม']
// Mon-first weekday options for the Bulk edit day-of-week picker (value = JS getUTCDay)
const DOW_OPTS: { v: number; label: string }[] = [
  { v: 1, label: 'จ' }, { v: 2, label: 'อ' }, { v: 3, label: 'พ' }, { v: 4, label: 'พฤ' },
  { v: 5, label: 'ศ' }, { v: 6, label: 'ส' }, { v: 0, label: 'อา' },
]
// List-view table cell styles
const listCell: React.CSSProperties = { textAlign: 'center', padding: '7px 4px', borderRight: '1px solid var(--sann-line)', borderBottom: '1px solid var(--sann-line)', minWidth: 46, fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }
const listSticky: React.CSSProperties = { position: 'sticky', left: 0, zIndex: 1, background: 'var(--sann-card)', textAlign: 'left', padding: '7px 12px', borderRight: '2px solid var(--sann-line)', borderBottom: '1px solid var(--sann-line)', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap', minWidth: 150 }

export default function RatesPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const today = new Date()
  const [year, setYear] = useState(today.getUTCFullYear())
  const [month, setMonth] = useState(today.getUTCMonth())
  const [defaultRate, setDefaultRate] = useState(0)
  const [rateMap, setRateMap] = useState<Record<string, RateRow>>({})
  const [bookedMap, setBookedMap] = useState<Record<string, BookedDay>>({})
  const [loading, setLoading] = useState(false)
  const [selStart, setSelStart] = useState<string | null>(null)
  const [selEnd, setSelEnd] = useState<string | null>(null)
  // edit form
  const [priceInput, setPriceInput] = useState('')
  const [minNights, setMinNights] = useState('')
  // open · OTA only · everywhere. OTA-only keeps direct + walk-in selling.
  const [closeMode, setCloseMode] = useState<'open' | 'ota' | 'all'>('open')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  // property default tiers
  const [pWeekday, setPWeekday] = useState('')
  const [pWeekend, setPWeekend] = useState('')
  const [pCleaning, setPCleaning] = useState('')
  const [pPeaks, setPPeaks] = useState<Peak[]>([])
  const [savingDefaults, setSavingDefaults] = useState(false)
  // per-unit prices — hostel properties price each unit separately (dorm = per bed)
  const isHostel = activeProperty?.property_type === 'hostel'
  const [units, setUnits] = useState<Unit[]>([])
  const [unitPrices, setUnitPrices] = useState<Record<string, string>>({})
  const [savingUnits, setSavingUnits] = useState(false)
  // Yield: per-unit per-date price overrides (grouped periods per room_id)
  const [yieldRates, setYieldRates] = useState<Record<string, { from: string; to: string; price: number }[]>>({})
  const [yForm, setYForm] = useState({ room: '', from: '', to: '', price: '' })
  const [ySaving, setYSaving] = useState(false)
  // The list of yield periods grows into a long scroll between the unit prices
  // and the add form, and is read far less often than either. Folded by
  // default, remembered per browser.
  const [yOpen, setYOpen] = useState(false)
  useEffect(() => {
    try { setYOpen(localStorage.getItem('sann_rates_yield_open') === '1') } catch { /* stays folded */ }
  }, [])
  // Periods that ended before today change nothing any more, so they are not
  // listed (they stay stored, and the calendar still shows the price they set).
  const todayTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const upcoming = (ps?: { from: string; to: string; price: number }[]) => (ps ?? []).filter(p => p.to >= todayTH)
  const toggleYield = () => setYOpen(o => {
    try { localStorage.setItem('sann_rates_yield_open', o ? '0' : '1') } catch { /* not remembered */ }
    return !o
  })
  // Inline price edit — the date whose price is currently being typed over.
  // Selecting a range and using the panel below still exists, and is still the
  // right tool for closing days or changing a week. This is for the correction
  // that is most of the work: one day, one number, already on screen.
  const [editDate, setEditDate] = useState<string | null>(null)
  // view mode + bulk edit (Booking.com-style)
  const [view, setView] = useState<'timeline' | 'month' | 'list'>('timeline')
  // Hostel = Timeline-only (per-unit allotment); reset the view when switching to one.
  useEffect(() => { if (isHostel) setView('timeline') }, [isHostel])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bFrom, setBFrom] = useState('')
  const [bTo, setBTo] = useState('')
  const [bDows, setBDows] = useState<number[]>([0, 1, 2, 3, 4, 5, 6])
  const [bPrice, setBPrice] = useState('')
  const [bMinNights, setBMinNights] = useState('')
  const [bStatus, setBStatus] = useState<'none' | 'open' | 'close_ota' | 'close'>('none')
  const [bSaving, setBSaving] = useState(false)

  function loadDefaults() {
    if (!activeId) return
    fetch(`/api/admin/property-rates?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => {
        setPWeekday(d.weekday != null ? String(d.weekday) : '')
        setPWeekend(d.weekend != null ? String(d.weekend) : '')
        setPCleaning(d.cleaning_fee != null ? String(d.cleaning_fee) : '')
        setPPeaks(d.peaks ?? [])
      }).catch(() => {})
  }
  useEffect(() => { loadDefaults() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function saveDefaults() {
    if (!activeId) return
    setSavingDefaults(true)
    try {
      const res = await fetch('/api/admin/property-rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property_id: activeId,
          weekday: pWeekday, weekend: pWeekend, cleaning_fee: pCleaning,
          peaks: pPeaks.filter(p => p.from && p.to && p.rate),
        }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'save failed')
      setToast('บันทึกราคาเริ่มต้นแล้ว'); setTimeout(() => setToast(null), 2000)
      load()
    } catch (e) { alert((e as Error).message) }
    finally { setSavingDefaults(false) }
  }

  // ── Per-unit prices (hostel) ──
  function loadUnits() {
    if (!activeId || !isHostel) { setUnits([]); return }
    fetch(`/api/admin/room-rates?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => {
        const us = (d.units ?? []) as Unit[]
        setUnits(us)
        setUnitPrices(Object.fromEntries(us.map(u => [u.id, u.price_per_night != null ? String(u.price_per_night) : ''])))
      }).catch(() => {})
  }
  useEffect(() => { loadUnits() }, [activeId, isHostel]) // eslint-disable-line react-hooks/exhaustive-deps

  async function saveUnits() {
    if (!activeId) return
    setSavingUnits(true)
    try {
      const res = await fetch('/api/admin/room-rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: activeId, prices: unitPrices }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'save failed')
      setToast('บันทึกราคายูนิตแล้ว'); setTimeout(() => setToast(null), 2000)
      loadUnits()
    } catch (e) { alert((e as Error).message) }
    finally { setSavingUnits(false) }
  }

  // ── Yield / per-date rate overrides ──
  function loadRates() {
    if (!activeId || !isHostel) { setYieldRates({}); return }
    fetch(`/api/admin/unit-rates?property_id=${activeId}`)
      .then(r => r.json()).then(d => setYieldRates(d.rates ?? {})).catch(() => {})
  }
  useEffect(() => { loadRates() }, [activeId, isHostel]) // eslint-disable-line react-hooks/exhaustive-deps

  async function addYield() {
    if (!yForm.room || !yForm.from || !yForm.to || yForm.price === '') { alert('เลือกยูนิต + ช่วงวัน + ราคาให้ครบ'); return }
    setYSaving(true)
    try {
      const res = await fetch('/api/admin/unit-rates', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_id: yForm.room, from: yForm.from, to: yForm.to, price: Number(yForm.price) }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'save failed')
      setYForm({ room: '', from: '', to: '', price: '' }); loadRates()
    } catch (e) { alert((e as Error).message) } finally { setYSaving(false) }
  }

  async function removeYield(room: string, from: string, to: string) {
    await fetch(`/api/admin/unit-rates?room_id=${room}&from=${from}&to=${to}`, { method: 'DELETE' }).catch(() => null)
    loadRates()
  }

  // ── Bulk edit (date range + weekdays → price / min-nights / open-close) ──
  function openBulk() {
    setBFrom(ymd(monthStart)); setBTo(ymd(monthEnd))
    setBDows([0, 1, 2, 3, 4, 5, 6]); setBPrice(''); setBMinNights(''); setBStatus('none')
    setBulkOpen(true)
  }
  async function applyBulk() {
    if (!activeId || !bFrom || !bTo) return
    const payload: Record<string, unknown> = { property_id: activeId, from: bFrom, to: bTo, dows: bDows }
    if (!isHostel && bPrice.trim() !== '') payload.price = Number(bPrice)
    if (bMinNights.trim() !== '') payload.min_nights = Number(bMinNights)
    if (bStatus !== 'none') {
      payload.closed = bStatus === 'close'
      payload.closed_ota = bStatus === 'close_ota'
    }
    if (payload.price === undefined && payload.min_nights === undefined && payload.closed === undefined) {
      alert('เลือกอย่างน้อย 1 อย่าง: ราคา / ขั้นต่ำคืน / เปิด-ปิด'); return
    }
    if (bDows.length === 0) { alert('เลือกวันในสัปดาห์อย่างน้อย 1 วัน'); return }
    setBSaving(true)
    try {
      const res = await fetch('/api/admin/rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'save failed')
      setToast(`อัปเดต ${j.updated} วันแล้ว`); setTimeout(() => setToast(null), 2200)
      setBulkOpen(false); load()
    } catch (e) { alert((e as Error).message) }
    finally { setBSaving(false) }
  }

  const monthStart = firstOfMonth(year, month)
  const monthEnd = lastOfMonth(year, month)

  function load() {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/rates?property_id=${activeId}&from=${ymd(monthStart)}&to=${ymd(monthEnd)}`)
      .then(r => r.json())
      .then(d => {
        setDefaultRate(d.default_rate ?? 0)
        const map: Record<string, RateRow> = {}
        ;(d.rates ?? []).forEach((r: RateRow) => { map[r.date] = r })
        setRateMap(map)
        const bmap: Record<string, BookedDay> = {}
        ;(d.booked ?? []).forEach((b: BookedDay) => { bmap[b.date] = b })
        setBookedMap(bmap)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }
  useEffect(() => { load() }, [activeId, year, month]) // eslint-disable-line react-hooks/exhaustive-deps

  // Build calendar grid (weeks)
  const cells = useMemo(() => {
    const firstWeekday = monthStart.getUTCDay()
    const daysInMonth = monthEnd.getUTCDate()
    const arr: (string | null)[] = []
    for (let i = 0; i < firstWeekday; i++) arr.push(null)
    for (let d = 1; d <= daysInMonth; d++) arr.push(ymd(new Date(Date.UTC(year, month, d))))
    while (arr.length % 7 !== 0) arr.push(null)
    return arr
  }, [year, month, monthStart, monthEnd])
  // Flat list of real days in the month (for the List view columns)
  const monthDays = useMemo(() => cells.filter((d): d is string => !!d), [cells])

  // Selected range (inclusive)
  const selectedDates = useMemo(() => {
    if (!selStart) return new Set<string>()
    const a = selStart
    const b = selEnd ?? selStart
    const lo = a <= b ? a : b
    const hi = a <= b ? b : a
    const out = new Set<string>()
    let t = new Date(lo + 'T00:00:00Z').getTime()
    const end = new Date(hi + 'T00:00:00Z').getTime()
    while (t <= end) { out.add(new Date(t).toISOString().slice(0, 10)); t += 86_400_000 }
    return out
  }, [selStart, selEnd])

  function clickDay(date: string) {
    if (bookedMap[date]) return // booked dates are occupied — not editable
    if (!selStart || (selStart && selEnd)) {
      setSelStart(date); setSelEnd(null)
    } else {
      setSelEnd(date)
    }
  }

  const selCount = selectedDates.size
  const rangeFrom = selStart && selEnd ? (selStart <= selEnd ? selStart : selEnd) : selStart
  const rangeTo   = selStart && selEnd ? (selStart <= selEnd ? selEnd : selStart) : selStart

  async function apply(action: 'set' | 'reset') {
    if (!activeId || !rangeFrom || !rangeTo) return
    setSaving(true)
    try {
      if (action === 'reset') {
        const res = await fetch('/api/admin/rates', {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ property_id: activeId, from: rangeFrom, to: rangeTo }),
        })
        if (!res.ok) throw new Error((await res.json()).error ?? 'reset failed')
        setToast(`รีเซ็ต ${selCount} วันเป็นราคาปกติแล้ว`)
      } else {
        const payload: Record<string, unknown> = { property_id: activeId, from: rangeFrom, to: rangeTo }
        if (priceInput.trim() !== '') payload.price = Number(priceInput)
        if (minNights.trim() !== '') payload.min_nights = Number(minNights)
        payload.closed = closeMode === 'all'
        payload.closed_ota = closeMode === 'ota'
        const res = await fetch('/api/admin/rates', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!res.ok) throw new Error((await res.json()).error ?? 'save failed')
        setToast(`บันทึก ${selCount} วันแล้ว`)
      }
      setSelStart(null); setSelEnd(null); setPriceInput(''); setMinNights(''); setCloseMode('open')
      load()
      setTimeout(() => setToast(null), 2200)
    } catch (e) {
      alert((e as Error).message)
    } finally { setSaving(false) }
  }

  // One date, one price — the write behind the inline editor.
  //
  // An empty box clears the override rather than saving a zero: the day falls
  // back to the property's default tier, which is what "รีเซ็ตเป็นราคาปกติ"
  // does for a range. Only `price` is sent, so a day that is closed or has a
  // min-nights rule keeps both.
  async function saveDayPrice(date: string, raw: string) {
    setEditDate(null)
    if (!activeId) return
    const t = raw.replace(/[,\s฿]/g, '')
    const next = t === '' ? null : Number(t)
    if (next !== null && (!Number.isFinite(next) || next < 0)) { alert('ราคาไม่ถูกต้อง'); return }
    const prev = rateMap[date] ?? null
    if ((prev?.price ?? null) === next) return // typed the same number back

    // Show it at once and put the old value back if the write fails. A price
    // that looks saved and quietly reverts on the next load is worse than an
    // error message.
    setRateMap(m => ({ ...m, [date]: { ...(m[date] ?? { date, min_nights: 1, closed: false }), price: next } }))
    try {
      const res = await fetch('/api/admin/rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: activeId, from: date, to: date, price: next }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'save failed')
      const d = `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`
      setToast(next == null ? `${d} · กลับไปใช้ราคาปกติ` : `${d} · ${THB(next)}`)
      setTimeout(() => setToast(null), 1900)
    } catch (e) {
      setRateMap(m => { const c = { ...m }; if (prev) c[date] = prev; else delete c[date]; return c })
      alert((e as Error).message)
    }
  }

  // Reflect what the selected range already is, so opening a closed date and
  // pressing Save doesn't silently reopen it.
  useEffect(() => {
    if (!rangeFrom) return
    const r = rateMap[rangeFrom]
    setCloseMode(r?.closed ? 'all' : r?.closed_ota ? 'ota' : 'open')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeFrom, rangeTo])

  function shiftMonth(n: number) {
    let m = month + n, y = year
    if (m < 0) { m = 11; y-- }
    if (m > 11) { m = 0; y++ }
    setMonth(m); setYear(y); setSelStart(null); setSelEnd(null); setEditDate(null)
  }

  const propName = activeProperty?.name?.replace('SANN ', '') ?? '—'
  const todayStr = ymd(new Date())

  return (
    <>
      <AdminTopbar title="Calendar" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Calendar</h1>
            <div className="sub">ปฏิทินการจอง · ราคา · เปิด-ปิดวัน — ทำได้ในที่เดียว · {propName}</div>
          </div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>
            {isHostel
              ? <>ยูนิต: <b style={{ color: 'var(--sann-ink)' }}>{units.length}</b></>
              : <>ราคาปกติ: <b style={{ color: 'var(--sann-ink)' }}>{THB(defaultRate)}</b>/คืน</>}
          </div>
        </div>

        {/* ── Per-unit prices (hostel) — shown with the Timeline ── */}
        {isHostel && (
          <div className="admin-card" style={{ padding: 18, marginBottom: 16 }}>
            <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)', marginBottom: 4 }}>ราคาต่อยูนิต (Direct)</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 14 }}>
              ราคาต่อคืนของแต่ละยูนิต · Dorm = ราคาต่อเตียง · แก้ได้ตลอดเวลา · 💡 ปิด/เปิดรายเตียง-ห้อง: คลิกช่องวันในตาราง Timeline ด้านล่าง
            </div>
            {units.length === 0 ? (
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>ยังไม่มียูนิต — รัน migration 034 เพื่อสร้างห้อง Thungsao ก่อน</div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                  {units.map(u => (
                    <Field key={u.id} label={`${unitLabel(u)} · ฿/คืน`}>
                      <input type="number" step="50" style={inp}
                        value={unitPrices[u.id] ?? ''}
                        onChange={e => setUnitPrices(p => ({ ...p, [u.id]: e.target.value }))}
                        placeholder="0" />
                    </Field>
                  ))}
                </div>
                <button className="sann-btn dark" disabled={savingUnits} onClick={saveUnits} style={{ marginTop: 14 }}>
                  {savingUnits ? 'กำลังบันทึก…' : '✓ บันทึกราคายูนิต'}
                </button>

                {/* ── Yield / per-date rate override ── */}
                <div style={{ marginTop: 20, borderTop: '1px solid var(--sann-line)', paddingTop: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 2 }}>
                    <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600 }}>💹 ราคาตามช่วง (Yield)</div>
                    {(() => {
                      const n = units.reduce((c, u) => c + upcoming(yieldRates[u.id]).length, 0)
                      return n > 0 && (
                        <button type="button" onClick={toggleYield} aria-expanded={yOpen}
                          style={{ flexShrink: 0, background: 'none', border: '1px solid var(--sann-line)', borderRadius: 999, cursor: 'pointer', padding: '6px 12px', minHeight: 36, fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', fontFamily: 'inherit' }}>
                          {yOpen ? 'ซ่อนรายการ' : `แสดง ${n} ช่วง`}
                        </button>
                      )
                    })()}
                  </div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10 }}>
                    ตั้งราคาเฉพาะช่วงวัน (เช่น ปีใหม่/วันหยุด) — วันที่ไม่ได้ตั้งจะใช้ราคายูนิตด้านบน
                  </div>
                  {yOpen && units.map(u => {
                    const periods = upcoming(yieldRates[u.id])
                    if (!periods.length) return null
                    return (
                      <div key={u.id} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600 }}>{unitLabel(u)}</div>
                        {periods.map((p, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-caption)', marginTop: 4 }}>
                            <span style={{ fontFamily: 'var(--ff-mono)' }}>{p.from} → {p.to}</span>
                            <b style={{ color: 'var(--sann-terracotta)' }}>฿{p.price.toLocaleString()}</b>
                            <button type="button" onClick={() => removeYield(u.id, p.from, p.to)}
                              style={{ marginLeft: 'auto', color: '#B91C1C', background: 'none', border: '1px solid var(--sann-line)', borderRadius: 6, cursor: 'pointer', padding: '2px 10px', fontSize: 'var(--fs-caption)' }}>ลบ</button>
                          </div>
                        ))}
                      </div>
                    )
                  })}
                  <div className="yield-row" style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr .9fr auto', gap: 6, marginTop: 10, alignItems: 'center' }}>
                    <select style={inp} value={yForm.room} onChange={e => setYForm(f => ({ ...f, room: e.target.value }))}>
                      <option value="">เลือกยูนิต…</option>
                      {units.map(u => <option key={u.id} value={u.id}>{unitLabel(u)}</option>)}
                    </select>
                    <input type="date" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={yForm.from} onChange={e => setYForm(f => ({ ...f, from: e.target.value }))} />
                    <input type="date" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={yForm.to} onChange={e => setYForm(f => ({ ...f, to: e.target.value }))} />
                    <input type="number" step="50" placeholder="฿/คืน" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={yForm.price} onChange={e => setYForm(f => ({ ...f, price: e.target.value }))} />
                    <button type="button" className="sann-btn dark" disabled={ySaving} onClick={addYield}>{ySaving ? '…' : '+ ตั้ง'}</button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Default rate tiers (Direct) — whole-unit properties (house) ── */}
        {view !== 'timeline' && !isHostel && (
        <div className="admin-card" style={{ padding: 18, marginBottom: 16 }}>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)', marginBottom: 4 }}>ราคาเริ่มต้น (Direct)</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 14 }}>
            ใช้กับทุกวันที่ยังไม่ได้ตั้งราคาเฉพาะในปฏิทิน · ลำดับ: Peak → Weekend → Weekday
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            <Field label="Weekday (จ–พฤ) ฿/คืน">
              <input type="number" step="100" style={inp} value={pWeekday} onChange={e => setPWeekday(e.target.value)} placeholder="4500" />
            </Field>
            <Field label="Weekend (ศ–ส) ฿/คืน">
              <input type="number" step="100" style={inp} value={pWeekend} onChange={e => setPWeekend(e.target.value)} placeholder="ว่าง = ใช้ weekday" />
            </Field>
            <Field label="Cleaning fee ฿/ครั้ง">
              <input type="number" step="50" style={inp} value={pCleaning} onChange={e => setPCleaning(e.target.value)} placeholder="350" />
            </Field>
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 6 }}>🔥 Peak periods</div>
            {pPeaks.map((p, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px 1fr 28px', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                <input type="date" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={p.from} onChange={e => setPPeaks(ps => ps.map((x, j) => j === i ? { ...x, from: e.target.value } : x))} />
                <input type="date" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={p.to} onChange={e => setPPeaks(ps => ps.map((x, j) => j === i ? { ...x, to: e.target.value } : x))} />
                <input type="number" step="100" placeholder="฿" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={p.rate || ''} onChange={e => setPPeaks(ps => ps.map((x, j) => j === i ? { ...x, rate: Number(e.target.value) } : x))} />
                <input type="text" placeholder="ชื่อ" style={{ ...inp, fontSize: 'var(--fs-caption)' }} value={p.label ?? ''} onChange={e => setPPeaks(ps => ps.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                <button type="button" onClick={() => setPPeaks(ps => ps.filter((_, j) => j !== i))} style={{ background: 'none', border: '1px solid var(--sann-line)', borderRadius: 8, color: '#B91C1C', cursor: 'pointer', padding: '6px 0' }}>✕</button>
              </div>
            ))}
            <button type="button" onClick={() => setPPeaks(ps => [...ps, { from: '', to: '', rate: 0, label: '' }])} className="sann-btn secondary" style={{ fontSize: 'var(--fs-caption)', marginTop: 2 }}>+ เพิ่มช่วง Peak</button>
          </div>

          <button className="sann-btn dark" disabled={savingDefaults} onClick={saveDefaults} style={{ marginTop: 14 }}>
            {savingDefaults ? 'กำลังบันทึก…' : '✓ บันทึกราคาเริ่มต้น'}
          </button>
        </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 16 }}>
          {/* Calendar */}
          <div className="admin-card" style={{ padding: 18 }}>
            {/* Toolbar: view switch · month nav · bulk edit */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
              {/* Hostel = Timeline only (per-unit allotment). Houses keep all views. */}
              {isHostel ? (
                <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)' }}>Timeline</div>
              ) : (
                <div style={{ display: 'inline-flex', border: '1px solid var(--sann-line)', borderRadius: 9, overflow: 'hidden' }}>
                  {(['timeline', 'month', 'list'] as const).map(v => (
                    <button key={v} onClick={() => setView(v)} style={{
                      padding: '7px 14px', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', border: 'none',
                      background: view === v ? 'var(--sann-ink)' : 'transparent',
                      color: view === v ? '#fff' : 'var(--sann-muted)',
                    }}>{v === 'timeline' ? 'Timeline' : v === 'month' ? 'Monthly' : 'List'}</button>
                  ))}
                </div>
              )}
              {view !== 'timeline' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button className="sann-btn secondary" onClick={() => shiftMonth(-1)}>‹</button>
                  <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)', minWidth: 128, textAlign: 'center' }}>{MONTHS[month]} {year + 543}</div>
                  <button className="sann-btn secondary" onClick={() => shiftMonth(1)}>›</button>
                </div>
              )}
              {view !== 'timeline' && <button className="sann-btn dark" onClick={openBulk}>⚙ Bulk edit</button>}
            </div>

            {/* ── Timeline view (booking Gantt) ── */}
            {view === 'timeline' && <BookingTimeline propertyId={activeId} closable={isHostel} />}

            {/* ── Monthly view ── */}
            {view === 'month' && (<>
            {/* DOW header */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6, marginBottom: 6 }}>
              {DOW.map((d, i) => (
                <div key={d} style={{ textAlign: 'center', fontSize: 'var(--fs-caption)', fontWeight: 700, color: i === 0 || i === 6 ? 'var(--sann-terracotta)' : 'var(--sann-muted)' }}>{d}</div>
              ))}
            </div>

            {/* Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6 }}>
              {cells.map((date, i) => {
                if (!date) return <div key={i} />
                const r = rateMap[date]
                const booked = bookedMap[date]
                const price = r?.price ?? defaultRate
                const isClosed = r?.closed
                const isBcom = isClosed && r?.closed_source === 'booking_com'
                // Open to us, closed to the channels — its own colour so it is
                // never mistaken for a fully closed day.
                const isOtaOnly = !isClosed && !!r?.closed_ota
                const isPast = date < todayStr
                const sel = selectedDates.has(date)
                const isToday = date === todayStr
                const dom = Number(date.slice(8, 10))
                const src = booked ? sourceMeta(booked.source) : null
                const editing = editDate === date
                const priceText = (price / 1000).toFixed(price % 1000 === 0 ? 0 : 1) + 'k'
                const priceStyle: React.CSSProperties = {
                  fontSize: 'var(--fs-micro)', fontFamily: 'var(--ff-mono)',
                  color: r?.price != null ? 'var(--sann-terracotta)' : 'var(--sann-muted)',
                  fontWeight: r?.price != null ? 700 : 400,
                }
                // The cell is a div, not a button, because a button cannot
                // contain the price input. Selecting the day is a transparent
                // button filling the cell; the price sits above it and keeps its
                // own clicks. Everything else is pointer-transparent so a click
                // anywhere still selects the day.
                return (
                  <div
                    key={date}
                    style={{
                      position: 'relative',
                      aspectRatio: '1 / 1',
                      minHeight: 54,
                      border: sel || editing ? '2px solid var(--sann-terracotta)' : booked ? `1px solid ${src!.color}33` : '1px solid var(--sann-line)',
                      background: isPast ? 'var(--sann-bg-2)' : booked ? src!.bg : isBcom ? '#EFF6FF' : isClosed ? '#FEF2F2' : isOtaOnly ? '#FFFBEB' : sel ? '#FDF3EE' : 'var(--sann-card)',
                      borderRadius: 10,
                      opacity: isPast ? 0.5 : 1,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => !isPast && clickDay(date)}
                      disabled={isPast || !!booked}
                      aria-label={date}
                      title={booked ? `จองแล้ว · ${booked.ref}${booked.guest ? ' · ' + booked.guest : ''}` : undefined}
                      style={{
                        position: 'absolute', inset: 0, borderRadius: 9,
                        border: 'none', background: 'transparent', padding: 0,
                        cursor: isPast || booked ? 'default' : 'pointer',
                      }}
                    />
                    <div style={{
                      position: 'absolute', inset: 0, padding: '5px 4px', pointerEvents: 'none',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                    }}>
                      <span style={{ fontSize: 'var(--fs-caption)', fontWeight: isToday ? 800 : 500, color: isToday ? 'var(--sann-terracotta)' : 'var(--sann-ink)' }}>{dom}</span>
                      {booked
                        ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10, fontWeight: 700, color: src!.color, lineHeight: 1.1, textAlign: 'center', padding: '1px 4px', borderRadius: 5, background: '#fff8', whiteSpace: 'nowrap' }}><span style={{ width: 5, height: 5, borderRadius: '50%', background: src!.color, display: 'inline-block' }} />{src!.label}</span>
                        : isClosed
                        ? <span style={{ fontSize: 'var(--fs-micro)', color: isBcom ? '#1D4ED8' : '#B91C1C', fontWeight: 700, lineHeight: 1.1 }}>{isBcom ? 'BCom' : 'ปิด'}</span>
                        : isOtaOnly
                        ? <span style={{ fontSize: 'var(--fs-micro)', color: '#B45309', fontWeight: 700, lineHeight: 1.1 }}>ปิด OTA</span>
                        : editing
                        ? <InlinePrice
                            initial={r?.price != null ? String(r.price) : ''}
                            placeholder={String(defaultRate)}
                            onCommit={v => saveDayPrice(date, v)}
                            onCancel={() => setEditDate(null)}
                            style={{ width: '92%', fontSize: 'var(--fs-micro)', padding: '2px 3px' }}
                          />
                        : isPast
                        ? <span style={priceStyle}>{priceText}</span>
                        : <button type="button"
                            onClick={e => { e.stopPropagation(); setEditDate(date) }}
                            title="คลิกเพื่อแก้ราคาวันนี้"
                            style={{ ...priceStyle, pointerEvents: 'auto', border: 'none', background: 'transparent', cursor: 'pointer', padding: '1px 5px', borderRadius: 5, textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>
                            {priceText}
                          </button>
                      }
                    </div>
                    {!booked && r && r.min_nights > 1 && <span style={{ position: 'absolute', top: 3, right: 4, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', pointerEvents: 'none' }}>{r.min_nights}n</span>}
                  </div>
                )
              })}
            </div>

            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 12, lineHeight: 1.6 }}>
              💰 <b>คลิกที่ราคาในช่อง</b> เพื่อแก้ราคาเฉพาะวันนั้น · Enter = บันทึก · Esc = ยกเลิก · <b>ลบให้ว่าง = กลับไปใช้ราคาปกติ</b> · คลิกที่ว่างในช่อง = เลือกวัน (ปิด-เปิด / แก้หลายวัน)
            </div>
            <div style={{ display: 'flex', gap: 14, marginTop: 8, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', flexWrap: 'wrap' }}>
              <span>🔴 ราคาปรับเอง</span>
              <span>⬜ ราคาปกติ</span>
              <span style={{ color: '#B91C1C' }}>ปิด = ปิดเอง</span>
              <span style={{ color: '#B45309' }}>ปิด OTA = ปิดเฉพาะช่องทาง OTA · Direct/Walk-in ยังจองได้</span>
              <span style={{ color: '#1D4ED8' }}>BCom = ปิดจาก Booking.com</span>
              <span style={{ color: '#C03238' }}>Airbnb/Trip = จองแล้ว (ปิดอัตโนมัติ)</span>
              <span>2n = ขั้นต่ำ 2 คืน</span>
            </div>
            </>)}

            {/* ── List view (Booking.com-style horizontal grid) ── */}
            {view === 'list' && (
              <div style={{ overflowX: 'auto', border: '1px solid var(--sann-line)', borderRadius: 10 }}>
                <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                  <thead>
                    <tr>
                      <th style={{ ...listSticky, fontWeight: 700, zIndex: 2 }}>{propName}</th>
                      {monthDays.map(d => {
                        const dow = new Date(d + 'T00:00:00Z').getUTCDay()
                        const weekend = dow === 0 || dow === 6
                        return (
                          <th key={d} style={{ ...listCell, background: d === todayStr ? '#FDF3EE' : undefined, color: weekend ? 'var(--sann-terracotta)' : 'var(--sann-muted)' }}>
                            <div style={{ fontSize: 'var(--fs-micro)' }}>{DOW[dow]}</div>
                            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--sann-ink)' }}>{Number(d.slice(8, 10))}</div>
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {/* Room status */}
                    <tr>
                      <td style={{ ...listSticky, fontWeight: 600 }}>สถานะห้อง</td>
                      {monthDays.map(d => {
                        const r = rateMap[d]; const booked = bookedMap[d]
                        const isClosed = r?.closed; const isBcom = isClosed && r?.closed_source === 'booking_com'
                        let bg = '#ECFDF3', color = '#067647', label = 'ว่าง'
                        if (booked) { const s = sourceMeta(booked.source); bg = s.bg; color = s.color; label = s.label }
                        else if (isBcom) { bg = '#EFF6FF'; color = '#1D4ED8'; label = 'BCom' }
                        else if (isClosed) { bg = '#FEF2F2'; color = '#B91C1C'; label = 'ปิด' }
                        else if (r?.closed_ota) { bg = '#FFFBEB'; color = '#B45309'; label = 'ปิด OTA' }
                        const sel = selectedDates.has(d)
                        return (
                          <td key={d} onClick={() => !booked && clickDay(d)}
                            style={{ ...listCell, background: bg, color, fontWeight: 700, cursor: booked ? 'default' : 'pointer', outline: sel ? '2px solid var(--sann-terracotta)' : undefined, outlineOffset: -2 }}>{label}</td>
                        )
                      })}
                    </tr>
                    {/* Net booked */}
                    <tr>
                      <td style={{ ...listSticky }}>จองแล้ว</td>
                      {monthDays.map(d => (
                        <td key={d} style={{ ...listCell }}>
                          {bookedMap[d] ? <span style={{ display: 'inline-block', minWidth: 18, padding: '1px 5px', borderRadius: 9, background: 'var(--sann-ink)', color: '#fff', fontSize: 'var(--fs-micro)', fontWeight: 700 }}>1</span> : ''}
                        </td>
                      ))}
                    </tr>
                    {/* Price row(s) */}
                    {isHostel && units.length > 0 ? units.map(u => (
                      <tr key={u.id}>
                        <td style={{ ...listSticky, fontSize: 'var(--fs-caption)' }}>{unitLabel(u)}</td>
                        {monthDays.map(d => (
                          <td key={d} style={{ ...listCell, fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>
                            {u.price_per_night != null ? THB(u.price_per_night) : '—'}
                          </td>
                        ))}
                      </tr>
                    )) : (
                      <tr>
                        <td style={{ ...listSticky, fontWeight: 600 }}>ราคา/คืน</td>
                        {monthDays.map(d => {
                          const r = rateMap[d]; const booked = bookedMap[d]
                          const custom = r?.price != null; const price = r?.price ?? defaultRate
                          const sel = selectedDates.has(d)
                          const editing = editDate === d
                          const editable = !booked && d >= todayStr
                          return (
                            <td key={d} onClick={() => !booked && !editing && clickDay(d)}
                              title={editable ? 'คลิกที่ราคาเพื่อแก้วันนี้' : undefined}
                              style={{ ...listCell, fontFamily: 'var(--ff-mono)', cursor: booked ? 'default' : 'pointer', color: custom ? 'var(--sann-terracotta)' : 'var(--sann-ink)', fontWeight: custom ? 700 : 400, background: sel ? '#FDF3EE' : undefined }}>
                              {editing
                                ? <InlinePrice
                                    initial={r?.price != null ? String(r.price) : ''}
                                    placeholder={String(defaultRate)}
                                    onCommit={v => saveDayPrice(d, v)}
                                    onCancel={() => setEditDate(null)}
                                    style={{ width: '100%', fontSize: 'var(--fs-caption)', padding: '1px 2px' }}
                                  />
                                : editable
                                ? <span onClick={e => { e.stopPropagation(); setEditDate(d) }}
                                    style={{ cursor: 'pointer', textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>
                                    {THB(price)}
                                  </span>
                                : THB(price)}
                            </td>
                          )
                        })}
                      </tr>
                    )}
                    {/* Min-nights */}
                    <tr>
                      <td style={{ ...listSticky, color: 'var(--sann-muted)' }}>ขั้นต่ำ (คืน)</td>
                      {monthDays.map(d => {
                        const mn = rateMap[d]?.min_nights ?? 1
                        return <td key={d} style={{ ...listCell, color: mn > 1 ? 'var(--sann-ink)' : 'var(--sann-line)' }}>{mn > 1 ? mn : '·'}</td>
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Edit panel — only for rate views (month/list), not the booking timeline */}
          {view !== 'timeline' && (
          <div className="admin-card" style={{ padding: 18 }}>
            {selCount === 0 ? (
              <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', textAlign: 'center', padding: '20px 0' }}>
                แตะวันในปฏิทินเพื่อเลือก · แตะ 2 วันเพื่อเลือกเป็นช่วง
              </div>
            ) : (
              <>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  เลือก {selCount} วัน
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 16, fontFamily: 'var(--ff-mono)' }}>
                  {rangeFrom} → {rangeTo}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
                  <Field label={`ราคา/คืน (ปกติ ${THB(defaultRate)})`}>
                    <input type="number" inputMode="numeric" placeholder={String(defaultRate)} value={priceInput}
                      onChange={e => setPriceInput(e.target.value)} style={inp} />
                  </Field>
                  <Field label="ขั้นต่ำกี่คืน">
                    <input type="number" inputMode="numeric" placeholder="1" value={minNights}
                      onChange={e => setMinNights(e.target.value)} style={inp} />
                  </Field>
                </div>

                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 7 }}>สถานะการรับจอง</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {CLOSE_MODES.map(m => (
                      <button key={m.v} type="button" onClick={() => setCloseMode(m.v)}
                        style={{ flex: '1 1 150px', padding: '10px 8px', borderRadius: 9, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', lineHeight: 1.3,
                          border: `1px solid ${closeMode === m.v ? m.color : 'var(--sann-line)'}`,
                          background: closeMode === m.v ? m.bg : 'transparent',
                          color: closeMode === m.v ? m.color : 'var(--sann-muted)' }}>
                        {m.label}
                        <div style={{ fontSize: 'var(--fs-micro)', fontWeight: 400, marginTop: 2, opacity: .85 }}>{m.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                  <button className="sann-btn dark" disabled={saving} onClick={() => apply('set')}>
                    {saving ? 'กำลังบันทึก…' : `✓ บันทึก ${selCount} วัน`}
                  </button>
                  <button className="sann-btn secondary" disabled={saving} onClick={() => apply('reset')}>
                    ↺ รีเซ็ตเป็นราคาปกติ
                  </button>
                  <button className="sann-btn secondary" onClick={() => { setSelStart(null); setSelEnd(null) }}>
                    ยกเลิกเลือก
                  </button>
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10 }}>
                  เว้นช่องว่างไว้ = ไม่เปลี่ยนค่านั้น (เช่น ตั้งแค่ราคา ไม่แตะขั้นต่ำคืน)
                </div>
              </>
            )}
          </div>
          )}
        </div>

        {loading && view !== 'timeline' && <div style={{ marginTop: 12, color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>กำลังโหลด…</div>}
      </div>

      {/* ── Bulk edit modal ── */}
      {bulkOpen && (
        <div onClick={() => setBulkOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 200, padding: 20, overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, background: 'var(--sann-card)', borderRadius: 14, padding: 24, border: '1px solid var(--sann-line)', marginTop: 40 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)' }}>Bulk edit</div>
              <button onClick={() => setBulkOpen(false)} style={{ background: 'none', border: 'none', fontSize: 'var(--fs-title)', cursor: 'pointer', color: 'var(--sann-muted)', lineHeight: 1 }}>×</button>
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 16 }}>แก้หลายวันพร้อมกัน · {propName}</div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
              <Field label="จากวันที่"><input type="date" style={inp} value={bFrom} onChange={e => setBFrom(e.target.value)} /></Field>
              <Field label="ถึงวันที่ (รวม)"><input type="date" style={inp} value={bTo} onChange={e => setBTo(e.target.value)} /></Field>
            </div>

            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 7 }}>วันในสัปดาห์ที่จะแก้</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 18, flexWrap: 'wrap' }}>
              {DOW_OPTS.map(o => {
                const on = bDows.includes(o.v)
                return (
                  <button key={o.v} type="button"
                    onClick={() => setBDows(ds => on ? ds.filter(x => x !== o.v) : [...ds, o.v])}
                    style={{ width: 40, height: 38, borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer',
                      border: `1px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                      background: on ? 'var(--sann-terracotta)' : 'transparent', color: on ? '#fff' : 'var(--sann-muted)' }}>
                    {o.label}
                  </button>
                )
              })}
            </div>

            {!isHostel && (
              <div style={{ marginBottom: 14 }}>
                <Field label={`ราคา/คืน (ปกติ ${THB(defaultRate)}) — เว้นว่าง = ไม่แก้`}>
                  <input type="number" inputMode="numeric" style={inp} value={bPrice} onChange={e => setBPrice(e.target.value)} placeholder="เช่น 6500" />
                </Field>
              </div>
            )}
            {isHostel && (
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 8, padding: '8px 10px', marginBottom: 14 }}>
                ราคา Thungsao ตั้งต่อยูนิตด้านบน (Dorm/11/12) — Bulk edit ตรงนี้ใช้ปิด-เปิดวัน + ขั้นต่ำคืน
              </div>
            )}

            <div style={{ marginBottom: 14 }}>
              <Field label="ขั้นต่ำกี่คืน — เว้นว่าง = ไม่แก้">
                <input type="number" inputMode="numeric" style={inp} value={bMinNights} onChange={e => setBMinNights(e.target.value)} placeholder="เช่น 2" />
              </Field>
            </div>

            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 7 }}>สถานะห้อง</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
              {([
                ['none', 'ไม่แก้', 'var(--sann-ink)', 'var(--sann-bg-2)'],
                ['open', 'เปิดรับจอง', '#067647', '#ECFDF3'],
                ['close_ota', 'ปิดเฉพาะ OTA', '#B45309', '#FFFBEB'],
                ['close', 'ปิดทุกช่องทาง', '#B91C1C', '#FEF2F2'],
              ] as const).map(([v, label, color, bg]) => (
                <button key={v} type="button" onClick={() => setBStatus(v)}
                  style={{ flex: 1, padding: '9px 4px', borderRadius: 8, fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', lineHeight: 1.3,
                    border: `1px solid ${bStatus === v ? color : 'var(--sann-line)'}`,
                    background: bStatus === v ? bg : 'transparent',
                    color: bStatus === v ? color : 'var(--sann-muted)' }}>
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="sann-btn secondary" onClick={() => setBulkOpen(false)}>ยกเลิก</button>
              <button className="sann-btn dark" disabled={bSaving} onClick={applyBulk}>{bSaving ? 'กำลังบันทึก…' : '✓ ใช้กับช่วงนี้'}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="admin-toast">{toast}</div>}
    </>
  )
}

/**
 * The price box that replaces a calendar cell's price while you type in it.
 *
 * Enter and clicking away both commit; Escape puts the old number back. Leaving
 * it empty is a real answer — it clears the day's override so the date goes back
 * to the property's default tier.
 *
 * type="text" rather than "number": the spinner arrows eat half the width of a
 * 54px cell, and a stray scroll over a focused number input silently changes the
 * price.
 */
function InlinePrice({ initial, placeholder, style, onCommit, onCancel }: {
  initial: string
  placeholder: string
  style?: React.CSSProperties
  onCommit: (raw: string) => void
  onCancel: () => void
}) {
  const [v, setV] = useState(initial)
  // Escape closes the editor, which blurs the input — without this the blur
  // would then commit the very edit Escape just cancelled.
  const done = React.useRef(false)
  return (
    <input
      autoFocus
      type="text"
      inputMode="numeric"
      value={v}
      placeholder={placeholder}
      onClick={e => e.stopPropagation()}
      onChange={e => setV(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); done.current = true; onCommit(v) }
        else if (e.key === 'Escape') { e.preventDefault(); done.current = true; onCancel() }
      }}
      onBlur={() => { if (!done.current) { done.current = true; onCommit(v) } }}
      title="Enter = บันทึก · Esc = ยกเลิก · ลบให้ว่าง = กลับไปใช้ราคาปกติ"
      style={{
        pointerEvents: 'auto', textAlign: 'center', fontFamily: 'var(--ff-mono)',
        border: '1.5px solid var(--sann-terracotta)', borderRadius: 5,
        background: 'var(--sann-card)', color: 'var(--sann-ink)', ...style,
      }}
    />
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 5 }}>{label}</div>
      {children}
    </div>
  )
}
const inp: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--sann-line)',
  borderRadius: 8, fontSize: 'var(--fs-body)', fontFamily: 'inherit',
}
