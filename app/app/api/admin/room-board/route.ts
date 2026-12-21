// /api/admin/room-board — every sellable unit of every property, for one day.
//
// GET ?date=YYYY-MM-DD&property_id=… → one row per bed / whole room, with
// whoever is in it. Scoped to one property: the desk works a building at a
// time, and Hatyai's single unit alongside Thungsao's twelve reads as noise.
//
// The desk's question in the morning is "what is happening to each room today",
// which no existing screen answers: Bookings lists reservations, Housekeeping
// lists turnovers, the calendar prices nights. This lists UNITS, including the
// empty ones — an empty bed is the answer to "can I sell tonight", and a list
// of bookings can never show it.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { checkoutNoticesSince } from '@/lib/stay-requests'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
// internal_notes is selected below only to read Sasani's mark; the notes hold
// door PINs and key-box codes and are never put in this response.
import { handledBySasani } from '@/lib/sasani-mark'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

export type UnitState = 'vacant' | 'due_in' | 'checked_in' | 'staying' | 'due_out' | 'overdue_in'

/** "109" before "111", and a named room after both. */
function byLabel(a: string, b: string): number {
  const na = Number(a), nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  if (Number.isFinite(na)) return -1
  if (Number.isFinite(nb)) return 1
  return a.localeCompare(b)
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const date = req.nextUrl.searchParams.get('date')
    ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
  }

  const propertyId = req.nextUrl.searchParams.get('property_id')

  const supabase = await createClient()
  let propQ = supabase.from('properties').select('id, name').order('name')
  if (propertyId) propQ = propQ.eq('id', propertyId)
  let roomQ = supabase.from('rooms')
    .select('id, room_number, key_box_number, property_id, clean_status').eq('active', true)
  if (propertyId) roomQ = roomQ.eq('property_id', propertyId)
  const [{ data: props }, { data: rooms }] = await Promise.all([propQ, roomQ])
  const roomList = (rooms ?? []) as any[]
  // select('*') rather than naming clean_status: on a database that has not
  // run 058 yet the named column would fail the whole query, and the board
  // matters more than the housekeeping code printed on it.
  const { data: beds } = await supabase.from('beds')
    .select('*').in('room_id', roomList.map(r => r.id))
  const bedList = (beds ?? []) as any[]

  // Anyone whose stay touches this day, arrivals and departures included.
  const dayAfter = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  let bookQ = supabase.from('bookings')
    .select('id, booking_ref, property_id, room_id, bed_id, check_in_date, check_out_date, status, num_guests, ota_guest_name, booking_source, payment_status, door_code, actual_check_in_at, actual_check_out_at, internal_notes, guests(full_name, phone)')
    .not('status', 'in', NOT_A_STAY)
    .lt('check_in_date', dayAfter).gte('check_out_date', date)
  if (propertyId) bookQ = bookQ.eq('property_id', propertyId)
  const { data: bookings } = await bookQ
  const rows = (bookings ?? []) as any[]

  // Folio balances for every booking on the board, in ONE query — the number
  // the Cashier button exists for, so staff can see who owes before pressing
  // rather than opening each booking to find out.
  const balances = new Map<string, number>()
  if (rows.length) {
    const { data: ft } = await supabase.from('folio_transactions')
      .select('booking_id, kind, amount').in('booking_id', rows.map(b => b.id))
    for (const t of (ft ?? []) as any[]) {
      const n = Number(t.amount) || 0
      balances.set(t.booking_id, (balances.get(t.booking_id) ?? 0) + (t.kind === 'charge' ? n : -n))
    }
  }

  // Guests who have pressed "I am checking out" on their own pass. The board
  // is where the desk looks to decide what to turn over today, so a room whose
  // guest says they have already gone — and which the system has NOT closed,
  // because the pass no longer closes anything — has to say so here.
  const saidGone = await checkoutNoticesSince(
    supabase, new Date(Date.now() - 30 * 86_400_000).toISOString(),
  ).catch(() => ({} as Record<string, string>))

  // Closed on the timeline for tonight — out of inventory, so the board says
  // so on the tile and leaves it out of the counts. A closed dorm room closes
  // its beds.
  const { data: closures } = await supabase.from('unit_closures')
    .select('unit_id').eq('date', date)
    .in('unit_id', [...roomList.map((r: any) => r.id), ...bedList.map((b: any) => b.id)])
  const closedTonight = new Set<string>((closures ?? []).map((c: any) => String(c.unit_id)))
  for (const b of bedList) if (closedTonight.has(b.room_id)) closedTonight.add(b.id)

  // Which units have been cleaned since midnight — the only thing that can
  // justify OC over OD on an occupied unit. clean_status cannot: it has no
  // date on it and only turns dirty when a check-out is processed, so a bed
  // with a guest in it keeps the `clean` from whenever it was last made up.
  //
  // Only asked when the board is showing TODAY. On any other date the
  // question has no answer — a room cannot already have been serviced on a day
  // that has not happened — so those days keep the old reading rather than
  // painting every occupied unit orange for a morning that is not here yet.
  const bkkToday = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  const isToday = date === bkkToday
  const cleanedUnits = new Set<string>()
  if (isToday) {
    const { data: logRows } = await supabase.from('room_cleaning_log')
      .select('room_id, bed_id, notes')
      .in('to_status', ['serviced', 'clean', 'inspection'])
      .gte('created_at', `${bkkToday}T00:00:00+07:00`)
    const BED_NOTE = /^เตียง (\S+)/
    for (const r of (logRows ?? []) as any[]) {
      if (r.bed_id) { cleanedUnits.add(String(r.bed_id)); continue }
      // Pre-071 rows name the bunk in the notes instead of carrying a bed_id.
      const code = BED_NOTE.exec(String(r.notes ?? ''))?.[1]
      if (!code) { cleanedUnits.add(String(r.room_id)); continue }
      const bed = bedList.find(b => b.room_id === r.room_id && b.bed_code === code)
      if (bed) cleanedUnits.add(String(bed.id))
    }
  }
  const servicedToday = (unitId: string) => !isToday || cleanedUnits.has(unitId)

  const properties = (props ?? []).map((p: any) => {
    const myRooms = roomList.filter(r => r.property_id === p.id)
    const units = [
      ...bedList.filter(b => myRooms.some(r => r.id === b.room_id))
        .map(b => ({
          unitId: b.id, label: b.bed_code, kind: 'bed' as const,
          clean: (b.clean_status as string) ?? 'clean',
        })),
      // A room with beds is not a unit; its beds are.
      ...myRooms.filter(r => !bedList.some(b => b.room_id === r.id))
        .map(r => ({
          unitId: r.id,
          label: r.room_number === 'WHOLE' ? 'Whole house' : (r.key_box_number || r.room_number),
          kind: 'room' as const,
          clean: (r.clean_status as string) ?? 'clean',
        })),
    ].sort((a, b) => byLabel(a.label, b.label))

    return {
      property_id: p.id,
      property_name: p.name,
      units: units.map(u => ({
        ...u,
        closed: closedTonight.has(u.unitId),
        servicedToday: servicedToday(u.unitId),
      })).map(u => {
        // A turnover day puts TWO bookings on one unit — someone leaving and
        // someone arriving. Taking only the first hid whichever came second,
        // so the bed appeared to have no arrival until the next morning.
        const mine = rows.filter(x => x.property_id === p.id && (x.bed_id ?? x.room_id) === u.unitId)
        if (!mine.length) return { ...u, state: 'vacant' as UnitState, booking: null, other: null }

        // A guest who has been checked out is GONE, whatever the dates say.
        //
        // An early departure keeps tomorrow's check-out date — a day-use stay
        // booked as a night, a guest who left ahead of time — so it matched
        // neither `leaving` nor anything else, fell through to `arriving`, and
        // the board told the desk to Expect an Arrival who had already come and
        // gone. SANN00417 arrived 09:00 and left 15:00 on the same day and read
        // as "Expect Arrival" all afternoon.
        const gone = (x: any) => x.status === 'checked_out'
        // Which day they actually left: the recorded time where there is one,
        // otherwise the date the booking says.
        const leftOn = (x: any) => x.actual_check_out_at
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(x.actual_check_out_at))
          : x.check_out_date

        const leaving = mine.find(x => (gone(x) ? leftOn(x) : x.check_out_date) === date) ?? null
        const arriving = mine.find(x => x.check_in_date === date && !gone(x)) ?? null
        const staying = mine.find(x => x.check_in_date < date && x.check_out_date > date && !gone(x)) ?? null

        // Whichever booking carries the next action is the headline. The
        // departure comes first because the unit has to be emptied before it
        // can be given away — but once it IS empty, whoever follows takes over.
        const pending = leaving && leaving.status !== 'checked_out'
        const b = pending ? leaving : (arriving ?? staying ?? null)

        // A guest who has checked out with nobody behind them leaves a VACANT
        // unit, and the desk's FIRST question about it is "can I sell this
        // tonight", not "who slept here" — so vacancy stays the headline and
        // the departed guest never takes it back.
        //
        // They do come back as a second line, which is a change of mind and a
        // narrow one: asked for by the owner, who wants to know who had the key
        // and who is coming, and answerable only underneath the sellability,
        // never instead of it.
        if (!b) {
          return {
            ...u, state: 'vacant' as UnitState, booking: null,
            // Somebody left this unit THIS MORNING — that is why it is empty
            // and why it is dirty, and it is the same fact a turnover card
            // already shows, so it travels in the same field and renders as
            // the same line. Only today's: a name from last week explains
            // nothing about the bed in front of you.
            other: leaving ? {
              id: leaving.id, ref: leaving.booking_ref,
              guest: leaving.guests?.full_name || leaving.ota_guest_name || '—',
              role: 'departing' as const, status: leaving.status,
              sasani: handledBySasani(leaving.internal_notes),
            } : null,
          }
        }

        const other = pending ? arriving : (arriving && leaving ? leaving : null)

        const isArrival = b.check_in_date === date
        const isDeparture = b.check_out_date === date

        // An arrival date that has passed with the booking still merely
        // `confirmed`. Until now the board simply called this a Stayover — the
        // arrival-day check that separates Expect from Actual only ran ON the
        // arrival date, so the morning after, a guest nobody had checked in
        // became indistinguishable from one who had. The desk lost the fact on
        // the one day it could still act on it.
        //
        // It deliberately does not decide WHICH thing happened: either the
        // guest never came, or they came and nobody pressed the button. Both
        // need a human, and the point of the state is to ask.
        //
        // `confirmed` exactly — checked_out must not be dragged back here by an
        // early departure, and cancelled/no_show never reach this code.
        const neverArrived = b.check_in_date < date && b.status === 'confirmed'

        // Checked in AND the arrival hour has come.
        //
        // Check-in can be completed the day before, which stamps the arrival at
        // the property's check-in time on the arrival date — the first moment
        // the door code opens anything. Between midnight and that hour the
        // guest is expected, not present, and the board has to say the thing
        // the desk can still act on. A same-day check-in stamps `now`, so this
        // reads exactly as it always did; only a future stamp waits.
        const arrived = (x: any) =>
          x.status === 'checked_in' &&
          (!x.actual_check_in_at || Date.parse(x.actual_check_in_at) <= Date.now())

        const state: UnitState =
          neverArrived ? 'overdue_in'
          : isDeparture ? 'due_out'
          : isArrival ? (arrived(b) ? 'checked_in' : 'due_in')
          : 'staying'
        return {
          ...u,
          state,
          // The one that is not the headline, so a turnover reads in full:
          // who is leaving and who is taking the bed tonight.
          other: other ? {
            id: other.id,
            ref: other.booking_ref,
            guest: other.guests?.full_name || other.ota_guest_name || '—',
            role: other.check_in_date === date ? 'arriving' as const : 'departing' as const,
            status: other.status,
            sasani: handledBySasani(other.internal_notes),
          } : null,
          booking: {
            id: b.id,
            ref: b.booking_ref,
            guest: b.guests?.full_name || b.ota_guest_name || '—',
            phone: b.guests?.phone ?? null,
            source: b.booking_source ?? 'direct',
            // Booked or checked in by Sasani — the card shows her tag.
            sasani: handledBySasani(b.internal_notes),
            status: b.status,
            payment_status: b.payment_status,
            check_in: b.check_in_date,
            check_out: b.check_out_date,
            guests: Number(b.num_guests) || 1,
            has_code: !!b.door_code,
            // A booking with no folio activity has nothing outstanding, which
            // is a 0 balance, not an unknown one.
            balance: Math.round((balances.get(b.id) ?? 0) * 100) / 100,
            // When the guest said they had left, if they did. Not the same as
            // being checked out, and the card must not let the two look alike.
            said_checkout_at: saidGone[b.id] ?? null,
            // When they actually arrived. Only interesting when it disagrees
            // with the booked date — check-in can be completed the day before,
            // and a card that shows only the booked date cannot explain why.
            actual_check_in_at: b.actual_check_in_at ?? null,
          },
        }
      }),
    }
  })

  return NextResponse.json({ date, properties })
}
