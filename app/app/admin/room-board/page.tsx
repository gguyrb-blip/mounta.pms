'use client'
// Room board — one row per unit, for one day, with the next action on it.
//
// Bookings lists reservations, Housekeeping lists turnovers, the calendar
// prices nights. None of them answers the question the desk actually asks in
// the morning: what is happening to each room today, and what do I press.
//
// So this lists UNITS rather than bookings — including the empty ones, because
// an empty bed is the answer to "can I sell tonight" and a list of reservations
// can never show one.
import { useCallback, useEffect, useState } from 'react'
import { OtaBadge } from '@/lib/ota-brand'
import { SasaniTag } from '@/components/sasani-tag'
import { RequestTags } from '@/lib/special-requests'
import { useRouter } from 'next/navigation'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { hkMeta, isBeingCleaned, HK_META, type HkCode } from '@/lib/housekeeping-status'
import CashierModal from '@/components/cashier-modal'

type UnitState = 'vacant' | 'due_in' | 'checked_in' | 'staying' | 'due_out' | 'overdue_in'

interface Booking {
  id: string; ref: string; guest: string; phone: string | null
  source: string; status: string; payment_status: string
  special_requests?: string[] | null
  check_in: string; check_out: string; guests: number; has_code: boolean
  /** Outstanding on the folio — what the Cashier is for. */
  balance: number
  /** When the guest said on their own pass that they had gone. Not a check-out. */
  said_checkout_at?: string | null
  actual_check_in_at?: string | null
  /** Booked or checked in by Sasani (the API reads her mark; the notes stay on the server). */
  sasani?: boolean
}
interface OtherBooking { id: string; ref: string; guest: string; role: 'arriving' | 'departing'; status: string; sasani?: boolean }
interface Unit {
  unitId: string; label: string; kind: 'bed' | 'room'
  /** What housekeeping last recorded. Crossed with occupancy it gives the code. */
  clean: string
  /**
   * Cleaned or serviced since midnight. An occupied unit is OC only if this is
   * true — `clean` on its own has no date and cannot say whether anyone has
   * been in since the guest woke up. Always true when the board shows a day
   * other than today, where the question does not apply.
   */
  servicedToday?: boolean
  state: UnitState; booking: Booking | null
  /** The other booking on this unit today — who follows, or who left. */
  other: OtherBooking | null
  /** Closed on the timeline tonight — out of inventory. */
  closed?: boolean
}
interface PropertyBoard { property_id: string; property_name: string; units: Unit[] }

// The trade's own words, expected against actual — the pair the desk works by,
// because the gap between them IS the day's remaining work:
//   Expect Arrival    — booked in today, not here yet            (EA)
//   Actual Arrival    — arrived today and checked in
//   Stayover          — checked in earlier, staying another night
//   Expect Departure  — due out today, not checked out yet       (ED)
//   Overdue Arrival   — arrival date has passed, still not checked in
//   Vacant            — nobody in it tonight; sellable
//
// There is no "Actual Departure" tile. Once the guest is out and nobody is
// following them in, the unit IS vacant — that is the answer the desk needs,
// and a departed name left sitting on the card only hides it. Housekeeping
// still marks it VD, so "empty but not yet made up" is never lost.
//
// In-house is deliberately NOT here either. It is not a state a unit can be in:
// it is everyone under this roof tonight — Actual Arrival plus Stayover — so it
// belongs in the counts, where the desk actually uses it, and putting it on a
// card would make one guest look like two different states.
type StateStyle = { label: string; bg: string; fg: string; bd?: string }
const STATE: Record<UnitState, StateStyle> = {
  vacant:     { label: 'Vacant',           bg: '#F3F4F6', fg: '#9CA3AF' },
  due_in:     { label: 'Expect Arrival',   bg: '#FFF7ED', fg: '#B45309' },
  checked_in: { label: 'Actual Arrival',   bg: '#ECFDF5', fg: '#047857' },
  staying:    { label: 'Stayover',         bg: '#EFF6FF', fg: '#1D4ED8' },
  due_out:    { label: 'Expect Departure', bg: '#FEF2F2', fg: '#B91C1C' },
  overdue_in: { label: 'Overdue Arrival',  bg: '#FDF2F8', fg: '#9D174D' },
}
// The v2 look (admin-v2.css) speaks in three inks instead of six hues:
// terracotta for what the desk still has to do, near-black for done, grey for
// nothing to do. Each state also differs in fill, so they read apart without
// colour — and the label is always on the pill.
const STATE_V2: Record<UnitState, StateStyle> = {
  vacant:     { label: 'Vacant',           bg: 'transparent',                  fg: 'var(--sann-muted)', bd: '#DAD7D1' },
  due_in:     { label: 'Expect Arrival',   bg: 'var(--sann-terracotta)',       fg: '#FFFFFF' },
  checked_in: { label: 'Actual Arrival',   bg: 'var(--sann-ink)',              fg: '#FFFFFF' },
  staying:    { label: 'Stayover',         bg: 'var(--sann-bg-2)',             fg: 'var(--sann-ink)' },
  due_out:    { label: 'Expect Departure', bg: '#FFFFFF',                      fg: 'var(--sann-terracotta)', bd: 'var(--sann-terracotta)' },
  overdue_in: { label: 'Overdue Arrival',  bg: 'var(--sann-terracotta-soft)',  fg: 'var(--sann-terracotta)', bd: 'var(--sann-terracotta)' },
}
// Overdue leads: it is the only state on the board that is nobody's routine —
// every other tile is work the day was expecting.
const ORDER: UnitState[] = ['overdue_in', 'due_in', 'checked_in', 'staying', 'due_out', 'vacant']

