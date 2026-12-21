'use client'
import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { guestDisplayName } from '@/lib/guest-name'
import { roomLabel } from '@/lib/room-label'
import { otaBrand, OTA_BRAND, OTA_SEGMENTS } from '@/lib/ota-brand'

// Booking timeline (Gantt) — rooms × dates with booking bars. Embedded as the
// "Timeline" view of the unified Calendar page. Self-contained: fetches its own
// data for a rolling date window from the given property.

interface Room { id: string; room_number: string; type: string; floor: number }
interface Bed { id: string; room_id: string; bed_code: string; position?: string }
interface CalBooking {
  id: string
  booking_ref: string
  room_id: string | null
  bed_id: string | null
  check_in_date: string
  check_out_date: string
  /** Where the bar stops: check_out_date, or the day a checked-out guest left. */
  hold_end?: string
  booking_source: string
  ota_guest_name: string | null
  status: string
  guests?: { full_name?: string } | { full_name?: string }[] | null
  conflict?: boolean
}
interface CalData { start: string; days: number; rooms: Room[]; beds: Bed[]; bookings: CalBooking[] }
// A timeline row: a private room, or one dorm bed (allotment per unit).
// roomId = the underlying room (a dorm bed's price/rate lives on its parent room).
interface Lane { key: string; label: string; sub: string; roomId: string }
interface RatePeriod { from: string; to: string; price: number }

const TYPE_LABEL: Record<string, string> = {
  private_queen: 'Queen', private_twin: 'Twin', mixed_dorm: 'Mixed', female_dorm: 'Female', male_dorm: 'Male',
}
// A bar is drawn in its channel's colours from lib/ota-brand — the one palette
// every screen shares. This list used to be its own copy, and had fallen
// behind: no Trip.com, no Complimentary, and Agoda and Direct in colours no
// other screen used.
const sourceColor = (src: string) => { const b = otaBrand(src); return { bg: b.tint, fg: b.ink, ring: b.color, label: b.label } }
const STATUS_BADGE: Record<string, string> = { confirmed: '◯', checked_in: '●', checked_out: '✓' }

function isoDate(d: Date) { return d.toISOString().slice(0, 10) }
function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return isoDate(d)
}
function diffDays(from: string, to: string) {
  return Math.round((new Date(to + 'T00:00:00Z').getTime() - new Date(from + 'T00:00:00Z').getTime()) / 86_400_000)
}
function dayLabel(iso: string) {
  const d = new Date(iso + 'T00:00:00Z')
  return { dow: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), dom: d.getUTCDate(), m: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) }
}

const DAY_OPTIONS = [7, 14, 21, 30]

