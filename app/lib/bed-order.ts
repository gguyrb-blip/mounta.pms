// lib/bed-order — which free bunk a booking should be given.
//
// Three places assign a dorm bed without anyone choosing it: the Trip.com and
// Airbnb inbound routes, and the PDF import. Each took whatever came back first
// from the database, which is bed_code order — 101, 102, 103 — and the codes
// alternate lower, upper, lower. So a run of single bookings landed a guest on
// a top bunk while a bottom one sat empty two rows down.
//
// A lower bunk is the better bed: easier to get into, easier with luggage, and
// the one a guest would pick if the booking had asked. Nobody chose the upper
// bunk in these paths — the sort order did — so the sort order should hand out
// the good ones first and keep the tops for when the room fills.
//
// A bed with no recorded position sits between the two: it is probably not a
// bunk at all, so preferring it over a top bunk is right, and it should not
// jump ahead of a bunk we know is on the floor.

export interface BedLike {
  id: string
  bed_code?: string | null
  position?: string | null
}

const RANK: Record<string, number> = { lower: 0, upper: 2 }
const rank = (b: BedLike) => RANK[String(b.position ?? '').toLowerCase()] ?? 1

/**
 * Lower bunks first, then bed code — so the choice is still predictable inside
 * each tier and two runs over the same room give the same answer.
 */
export const lowerBunkFirst = (a: BedLike, b: BedLike): number =>
  rank(a) - rank(b)
  || String(a.bed_code ?? '').localeCompare(String(b.bed_code ?? ''), undefined, { numeric: true })

/** The free beds, best first. Does not mutate the array it is given. */
export const preferLowerBunks = <T extends BedLike>(beds: T[]): T[] =>
  [...beds].sort(lowerBunkFirst)
