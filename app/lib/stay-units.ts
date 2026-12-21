// lib/stay-units — one row per person for a group arriving together.
//
// A Booking.com confirmation number can cover three dorm beds, which are three
// booking rows here. They share ONE main-door code — it is one lock — but each
// person has their own bed, their own key box and their own combination. So the
// codes screen and the check-in email both need a per-guest list, ordered by
// name so a group can find their own line without reading every row.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { buildStayInfo, type Lang } from '@/lib/stay-info'

export interface StayUnit {
  bookingRef: string
  guestName: string | null
  /** "เตียง 103 (เตียงล่าง)" · "ห้อง 111 · Double Room with Private Bathroom" */
  unitLabel: string
  /** Just the number, for the compact table: 103 · 111 */
  unitNumber: string | null
  boxNumber: string | null
  boxCode: string | null
}

/** Thai and Latin names sort sensibly side by side. */
const byName = (a: StayUnit, b: StayUnit) =>
  (a.guestName ?? '').localeCompare(b.guestName ?? '', ['th', 'en'], { sensitivity: 'base' })
  || a.bookingRef.localeCompare(b.bookingRef)

export async function buildStayUnits(
  supabase: any, bookings: any[], lang: Lang = 'th',
): Promise<StayUnit[]> {
  // One lookup for every guest on the group rather than one per booking.
  const guestIds = [...new Set(bookings.map(b => b.guest_id).filter(Boolean))]
  const { data: guests } = guestIds.length
    ? await supabase.from('guests').select('id, full_name').in('id', guestIds)
    : { data: [] as { id: string; full_name: string | null }[] }
  const nameById = new Map((guests ?? []).map((g: any) => [g.id, g.full_name as string | null]))

  const units: StayUnit[] = []
  for (const b of bookings) {
    const info = await buildStayInfo(supabase, b, lang)
    units.push({
      bookingRef: b.booking_ref,
      guestName: nameById.get(b.guest_id) ?? b.ota_guest_name ?? null,
      unitLabel: info.unitLabel,
      unitNumber: info.keyBox?.number ?? null,
      boxNumber: info.keyBox?.number ?? null,
      boxCode: info.keyBox?.code ?? null,
    })
  }
  return units.sort(byName)
}
