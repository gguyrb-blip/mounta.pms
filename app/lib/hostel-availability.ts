// lib/hostel-availability — per-unit availability + price for a hostel property.
// Dorm is sold PER BED (price_per_night = per bed); private rooms sold whole.
// Overlap rule: a booking blocks a unit when check_in < to AND check_out > from
// and status not in (cancelled, no_show) — and a checked-out guest stops
// blocking from the day they actually left (lib/stay-hold).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { releaseExpiredHolds } from '@/lib/payments/holds'
import { isOutOfInventory } from '@/lib/housekeeping-status'
import { preferLowerBunks } from '@/lib/bed-order'
import { HOLD_COLUMNS, holdsBetween } from '@/lib/stay-hold'

export interface UnitOption {
  key: string                 // 'dorm' for the dorm, else roomId
  kind: 'dorm' | 'room'
  roomId: string
  roomNumber: string          // 'Dorm' | '11' | '12'
  type: string
  label: string               // = room_number as typed in Admin → Rooms
  bedInfo: string | null      // guest-facing sleeping arrangement (rooms.bed_info)
  description: string | null  // guest-facing blurb (rooms.description)
  photos: string[]            // public storage paths, first = cover (migration 050)
  amenityKeys: string[]       // keys resolved to labels by the public API
  pricePerNight: number
  total: number               // pricePerNight * nights (per bed for dorm)
  availableCount: number      // dorm: free beds; room: 0 or 1
  capacity: number            // room: max guests; dorm: guests per bed (=1)
  bedCount?: number           // dorm: total beds in the room
  freeBeds?: { id: string; bedCode: string; keyBoxCode: string | null; position: string }[]
  beds?: { id: string; bedCode: string; position: string; free: boolean }[]  // dorm: ALL beds + free flag (for the picker)
  keyBoxCode?: string | null  // private room's key box combo
  boxNumber?: string          // key box number to open (room number for rooms)
}
export interface HostelAvailability {
  from: string
  to: string
  nights: number
  closed: boolean             // whole property blocked for a night in range
  units: UnitOption[]
}

const nightsBetween = (from: string, to: string) =>
  Math.max(0, Math.round((+new Date(to + 'T00:00:00Z') - +new Date(from + 'T00:00:00Z')) / 86_400_000))

// The room name and its guest-facing copy now live in the room record (Admin →
// Rooms, migration 046) instead of a dictionary here — renaming a room or adding
// one is a data change, not a code change. `lang` is kept in the signature so
// callers don't have to change; nothing here is translated any more.
export type Lang = 'th' | 'en'

