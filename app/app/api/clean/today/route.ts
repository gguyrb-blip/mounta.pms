// GET /api/clean/today — what housekeeping has to do today, both properties.
//
// The unit, not the room. Thungsao's dormitory is ONE row in `rooms` holding
// ten beds, and ten beds turn over independently: today bed 105 is vacated in
// the morning and slept in again the same night while 103 and 107 are not to be
// touched. A room-level list can only call the whole dormitory "turnover",
// which tells the person holding the mop nothing.
//
// Ordered by when the work has to be finished rather than by room number:
//
//   turnover  — leaves today AND someone arrives today. Has a deadline.
//   checkout  — leaves today, nobody booked in. Any time today.
//   stayover  — mid-stay. Light service; do not strip the bed.
//   arrival   — arriving into a unit that was already empty. Check it is ready.
//
// PATCH marks a unit. It takes a bed as readily as a room, because
// `beds.clean_status` has existed all along with nothing writing to it.
//
// A stayover is marked SERVICED instead, and that is a different column's
// worth of meaning: `clean_status: 'clean'` is read elsewhere as "ready to
// sell" (Admin → Housekeeping counts anything else as ยังไม่พร้อมขาย), and a
// room with a guest's luggage in it is not for sale whatever was tidied in it
// this morning. So servicing writes only a line in the cleaning log and leaves
// clean_status alone — the round still gets its tick, and nothing downstream
// is told the room is free.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentHousekeeper, canAccess, bangkokToday } from '@/lib/housekeeper'
import { cleanRequests } from '@/lib/special-requests'
import { bangkokDayStart } from '@/lib/stay-requests'
import { groupsOf } from '@/lib/booking-group'
import { notifyMaintenance, maybeNotifyRoundDone, OUT_OF_SERVICE } from '@/lib/clean-notify'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Migration 063 widened these and moved the meaning of "not sellable, and not
// because of a guest" from 'maintenance' to 'out_of_order'. 'maintenance' is
// still accepted by the constraint, and still held here, because rows written
// before that migration carry it.
type CleanStatus = 'clean' | 'dirty' | 'cleaning' | 'inspection' | 'out_of_order' | 'out_of_service' | 'maintenance'
const CLEAN_STATUSES: CleanStatus[] = ['clean', 'dirty', 'cleaning', 'inspection', 'out_of_order', 'out_of_service', 'maintenance']

type Group = 'turnover' | 'checkout' | 'stayover' | 'arrival'

interface Unit {
  key: string
  kind: 'bed' | 'room'
  bedId: string | null
  roomId: string
  propertyId: string
  property: string
  /** "105" for a bed, the room's own name for a room. */
  label: string
  /** The room a bed sits in — a dorm name means nothing on its own. */
  sub: string | null
  floor: number | null
  cleanStatus: CleanStatus
  cleanUpdatedAt: string | null
  /**
   * Has anybody been in to clean or service this unit SINCE MIDNIGHT?
   *
   * Read from the cleaning log, which has timestamps, rather than from
   * cleanStatus, which does not. This is what the round's tick means: a bed
   * that was made up last Tuesday is not a bed that is done today.
   */
  servicedToday: boolean
  group: Group
  leaving: Movement | null
  arriving: Movement | null
  staying: Movement | null
}

interface Movement {
  ref: string
  guest: string | null
  guests: number
  checkIn: string
  checkOut: string
  status: string
  /** lib/special-requests keys — early check-in, late check-out, extra bed… */
  requests: string[]
  /** What the guest pressed on their stay pass. See guestAsks below. */
  asks: {
    /** The staff_activity_log row, so a tap can mark this one done. */
    id: string
    kind: 'cleaning' | 'towels' | 'checkout'
    at: string
    /** Set by the ✓ button on /clean (POST /api/clean/asks). */
    doneAt: string | null
    doneBy: string | null
  }[]
  /** Set when this stay shares an OTA reservation with another bed in the
   *  house today — the party travels together, so the round can too. */
  group?: { size: number; units: string[]; index: number } | null
}

const guestName = (b: any): string | null => {
  const g = b.guests
  const fromRecord = Array.isArray(g) ? g[0]?.full_name : g?.full_name
  return fromRecord || b.ota_guest_name || null
}

const makeMove = (
  asksOf: (bookingId: string) => Movement['asks'],
  groupOf: (bookingId: string) => Movement['group'] = () => null,
) => (b: any): Movement => ({
  ref: b.booking_ref,
  guest: guestName(b),
  guests: Math.max(1, Number(b.num_guests) || 1),
  checkIn: b.check_in_date,
  checkOut: b.check_out_date,
  status: b.status,
  requests: cleanRequests(b.special_requests),
  asks: asksOf(b.id),
  group: groupOf(b.id),
})

