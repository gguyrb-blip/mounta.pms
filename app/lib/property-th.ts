// lib/property-th — the properties' names in Thai, for the screens Thai staff use.
//
// The names in the database are the trading names the OTAs list: "SANN Stay
// Hatyai - 4BR House". They belong on a booking confirmation. They do not
// belong on a form a housekeeper fills in next to a pile of laundry, because
// reading them is a small tax paid every single time by someone who did not
// sign up to read English.
//
// Keyed by slug, which is stable and already the thing the URL carries. An
// unmapped property falls back to its own name rather than to a blank — a new
// building should read awkwardly for one deploy, not disappear.
const TH_BY_SLUG: Record<string, string> = {
  hatyai:   'ซานน์ สเตย์ หาดใหญ่',
  thungsao: 'ซานน์ ทุ่งเสา โฮสเทล',
}

/** Strips the brand and the room-count suffix: the English fallback. */
const trimEn = (name: string) => String(name ?? '').split(' - ')[0].replace(/^SANN /, '')

export function propertyTh(p: { slug?: string | null; name?: string | null } | null | undefined): string {
  if (!p) return '—'
  const th = p.slug ? TH_BY_SLUG[p.slug] : undefined
  return th ?? trimEn(p.name ?? '') ?? '—'
}

/**
 * Same answer when only the stored name is to hand.
 *
 * The admin API returns `property_name` without a slug, and adding a join for
 * a label is more machinery than the label is worth.
 */
export function propertyThByName(name: string | null | undefined): string {
  const n = String(name ?? '')
  if (/thungsao/i.test(n)) return TH_BY_SLUG.thungsao
  if (/hatyai/i.test(n)) return TH_BY_SLUG.hatyai
  return trimEn(n) || '—'
}
