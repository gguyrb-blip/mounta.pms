// lib/guest-name-match — does what the guest typed match the name on a booking?
//
// A booking carries the guest's name in up to three places and they rarely
// agree: the guest record, the OTA's own spelling, and the per-unit
// registration taken off the passport. The guest, meanwhile, types whichever
// one they remember — first name, last name, with or without a title, in the
// order their own culture puts them.
//
// Shared by the two check-in lookups (Thungsao's /stay and the central
// /checkin) so a guest who is found by one is found by the other.

/** Case, spacing and full stops are noise here. */
export const normName = (v: unknown) =>
  String(v ?? '').toLowerCase().replace(/[\s.]+/g, ' ').trim()

/**
 * `typed` against every name the booking knows.
 *
 * Matches when either string contains the other — "Tan" finds "Tan Hoong Ui",
 * and someone who types their full passport name still finds a booking held
 * under a first name — or when every word of a multi-word entry appears, which
 * is what makes "Hoong Tan" find "Tan Hoong Ui". Words shorter than three
 * letters are ignored so an initial cannot match half the register.
 */
export function matchesGuestName(typed: string, candidates: unknown[]): boolean {
  const needle = normName(typed)
  if (!needle) return false
  const words = needle.split(' ').filter(w => w.length >= 3)
  const pool = candidates.map(normName).filter(Boolean)
  return pool.some(p => p.includes(needle) || needle.includes(p)
    || (words.length > 0 && words.every(w => p.includes(w))))
}
