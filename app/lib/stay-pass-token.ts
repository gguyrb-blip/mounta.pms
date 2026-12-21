// lib/stay-pass-token — the token behind a guest's stay pass.
//
// One token serves two pages: /checkin-form/<token> before arrival, and
// /stay/pass/<token> for the rest of the stay. It was only ever minted by
// "send the check-in form", which left a hole nobody saw until the desk went
// looking for it: a guest checked in BY STAFF has no token, so there is no pass
// to send them — exactly the guest most likely to ring back having forgotten
// the door code, because they never filled anything in themselves.
//
// So the token is minted at check-in too. Minting is not sending: this never
// touches checkin_form_sent_at, because a link that exists is not a link the
// guest has been given, and the form's status must keep meaning what it says.
import { randomBytes } from 'crypto'

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The booking's token, creating one if it has none. Returns null only when the
 * booking does not exist or the write fails — the caller decides whether that
 * is fatal, and for a check-in it is not.
 */
export async function ensureStayToken(supabase: any, bookingId: string): Promise<string | null> {
  try {
    const { data: b } = await supabase.from('bookings')
      .select('booking_ref, checkin_form_token').eq('id', bookingId).maybeSingle()
    if (!b) return null
    if (b.checkin_form_token) return b.checkin_form_token as string

    // Prefixed with the booking ref so a link is identifiable by eye, with a
    // random suffix so one cannot be reached by guessing SANN numbers. Hex
    // only, which keeps the ref cleanly separable at the first dash.
    const token = b.booking_ref
      ? `${b.booking_ref}-${randomBytes(12).toString('hex')}`
      : randomBytes(12).toString('hex')

    const { error } = await supabase.from('bookings')
      .update({ checkin_form_token: token }).eq('id', bookingId)
    return error ? null : token
  } catch (e) {
    // A missing pass link must never fail the check-in that prompted it.
    console.error('[stay-pass-token] could not mint (non-fatal)', e)
    return null
  }
}