/**
 * Is a guest in this unit tonight, for the housekeeping code?
 *
 * Overdue counts as occupied deliberately. The state exists because nobody
 * knows whether the guest arrived, and of the two ways to be wrong, telling
 * housekeeping an occupied room is empty is the one that walks in on someone.
 */
const isOccupied = (s: UnitState) =>
  s === 'checked_in' || s === 'staying' || s === 'due_out' || s === 'overdue_in'

const SOURCE: Record<string, string> = {
  walk_in: 'Walk-in', direct: 'Direct', travel_agent: 'TA', airbnb: 'Airbnb',
  booking_com: 'Booking.com', agoda: 'Agoda', trip_com: 'Trip.com', line_oa: 'LINE',
}

const bkkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const shift = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const short = (name: string) => (/thungsao/i.test(name) ? 'Thungsao' : 'Hatyai')
/** Whole days from `a` to `b`, both plain YYYY-MM-DD — parsed as UTC so a DST
 *  or timezone shift can never turn one night into a fraction of one. */
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** The Bangkok calendar day an instant fell on — stored times are UTC, so an
 *  07:56 Bangkok arrival otherwise reads as the previous date. */
const bkkDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(iso))

export default function RoomBoardPage() {
  const router = useRouter()
  const { activeId, activeProperty, ui } = useAdminProperty()
  const v2 = ui === 'v2'
  const STATES = v2 ? STATE_V2 : STATE
  const [date, setDate] = useState(bkkToday)
  const [board, setBoard] = useState<PropertyBoard[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // Taking payment happens DURING turnover, in among the other units, so the
  // folio opens over the board instead of replacing it.
  const [cashierId, setCashierId] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/room-board?date=${date}&property_id=${activeId}`)
      .then(r => r.json())
      .then(j => setBoard(j.properties ?? []))
      .finally(() => setLoading(false))
  }, [date, activeId])
  useEffect(load, [load])

  // Check in / out from here, through the same endpoint the booking screen
  // uses — so the folio gate, the bed release and the audit all still apply.
  async function setStatus(b: Booking, status: 'checked_in' | 'checked_out') {
    const what = status === 'checked_in' ? 'Check in' : 'Check out'
    if (!confirm(`${what} ${b.ref} · ${b.guest} ?`)) return
    setBusyId(b.id); setMsg(null)
    try {
      const r = await fetch(`/api/admin/bookings/${b.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        setMsg({ ok: false, text: j.error ?? `${what} failed` })
        // An unsettled folio is not a failure to retry — it is money to collect.
        // An unsettled folio is money to collect — open the Cashier. An
        // UNPOSTED one is not: there is nothing to collect until the night is
        // on the bill, and the fix is the night audit, not the till.
        if (j.code === 'FOLIO_UNSETTLED') setCashierId(b.id)
        return
      }
      setMsg({ ok: true, text: `✓ ${what} — ${b.ref} done` })
      load()
    } catch {
      setMsg({ ok: false, text: 'Could not reach the server' })
    } finally { setBusyId(null) }
  }

  // The other answer to an Overdue Arrival, offered where the question is
  // asked. The guest missed last night but is still coming: release that night
  // and keep the rest. Status, money and door code are all untouched — see the
  // endpoint for why.
  async function noShowFirstNight(b: Booking) {
    const next = shift(b.check_in, 1)
    if (!confirm(
      `No show first night — ${b.ref} · ${b.guest}\n\n`
      + `• ${b.check_in} counts as a no-show; that night goes back on sale\n`
      + `• Arrival moves to ${next}; the unit stays held until ${b.check_out}\n`
      + '• The charge and the door code both stay as they are\n\n'
      + 'Use when the guest says they are arriving late. If they are not coming at all, mark the whole booking a no-show.'
    )) return
    setBusyId(b.id); setMsg(null)
    try {
      const r = await fetch(`/api/admin/bookings/${b.id}/no-show-night`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'Could not record the no-show night' }); return }
      setMsg({ ok: true, text: `✓ ${b.ref} — ${j.missed_night} recorded as a no-show · now ${j.check_in_date} → ${j.check_out_date} (${j.nights} night${j.nights > 1 ? 's' : ''})` })
      load()
    } catch {
      setMsg({ ok: false, text: 'Could not reach the server' })
    } finally { setBusyId(null) }
  }

  const today = bkkToday()
  const all = board.flatMap(p => p.units)
  const count = (s: UnitState) => all.filter(u => u.state === s).length
  // Everyone in the building tonight, whether they arrived today or carried
  // over — the number the desk means when it says "how many in-house".
  const inHouse = count('checked_in') + count('staying')

  return (
    <>
      {cashierId && (
        <CashierModal bookingId={cashierId} onClose={() => setCashierId(null)} onChanged={load} />
      )}
      <AdminTopbar title="Room board" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Room Board</h1>
            <div className="sub">{activeProperty?.name ?? 'Property'} · check in and out from here</div>
          </div>
          <button className="sann-btn secondary" onClick={load}>↻ Refresh</button>
        </div>

        {/* Day stepper */}
        <div className="sann-card" style={{ padding: 12, marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="sann-btn secondary" onClick={() => setDate(shift(date, -1))}>‹ Yesterday</button>
          <button className="sann-btn secondary" onClick={() => setDate(today)}>Today</button>
          <button className="sann-btn secondary" onClick={() => setDate(shift(date, 1))}>Tomorrow ›</button>
          <input type="date" className="form-input" value={date} onChange={e => setDate(e.target.value)}
            style={{ width: 165, padding: '7px 10px' }} />
          {date !== today && <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', fontWeight: 600 }}>Not today</span>}
        </div>

        {/* Counts — the shape of the day in one line, with In-house as the
            headcount it is: everyone sleeping here tonight, arrived today or
            not. It is a total, so it is outlined rather than filled — nothing
            on the board is coloured that way, which keeps it from reading as a
            seventh state sitting alongside the six. */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          {ORDER.map(s => {
            const n = count(s)
            if (!n) return null
            return (
              <span key={s} style={{
                fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '6px 13px', borderRadius: 999,
                background: STATES[s].bg, color: STATES[s].fg,
                boxShadow: STATES[s].bd ? `inset 0 0 0 1px ${STATES[s].bd}` : undefined,
              }}>{STATES[s].label} {n}</span>
            )
          })}
          {inHouse > 0 && (
            <span title="Actual Arrival + Stayover — everyone sleeping here tonight" style={{
              fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '5px 13px', borderRadius: 999,
              background: '#fff', color: 'var(--sann-ink)', border: '1.5px solid var(--sann-ink)',
            }}>In-house {inHouse}</span>
          )}
        </div>

        {msg && (
          <div style={{
            marginBottom: 14, padding: '11px 15px', borderRadius: 10, fontSize: 'var(--fs-small)',
            background: msg.ok ? '#F0FDF4' : '#FEF2F2', color: msg.ok ? '#15803D' : '#B91C1C',
            border: `1px solid ${msg.ok ? '#BBF7D0' : '#FECACA'}`,
          }}>{msg.text}</div>
        )}

        {loading ? (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>Loading…</div>
        ) : board.map(p => (
          <div key={p.property_id} className="sann-card" style={{ padding: 0, marginBottom: 16, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--sann-line)', fontWeight: 700, fontSize: 'var(--fs-body)' }}>
              {short(p.property_name)}
              <span style={{ fontWeight: 400, color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', marginLeft: 8 }}>
                {/* A unit closed on the timeline is out of stock tonight: not a
                    unit to sell and not a vacancy, unless someone is in it. */}
                {p.units.filter(u => !u.closed || u.state !== 'vacant').length} units ·{' '}
                {p.units.filter(u => u.state === 'vacant' && !u.closed).length} vacant ·{' '}
                {p.units.some(u => u.closed && u.state === 'vacant') && <>{p.units.filter(u => u.closed && u.state === 'vacant').length} ปิดห้อง ·{' '}</>}
                {/* Anything a housekeeper still has to touch. Keyed on the code
                    rather than on "is it vacant", because a bed someone checked
                    out of this morning is vacant AND dirty, and that is the one
                    the desk is most likely to sell by mistake. */}
                {p.units.filter(u => {
                  const c = hkMeta(u.clean, isOccupied(u.state), u.servicedToday).code
                  return c === 'VD' || c === 'OD'
                }).length} to clean
              </span>
            </div>

            {/* A card per unit, laid out as the rooms are — twelve tiles you
                can sweep in one look, rather than twelve rows you must read.
                The unit number is the biggest thing on the card because it is
                what staff are looking for. */}
            <div style={{
              display: 'grid', gap: 12, padding: 14,
              gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            }}>
              {p.units.map(u => {
                const st = STATES[u.state]
                const b = u.booking
                // Occupancy for the housekeeping code is "is a guest in it
                // tonight", not "does it have a booking today" — a departed
                // guest leaves a VACANT DIRTY bed, which is the single most
                // useful thing this board can say in the morning.
                const hk = hkMeta(u.clean, isOccupied(u.state), u.servicedToday)
                return (
                  <div key={u.unitId} style={v2 ? {
                    // v2: the pill carries the state; the card only flags the
                    // two that need the desk — someone due in or due out.
                    border: u.state === 'vacant' ? '1px dashed #D3CFC8'
                      : (u.state === 'due_out' || u.state === 'overdue_in') ? '1.5px solid var(--sann-terracotta)'
                      : '1px solid var(--sann-line)',
                    borderRadius: 20, background: b ? '#fff' : 'var(--sann-bg-2)',
                    padding: '14px 15px 13px', display: 'flex', flexDirection: 'column', gap: 7,
                    minHeight: 132,
                  } : {
                    border: `1px solid ${u.state === 'vacant' ? 'var(--sann-line)' : st.fg + '55'}`,
                    borderTop: `3px solid ${u.state === 'vacant' ? 'var(--sann-line)' : st.fg}`,
                    borderRadius: 12, background: b ? '#fff' : '#FCFCFB',
                    padding: '12px 13px 11px', display: 'flex', flexDirection: 'column', gap: 7,
                    minHeight: 132,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 'var(--fs-title)', fontWeight: 800, fontFamily: 'var(--ff-mono)', lineHeight: 1 }}>
                        {u.label}
                      </span>
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                        <span title={`${hk.name} — ${hk.hint}`} style={{
                          fontSize: 'var(--fs-micro)', fontWeight: 800, padding: '3px 7px', borderRadius: 6,
                          background: hk.bg, color: hk.fg, fontFamily: 'var(--ff-mono)',
                          border: `1px solid ${hk.fg}33`, whiteSpace: 'nowrap',
                        }}>{hk.code}{isBeingCleaned(u.clean) ? '…' : ''}</span>
                        {u.closed && u.state === 'vacant' ? (
                          <span title="ปิดห้องในตาราง Timeline — ไม่นับเป็นห้องขาย" style={{
                            fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '3px 9px', borderRadius: 999,
                            background: '#FEF9C3', color: '#854D0E', whiteSpace: 'nowrap',
                          }}>ปิดห้อง</span>
                        ) : (
                          <span style={{
                            fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '3px 9px', borderRadius: 999,
                            background: st.bg, color: st.fg, whiteSpace: 'nowrap',
                            boxShadow: st.bd ? `inset 0 0 0 1px ${st.bd}` : undefined,
                          }}>{st.label}</span>
                        )}
                      </div>
                    </div>

                    {b ? (
                      <>
                        <button onClick={() => router.push(`/admin/bookings/${b.id}`)}
                          style={{
                            border: 0, background: 'transparent', padding: 0, cursor: 'pointer',
                            textAlign: 'left', font: 'inherit', color: 'var(--sann-ink)',
                          }}>
                          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, lineHeight: 1.35 }}>{b.guest}</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>
                            <OtaBadge source={b.source} size={15} />
                            {b.ref}
                            {b.sasani && <SasaniTag full size={16} />}
                            <RequestTags requests={b.special_requests} size={9.5} gap={3} />
                          </div>
                          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                            {b.check_in} → {b.check_out} · {b.guests} guest{b.guests > 1 ? 's' : ''}
                          </div>
                          {/* How stale, in the unit the desk thinks in. "Since
                              the 28th" is a date to work out; "1 day" is the
                              question itself. */}
                          {u.state === 'overdue_in' && (
                            <div style={{ fontSize: 'var(--fs-caption)', color: '#9D174D', fontWeight: 700, marginTop: 3 }}>
                              ⚠ Not checked in · {daysBetween(b.check_in, date)} day
                              {daysBetween(b.check_in, date) > 1 ? 's' : ''} overdue
                            </div>
                          )}
                          {/* The guest says the unit is already empty. It is
                              the difference between a room to chase and a room
                              to turn over, and nothing else on this card says
                              it — the pass stopped closing stays, so the state
                              still reads as a stayover. */}
                          {/* Arrived on a different day than the one booked.
                              Check-in can be completed the day before arrival,
                              so a card showing only the booked date leaves the
                              desk unable to explain its own timestamps. */}
                          {b.actual_check_in_at && bkkDay(b.actual_check_in_at) !== b.check_in && (
                            <div style={{ fontSize: 'var(--fs-caption)', color: '#B45309', fontWeight: 700, marginTop: 3 }}>
                              เช็คอินจริง {new Date(b.actual_check_in_at)
                                .toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </div>
                          )}
                          {b.said_checkout_at && b.status === 'checked_in' && (
                            <div style={{ fontSize: 'var(--fs-caption)', color: '#1E40AF', fontWeight: 700, marginTop: 3 }}>
                              🔔 Guest says checked out · {new Date(b.said_checkout_at)
                                .toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </div>
                          )}
                          {b.balance > 0.005 && (
                            <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', fontWeight: 700, marginTop: 3 }}>
                              Balance ฿{b.balance.toLocaleString()}
                            </div>
                          )}
                        </button>

                        {/* Turnover: the bed changes hands today, so the card
                            names both halves. After check-out the arrival
                            becomes the headline and this line shows who left. */}
                        {u.other && (
                          <div style={{ borderTop: '1px dashed var(--sann-line)', paddingTop: 6 }}>
                            <SideLine role={u.other.role} guest={u.other.guest} title={u.other.ref} sasani={u.other.sasani}
                              onOpen={() => router.push(`/admin/bookings/${u.other!.id}`)} />
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: 6, marginTop: 'auto', flexWrap: 'wrap' }}>
                          {(u.state === 'due_in' || u.state === 'overdue_in') && (
                            <button className="sann-btn" disabled={busyId === b.id}
                              style={miniBtn} onClick={() => setStatus(b, 'checked_in')}>
                              {busyId === b.id ? '⏳' : '✓ Check in'}
                            </button>
                          )}
                          {/* Hidden on the last night of a stay: moving the
                              arrival past the departure would leave nothing to
                              hold, so that case belongs to the full no-show on
                              the booking screen. */}
                          {u.state === 'overdue_in' && shift(b.check_in, 1) < b.check_out && (
                            <button className="sann-btn secondary" disabled={busyId === b.id}
                              style={miniBtn} title="Guest missed last night but is still coming — release that night, keep the rest"
                              onClick={() => noShowFirstNight(b)}>
                              {busyId === b.id ? '⏳' : '🌙 No show 1st night'}
                            </button>
                          )}
                          {(u.state === 'due_out' || u.state === 'checked_in' || u.state === 'staying') && (
                            <button className="sann-btn secondary" disabled={busyId === b.id}
                              style={miniBtn} onClick={() => setStatus(b, 'checked_out')}>
                              {busyId === b.id ? '⏳' : '→ Check out'}
                            </button>
                          )}
                          {/* Takes the rest of the row and says what it is: a bare
                              💵 at a phone's width was a 44px dot, easy to miss and
                              easy to mistake for a status. */}
                          <button className={b.balance > 0.005 ? 'sann-btn' : 'sann-btn secondary'}
                            style={{ ...miniBtn, flex: '1 1 96px', whiteSpace: 'nowrap' }}
                            title={b.balance > 0.005 ? `Outstanding ฿${b.balance.toLocaleString()}` : 'Folio / take payment'}
                            onClick={() => setCashierId(b.id)}>💵 Cashier</button>
                        </div>
                      </>
                    ) : (
                      <div style={{ marginTop: 'auto', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                        {/* A vacant bed nobody has made up is not stock you
                            can sell, so the empty card says which it is. */}
                        {!hk.sellable ? hk.name : date === today ? 'Sellable tonight' : 'No reservation'}

                        {/* Who left it this morning, UNDER the sellability
                            answer rather than in place of it. The name is the
                            second question — who had the key, who to chase —
                            and it only gets to be the second question if the
                            first one is still on top. */}
                        {u.other && (
                          <div style={{ marginTop: 7, paddingTop: 7, borderTop: '1px dashed var(--sann-line)' }}>
                            <SideLine role={u.other.role} guest={u.other.guest} title={u.other.ref} sasani={u.other.sasani}
                              onOpen={() => router.push(`/admin/bookings/${u.other!.id}`)} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {/* Two vocabularies, two departments. Front office tracks the guest's
            movement through the day; housekeeping tracks whether the unit can
            be handed to the next one. Every card carries both, so the legend
            has to teach both. */}
        <div style={{
          display: 'grid', gap: 14, marginBottom: 10,
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        }}>
          <Legend title="Front office — the guest's day">
            <Term k="Expect Arrival (EA)" v="Booked in today, not here yet." />
            <Term k="Actual Arrival" v="Arrived today and checked in." />
            <Term k="Stayover" v="Checked in earlier, staying another night." />
            <Term k="Expect Departure (ED)" v="Due out today, not checked out yet." />
            <Term k="Overdue Arrival" v="The arrival date has passed and the booking was never checked in — either the guest never came, or they did and nobody pressed the button. Check them in, or mark the booking a no-show." />
            <Term k="Vacant" v="Nobody in it tonight. A unit turns Vacant the moment its guest checks out and nobody is following them in — read the housekeeping code beside it before selling." />
            <Term k="In-house" v="Actual Arrival + Stayover: everyone sleeping here tonight. A headcount, not a unit state, so it lives in the counts above." />
          </Legend>
          <Legend title="Housekeeping — can it be sold?">
            {(['VR', 'VC', 'VD', 'OC', 'OD', 'OOO', 'OOS'] as HkCode[]).map(c => (
              <Term key={c} k={`${HK_META[c].code} · ${HK_META[c].name}`} v={HK_META[c].hint} />
            ))}
            <Term k="…" v="An ellipsis after the code means housekeeping is in the room right now." />
          </Legend>
        </div>

        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.7 }}>
          The Cashier button turns solid and shows the amount when a folio is
          outstanding · check-out is blocked until that balance reaches 0.
        </div>
      </div>
    </>
  )
}

const miniBtn: React.CSSProperties = { padding: '6px 11px', fontSize: 'var(--fs-caption)', lineHeight: 1.2 }

/**
 * Who else this unit belongs to — the other half of a turnover, or either side
 * of an empty one.
 *
 * Deliberately the same line in both places, word for word: the desk already
 * reads "↳ Departure: …" on a turnover card, and a second dialect for the same
 * fact on the card next to it is one more thing to learn for no reason.
 */
function SideLine({ role, guest, title, sasani, onOpen }: {
  role: 'arriving' | 'departing'; guest: string; title?: string; sasani?: boolean; onOpen: () => void
}) {
  return (
    <button onClick={onOpen} title={title}
      style={{
        border: 0, background: 'transparent', padding: 0, cursor: 'pointer',
        textAlign: 'left', font: 'inherit', fontSize: 'var(--fs-caption)',
        color: 'var(--sann-muted)', lineHeight: 1.4, display: 'block', width: '100%',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
      {role === 'arriving' ? '↳ Arrival: ' : '↳ Departure: '}
      {sasani && <span style={{ marginRight: 4 }}><SasaniTag full size={13} /></span>}
      <span style={{ fontWeight: 600, color: 'var(--sann-ink)' }}>{guest}</span>
    </button>
  )
}

function Legend({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="sann-card" style={{ padding: '12px 15px' }}>
      <div style={{
        fontSize: 'var(--fs-caption)', fontWeight: 700, letterSpacing: '.07em', textTransform: 'uppercase',
        color: 'var(--sann-muted)', marginBottom: 8,
      }}>{title}</div>
      <dl style={{ margin: 0, fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>{children}</dl>
    </div>
  )
}

function Term({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
      <dt style={{ fontWeight: 700, color: 'var(--sann-ink)', flex: '0 0 132px' }}>{k}</dt>
      <dd style={{ margin: 0, color: 'var(--sann-muted)', flex: 1 }}>{v}</dd>
    </div>
  )
}
