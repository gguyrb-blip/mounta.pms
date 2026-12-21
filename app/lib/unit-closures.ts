// lib/unit-closures — which beds and rooms are closed for a stay.
//
// A unit closed on the timeline (unit_closures, one row per unit per night)
// is out of inventory: nobody may be put in it, by any route. Only the guest
// booking engine and /stay respected that (lib/hostel-availability); the OTA
// email imports, the PDF import, the admin's own booking form and the move
// dialog all handed out bed 110 while it was closed. They all ask here now.
//
// Closed on ANY night of the stay means closed for the stay — a guest cannot
// sleep in a bed for two nights of three.
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Unit ids (beds, or rooms without beds) closed on any night in
 * [checkIn, checkOut). A closed room also closes every bed in it, so pass the
 * room ids along with the bed ids when beds are being chosen.
 */
export async function closedUnitIds(
  supabase: any, unitIds: (string | null | undefined)[], checkIn: string, checkOut: string,
): Promise<Set<string>> {
  const ids = [...new Set(unitIds.filter(Boolean) as string[])]
  if (!ids.length || !(checkOut > checkIn)) return new Set()
  const { data } = await supabase.from('unit_closures')
    .select('unit_id').in('unit_id', ids).gte('date', checkIn).lt('date', checkOut)
  return new Set((data ?? []).map((c: any) => String(c.unit_id)))
}

/** The refusal every write path gives, so the desk reads one sentence. */
export const CLOSED_MESSAGE = 'ห้อง/เตียงนี้ถูกปิดไว้ในช่วงวันดังกล่าว — เปิดห้องในตาราง (Timeline) ก่อน หรือเลือกห้อง/เตียงอื่น'
