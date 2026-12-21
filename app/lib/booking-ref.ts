import { BOOKING_REF_PREFIX } from '@/lib/brand'

// Global reservation number — e.g. MT00001, MT00002, … (one running sequence
// across every channel). The prefix comes from NEXT_PUBLIC_BOOKING_REF_PREFIX.
// Uses the atomic `next_booking_counter('direct')` RPC.

/**
 * Our own reservation numbers are always PREFIX + 5 digits. An OTA's number is
 * not one, and pasting one into this field costs us the internal reference that
 * the folio, the check-in link and every guest email are keyed on — Trip.com
 * and Agoda even issue two different numbers per booking, so there is nothing
 * stable to fall back on. OTA numbers belong in ota_reservation_number.
 */
export const OWN_REF = new RegExp(`^${BOOKING_REF_PREFIX}\\d{5}$`)
export const isOwnRef = (v: unknown) => OWN_REF.test(String(v ?? '').trim())

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function nextBookingRef(supabase: any): Promise<string> {
  try {
    const { data } = await supabase.rpc('next_booking_counter', { p_source: 'direct' })
    const n = typeof data === 'number' ? data : Number(data)
    if (Number.isFinite(n) && n > 0) return `${BOOKING_REF_PREFIX}${String(n).padStart(5, '0')}`
  } catch { /* fall through to timestamp */ }
  return `${BOOKING_REF_PREFIX}${Date.now().toString().slice(-5)}`
}

/** A string that starts with one of our numbers, e.g. a payment reference "MT00382-mtwo4k0m". */
export const OWN_REF_START = new RegExp(`^${BOOKING_REF_PREFIX}\\d{5}`)
/** Our number as Trip.com echoes it in an email: "#MT00382#". */
export const OWN_REF_HASH = new RegExp(`#(${BOOKING_REF_PREFIX}\\d{3,})#`, 'i')
/** Length of one of our numbers, prefix plus five digits. */
export const OWN_REF_LENGTH = BOOKING_REF_PREFIX.length + 5
