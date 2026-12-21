// Move a booking to a different room (or, in a dorm, a different bed).
//
// GET  → every unit in the property with its status for THIS booking's dates,
//        so staff pick from what is actually free instead of guessing.
// POST → { room_id, bed_id? } performs the move.
//
// A DB trigger (migration 041) is the real double-book guard; the check here
// exists to name the clashing reservation instead of surfacing a Postgres error.
//
// A unit closed on the timeline cannot be moved into. It used to be offered as
// a labelled override; closed now means closed everywhere, and the way to use
// the bed is to open it on the timeline first.
import { HOLD_COLUMNS, holdsBetween, bangkokDate } from '@/lib/stay-hold'
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { syncBedStatus } from '@/lib/bed-status'
import { NOT_A_STAY } from '@/lib/booking-status'
import { guestKnowsUnit } from '@/lib/move-notice'
import { closedUnitIds, CLOSED_MESSAGE } from '@/lib/unit-closures'

interface Params { params: Promise<{ id: string }> }

type UnitStatus = 'free' | 'current' | 'booked' | 'closed'

interface Booking {
  id: string; property_id: string; room_id: string | null; bed_id: string | null
  check_in_date: string; check_out_date: string; status: string; booking_ref: string
}

async function loadBooking(supabase: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { data } = await supabase.from('bookings')
    .select('id, property_id, room_id, bed_id, check_in_date, check_out_date, status, booking_ref')
    .eq('id', id).maybeSingle()
  return data as Booking | null
}

/**
 * The first night a move has to find free. A guest already in the house moves
 * from TONIGHT: the nights they have slept are history, and whoever slept in
 * the new bed then is no reason to refuse it now (SANN00937, bed 106 → 109 on
 * 22 Nov 2026, was refused over 109's guest of the 21st). Anyone not yet in
 * moves for the whole stay. Same rule in the DB guard (migration 099).
 */
function moveFrom(b: Booking): string {
  if (b.status !== 'checked_in') return b.check_in_date
  const today = bangkokDate(new Date().toISOString())
  return today > b.check_in_date ? today : b.check_in_date
}

/** unit id (bed for dorms, room otherwise) → booking_ref occupying it in range. */
async function occupancy(
  supabase: Awaited<ReturnType<typeof createClient>>, b: Booking,
) {
  const { data } = await supabase.from('bookings')
    .select(`id, booking_ref, room_id, bed_id, ${HOLD_COLUMNS}`)
    .eq('property_id', b.property_id)
    .neq('id', b.id)
    .not('status', 'in', NOT_A_STAY)
    .lt('check_in_date', b.check_out_date)
    .gt('check_out_date', moveFrom(b))
  const map = new Map<string, string>()
  // A guest checked out ahead of their dates no longer holds the unit (lib/stay-hold).
  for (const row of ((data ?? []) as any[]).filter(r => holdsBetween(r, moveFrom(b), b.check_out_date))) {
    const unit = row.bed_id ?? row.room_id
    if (unit && !map.has(unit)) map.set(unit, row.booking_ref)
  }
  return map
}

async function closedUnits(
  supabase: Awaited<ReturnType<typeof createClient>>, unitIds: string[], b: Booking,
) {
  if (!unitIds.length) return new Set<string>()
  const { data } = await supabase.from('unit_closures')
    .select('unit_id').in('unit_id', unitIds)
    .gte('date', moveFrom(b)).lt('date', b.check_out_date)
  return new Set((data ?? []).map(c => c.unit_id as string))
}

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const booking = await loadBooking(supabase, id)
  if (!booking) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, type, capacity, active')
    .eq('property_id', booking.property_id)
    .order('floor').order('room_number')
  const roomIds = (rooms ?? []).map(r => r.id)

  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id, bed_code, position').in('room_id', roomIds).order('bed_code')
    : { data: [] as { id: string; room_id: string; bed_code: string; position: string }[] }

  const taken = await occupancy(supabase, booking)
  const closed = await closedUnits(supabase, [...roomIds, ...(beds ?? []).map(b => b.id)], booking)

  const bedsByRoom = new Map<string, typeof beds>()
  for (const bed of beds ?? []) {
    if (!bedsByRoom.has(bed.room_id)) bedsByRoom.set(bed.room_id, [])
    bedsByRoom.get(bed.room_id)!.push(bed)
  }

  const statusOf = (unitId: string, isCurrent: boolean): UnitStatus =>
    isCurrent ? 'current'
      : taken.has(unitId) ? 'booked'
      : closed.has(unitId) ? 'closed'
      : 'free'

  const units = (rooms ?? []).map(r => {
    const roomBeds = bedsByRoom.get(r.id) ?? []
    const isDorm = roomBeds.length > 0
    return {
      id: r.id,
      room_number: r.room_number,
      type: r.type,
      capacity: r.capacity,
      active: r.active,
      isDorm,
      // A dorm room itself is never the unit — its beds are.
      status: isDorm ? undefined : statusOf(r.id, booking.room_id === r.id && !booking.bed_id),
      clash: isDorm ? undefined : taken.get(r.id) ?? null,
      beds: roomBeds.map(bed => ({
        id: bed.id,
        bed_code: bed.bed_code,
        position: bed.position,
        // A closed dorm room closes its beds.
        status: closed.has(r.id) && booking.bed_id !== bed.id ? 'closed' as UnitStatus : statusOf(bed.id, booking.bed_id === bed.id),
        clash: taken.get(bed.id) ?? null,
      })),
    }
  })

  // Whether the guest already holds a bed number — the picker warns before a
  // move that would leave them believing the old one.
  const informed = await guestKnowsUnit(supabase, booking)

  return NextResponse.json({
    informed,
    booking: {
      id: booking.id, booking_ref: booking.booking_ref, status: booking.status,
      room_id: booking.room_id, bed_id: booking.bed_id,
      check_in_date: booking.check_in_date, check_out_date: booking.check_out_date,
    },
    units,
  })
}