export async function getHostelAvailability(
  supabase: any, propertyId: string, from: string, to: string, _lang: Lang = 'th',
): Promise<HostelAvailability> {
  const nights = nightsBetween(from, to)

  // An abandoned hold must not read as a sold bed. This is the moment it
  // matters, so it is the moment the expired ones are released.
  await releaseExpiredHolds(supabase, propertyId).catch(() => [])

  const [{ data: rooms, error: roomsErr }, { data: closedRows }] = await Promise.all([
    supabase.from('rooms')
      .select('id, room_number, type, capacity, price_per_night, key_box_code, bed_info, description, photos, amenities, clean_status')
      .eq('property_id', propertyId).eq('active', true).order('floor').order('room_number'),
    supabase.from('daily_rates')
      .select('date').eq('property_id', propertyId).eq('closed', true).gte('date', from).lt('date', to),
  ])
  // Never swallow this: a failed rooms query used to return zero units, which the
  // booking engine renders as "sold out" — losing bookings with no visible error.
  // (Hit twice already when a migration adding a column hadn't been run yet.)
  if (roomsErr) throw new Error(`rooms query failed: ${roomsErr.message}`)
  const closed = (closedRows ?? []).length > 0

  const roomIds = (rooms ?? []).map((r: any) => r.id)
  const [{ data: beds }, { data: bookings }, { data: rateRows }] = await Promise.all([
    roomIds.length
      ? supabase.from('beds').select('id, room_id, bed_code, position, key_box_code, clean_status').in('room_id', roomIds).order('bed_code')
      : Promise.resolve({ data: [] }),
    supabase.from('bookings')
      .select(`room_id, bed_id, ${HOLD_COLUMNS}`)
      .eq('property_id', propertyId)
      .not('status', 'in', '(cancelled,no_show)')
      .lt('check_in_date', to)
      .gt('check_out_date', from),
    roomIds.length
      ? supabase.from('unit_rates').select('room_id, date, price').in('room_id', roomIds).gte('date', from).lt('date', to)
      : Promise.resolve({ data: [] }),
  ])

  // Per-date price overrides (yield): room_id → date → price. Total = sum over the
  // stay's nights of (override ?? base price); pricePerNight = the average.
  const rateByRoom = new Map<string, Map<string, number>>()
  for (const rr of (rateRows ?? []) as any[]) {
    if (!rateByRoom.has(rr.room_id)) rateByRoom.set(rr.room_id, new Map())
    rateByRoom.get(rr.room_id)!.set(rr.date, Number(rr.price))
  }
  const nightList: string[] = []
  for (const d = new Date(from + 'T00:00:00Z'), end = new Date(to + 'T00:00:00Z'); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
    nightList.push(d.toISOString().slice(0, 10))
  }

  // Per-unit closures: a unit (dorm bed = beds.id, or private room = rooms.id)
  // closed on ANY night in the range is unavailable for the whole stay.
  const bedIds = (beds ?? []).map((b: any) => b.id)
  const unitIds = [...bedIds, ...roomIds]
  const { data: closures } = unitIds.length
    ? await supabase.from('unit_closures').select('unit_id').in('unit_id', unitIds).gte('date', from).lt('date', to)
    : { data: [] as any[] }
  const closedUnits = new Set<string>((closures ?? []).map((c: any) => c.unit_id))

  // Out of Order / Out of Service is a fault, not a bed waiting to be made up:
  // it cannot be handed to anyone, so it never reaches a guest choosing a bed.
  // Deliberately NOT the `sellable` flag — a vacant DIRTY bed is unsellable
  // this minute and sold every day, and filtering on that would empty the
  // hostel every morning. See lib/housekeeping-status.
  for (const r of (rooms ?? []) as any[]) if (isOutOfInventory(r.clean_status)) closedUnits.add(r.id)
  for (const b of (beds ?? []) as any[]) if (isOutOfInventory(b.clean_status)) closedUnits.add(b.id)

  const bookedBeds = new Set<string>()
  const bookedRooms = new Set<string>()
  for (const b of bookings ?? []) {
    if (!holdsBetween(b, from, to)) continue   // checked out, and gone before these nights
    if (b.bed_id) bookedBeds.add(b.bed_id)
    else if (b.room_id) bookedRooms.add(b.room_id)
  }

  const bedsByRoom = new Map<string, any[]>()
  for (const bed of beds ?? []) {
    if (!bedsByRoom.has(bed.room_id)) bedsByRoom.set(bed.room_id, [])
    bedsByRoom.get(bed.room_id)!.push(bed)
  }

  const units: UnitOption[] = []
  for (const r of rooms ?? []) {
    const basePrice = Number(r.price_per_night) || 0
    const roomRates = rateByRoom.get(r.id)
    const unitTotal = nightList.length
      ? nightList.reduce((s, d) => s + (roomRates?.get(d) ?? basePrice), 0)
      : basePrice * nights
    const price = nights > 0 ? Math.round(unitTotal / nights) : basePrice // effective avg / night
    const roomClosed = closed || closedUnits.has(r.id)
    const roomBeds = bedsByRoom.get(r.id) ?? []
    if (roomBeds.length > 0) {
      // Dorm — sold per bed; a closed bed drops out of the free list.
      const bedFree = (bed: any) => !roomClosed && !bookedBeds.has(bed.id) && !closedUnits.has(bed.id)
      const allBeds = roomBeds.map(bed => ({ id: bed.id, bedCode: bed.bed_code, position: bed.position, free: bedFree(bed) }))
      // Lower bunks first. This one list is both the order the direct booking
      // engine assigns from — it takes the first N without asking — and the
      // order a walk-in guest is offered beds in, so sorting here settles both
      // with one rule: the good beds go out before the top ones.
      const freeBeds = preferLowerBunks(
        roomBeds.filter(bedFree).map(bed => ({
          id: bed.id, bed_code: bed.bed_code, position: bed.position,
        })),
      ).map(bed => {
        const src = roomBeds.find((x: any) => x.id === bed.id)
        return {
          id: bed.id, bedCode: bed.bed_code as string,
          keyBoxCode: (src as any)?.key_box_code ?? null,
          position: bed.position as string,
        }
      })
      units.push({
        // key by roomId so multiple dorms don't collide (rooms are user-created now)
        key: r.id, kind: 'dorm', roomId: r.id, roomNumber: r.room_number, type: r.type,
        label: r.room_number, bedInfo: r.bed_info ?? null, description: r.description ?? null,
        photos: Array.isArray(r.photos) ? r.photos : [],
        amenityKeys: Array.isArray(r.amenities) ? r.amenities : [],
        pricePerNight: price, total: unitTotal,
        availableCount: freeBeds.length, freeBeds,
        beds: allBeds,
        capacity: 1, // per bed
        bedCount: roomBeds.length,
      })
    } else {
      // Private room — sold whole
      const isFree = !roomClosed && !bookedRooms.has(r.id)
      units.push({
        key: r.id, kind: 'room', roomId: r.id, roomNumber: r.room_number, type: r.type,
        label: r.room_number, bedInfo: r.bed_info ?? null, description: r.description ?? null,
        photos: Array.isArray(r.photos) ? r.photos : [],
        amenityKeys: Array.isArray(r.amenities) ? r.amenities : [],
        pricePerNight: price, total: unitTotal,
        availableCount: isFree ? 1 : 0, keyBoxCode: r.key_box_code ?? null, boxNumber: r.room_number,
        capacity: Number(r.capacity) || 2,
      })
    }
  }

  return { from, to, nights, closed, units }
}
