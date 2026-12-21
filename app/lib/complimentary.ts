// lib/complimentary — which nights count as SOLD.
//
// ADR answers "what did we get for a room we sold", so its denominator is rooms
// sold, not rooms occupied. A room given away was occupied but not sold, and
// dividing by it reports a rate nobody was ever charged. Occupancy and RevPAR
// are untouched on purpose: the room really was used, and it really was
// available, so both of those denominators are already right.
//
// One rule, in one place, because six endpoints compute ADR and they must not
// drift apart (migration 081).

export interface SellableNight {
  id?: string
  /** 'complimentary' is the channel staff pick; see lib/ota-brand. */
  booking_source?: string | null
  is_complimentary?: boolean | null
  total_amount?: number | string | null
}

/** The channel that means "nobody booked this, we gave it away". */
export const COMP_SOURCE = 'complimentary'

export const COMP_REASONS = ['barter', 'vip', 'service_recovery', 'owner', 'staff', 'other'] as const
export type CompReason = typeof COMP_REASONS[number]

export const COMP_REASON_LABEL: Record<CompReason, string> = {
  barter: 'แลกเปลี่ยน / รีวิว',
  vip: 'VIP / แขกรับเชิญ',
  service_recovery: 'ชดเชยลูกค้า',
  owner: 'เจ้าของ / ครอบครัว',
  staff: 'พนักงาน',
  other: 'อื่น ๆ',
}

/**
 * True when this booking's nights must be left out of an ADR denominator.
 *
 * Three ways to say the same thing, because they can each arrive on their own:
 * the channel staff picked, the stored flag, and a ฿0 night. A row set by hand
 * in SQL has the channel and not the flag; a giveaway keyed before any of this
 * existed has neither, only the ฿0 — and a night that earned nothing was not
 * sold whatever the reason.
 *
 * A NO-SHOW is not one of these. The rate is non-refundable, so the money was
 * earned and kept — the night sold, the guest simply never arrived. It belongs
 * in ADR, numerator and denominator both; only occupancy leaves it out, because
 * nobody slept in the room.
 */
export function isGivenAway(b: SellableNight, comps?: CompMap): boolean {
  if (b.booking_source === COMP_SOURCE) return true
  if (b.is_complimentary) return true
  if (comps && b.id && comps.has(b.id)) return true
  return !(Number(b.total_amount) > 0)
}

/** What a giveaway was worth — the recorded value, else nothing claimed. */
export function compValueOf(b: SellableNight, comps?: CompMap): number {
  return (comps && b.id ? comps.get(b.id) : undefined) ?? 0
}

/** Nights that belong in an ADR denominator. */
export function soldNights(b: SellableNight, nights: number, comps?: CompMap): number {
  return isGivenAway(b, comps) ? 0 : nights
}

/* ── Reading the flag before the migration has run ──────────────────────── */

// The code and the database do not land at the same moment: the app deploys on
// push, migration 081 is run by hand in the SQL editor. A select naming a
// column that is not there yet does not degrade — PostgREST fails the WHOLE
// query — so Accounting, Revenue, Forecast and Insights would all 500 in the
// window between the two.
//
// Naming the columns in those selects also costs their row types: the select
// string has to stay a literal for PostgREST to infer them, so a conditional
// fragment turns every field into `GenericStringError`.
//
// Both problems go away by reading the flag in a query of its own. It returns
// only the giveaways, which are rare, and before migration 081 it fails
// harmlessly and leaves an empty map — the ฿0 rule above still catches every
// one of them, because ฿0 is how they were being keyed in the first place.
export type CompMap = Map<string, number>

const EMPTY: CompMap = new Map()
let warned = false

/** booking id → what the giveaway was worth. Empty before migration 081. */
export async function loadComps(
  supabase: { from: (t: string) => any },
  propertyId?: string | null,
): Promise<CompMap> {
  let q = supabase.from('bookings').select('id, comp_value').eq('is_complimentary', true)
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data, error } = await q
  if (error) {
    if (!warned) { warned = true; console.warn('[complimentary] migration 081 not applied — falling back to the ฿0 rule') }
    return EMPTY
  }
  const m: CompMap = new Map()
  for (const r of (data ?? []) as { id: string; comp_value: number | string | null }[]) {
    m.set(r.id, Number(r.comp_value) || 0)
  }
  return m
}
