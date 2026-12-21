// lib/payments/settle — turn a paid gateway payment into a settled booking.
//
// Shared by the Beam webhook and the return-page poll, because both can arrive
// first and neither may be trusted to arrive at all — so settling has to be
// safe to run twice.
//
// It was not. The guard read the status the CALLER had already fetched, and the
// intent was only marked paid at the very end, so two callers arriving together
// both saw `pending`, both passed, and both did the work: one payment posted to
// the folio twice and four confirmation emails to one guest. The folio's own
// duplicate check had the same shape and lost the same race.
//
// The claim is now a single conditional UPDATE. Exactly one caller can move the
// row out of `pending`, and only that caller continues; everyone else is told
// it is already settled. Claiming BEFORE the work is deliberate — a crash then
// leaves a paid intent with nothing posted, which is visible and fixable, while
// the alternative posts the same money twice and looks correct.
import type { createClient } from '@/lib/supabase/server'
import { roomTypeLabel } from '@/lib/room-type'
import { audit } from '@/lib/audit'
import { sendBookingConfirmedEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { guestCheckinUrl } from '../checkin-link'

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')

type Supa = Awaited<ReturnType<typeof createClient>>

const SETTLED = new Set(['paid', 'paid_online', 'refunded'])

export interface SettleResult {
  ok: boolean
  alreadySettled: boolean
  bookingIds: string[]
  bookingRef?: string
  reason?: string
}

/**
 * @param intent  the payment_intents row Beam just confirmed
 * @param paidAmountBaht what Beam says was actually paid
 */
export async function settleIntent(
  supabase: Supa,
  intent: {
    id: string
    booking_id: string | null
    booking_ids: string[] | null
    amount: number | string
    status: string
    provider: string
  },
  paidAmountBaht: number,
  meta: Record<string, unknown> = {},
): Promise<SettleResult> {
  const ids = (intent.booking_ids ?? []).length
    ? (intent.booking_ids as string[])
    : intent.booking_id ? [intent.booking_id] : []

  if (intent.status === 'paid') {
    return { ok: true, alreadySettled: true, bookingIds: ids }
  }

  // Underpayment must not open a door. Beam collects the exact amount on a
  // payment link, so a mismatch means something is wrong rather than partial.
  const expected = Number(intent.amount) || 0
  if (paidAmountBaht + 0.01 < expected) {
    await supabase.from('payment_intents').update({
      status: 'failed',
      paid_amount: paidAmountBaht,
      raw_response: { ...meta, reason: 'underpaid' },
    }).eq('id', intent.id)
    return {
      ok: false, alreadySettled: false, bookingIds: ids,
      reason: `underpaid: got ${paidAmountBaht}, expected ${expected}`,
    }
  }

  // ── The claim ────────────────────────────────────────────────────────
  // Only the caller whose UPDATE actually matches a row proceeds. `neq` makes
  // the check and the write one statement, so a webhook and a poll racing each
  // other cannot both win.
  const { data: claimed } = await supabase.from('payment_intents')
    .update({
      status: 'paid',
      paid_amount: paidAmountBaht,
      paid_at: new Date().toISOString(),
      raw_response: meta,
    })
    .eq('id', intent.id)
    .neq('status', 'paid')
    .select('id')
  if (!claimed?.length) {
    return { ok: true, alreadySettled: true, bookingIds: ids }
  }

  const { data: bookings } = ids.length
    ? await supabase.from('bookings')
        .select('id, booking_ref, property_id, total_amount, payment_status, status').in('id', ids)
    : { data: [] as { id: string; booking_ref: string; property_id: string | null; total_amount: number | null; payment_status: string; status: string }[] }

  for (const b of bookings ?? []) {
    if (SETTLED.has(b.payment_status)) continue
    await supabase.from('bookings').update({
      // paid_online, not paid: the GUEST has paid in full, but the money reaches
      // our bank on the gateway's payout cycle. 'paid' would count cash we do
      // not have and hide the receivable, which staff were tracking by hand as
      // a City Ledger line noted "Beam".
      payment_status: 'paid_online',
      // The field is "paid online amount" — what the guest paid the channel —
      // and it is the full price, exactly as it is for an OTA booking.
      paid_amount: Number(b.total_amount) || 0,
      // The hold becomes a real reservation now, and stops being sweepable.
      ...(b.status === 'pending' ? { status: 'confirmed' } : {}),
      hold_expires_at: null,
    }).eq('id', b.id)

    // Post it on the folio so the Cashier shows how the stay was settled, and
    // the balance reaches zero without anyone keying it. Best-effort: a folio
    // that is not set up must never fail a payment that already happened.
    await postGatewaySettlement(supabase, b, paidAmountBaht / (bookings ?? []).length, intent.provider)
      .catch(e => console.error('[settle] folio post failed', e))
  }

  const ref = (bookings ?? [])[0]?.booking_ref
  await audit('payment.gateway.paid', { type: 'booking', id: ids[0] }, {
    booking_ref: ref, amount: paidAmountBaht, provider: intent.provider,
    bookings: ids.length, ...meta,
  })

  // The reservation is real now, so this is the moment to confirm it in writing.
  // Deliberately carries no access codes — those are issued on arrival day.
  await sendConfirmation(supabase, ids, paidAmountBaht).catch(e =>
    console.error('[settle] confirmation email failed', e))

  return { ok: true, alreadySettled: false, bookingIds: ids, bookingRef: ref }
}

/**
 * One settlement line per booking on the folio, typed 'beam' — settled for the
 * guest, outstanding for us. Idempotent: a webhook and the return-page poll can
 * both arrive, and the stay must not be settled twice.
 */
async function postGatewaySettlement(
  supabase: Supa,
  b: { id: string; property_id?: string | null; total_amount: number | null },
  amount: number,
  provider: string,
) {
  if (!(amount > 0)) return
  const { data: seen } = await supabase.from('folio_transactions')
    .select('id').eq('booking_id', b.id).eq('kind', 'settlement').eq('type', 'beam').limit(1)
  if ((seen ?? []).length) return

  await supabase.from('folio_transactions').insert({
    booking_id: b.id,
    property_id: (b as { property_id?: string | null }).property_id ?? null,
    kind: 'settlement',
    type: 'beam',
    amount: Math.round(amount * 100) / 100,
    note: `${provider === 'beam' ? 'Beam' : provider} — ชำระโดยลูกค้าแล้ว รอรับโอนตามรอบ`,
  })
}

/** Confirm the stay to the guest, in the language they booked in. */
async function sendConfirmation(supabase: Supa, ids: string[], paidAmount: number) {
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, guest_id, check_in_date, check_out_date, nights, num_guests, lang')
    .eq('id', ids[0]).maybeSingle()
  if (!b) return

  const { data: guest } = b.guest_id
    ? await supabase.from('guests').select('full_name, email').eq('id', b.guest_id).maybeSingle()
    : { data: null }
  // No address, no email — but say so on the booking. Returning in silence is
  // how a paid reservation ends up with the guest holding no confirmation and
  // nobody aware of it.
  if (!guest?.email) {
    await recordGuestEmail(supabase, ids, 'booking_confirmed', null, { skipped: true })
    return
  }

  const { data: prop } = await supabase.from('properties')
    .select('name, slug, check_in_time, check_out_time').eq('id', b.property_id).maybeSingle()

  const sent = await sendBookingConfirmedEmail({
    to: guest.email,
    lang: (b.lang as 'th' | 'en' | null) ?? 'th',
    guestName: guest.full_name || 'Guest',
    bookingRef: b.booking_ref,
    propertyName: prop?.name ?? null,
    roomType: await roomTypeLabel(supabase, ids, b.lang).catch(() => null),
    checkIn: b.check_in_date,
    checkOut: b.check_out_date,
    nights: b.nights ?? null,
    guests: ids.length > 1 ? ids.length : (Number(b.num_guests) || 1),
    totalAmount: paidAmount,
    checkInTime: prop?.check_in_time ?? null,
    checkOutTime: prop?.check_out_time ?? null,
    // Straight to the property's own check-in rather than the finder — see
    // lib/checkin-link for which page each one gets, and why.
    checkInUrl: await guestCheckinUrl(supabase, b, prop?.slug),
  })
  await recordGuestEmail(supabase, ids, 'booking_confirmed', guest.email, sent)
}
