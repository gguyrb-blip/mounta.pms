// Single source of truth for displaying a guest's name.
// iCal sync (Airbnb / Booking.com) stores placeholders like "Reserved" or
// "Not available" in BOTH bookings.ota_guest_name and the linked guests row,
// so we filter those and fall back to a source label ("Airbnb guest").

const PLACEHOLDER = /^\s*(reserved|not available|not-available|closed|blocked|unavailable|n\/a|airbnb|booking\.?com|agoda|trip\.?com|guest)\b/i

const SRC_LABEL: Record<string, string> = {
  direct: 'Direct', airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda',
  trip_com: 'Trip.com', line_oa: 'LINE OA', walk_in: 'Walk-in', travel_agent: 'Travel agent',
}

type GuestJoin = { full_name?: string | null } | { full_name?: string | null }[] | null | undefined

export interface NameableBooking {
  guests?: GuestJoin
  ota_guest_name?: string | null
  booking_source?: string | null
}

// First real (non-placeholder) name from the check-in record or OTA summary,
// else a source-based label, else `fallback`.
export function guestDisplayName(b: NameableBooking, fallback = 'Guest'): string {
  const g = Array.isArray(b.guests) ? b.guests[0] : b.guests
  for (const candidate of [g?.full_name, b.ota_guest_name]) {
    const v = (candidate || '').trim()
    if (v && !PLACEHOLDER.test(v)) return v
  }
  const s = b.booking_source ? SRC_LABEL[b.booking_source] : undefined
  return s ? `${s} guest` : fallback
}
