// lib/checkin-link — where a confirmation email's check-in button should go.
//
// The emails used to send everyone to ${SITE}/checkin?ref=<ref>, the finder on
// the marketing site. That page works, but it exists for a constraint the
// email does not have: Booking.com strips any URL that is not on the
// property's approved-links list, and that list holds fixed URLs, so a
// per-booking link could never be approved. An email we send ourselves has no
// such rule — so it can go straight to the place the finder would have sent
// the guest anyway, and save them typing their name and arrival date to be
// told something we already knew when we wrote to them.
//
// The destinations mirror app/api/public/checkin-lookup exactly. They are kept
// here, in one function, so the two cannot drift apart:
//
//   hatyai    → /checkin-form/<token>   the per-booking form
//   thungsao  → /stay?ref=<ref>         the on-site self check-in flow
//
// Thungsao gets a ref and not a token on purpose. Its token link, /stay/pass,
// is the pass for a guest who has ALREADY checked in — bed, key box, door
// code — and none of that exists yet when we are confirming a booking. /stay
// reads ?ref= and jumps the guest past the language picker to the lookup with
// the reservation filled in, which is as far forward as it is honest to send
// someone who has not arrived.
//
// Safety: the Hat Yai token is secret (booking ref + 12 random bytes) and
// stands on its own. The Thungsao ref is not secret — it is printed on OTA
// confirmations and the next booking is one number away — but /stay verifies
// the guest itself before showing anything, so the link only prefills a form.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ensureStayToken } from './stay-pass-token'

const APP = (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://app.sannstay.com').replace(/\/+$/, '')
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')

/** The finder. Still correct for anything that cannot resolve a destination. */
export function checkinFinderUrl(bookingRef: string): string {
  return `${SITE}/checkin?ref=${encodeURIComponent(bookingRef)}`
}

/**
 * The check-in link for one booking's confirmation email.
 *
 * Falls back to the finder whenever the destination cannot be worked out — an
 * unknown property slug, or a token that would not mint. A guest who has to
 * type their name is a small cost; a confirmation email that fails to send
 * because a link could not be built is not, so this never throws.
 */
export async function guestCheckinUrl(
  supabase: any,
  booking: { id: string; booking_ref: string },
  propertySlug: string | null | undefined,
): Promise<string> {
  const ref = booking.booking_ref
  try {
    if (propertySlug === 'thungsao') return `${APP}/stay?ref=${encodeURIComponent(ref)}`
    if (propertySlug === 'hatyai') {
      const token = await ensureStayToken(supabase, booking.id)
      if (token) return `${APP}/checkin-form/${token}`
    }
  } catch (e) {
    console.error('[checkin-link] falling back to the finder', e)
  }
  return checkinFinderUrl(ref)
}