export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const { room_id, bed_id } = await req.json().catch(() => ({}))
  if (!room_id) return NextResponse.json({ error: 'ต้องเลือกห้อง' }, { status: 400 })

  const supabase = await createClient()
  const booking = await loadBooking(supabase, id)
  if (!booking) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const { data: room } = await supabase.from('rooms')
    .select('id, room_number, property_id, active').eq('id', room_id).maybeSingle()
  if (!room) return NextResponse.json({ error: 'ไม่พบห้องปลายทาง' }, { status: 404 })
  if (room.property_id !== booking.property_id) {
    return NextResponse.json({ error: 'ย้ายข้ามที่พักไม่ได้ — ห้องนี้อยู่คนละที่พัก' }, { status: 400 })
  }

  // A dorm is sold per bed, so a booking there must name one; a private room
  // must not carry a stale bed_id from wherever it came from.
  const { data: roomBeds } = await supabase.from('beds')
    .select('id, bed_code').eq('room_id', room_id)
  const isDorm = (roomBeds ?? []).length > 0
  let bed: { id: string; bed_code: string } | null = null
  if (isDorm) {
    if (!bed_id) return NextResponse.json({ error: 'ห้องดอร์ม — ต้องเลือกเตียงด้วย' }, { status: 400 })
    bed = (roomBeds ?? []).find(b => b.id === bed_id) ?? null
    if (!bed) return NextResponse.json({ error: 'เตียงนี้ไม่ได้อยู่ในห้องที่เลือก' }, { status: 400 })
  }

  const targetUnit = isDorm ? bed!.id : room_id
  if (targetUnit !== (booking.bed_id ?? booking.room_id)) {
    const shut = await closedUnitIds(supabase, [room_id, isDorm ? bed!.id : null], moveFrom(booking), booking.check_out_date)
    if (shut.size) return NextResponse.json({ error: CLOSED_MESSAGE, code: 'UNIT_CLOSED' }, { status: 409 })
    const taken = await occupancy(supabase, booking)
    const clash = taken.get(targetUnit)
    if (clash) {
      return NextResponse.json({
        error: `ห้อง/เตียงนี้ถูกจองไว้แล้วในช่วงวันดังกล่าว (${clash})`,
        code: 'DOUBLE_BOOK',
      }, { status: 409 })
    }
  }

  const { data: fromRoom } = booking.room_id
    ? await supabase.from('rooms').select('room_number, key_box_number').eq('id', booking.room_id).maybeSingle()
    : { data: null }
  // Read BEFORE the move: once the booking points at the new bed, "did the
  // guest know their bed" would be asked about the wrong one.
  const informed = await guestKnowsUnit(supabase, booking)
  const { data: fromBed } = booking.bed_id
    ? await supabase.from('beds').select('bed_code').eq('id', booking.bed_id).maybeSingle()
    : { data: null }

  const previousBedId = booking.bed_id
  const { error } = await supabase.from('bookings')
    .update({ room_id, bed_id: isDorm ? bed!.id : null })
    .eq('id', id)
  // The bed they left goes back to the pool, the bed they took stops looking free.
  if (!error) {
    await syncBedStatus(supabase, previousBedId)
    if (isDorm) await syncBedStatus(supabase, bed!.id)
  }
  if (error) {
    // The trigger fires on a race we didn't see a moment ago.
    if (/DOUBLE_BOOK/i.test(error.message)) {
      return NextResponse.json({
        error: 'ห้อง/เตียงนี้เพิ่งถูกจองไปพอดี — เลือกห้องอื่น', code: 'DOUBLE_BOOK',
      }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const label = (r?: string | null, b?: string | null) =>
    r ? (b ? `${r} · เตียง ${b}` : r) : '—'
  const unitChanged = targetUnit !== (booking.bed_id ?? booking.room_id)
  const from = label(fromRoom?.room_number, fromBed?.bed_code)
  const to = label(room.room_number, bed?.bed_code)
  // The key box is numbered after the bed (or the room's own box number), and
  // the guest may have its key in their pocket.
  const fromBox = fromBed?.bed_code ?? fromRoom?.key_box_number ?? null
  await audit('booking.move', { type: 'booking', id }, {
    booking_ref: booking.booking_ref,
    from, to,
    dates: `${booking.check_in_date} → ${booking.check_out_date}`,
    // What lib/move-notice reads to keep asking "has the guest been told?".
    guest_informed: unitChanged && informed.informed,
    from_box: fromBox,
  })

  const { data: refreshed } = await supabase.from('bookings')
    .select('*, guests(*), rooms(*, beds(*)), properties(*)').eq('id', id).single()
  return NextResponse.json({
    ok: true, booking: refreshed,
    // The page opens its "tell the guest now" pop-up on this.
    notice: unitChanged && informed.informed ? { from, to, oldBox: fromBox } : null,
  })
}
