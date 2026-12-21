// lib/sellable-units — how many units a property can actually sell, and how
// many of them are taken on a given night.
//
// A "room" is the wrong denominator for a hostel: Thungsao has three rooms but
// twelve sellable units (10 dorm beds + 2 private rooms), so counting rooms put
// occupancy at 4× and left private-room stays out of the numerator entirely.
// The rule both numbers follow: a room with beds sells per bed, a room without
// sells whole.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { HOLD_COLUMNS, holdsBetween } from '@/lib/stay-hold'

export interface UnitCounts {
  /** Sellable units at the property, with Out of Order ones removed. */
  total: number
  /** Units taken on the given date. */
  occupied: number
  /** How many were excluded as Out of Order, so a screen can say so. */
  outOfOrder: number
  /** How many were excluded as closed on the timeline that night. */
  closed: number
}

async function roomsAndBeds(supabase: any, propertyId?: string | null) {
  let rq = supabase.from('rooms').select('id, type, clean_status').eq('active', true)
  if (propertyId) rq = rq.eq('property_id', propertyId)
  const { data: rooms } = await rq
  const roomIds = (rooms ?? []).map((r: any) => r.id as string)

  // select('*') so a database that has not run 058 still answers: the bed
  // count is what occupancy depends on, and it must not fail over a column
  // that only decorates the number.
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('*').in('room_id', roomIds)
    : { data: [] as any[] }

  const bedsPerRoom = new Map<string, number>()
  for (const b of beds ?? []) bedsPerRoom.set(b.room_id, (bedsPerRoom.get(b.room_id) ?? 0) + 1)

  // Out of Order is the one status that leaves the denominator. A room with a
  // burst pipe was never stock the hotel could have sold, so counting it as
  // "unsold" reports a failure that never happened. Out of Service stays in:
  // a dead bulb is an hour's work, not lost inventory — which is the entire
  // reason housekeeping keeps two separate codes.
  const OOO = (v: unknown) => v === 'out_of_order' || v === 'maintenance'
  let outOfOrder = 0
  for (const r of (rooms ?? []) as any[]) {
    const n = bedsPerRoom.get(r.id) ?? 0
    if (n > 0) continue          // a dorm's beds carry their own status
    if (OOO(r.clean_status)) outOfOrder += 1
  }
  for (const b of (beds ?? []) as any[]) if (OOO(b.clean_status)) outOfOrder += 1

  // Which units are Out of Order, by id — so a unit both broken and closed on
  // the timeline leaves the count once, not twice.
  const oooIds = new Set<string>()
  for (const r of (rooms ?? []) as any[]) if (!(bedsPerRoom.get(r.id) ?? 0) && OOO(r.clean_status)) oooIds.add(r.id)
  for (const b of (beds ?? []) as any[]) if (OOO(b.clean_status)) oooIds.add(b.id)

  return {
    rooms: (rooms ?? []) as { id: string; type: string | null }[],
    roomIds, bedsPerRoom, outOfOrder, oooIds,
    beds: (beds ?? []) as { id: string; room_id: string }[],
  }
}

/**
 * Unit-nights closed on the timeline in [from, to), by night.
 *
 * Closing a unit takes it out of the stock for that night — it could not have
 * been sold, so leaving it in the denominator reports an empty bed that was
 * never for sale (the same reasoning as Out of Order above). A closed dorm room
 * closes each of its beds; a unit already Out of Order is not removed twice.
 */
async function closedByNight(
  supabase: any,
  inv: { roomIds: string[]; bedsPerRoom: Map<string, number>; oooIds: Set<string>; beds: { id: string; room_id: string }[] },
  from: string, to: string,
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  const ids = [...inv.roomIds, ...inv.beds.map(b => b.id)]
  if (!ids.length || !(to > from)) return out
  const { data } = await supabase.from('unit_closures')
    .select('unit_id, date').in('unit_id', ids).gte('date', from).lt('date', to)
  for (const c of (data ?? []) as any[]) {
    const id = String(c.unit_id)
    const units = (inv.bedsPerRoom.get(id) ?? 0) > 0
      ? inv.beds.filter(b => b.room_id === id).map(b => b.id)   // a closed dorm room
      : [id]
    const night = out.get(c.date) ?? new Set<string>()
    for (const u of units) if (!inv.oooIds.has(u)) night.add(u)
    out.set(c.date, night)
  }
  return out
}

/** Σ over [from, to) of units closed that night — to subtract from units × nights. */
export async function closedUnitNights(
  supabase: any, propertyId: string | null | undefined, from: string, to: string,
): Promise<number> {
  const inv = await roomsAndBeds(supabase, propertyId)
  const byNight = await closedByNight(supabase, inv, from, to)
  let n = 0
  for (const s of byNight.values()) n += s.size
  return n
}

/** Σ over active rooms of (beds in the room, or 1 when it sells whole). */
export async function sellableUnits(supabase: any, propertyId?: string | null): Promise<number> {
  const { roomIds, bedsPerRoom } = await roomsAndBeds(supabase, propertyId)
  const n = roomIds.reduce((s: number, id: string) => s + (bedsPerRoom.get(id) ?? 1), 0)
  return Math.max(1, n)
}

/**
 * Units sold for the night of `dateStr` (check_in ≤ date < check_out), counted
 * the same way they are sold: by bed in a dorm, by room everywhere else.
 */
export async function unitCountsOn(supabase: any, propertyId: string, dateStr: string): Promise<UnitCounts> {
  const inv = await roomsAndBeds(supabase, propertyId)
  const { roomIds, bedsPerRoom, outOfOrder } = inv
  const sellable = roomIds.reduce((s: number, id: string) => s + (bedsPerRoom.get(id) ?? 1), 0)
  const nextDay = new Date(Date.parse(`${dateStr}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const closedIds = (await closedByNight(supabase, inv, dateStr, nextDay)).get(dateStr) ?? new Set<string>()
  const total = Math.max(1, sellable - outOfOrder - closedIds.size)

  // An open-dated booking holds no unit either: the dates on it are a
  // placeholder until the guest names real ones, so counting it would take a
  // bed out of sale on a night nobody has agreed to.
  //
  // An unpaid hold is not a sold unit. `pending` is the row a guest leaves
  // behind while the payment screen is open; most are abandoned and cancel
  // themselves when the hold expires. Counting them made occupancy read 5/12
  // on a night that had four units taken.
  const { data: rows } = await supabase.from('bookings')
    .select(`room_id, bed_id, ${HOLD_COLUMNS}`)
    .eq('property_id', propertyId)
    .not('status', 'in', '(cancelled,no_show,pending,open_date)')
    .lte('check_in_date', dateStr).gt('check_out_date', dateStr)

  const beds = new Set<string>()
  const wholeRooms = new Set<string>()
  let unassignedInDorm = 0
  // A guest checked out ahead of their dates no longer takes the unit tonight (lib/stay-hold).
  for (const b of (rows ?? []) as any[]) {
    if (!holdsBetween(b, dateStr, nextDay)) continue
    if (b.bed_id) { beds.add(b.bed_id as string); continue }
    if (!b.room_id) continue
    // A dorm booking with no bed picked yet still takes a bed.
    if ((bedsPerRoom.get(b.room_id as string) ?? 0) > 0) unassignedInDorm += 1
    else wholeRooms.add(b.room_id as string)
  }

  return {
    total,
    occupied: Math.min(total, beds.size + wholeRooms.size + unassignedInDorm),
    outOfOrder,
    closed: closedIds.size,
  }
}