export async function GET(req: NextRequest) {
  const hk = await getCurrentHousekeeper(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = await createClient()
  const today = bangkokToday()

  const { data: propRows } = await supabase.from('properties')
    .select('id, name, slug').eq('active', true).order('name')
  const props = (propRows ?? []).filter(p => canAccess(hk, p.id))
  if (!props.length) return NextResponse.json({ error: 'No properties assigned' }, { status: 403 })
  const propIds = props.map(p => p.id)
  const propName = (id: string) => props.find(p => p.id === id)?.name ?? '—'

  // Who is rostered where, from the calendar staff already keep (Admin →
  // Housekeeping → Calendar). Free text on purpose: the sheet says
  // "ป้าลักษณ์ (เที่ยง)" — a name AND a shift — and the shift is half of what
  // the next person needs to know.
  const { data: roster } = await supabase.from('housekeeping_days')
    .select('property_id, housekeeper, linen, note')
    .in('property_id', propIds).eq('day', today)

  // Which of those are actually THIS person's today.
  //
  // An account carries the properties someone may work; the calendar carries
  // the ones they were put on this morning. Both housekeepers can reach both
  // buildings, so without the calendar everyone sees every unit in both — and
  // one person really is assigned to two places on the same day often enough
  // that the answer cannot be "pick one".
  //
  // Matched on the name, which the calendar now writes from the housekeeper
  // list itself. A day nobody was assigned, or a name that matches no account,
  // falls back to everything the account can reach: showing too much is a
  // nuisance, hiding a room that needed cleaning is a dirty room at check-in.
  const norm = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  const mine = (roster ?? [])
    .filter((r: any) => norm(r.housekeeper) === norm(hk.name))
    .map((r: any) => r.property_id as string)
  const scopedBy: 'roster' | 'account' = mine.length ? 'roster' : 'account'
  const workIds = mine.length ? mine : propIds

  const { data: rooms } = await supabase.from('rooms')
    .select('id, property_id, room_number, key_box_number, floor, type, clean_status, clean_updated_at, housekeeping_notes')
    .in('property_id', workIds).order('floor').order('room_number')
  const { data: beds } = await supabase.from('beds')
    .select('id, room_id, bed_code, position, clean_status, clean_updated_at').order('bed_code')

  // Every stay that touches today, in one read: check_in <= today <= check_out
  // catches the three cases at once — ending today, starting today, and
  // spanning it — and which of the three a row is gets decided per unit below.
  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, room_id, bed_id, check_in_date, check_out_date, status, num_guests, ota_guest_name, booking_source, ota_reservation_number, special_requests, guests(full_name)')
    .in('property_id', workIds)
    .not('status', 'in', '(cancelled,no_show,pending)')
    .lte('check_in_date', today)
    .gte('check_out_date', today)

  const all = (bookings ?? []) as any[]

  // What guests asked for from their stay pass. These went to the admin bell
  // and nowhere else — and the bell is the desk's, while the person who has to
  // carry the towels up is holding this page.
  //
  // Cleaning and towels are today's only: a room is made up once a day, and
  // yesterday's request was yesterday's job. "I have left" is kept for the
  // whole stay, as the room board keeps it — sent at 23:40, it is the first
  // thing the morning round needs to know.
  const asksByBooking = new Map<string, Movement['asks']>()
  if (all.length) {
    const { data: askRows } = await supabase.from('staff_activity_log')
      .select('id, created_at, meta').eq('action', 'stay.request')
      .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
      .order('created_at')
    const ids = new Set(all.map(b => b.id))
    const dayStart = Date.parse(bangkokDayStart())
    for (const r of (askRows ?? []) as any[]) {
      const id = r.meta?.booking_id, kind = r.meta?.kind
      if (!ids.has(id) || r.meta?.dismissed_at) continue
      if (kind !== 'cleaning' && kind !== 'towels' && kind !== 'checkout') continue
      if (kind !== 'checkout' && Date.parse(r.created_at) < dayStart) continue
      const list = asksByBooking.get(id) ?? []
      if (!list.some(a => a.kind === kind)) list.push({
        id: String(r.id), kind, at: r.created_at,
        doneAt: r.meta?.done_at ?? null, doneBy: r.meta?.done_by ?? null,
      })
      asksByBooking.set(id, list)
    }
  }
  // Which beds in the house today arrived on one OTA reservation. Scoped to
  // today's stays on purpose: the housekeeper's question is "are these two
  // beds the same party, right now", not "was this ever sold as one booking".
  const roomById = new Map((rooms ?? []).map(r => [r.id, r]))
  const bedCode = new Map((beds ?? []).map(b => [b.id, b.bed_code as string | null]))
  const groups = groupsOf(all, (b: any) => b.bed_id
    ? bedCode.get(b.bed_id) ?? null
    : (roomById.get(b.room_id)?.room_number != null ? String(roomById.get(b.room_id)!.room_number) : null))

  const move = makeMove(
    id => asksByBooking.get(id) ?? [],
    id => { const g = groups.get(id); return g ? { size: g.size, units: g.units, index: g.index } : null },
  )
  const unitOf = (b: any) => b.bed_id ? `bed:${b.bed_id}` : b.room_id ? `room:${b.room_id}` : null

  const perUnit = new Map<string, any[]>()
  for (const b of all) {
    const k = unitOf(b)
    if (!k) continue
    if (!perUnit.has(k)) perUnit.set(k, [])
    perUnit.get(k)!.push(b)
  }

  // Everything housekeeping did TODAY — serviced a stayover, made up a room,
  // finished one for inspection. Three different buttons, one question: has
  // anybody been in there since midnight?
  //
  // It used to read only `serviced`, for the stayover ticks, and the card's
  // "✓ สะอาดแล้ว" was driven by clean_status instead. That flag carries no
  // date and only ever goes dirty at check-out (migration 073), so a bed with
  // a guest asleep in it kept the `clean` from whenever it was last made up —
  // bed 110 read "สะอาดแล้ว" on 8 Nov 2026 having last been touched on 1 Nov.
  // The round told the housekeeper to skip the one bed that most needed her.
  //
  // So the question moved into the log, where it has a timestamp.
  //
  // bed_id arrives with migration 071; until that has been run the bunk is
  // only named in the notes, so both are read. Code reaches production before
  // a migration is run by hand, and a stayover losing its tick in between
  // would look like the button failing.
  const DONE_TODAY = ['serviced', 'clean', 'inspection']
  const wide = await supabase.from('room_cleaning_log')
    .select('room_id, bed_id, notes')
    .in('to_status', DONE_TODAY)
    .gte('created_at', `${today}T00:00:00+07:00`)
  const { data: serviceLog } = wide.error
    ? await supabase.from('room_cleaning_log')
        .select('room_id, notes')
        .in('to_status', DONE_TODAY)
        .gte('created_at', `${today}T00:00:00+07:00`)
    : wide
  const BED_NOTE = /^เตียง (\S+)/
  const servicedRoom = (roomId: string) => (serviceLog ?? [])
    .some((r: any) => r.room_id === roomId && !r.bed_id && !BED_NOTE.test(String(r.notes ?? '')))
  const servicedBed = (bedId: string, roomId: string, code: string) => (serviceLog ?? [])
    .some((r: any) => r.bed_id === bedId
      || (!r.bed_id && r.room_id === roomId && BED_NOTE.exec(String(r.notes ?? ''))?.[1] === code))

  const units: Unit[] = []
  const push = (
    key: string, kind: 'bed' | 'room', bedId: string | null, room: any,
    label: string, sub: string | null, cleanStatus: any, cleanUpdatedAt: string | null,
    servicedToday: boolean,
  ) => {
    const rows = perUnit.get(key) ?? []
    const leaving = rows.find(b => b.check_out_date === today)
    const arriving = rows.find(b => b.check_in_date === today)
    const staying = rows.find(b => b.check_in_date < today && b.check_out_date > today)
    if (!leaving && !arriving && !staying) return   // nothing happens here today

    const group: Group = leaving && arriving ? 'turnover'
      : leaving ? 'checkout'
      : staying ? 'stayover'
      : 'arrival'

    units.push({
      key, kind, bedId, roomId: room.id,
      propertyId: room.property_id, property: propName(room.property_id),
      label, sub, floor: room.floor ?? null,
      cleanStatus: (cleanStatus as CleanStatus) ?? 'clean',
      cleanUpdatedAt: cleanUpdatedAt ?? null,
      servicedToday,
      group,
      leaving: leaving ? move(leaving) : null,
      arriving: arriving ? move(arriving) : null,
      staying: staying ? move(staying) : null,
    })
  }

  for (const bed of (beds ?? []) as any[]) {
    const room = roomById.get(bed.room_id)
    if (!room) continue                       // a bed in a property this person cannot see
    push(`bed:${bed.id}`, 'bed', bed.id, room,
      bed.bed_code, room.room_number, bed.clean_status, bed.clean_updated_at,
      servicedBed(bed.id, room.id, bed.bed_code))
  }
  for (const room of (rooms ?? []) as any[]) {
    // The number on the door, then the name the OTA gave it.
    //
    // room_number holds whatever staff typed for the listing — "Double Room
    // with Private Bathroom" — while the number housekeeping walks to is in
    // key_box_number, because that is what the key boxes are labelled with.
    // A bed already reads as a number over its room's name; a room should read
    // the same way, and the long name drops to the line underneath.
    const num = room.key_box_number?.trim() || null
    push(`room:${room.id}`, 'room', null, room,
      num ?? room.room_number, num ? room.room_number : null,
      room.clean_status, room.clean_updated_at, servicedRoom(room.id))
  }

  // Deadline first, then the property, then the unit's own label — so a
  // housekeeper reads down the list in the order the work has to happen.
  const rank: Record<Group, number> = { turnover: 0, checkout: 1, arrival: 2, stayover: 3 }
  units.sort((a, b) =>
    rank[a.group] - rank[b.group]
    || a.property.localeCompare(b.property)
    || a.label.localeCompare(b.label, 'th', { numeric: true }))

  return NextResponse.json({
    date: today,
    housekeeper: { id: hk.id, name: hk.name },
    properties: props.map(p => ({ id: p.id, name: p.name, slug: p.slug })),
    // One entry per property that has a row for today; a property with nothing
    // written against it is simply absent rather than shown as blank.
    // Every property this person can reach, not only the ones assigned to
    // them: seeing who is at the other building is how two housekeepers
    // working the same day know who to ask.
    roster: props.map(p => {
      const r = (roster ?? []).find((x: any) => x.property_id === p.id)
      const housekeeper = r?.housekeeper?.trim() || null
      const linen = r?.linen?.trim() || null
      const note = r?.note?.trim() || null
      return housekeeper || linen || note
        ? { propertyId: p.id, property: p.name, housekeeper, linen, note, isMine: mine.includes(p.id) }
        : null
    }).filter(Boolean),
    scopedBy,
    counts: {
      turnover: units.filter(u => u.group === 'turnover').length,
      checkout: units.filter(u => u.group === 'checkout').length,
      arrival: units.filter(u => u.group === 'arrival').length,
      stayover: units.filter(u => u.group === 'stayover').length,
    },
    units,
  })
}

/**
 * PATCH { room_id | bed_id, clean_status, notes? } — mark a unit.
 *
 * The cleaning log is keyed on rooms, so a bed is logged against the room it
 * stands in with its own code written into the note. Better a log that says
 * "dormitory · bed 105 · clean" than no record of who cleaned which bunk.
 */
export async function PATCH(req: NextRequest) {
  const hk = await getCurrentHousekeeper(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const bedId = body.bed_id ? String(body.bed_id) : null
  const roomId = body.room_id ? String(body.room_id) : null
  const serviced = body.serviced === true
  const cleanStatus = body.clean_status as CleanStatus
  const notes = body.notes ? String(body.notes) : null

  if (!bedId && !roomId) return NextResponse.json({ error: 'room_id or bed_id required' }, { status: 400 })
  if (!serviced && !CLEAN_STATUSES.includes(cleanStatus)) {
    return NextResponse.json({ error: `clean_status must be one of ${CLEAN_STATUSES.join(', ')}` }, { status: 400 })
  }

  const supabase = await createClient()
  const now = new Date().toISOString()

  // Tidied around a guest who is still here. One row in the log and nothing
  // else: the unit's clean_status has to keep saying "occupied, not for sale".
  //
  // Recorded once and not undone. Someone who did not service a room simply
  // leaves it unpressed, so an undo would only ever be used to erase work that
  // happened — and the log is the record that it did.
  if (serviced) {
    const roomOf = bedId
      ? (await supabase.from('beds').select('id, bed_code, room_id').eq('id', bedId).maybeSingle()).data
      : null
    if (bedId && !roomOf) return NextResponse.json({ error: 'bed not found' }, { status: 404 })
    const targetRoomId = bedId ? roomOf!.room_id : roomId!
    const { data: room } = await supabase.from('rooms')
      .select('id, property_id, clean_status').eq('id', targetRoomId).maybeSingle()
    if (!room) return NextResponse.json({ error: 'room not found' }, { status: 404 })
    if (!canAccess(hk, room.property_id)) {
      return NextResponse.json({ error: 'No access to this unit' }, { status: 403 })
    }
    const row = {
      room_id: room.id, property_id: room.property_id,
      from_status: room.clean_status ?? null, to_status: 'serviced',
      housekeeper_id: hk.id, housekeeper_name: hk.name,
      // The note stays alongside bed_id: a log read by a person should say
      // which bunk without joining anything.
      notes: [bedId ? `เตียง ${roomOf!.bed_code}` : null, notes].filter(Boolean).join(' · ') || null,
    }
    let { error } = await supabase.from('room_cleaning_log').insert({ ...row, bed_id: bedId })
    if (error && /bed_id/.test(error.message)) {
      ;({ error } = await supabase.from('room_cleaning_log').insert(row))
    }
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, serviced: true, at: now })
  }

  if (bedId) {
    const { data: bed } = await supabase.from('beds')
      .select('id, bed_code, clean_status, room_id').eq('id', bedId).maybeSingle()
    if (!bed) return NextResponse.json({ error: 'bed not found' }, { status: 404 })
    const { data: room } = await supabase.from('rooms')
      .select('id, property_id').eq('id', bed.room_id).maybeSingle()
    if (!room || !canAccess(hk, room.property_id)) {
      return NextResponse.json({ error: 'No access to this bed' }, { status: 403 })
    }
    const { error } = await supabase.from('beds')
      .update({ clean_status: cleanStatus, clean_updated_at: now }).eq('id', bedId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const bedRow = {
      room_id: room.id, property_id: room.property_id,
      from_status: bed.clean_status ?? null, to_status: cleanStatus,
      housekeeper_id: hk.id, housekeeper_name: hk.name,
      notes: [`เตียง ${bed.bed_code}`, notes].filter(Boolean).join(' · '),
    }
    // bed_id is what migration 071's trigger checks before it marks a bunk
    // dirty on check-out, so a cleaning recorded without it is a cleaning that
    // gets thrown away again.
    const first = await supabase.from('room_cleaning_log').insert({ ...bedRow, bed_id: bedId })
    if (first.error && /bed_id/.test(first.error.message)) {
      await supabase.from('room_cleaning_log').insert(bedRow).then(() => null, () => null)
    }

    await afterClean(supabase, room.property_id, `เตียง ${bed.bed_code}`, cleanStatus, hk.name, notes)
    return NextResponse.json({ ok: true, bed_id: bedId, clean_status: cleanStatus, clean_updated_at: now })
  }

  const { data: room } = await supabase.from('rooms')
    .select('id, property_id, clean_status, room_number, key_box_number').eq('id', roomId!).maybeSingle()
  if (!room) return NextResponse.json({ error: 'room not found' }, { status: 404 })
  if (!canAccess(hk, room.property_id)) {
    return NextResponse.json({ error: 'No access to this room' }, { status: 403 })
  }
  // clean_updated_by holds a STAFF user id, and a housekeeper is not one.
  // Leaving whatever a staff member last wrote there would credit them with a
  // change they did not make; the real attribution goes to the cleaning log,
  // which carries the housekeeper's name.
  const { error } = await supabase.from('rooms')
    .update({ clean_status: cleanStatus, clean_updated_at: now, clean_updated_by: null }).eq('id', roomId!)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await supabase.from('room_cleaning_log').insert({
    room_id: room.id, property_id: room.property_id,
    from_status: room.clean_status ?? null, to_status: cleanStatus,
    housekeeper_id: hk.id, housekeeper_name: hk.name, notes,
  }).then(() => null, () => null)

  const label = room.key_box_number || (room.room_number != null ? `ห้อง ${room.room_number}` : '—')
  await afterClean(supabase, room.property_id, label, cleanStatus, hk.name, notes)
  return NextResponse.json({ ok: true, room_id: roomId, clean_status: cleanStatus, clean_updated_at: now })
}

/**
 * What the desk hears about a unit the housekeeper just pressed.
 *
 * Out of service buzzes a phone, because a room nobody can sell is the desk's
 * problem within the hour. Anything else is silent, and only asks whether that
 * press was the last one of the round. Never allowed to throw: the tap has
 * already been saved and the housekeeper is waiting on the response.
 */
async function afterClean(
  supabase: any, propertyId: string, unit: string,
  status: string, housekeeper: string, notes: string | null,
) {
  try {
    const { data: p } = await supabase.from('properties').select('name').eq('id', propertyId).maybeSingle()
    const propertyName = p?.name ?? null
    if (OUT_OF_SERVICE.includes(status)) {
      await notifyMaintenance({ propertyId, unit, status, housekeeper, notes, propertyName })
      return
    }
    if (status === 'clean') {
      await maybeNotifyRoundDone(supabase, { propertyId, housekeeper, propertyName })
    }
  } catch (e) {
    console.error('[clean] notify failed', e)
  }
}

