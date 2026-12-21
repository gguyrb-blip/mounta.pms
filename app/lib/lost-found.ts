// lib/lost-found — the drawer of things guests left behind, as a record.
//
// One module behind two routes, the way lib/push-route sits behind
// /api/admin/push and /api/clean/push: the desk and the housekeeper do the
// same four things to the same table, and only who they are differs. The
// housekeeper finds things and the desk hands them back, but both of them do
// both — the owner was explicit that a housekeeper who hands a charger to its
// owner at the gate should be able to say so without finding a manager.
//
// This half is imported by the two screens as well as by the routes, so it
// must stay free of anything Node-only. The bucket, the uploads and the
// signed links live in lib/lost-found-store, which pulls in sharp — bundling
// that into a browser page breaks the build, and only a production build
// says so.
/**
 * When an unclaimed thing starts being a decision rather than a record.
 *
 * Nothing is deleted or moved at thirty days. The list simply says so, and a
 * person decides — a passport and a phone charger are both "lost property"
 * and only one of them is ever thrown away.
 */
export const STALE_DAYS = 30

export type LostStatus = 'stored' | 'claimed' | 'discarded'

export const STATUS_TH: Record<LostStatus, string> = {
  stored: 'เก็บไว้',
  claimed: 'รับกลับแล้ว',
  discarded: 'ทิ้ง/บริจาคแล้ว',
}

export interface LostItem {
  id: string
  property_id: string
  item: string
  found_place: string | null
  room_id: string | null
  bed_id: string | null
  found_on: string
  found_by: string
  found_by_housekeeper: string | null
  stored_at: string | null
  photo_path: string | null
  status: LostStatus
  claimed_at: string | null
  claimed_by: string | null
  claimed_note: string | null
  booking_id: string | null
  note: string | null
  created_at: string
}

export const SELECT =
  'id, property_id, item, found_place, room_id, bed_id, found_on, found_by, ' +
  'found_by_housekeeper, stored_at, photo_path, status, claimed_at, claimed_by, ' +
  'claimed_note, booking_id, note, created_at'

/** Days in the drawer, counted in Bangkok so "today" means the same to everyone. */
export function daysHeld(foundOn: string): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(foundOn)) / 86_400_000))
}

export const isStale = (r: { found_on: string; status: string }) =>
  r.status === 'stored' && daysHeld(r.found_on) >= STALE_DAYS

/** The shape both screens render. */
export function toView(r: { found_on: string; status: string; [k: string]: unknown }, photo: string | null) {
  return {
    ...r,
    photo,
    days_held: daysHeld(r.found_on),
    stale: isStale(r),
  }
}
