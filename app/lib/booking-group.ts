// lib/booking-group — the beds that arrived on one OTA reservation.
//
// Trip.com and Booking.com sell a party of three a dorm bed three times. We
// store that as three bookings, which is right: three beds, three passports,
// three cleans. What was lost on the way is that they are one party. The desk
// saw three unrelated Malaysians checking in at once, and the housekeeper saw
// three beds in three different rooms with nothing to say they travel
// together, get their towels together and leave together.
//
// The reservation number is what ties them: Trip.com's 1433815798014201 was
// one booking to the guest, whatever we split it into. Pairing it with the
// source matters, because two channels can hand out the same digits.
//
// A cancelled bed is not part of the party any more — the remaining two still
// travel together, and a group of three that is really two is worse than no
// marker at all.

export interface GroupableBooking {
  id: string
  booking_source?: string | null
  ota_reservation_number?: string | null
  status?: string | null
  /** Set by staff (migration 089). Authoritative — see keysOf. */
  party_id?: string | null
  /** The name the channel sent, used only with the three fields below it. */
  ota_guest_name?: string | null
  /** The guest record, likewise only together with property and dates. */
  guest_id?: string | null
  property_id?: string | null
  check_in_date?: string | null
  check_out_date?: string | null
}

export interface BookingGroupInfo {
  /**
   * Identity of the party itself, stable within one call. Two bookings are in
   * the same party exactly when their `key` matches — compare this rather than
   * size and units, which two unrelated parties can share by coincidence.
   */
  key: string
  /** How many bookings this reservation became, this one included. */
  size: number
  /** Their units, in order, for "101 · 106 · 108". */
  units: string[]
  /** Which one this booking is, 1-based, so a row can read "2 / 3". */
  index: number
  /** The reservation number, for a tooltip or a search. */
  ref: string
}

const DEAD = new Set(['cancelled', 'no_show'])

/** The key two bookings must share to be one party, or null if it has none. */
export function groupKey(b: GroupableBooking): string | null {
  return keysOf(b)[0] ?? null
}

/**
 * EVERY key this booking belongs under. Sharing any one of them makes two
 * bookings one party, because the channels do not agree on what a party is.
 *
 * Trip.com sold a Malaysian family rooms 111 and 112 for the night of
 * 8 Nov 2026 in one transaction and gave us TWO reservation numbers,
 * 1433815742314541 and 1433815742341345, on two different guest records. One
 * key could never have matched them: each booking's reservation key is its
 * own. So a booking carries several keys and the grouping takes the union —
 * this is why keysOf returns a list and groupsOf does union-find over it.
 *
 *   party   staff said so. Returned ALONE: when a human has ruled on who is
 *           together, no guess gets to overrule it, and giving two bookings
 *           separate ids is what keeps them apart for good.
 *   res     one reservation number from one channel. Pairing it with the
 *           source matters, because two channels can issue the same digits.
 *   name    the same OTA name, at the same property, for exactly the same
 *           nights, from the same channel.
 *
 * The name key earns its keep and is also the one that can be wrong, so it is
 * drawn tight. A blank name is NOT a key: walk-ins and several older imports
 * carry '', and keying on that merged seven unrelated strangers into one
 * party in testing. Nor is a near-miss on dates enough — a party books the
 * same nights. Against the whole booking history this rule forms seven
 * parties, every one of them genuine, and two of those are families the
 * reservation number alone had lost.
 */
export function keysOf(b: GroupableBooking): string[] {
  const party = (b.party_id ?? '').trim()
  if (party) return [`party|${party}`]

  const keys: string[] = []
  const src = b.booking_source ?? '?'
  const res = (b.ota_reservation_number ?? '').trim()
  if (res) keys.push(`res|${src}|${res}`)

  const sameStay = b.property_id && b.check_in_date && b.check_out_date
    ? `${b.property_id}|${b.check_in_date}|${b.check_out_date}`
    : null

  const name = (b.ota_guest_name ?? '').trim().toUpperCase()
  if (name && sameStay) keys.push(`name|${sameStay}|${src}|${name}`)

  // The same guest record, on the same nights at the same property. Kept
  // because the stay pass already grouped this way and a walk-in family booked
  // at the desk has neither a reservation number nor an OTA name — drop it and
  // they lose each other's key boxes. Scoped exactly as before, so this adds
  // no reach it did not already have; where it guesses wrong, party_id is now
  // the way to say so.
  const guest = (b.guest_id ?? '').trim()
  if (guest && sameStay) keys.push(`guest|${sameStay}|${guest}`)

  return keys
}

/**
 * Group the rows given, and return an entry only for bookings that really have
 * company. `unitOf` supplies the label a row shows for its bed or room; rows it
 * cannot name still count towards the size, so the marker never undercounts.
 *
 * Only the rows passed in are considered, so the caller decides the question:
 * /clean/today passes today's stays and means "together in the house today",
 * while the bookings list passes every sibling it could find and means
 * "together on one reservation".
 */
export function groupsOf<T extends GroupableBooking>(
  rows: T[], unitOf: (b: T) => string | null,
): Map<string, BookingGroupInfo> {
  // Union-find over the keys, because a booking can sit under more than one
  // and two bookings are one party if they meet under ANY of them. Bucketing
  // by a single key cannot express that: the Trip.com family above has a
  // different reservation key per room, and only the shared name key brings
  // the two buckets together.
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    const p = parent.get(k)
    if (p === undefined || p === k) { parent.set(k, k); return k }
    const root = find(p)
    parent.set(k, root)          // path compression
    return root
  }
  const union = (a: string, b: string) => { parent.set(find(a), find(b)) }

  const live = rows.filter(b => !DEAD.has(String(b.status ?? '')))
  const rowKeys = new Map<string, string[]>()
  for (const b of live) {
    const keys = keysOf(b)
    if (!keys.length) continue
    rowKeys.set(b.id, keys)
    keys.forEach(k => find(k))
    for (let i = 1; i < keys.length; i++) union(keys[0], keys[i])
  }

  const byRoot = new Map<string, T[]>()
  for (const b of live) {
    const keys = rowKeys.get(b.id)
    if (!keys) continue
    const root = find(keys[0])
    byRoot.set(root, [...(byRoot.get(root) ?? []), b])
  }

  const out = new Map<string, BookingGroupInfo>()
  for (const [key, list] of byRoot) {
    if (list.length < 2) continue
    const sorted = [...list].sort((a, b) =>
      String(unitOf(a) ?? '').localeCompare(String(unitOf(b) ?? ''), 'th', { numeric: true }))
    const units = sorted.map(unitOf).filter((u): u is string => !!u)
    // Label the party by something a human can look up. A reservation number
    // beats a party uuid, which means nothing to anyone at the desk; where the
    // party spans several reservations any one of them finds the others.
    const ref = sorted.map(b => (b.ota_reservation_number ?? '').trim()).find(Boolean)
      ?? (sorted[0].party_id ?? '').trim()
      ?? ''
    sorted.forEach((b, i) => out.set(b.id, { key, size: sorted.length, units, index: i + 1, ref }))
  }
  return out
}

/** "มาด้วยกัน 3 · 101 · 106 · 108" — the whole marker in one string. */
export function groupLabel(g: BookingGroupInfo): string {
  return g.units.length ? `มาด้วยกัน ${g.size} · ${g.units.join(' · ')}` : `มาด้วยกัน ${g.size}`
}