export default function BookingTimeline({ propertyId, closable = false }: { propertyId: string | null; closable?: boolean }) {
  const [start, setStart] = useState<string>(() => isoDate(new Date()))
  const [days, setDays] = useState<number>(14)
  const [data, setData] = useState<CalData | null>(null)
  const [loading, setLoading] = useState(false)
  const [hoverBooking, setHoverBooking] = useState<string | null>(null)
  // closures: unit_id (= lane key) → Set of closed dates. Only used when `closable`.
  const [closures, setClosures] = useState<Record<string, Set<string>>>({})
  const [busyCell, setBusyCell] = useState<string | null>(null)
  // Per-day prices (yield): room_id → base price + override periods. `closable`
  // doubles as the "hostel per-unit management" flag for both closures and prices.
  const [basePrices, setBasePrices] = useState<Record<string, number>>({})
  const [ratePeriods, setRatePeriods] = useState<Record<string, RatePeriod[]>>({})
  // Property-day sale state (daily_rates): open · OTA-only closed · closed to
  // everyone. Lives on the day header because that is the whole column.
  const [dayState, setDayState] = useState<Record<string, { closed: boolean; closed_ota: boolean; bcom: boolean }>>({})
  const [dayMenu, setDayMenu] = useState<{ date: string; top: number; left: number } | null>(null)
  const [savingDay, setSavingDay] = useState<string | null>(null)
  // Inline price edit. Keyed on the LANE, not the room: a dorm is one room with
  // ten beds, so ten lanes share a room_id. Keying on the room opened an input
  // on all ten rows at once — every one of them autoFocus, so focus landed on
  // the last, the clicked box blurred immediately, and the blur saved and closed
  // the editor. From the desk it looked like the dorm price simply refused to be
  // edited, while the two private rooms (one lane each) worked fine.
  // `roomId` is what the write targets — the price still belongs to the room.
  const [priceEdit, setPriceEdit] = useState<{ lane: string; roomId: string; date: string; was: number | null; hadOverride: boolean } | null>(null)
  const [editPriceValue, setEditPriceValue] = useState('')
  const [savingPrice, setSavingPrice] = useState<string | null>(null)

  useEffect(() => {
    if (!propertyId) return
    setLoading(true)
    fetch(`/api/admin/calendar?property_id=${propertyId}&start=${start}&days=${days}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [propertyId, start, days])

  const loadDayState = React.useCallback(() => {
    if (!propertyId || !closable) { setDayState({}); return }
    const to = addDays(start, days)
    fetch(`/api/admin/rates?property_id=${propertyId}&from=${start}&to=${to}`)
      .then(r => r.json())
      .then(d => {
        const map: Record<string, { closed: boolean; closed_ota: boolean; bcom: boolean }> = {}
        for (const r of (d.rates ?? []) as { date: string; closed?: boolean; closed_ota?: boolean; closed_source?: string | null }[]) {
          if (r.closed || r.closed_ota) {
            map[r.date] = { closed: !!r.closed, closed_ota: !!r.closed_ota, bcom: r.closed_source === 'booking_com' }
          }
        }
        setDayState(map)
      })
      .catch(() => {})
  }, [propertyId, closable, start, days])

  useEffect(() => { loadDayState() }, [loadDayState])

  /** Close/open the whole property for one date. */
  async function applyDay(date: string, mode: 'open' | 'ota' | 'all') {
    if (!propertyId) return
    setSavingDay(date); setDayMenu(null)
    try {
      const r = await fetch('/api/admin/rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property_id: propertyId, from: date, to: date,
          closed: mode === 'all', closed_ota: mode === 'ota',
        }),
      })
      if (!r.ok) { const j = await r.json().catch(() => ({})); alert(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      loadDayState()
    } catch { alert('เชื่อมต่อไม่สำเร็จ') } finally { setSavingDay(null) }
  }

  const loadClosures = React.useCallback(() => {
    if (!propertyId || !closable) { setClosures({}); return }
    const to = addDays(start, days)
    fetch(`/api/admin/unit-closures?property_id=${propertyId}&from=${start}&to=${to}`)
      .then(r => r.json())
      .then((d: { closures?: Record<string, string[]> }) => {
        const m: Record<string, Set<string>> = {}
        for (const [uid, dates] of Object.entries(d.closures ?? {})) m[uid] = new Set(dates)
        setClosures(m)
      }).catch(() => setClosures({}))
  }, [propertyId, closable, start, days])
  useEffect(() => { loadClosures() }, [loadClosures])

  const isClosed = (unitId: string, date: string) => !!closures[unitId]?.has(date)

  async function toggleClosure(unitId: string, date: string) {
    if (!closable) return
    const cellKey = `${unitId}|${date}`
    setBusyCell(cellKey)
    const closing = !isClosed(unitId, date)
    // optimistic
    setClosures(prev => {
      const next = { ...prev }
      const set = new Set(next[unitId] ?? [])
      if (closing) set.add(date); else set.delete(date)
      next[unitId] = set
      return next
    })
    try {
      if (closing) {
        await fetch('/api/admin/unit-closures', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unit_id: unitId, from: date, to: date }) })
      } else {
        await fetch(`/api/admin/unit-closures?unit_id=${unitId}&from=${date}&to=${date}`, { method: 'DELETE' })
      }
    } catch { loadClosures() /* revert to server truth on error */ }
    finally { setBusyCell(null) }
  }

  const loadPrices = React.useCallback(() => {
    if (!propertyId || !closable) { setBasePrices({}); setRatePeriods({}); return }
    fetch(`/api/admin/room-rates?property_id=${propertyId}`)
      .then(r => r.json())
      .then((d: { units?: { id: string; price_per_night: number | null }[] }) => {
        setBasePrices(Object.fromEntries((d.units ?? []).map(u => [u.id, Number(u.price_per_night) || 0])))
      }).catch(() => setBasePrices({}))
    fetch(`/api/admin/unit-rates?property_id=${propertyId}`)
      .then(r => r.json())
      .then((d: { rates?: Record<string, RatePeriod[]> }) => setRatePeriods(d.rates ?? {}))
      .catch(() => setRatePeriods({}))
  }, [propertyId, closable])
  useEffect(() => { loadPrices() }, [loadPrices])

  // Effective nightly price for a room on a date: an override period wins, else base.
  function priceFor(roomId: string, date: string): number | null {
    const override = (ratePeriods[roomId] ?? []).find(p => p.from <= date && date <= p.to)
    if (override) return override.price
    return roomId in basePrices ? basePrices[roomId] : null
  }

  const hasOverride = (roomId: string, date: string) =>
    (ratePeriods[roomId] ?? []).some(p => p.from <= date && date <= p.to)

  function startEditPrice(lane: Lane, date: string) {
    if (!closable) return
    const was = priceFor(lane.roomId, date)
    setPriceEdit({ lane: lane.key, roomId: lane.roomId, date, was, hadOverride: hasOverride(lane.roomId, date) })
    setEditPriceValue(was == null ? '' : String(was))
  }

  /**
   * Commit the box. Clearing it removes the date's override so the unit falls
   * back to its base price — until now the Timeline could only add overrides,
   * never take one away.
   *
   * Typing nothing new writes nothing. That matters because the editor commits
   * on blur, and a blur happens every time the box loses focus: without this
   * test, merely opening a price and clicking elsewhere pinned that date to the
   * price it already had, which then stopped following the base price.
   */
  async function saveEditPrice() {
    const e = priceEdit
    setPriceEdit(null)
    if (!e) return
    const raw = editPriceValue.replace(/[,\s฿]/g, '')
    const next = raw === '' ? null : Number(raw)
    if (next !== null && !(next >= 0)) { alert('ราคาไม่ถูกต้อง'); return }
    if ((e.was ?? null) === next) return          // unchanged
    if (next === null && !e.hadOverride) return   // nothing to clear

    const cell = `${e.lane}|${e.date}`
    setSavingPrice(cell)
    try {
      const res = next === null
        ? await fetch(`/api/admin/unit-rates?room_id=${e.roomId}&from=${e.date}&to=${e.date}`, { method: 'DELETE' })
        : await fetch('/api/admin/unit-rates', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room_id: e.roomId, from: e.date, to: e.date, price: next }),
          })
      // A price that fails to save used to leave the old number sitting there
      // looking saved.
      if (!res.ok) alert((await res.json().catch(() => ({}))).error ?? 'บันทึกราคาไม่สำเร็จ')
      loadPrices()
    } catch { alert('เชื่อมต่อไม่สำเร็จ'); loadPrices() }
    finally { setSavingPrice(null) }
  }

  const grid = useMemo(() => {
    if (!data) return null
    const dateList = Array.from({ length: data.days }, (_, i) => addDays(data.start, i))
    const end = addDays(data.start, data.days)
    const dateIndex: Record<string, number> = {}
    dateList.forEach((d, i) => { dateIndex[d] = i })
    // Build lanes: a private room stays one row; a room with beds (dorm) expands
    // into one row PER BED (allotment per unit).
    const bedsByRoom = new Map<string, Bed[]>()
    for (const bd of (data.beds ?? [])) {
      if (!bedsByRoom.has(bd.room_id)) bedsByRoom.set(bd.room_id, [])
      bedsByRoom.get(bd.room_id)!.push(bd)
    }
    const lanes: Lane[] = []
    for (const r of data.rooms) {
      const sub = `F${r.floor} · ${TYPE_LABEL[r.type] ?? r.type}`
      const rb = bedsByRoom.get(r.id)
      if (rb && rb.length) {
        for (const bd of rb) lanes.push({ key: bd.id, label: `🛏 ${bd.bed_code}`, sub, roomId: r.id })
      } else {
        lanes.push({ key: r.id, label: roomLabel(r.room_number), sub, roomId: r.id })
      }
    }
    const byLane = new Map<string, CalBooking[]>()
    for (const l of lanes) byLane.set(l.key, [])
    const unassigned: CalBooking[] = []
    for (const b of data.bookings) {
      const k = b.bed_id || b.room_id
      if (k && byLane.has(k)) byLane.get(k)!.push(b)
      else unassigned.push(b)
    }
    const winStart = data.start
    function clip(b: CalBooking): { col: number; span: number } | null {
      const visStart = b.check_in_date < winStart ? winStart : b.check_in_date
      const stop     = b.hold_end ?? b.check_out_date
      const visEnd   = stop > end ? end : stop
      if (visStart >= visEnd) return null
      const col = dateIndex[visStart]
      const span = diffDays(visStart, visEnd)
      if (col == null || span < 1) return null
      return { col, span }
    }
    return { dateList, end, lanes, byLane, unassigned, clip, dateIndex }
  }, [data])

  function shift(by: number) { setStart(addDays(start, by)) }
  function jumpToday() { setStart(isoDate(new Date())) }

  return (
    <div>
      {/* Toolbar */}
      <div className="sann-card" style={{ padding: '12px 16px', marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 4 }}>
          <button className="sann-btn secondary" style={{ padding: '6px 10px' }} onClick={() => shift(-days)}>← Prev</button>
          <button className="sann-btn secondary" style={{ padding: '6px 10px' }} onClick={jumpToday}>Today</button>
          <button className="sann-btn secondary" style={{ padding: '6px 10px' }} onClick={() => shift(days)}>Next →</button>
        </div>
        <input type="date" value={start} onChange={e => setStart(e.target.value)}
          style={{ padding: '6px 10px', border: '1px solid var(--sann-line)', borderRadius: 6, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }} />
        <div className="admin-segmented">
          {DAY_OPTIONS.map(n => (
            <button key={n} className={days === n ? 'active' : ''} onClick={() => setDays(n)}>{n}d</button>
          ))}
        </div>
        <Link href="/admin/bookings" className="sann-btn dark" style={{ marginLeft: 'auto' }}>+ New booking</Link>
      </div>

      {/* Legend */}
      {/* Every channel, grouped by kind — read from the shared palette, so a
          channel added there appears here without anyone remembering to. */}
      <div style={{ display: 'flex', gap: '8px 18px', marginBottom: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 'var(--fs-caption)' }}>
        {OTA_SEGMENTS.map(seg => (
          <span key={seg.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--fs-micro)', fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--sann-muted)' }}>{seg.label}</span>
            {seg.sources.filter(k => OTA_BRAND[k]).map(k => {
              const v = sourceColor(k)
              return (
                <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--sann-ink)' }}>
                  <span style={{ width: 12, height: 12, background: v.bg, border: `2px solid ${v.ring}`, borderRadius: 3 }} />
                  {v.label}
                </span>
              )
            })}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--sann-muted)', marginLeft: 'auto' }}>
          <span style={{ width: 12, height: 12, background: 'repeating-linear-gradient(45deg, #FEE2E2, #FEE2E2 3px, #FCA5A5 3px, #FCA5A5 6px)', border: '2px solid #DC2626', borderRadius: 3 }} />
          Conflict
        </span>
      </div>

      {closable && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 10, lineHeight: 1.6 }}>
          💡 <b>คลิกที่หัวคอลัมน์วันที่</b> เพื่อปิดการขายทั้งวัน — เลือก <span style={{ color: '#B45309', fontWeight: 600 }}>ปิดเฉพาะ OTA</span> (Direct/Walk-in ยังจองได้) หรือปิดทุกช่องทาง · คลิกในช่องของเตียง/ห้อง เพื่อปิดเฉพาะยูนิตนั้น
          <br />
          💰 <b>คลิกที่ราคาในช่อง</b> เพื่อแก้ราคาเฉพาะวันนั้น · Enter = บันทึก · Esc = ยกเลิก · <b>ลบให้ว่าง = กลับไปใช้ราคาปกติ</b> · <span style={{ color: 'var(--sann-terracotta)', fontWeight: 700 }}>สีส้ม</span> = ตั้งราคาเฉพาะวันไว้ · เตียง Dorm ใช้ราคาต่อเตียงร่วมกันทั้งห้อง แก้เตียงเดียวจะเปลี่ยนทุกเตียง
        </div>
      )}

      {loading && !data && <div style={{ color: 'var(--sann-muted)' }}>Loading…</div>}

      {data && grid && (
        <div className="sann-card" style={{ overflow: 'auto', padding: 0 }}>
          <div style={{
            display: 'grid',
            gridTemplateColumns: `180px repeat(${grid.dateList.length}, minmax(48px, 1fr))`,
            minWidth: 180 + grid.dateList.length * 48,
          }}>
            <div style={headerCornerStyle}>Rooms</div>
            {grid.dateList.map((d) => {
              const lbl = dayLabel(d)
              const isToday = d === isoDate(new Date())
              const isWeekend = ['Sat', 'Sun'].includes(lbl.dow)
              const st = dayState[d]
              // Closed everywhere reads red; closed to the channels only reads
              // amber, because the day is still selling to us.
              const tint = st?.closed ? (st.bcom ? '#EFF6FF' : '#FEF2F2') : st?.closed_ota ? '#FFFBEB' : null
              const tag = st?.closed ? (st.bcom ? 'BCom' : 'ปิด') : st?.closed_ota ? 'ปิด OTA' : null
              const tagColor = st?.closed ? (st.bcom ? '#1D4ED8' : '#B91C1C') : '#B45309'
              return (
                <div key={d} style={{
                  ...headerCellStyle,
                  background: tint ?? (isToday ? '#FFF7ED' : isWeekend ? 'var(--sann-bg-2)' : 'var(--sann-card)'),
                  color: isToday ? 'var(--sann-terracotta)' : 'var(--sann-ink)',
                  fontWeight: isToday ? 700 : 500,
                  borderRight: '1px solid var(--sann-line)',
                  cursor: closable ? 'pointer' : undefined,
                  opacity: savingDay === d ? .5 : 1,
                }}
                  onClick={closable ? (e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                    setDayMenu(m => m?.date === d ? null : { date: d, top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 210) })
                  } : undefined}
                  title={closable ? 'คลิกเพื่อเปิด/ปิดการขายทั้งวันนี้' : undefined}
                >
                  <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.04em' }}>{lbl.dow}</div>
                  <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', marginTop: 2 }}>{lbl.dom}</div>
                  {tag
                    ? <div style={{ fontSize: 'var(--fs-micro)', fontWeight: 700, color: tagColor, lineHeight: 1.2 }}>{tag}</div>
                    : <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{lbl.m}</div>}
                </div>
              )
            })}

            {grid.lanes.map((lane) => {
              const bookings = grid.byLane.get(lane.key) ?? []
              return (
                <React.Fragment key={lane.key}>
                  <div style={roomCellStyle}>
                    <div style={{ fontWeight: 700, fontSize: 'var(--fs-small)' }}>{lane.label}</div>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{lane.sub}</div>
                  </div>
                  <div style={{
                    gridColumn: `2 / span ${grid.dateList.length}`,
                    position: 'relative',
                    display: 'grid',
                    gridTemplateColumns: `repeat(${grid.dateList.length}, minmax(48px, 1fr))`,
                    minHeight: closable ? 78 : 60,
                    borderBottom: '1px solid var(--sann-line)',
                  }}>
                    {grid.dateList.map((d) => {
                      const lbl = dayLabel(d)
                      const isToday = d === isoDate(new Date())
                      const isWeekend = ['Sat', 'Sun'].includes(lbl.dow)
                      const closedCell = closable && isClosed(lane.key, d)
                      const cellKey = `${lane.key}|${d}`
                      const isEditingPrice = priceEdit?.lane === lane.key && priceEdit.date === d
                      const price = closable ? priceFor(lane.roomId, d) : null
                      // A dorm bed's price is the room's per-bed price, so every
                      // bed row moves together. Say so, rather than let it look
                      // like each bed can be priced on its own.
                      const perBed = lane.key !== lane.roomId
                      const custom = closable && hasOverride(lane.roomId, d)
                      return (
                        <div key={d}
                          onClick={closable ? () => toggleClosure(lane.key, d) : undefined}
                          title={closable ? (closedCell ? 'ปิดอยู่ — คลิกเพื่อเปิด' : 'คลิกเพื่อปิดวันนี้') : undefined}
                          style={{
                          position: 'relative',
                          background: closedCell
                            ? 'repeating-linear-gradient(45deg, #F3F4F6, #F3F4F6 5px, #E5E7EB 5px, #E5E7EB 10px)'
                            : isToday ? '#FFF7ED' : isWeekend ? 'var(--sann-bg-2)' : 'transparent',
                          borderRight: '1px solid var(--sann-line)',
                          borderLeft: isToday ? '2px solid var(--sann-terracotta)' : undefined,
                          cursor: closable ? (busyCell === `${lane.key}|${d}` ? 'progress' : 'pointer') : undefined,
                        }}>
                          {closable && (
                            isEditingPrice ? (
                              <input
                                type="text" inputMode="numeric" autoFocus
                                value={editPriceValue}
                                onClick={e => e.stopPropagation()}
                                onChange={e => setEditPriceValue(e.target.value)}
                                onBlur={saveEditPrice}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') { e.currentTarget.blur() }
                                  else if (e.key === 'Escape') { setPriceEdit(null) }
                                }}
                                placeholder={String(basePrices[lane.roomId] ?? '')}
                                title="ว่างไว้ = กลับไปใช้ราคาปกติของยูนิตนี้"
                                style={{
                                  position: 'absolute', left: 2, right: 2, bottom: 2, zIndex: 6,
                                  width: 'calc(100% - 4px)', fontSize: 'var(--fs-micro)', fontFamily: 'var(--ff-mono)',
                                  padding: '2px 3px', borderRadius: 4, border: '1.5px solid var(--sann-terracotta)',
                                  textAlign: 'center', background: '#fff',
                                }}
                              />
                            ) : (
                              <span
                                onClick={e => { e.stopPropagation(); startEditPrice(lane, d) }}
                                title={perBed
                                  ? 'คลิกเพื่อแก้ราคา — ราคาต่อเตียง ใช้กับทุกเตียงในห้องนี้'
                                  : 'คลิกเพื่อแก้ราคาวันนี้'}
                                style={{
                                  position: 'absolute', left: 2, right: 2, bottom: 2, zIndex: 3,
                                  fontSize: 'var(--fs-micro)', fontFamily: 'var(--ff-mono)', textAlign: 'center',
                                  color: custom ? 'var(--sann-terracotta)' : 'var(--sann-muted)',
                                  fontWeight: custom ? 700 : 600, cursor: 'pointer',
                                  opacity: savingPrice === cellKey ? .4 : 1,
                                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                }}
                              >
                                {price != null ? `฿${price.toLocaleString()}` : '—'}
                              </span>
                            )
                          )}
                        </div>
                      )
                    })}
                    {bookings.map((b) => {
                      const clip = grid.clip(b)
                      if (!clip) return null
                      const meta = sourceColor(b.booking_source)
                      const name = guestDisplayName(b)
                      const w = (clip.span / grid.dateList.length) * 100
                      const x = (clip.col / grid.dateList.length) * 100
                      const isConflict = b.conflict
                      return (
                        <Link
                          key={b.id}
                          href={`/admin/bookings/${b.id}`}
                          onMouseEnter={() => setHoverBooking(b.id)}
                          onMouseLeave={() => setHoverBooking(null)}
                          style={{
                            position: 'absolute', top: 8,
                            left: `calc(${x}% + 3px)`, width: `calc(${w}% - 6px)`,
                            minHeight: 44, padding: '5px 8px',
                            background: isConflict
                              ? `repeating-linear-gradient(45deg, ${meta.bg}, ${meta.bg} 4px, #FCA5A5 4px, #FCA5A5 8px)`
                              : meta.bg,
                            border: `2px solid ${isConflict ? '#DC2626' : meta.ring}`,
                            borderRadius: 7, color: meta.fg, fontSize: 'var(--fs-caption)', fontWeight: 600,
                            textDecoration: 'none', cursor: 'pointer', overflow: 'hidden',
                            boxShadow: hoverBooking === b.id ? '0 4px 14px rgba(0,0,0,.12)' : 'none',
                            transform: hoverBooking === b.id ? 'translateY(-1px)' : 'none',
                            transition: 'transform .12s, box-shadow .12s',
                            zIndex: hoverBooking === b.id ? 5 : 1,
                          }}
                          title={`${b.booking_ref} · ${name}\n${b.check_in_date} → ${b.check_out_date}\n${meta.label}${isConflict ? ' · CONFLICT' : ''}`}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            <span style={{ opacity: .7 }}>{STATUS_BADGE[b.status] ?? '○'}</span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
                          </div>
                          {/* Truncated like the name above it. A one-night stay
                              is one 48px column wide, and "SANN00523" needs ~54px,
                              so left alone it broke into three lines and pushed
                              the chip past the row. The full ref is in title=. */}
                          <div style={{ fontSize: 'var(--fs-micro)', opacity: .75, fontFamily: 'var(--ff-mono)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.booking_ref}</div>
                        </Link>
                      )
                    })}
                  </div>
                </React.Fragment>
              )
            })}

            {grid.unassigned.length > 0 && (
              <React.Fragment>
                <div style={{ ...roomCellStyle, background: '#FEF3C7', color: '#92400E' }}>
                  <div style={{ fontWeight: 700, fontSize: 'var(--fs-caption)' }}>⚠ Unassigned</div>
                  <div style={{ fontSize: 'var(--fs-micro)' }}>{grid.unassigned.length} booking{grid.unassigned.length === 1 ? '' : 's'}</div>
                </div>
                <div style={{
                  gridColumn: `2 / span ${grid.dateList.length}`,
                  position: 'relative', display: 'grid',
                  gridTemplateColumns: `repeat(${grid.dateList.length}, minmax(48px, 1fr))`,
                  minHeight: 60, background: '#FEF9E7', borderBottom: '1px solid var(--sann-line)',
                }}>
                  {grid.unassigned.map((b, idx) => {
                    const clip = grid.clip(b)
                    if (!clip) return null
                    const meta = sourceColor(b.booking_source)
                    const name = guestDisplayName(b)
                    const w = (clip.span / grid.dateList.length) * 100
                    const x = (clip.col / grid.dateList.length) * 100
                    return (
                      <Link key={b.id} href={`/admin/bookings/${b.id}`}
                        style={{
                          position: 'absolute', top: 8 + (idx % 2) * 24,
                          left: `calc(${x}% + 3px)`, width: `calc(${w}% - 6px)`,
                          minHeight: 20, padding: '2px 6px',
                          background: meta.bg, border: `2px solid ${meta.ring}`,
                          borderRadius: 5, color: meta.fg, fontSize: 'var(--fs-micro)', fontWeight: 600,
                          textDecoration: 'none', cursor: 'pointer',
                          overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
                        }}>
                        {name} · {b.booking_ref}
                      </Link>
                    )
                  })}
                </div>
              </React.Fragment>
            )}
          </div>
        </div>
      )}

      {data && data.rooms.length === 0 && (
        <div className="sann-card" style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)' }}>
          ยังไม่มีห้องสำหรับที่พักนี้
        </div>
      )}

      {/* Day menu — position:fixed so the scrollable timeline can't clip it.
          Three explicit choices rather than a click-to-cycle, because one stray
          click should never be able to close a day to every channel. */}
      {dayMenu && (
        <>
          <div onClick={() => setDayMenu(null)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
          <div style={{
            position: 'fixed', top: dayMenu.top, left: dayMenu.left, zIndex: 41, width: 200,
            background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 10,
            boxShadow: '0 10px 30px -12px rgba(0,0,0,.3)', padding: 6,
          }}>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', padding: '4px 8px 6px', fontFamily: 'var(--ff-mono)' }}>
              {dayMenu.date}
            </div>
            {([
              ['open', 'เปิดรับจอง', 'ทุกช่องทาง', '#067647'],
              ['ota', 'ปิดเฉพาะ OTA', 'Direct / Walk-in ยังจองได้', '#B45309'],
              ['all', 'ปิดทุกช่องทาง', 'เช่น ปิดปรับปรุง', '#B91C1C'],
            ] as const).map(([mode, label, sub, color]) => {
              const st = dayState[dayMenu.date]
              const current = st?.closed ? 'all' : st?.closed_ota ? 'ota' : 'open'
              return (
                <button key={mode} onClick={() => applyDay(dayMenu.date, mode)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left', padding: '8px 9px', borderRadius: 7,
                    border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                    background: current === mode ? 'var(--sann-bg-2)' : 'transparent',
                  }}>
                  <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color }}>
                    {current === mode ? '✓ ' : ''}{label}
                  </div>
                  <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 1 }}>{sub}</div>
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

const headerCornerStyle: React.CSSProperties = {
  padding: '10px 14px', background: 'var(--sann-bg-2)',
  borderBottom: '1px solid var(--sann-line)', borderRight: '1px solid var(--sann-line)',
  fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)',
  textTransform: 'uppercase', letterSpacing: '.06em',
  position: 'sticky', left: 0, zIndex: 3,
}
const headerCellStyle: React.CSSProperties = {
  padding: '8px 4px', textAlign: 'center', borderBottom: '1px solid var(--sann-line)',
}
const roomCellStyle: React.CSSProperties = {
  padding: '12px 14px', background: 'var(--sann-card)',
  borderBottom: '1px solid var(--sann-line)', borderRight: '1px solid var(--sann-line)',
  position: 'sticky', left: 0, zIndex: 2,
}
