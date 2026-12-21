// lib/payments/booking-link — one hosted Beam checkout for one stay.
//
// Both payment surfaces come through here: the website booking engine after a
// reservation is made, and /stay at check-in. Reusing one intent per booking
// group means a guest who reopens the page is sent back to the SAME link
// instead of being asked to pay twice.
import type { createClient } from '@/lib/supabase/server'
import { amountDue, balanceOf, unpaidRows } from '@/lib/payments/amount-due'
import { APP_URL } from '@/lib/app-url'
import { beamEnabled, createPaymentLink, disablePaymentLink, getPaymentLink, linkIdFromUrl, offeredMethods } from '@/lib/payments/beam'
import { BRAND_NAME } from '@/lib/brand'

type Supa = Awaited<ReturnType<typeof createClient>>



export interface BookingLinkResult {
  ok: boolean
  url?: string
  amountDue?: number
  bookingRef?: string
  alreadyPaid?: boolean
  error?: string
}

export async function createBookingPaymentLink(
  supabase: Supa,
  bookingIds: string[],
  opts: {
    purpose: 'booking' | 'checkin'
    /** Absolute URL to land on after paying. Defaults back into /stay, which
     *  reads ?ref= and drops the guest on the lookup with the number filled in. */
    redirectUrl?: string
  },
): Promise<BookingLinkResult> {
  if (!beamEnabled()) return { ok: false, error: 'payment gateway not configured' }
  if (!bookingIds.length) return { ok: false, error: 'bookingIds required' }

  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, total_amount, paid_amount, payment_status, status, check_in_date, check_out_date')
    .in('id', bookingIds)
  if (!bookings || bookings.length !== bookingIds.length) return { ok: false, error: 'ไม่พบการจอง' }
  if (bookings.some(b => b.status === 'cancelled')) return { ok: false, error: 'การจองนี้ถูกยกเลิกแล้ว' }
  // In the caller's order. `.in()` has no ORDER BY and Postgres hands rows back
  // in disk order, which an edit changes — so "the first booking" below, which
  // owns the payment intent and names the return URL, was whichever row came
  // back first. A group could then miss its own pending link and be sent a
  // second one for the same money.
  bookings.sort((a, b) => bookingIds.indexOf(a.id) - bookingIds.indexOf(b.id))

  // The BALANCE, not the price: a booking taken on a deposit already has half
  // its money in, and billing total_amount asks for that half a second time.
  const unpaid = unpaidRows(bookings)
  const due = amountDue(bookings)
  const primary = bookings[0]
  if (due <= 0) return { ok: true, alreadyPaid: true, amountDue: 0, bookingRef: primary.booking_ref }

  // An unpaid intent for this same group is still payable — hand back its link
  // rather than minting a second one for the same money.
  const { data: existing } = await supabase.from('payment_intents')
    .select('id, checkout_url, provider_ref, amount, status, raw_response')
    .eq('booking_id', primary.id).eq('provider', 'beam').eq('status', 'pending')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()

  if (existing?.checkout_url && Math.abs(Number(existing.amount) - due) < 0.01) {
    // Only after confirming Beam still considers it payable.
    const liveId = existing.provider_ref ?? linkIdFromUrl(existing.checkout_url)
    const live = liveId ? await getPaymentLink(liveId) : null
    // …and only if it can still take everything Beam will take today. A link's
    // methods are frozen when it is minted, so a booking made before card
    // acquiring was approved would hand its guest the same cardless page
    // forever. Reuse saves a guest from two links for one debt; it should not
    // preserve a worse checkout than we can now offer.
    //
    // Compared against what we would ASK FOR today, not against what some
    // earlier request in this process happened to be granted. acceptedMethods()
    // reads a module-level variable that is null until a link has been minted
    // in this instance — and on Vercel almost every request is a cold start, so
    // the check was silently skipped and the cardless link handed back anyway.
    // That is why enabling card at Beam changed nothing for existing bookings.
    //
    // A link with no record of its methods is treated as stale too: every link
    // minted before we started recording them predates card approval.
    const had = (existing.raw_response as { methods?: string[] } | null)?.methods ?? null
    const now = offeredMethods()
    const staleMethods = !had || now.some(m => !had.includes(m))
    if (live?.ok && live.data.status === 'ACTIVE' && !staleMethods) {
      return { ok: true, url: existing.checkout_url, amountDue: due, bookingRef: primary.booking_ref }
    }
    if (live?.ok && live.data.status === 'PAID') {
      return { ok: true, alreadyPaid: true, amountDue: 0, bookingRef: primary.booking_ref }
    }
    await supabase.from('payment_intents').update({ status: 'expired' }).eq('id', existing.id)
  }

  const { data: prop } = await supabase.from('properties')
    .select('name').eq('id', primary.property_id).maybeSingle()

  // Unique per attempt: Beam rejects a reused referenceId, and the webhook uses
  // it to find its way back to this exact intent.
  const reference = `${primary.booking_ref}-${Date.now().toString(36)}`
  const nights = `${primary.check_in_date} → ${primary.check_out_date}`
  const redirectUrl = opts.redirectUrl
    ?? `${APP_URL}/stay?ref=${encodeURIComponent(primary.booking_ref)}&paid=1`

  // Name EVERY booking the link is paying for. Beam echoes back only the
  // reference, which carries the first booking's ref, so a ฿700 payment for two
  // dorm beds looked in Beam like one ฿350 booking charged twice over — the
  // second bed was visible nowhere but a "· 2 units" aside in the note.
  const refs = unpaid.map(b => b.booking_ref).sort()
  const refList = refs.length <= 3 ? refs.join(' + ') : `${refs.slice(0, 2).join(' + ')} +${refs.length - 2} more`
  const propName = prop?.name ?? `${BRAND_NAME}`

  const link = await createPaymentLink({
    amountBaht: due,
    referenceId: reference,
    description: `${propName} · ${refList}`,
    internalNote: `${nights}${refs.length > 1 ? ` · ${refs.length} units · ${refs.join(', ')}` : ''}`,
    // One line per booking, so the Beam dashboard and the guest's receipt both
    // itemise what the money bought.
    items: unpaid.map(b => ({ name: `${propName} · ${b.booking_ref}`, amountBaht: balanceOf(b) })),
    redirectUrl,
    // Long enough for a guest to finish paying, short enough that a stale link
    // can't settle a stay months later.
    expiresAt: new Date(Date.now() + 24 * 3600_000),
  })
  if (!link.ok) return { ok: false, error: link.error }

  const { error } = await supabase.from('payment_intents').insert({
    booking_id: primary.id,
    booking_ids: bookingIds,
    property_id: primary.property_id,
    provider: 'beam',
    purpose: opts.purpose,
    partner_txn_ref: reference,
    provider_ref: link.data.paymentLinkId,
    checkout_url: link.data.url,
    amount: due,
    currency: 'THB',
    status: 'pending',
    expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
    // Which methods this particular link went out with. A link's methods are
    // fixed when it is created, so when a guest reports a missing card option
    // this is the only record of whether the link ever had one — and it makes
    // "did Beam turn it on yet" answerable without guessing.
    raw_response: link.data as never,
  })
  if (error) return { ok: false, error: error.message }

  // One live link per debt. Any other intent still pending on this booking was
  // raised for a figure we are no longer asking for — most often because a
  // deposit landed in between — and leaving it payable means the guest can
  // settle the wrong amount from an older email. Beam has no edit, so the old
  // link has to be disabled outright.
  //
  // Strictly after the new link is recorded. Sweeping first meant a failed
  // insert left the guest with every old link dead and the replacement written
  // down nowhere — no way to pay and no record that a link existed. This way
  // the worst case is two live links for a moment, and the next mint closes the
  // older one. Best-effort either way: a link Beam has already expired or paid
  // refuses this, and that must not fail a link the guest can use.
  await supersedeOpenIntents(supabase, primary.id, link.data.paymentLinkId)

  return { ok: true, url: link.data.url, amountDue: due, bookingRef: primary.booking_ref }
}

/**
 * Kill every still-open payment link on this booking except the one just made.
 *
 * Disabled at Beam first, then marked here — if the call fails the row stays
 * pending, which is honest: the link really is still payable and the next sweep
 * will try it again.
 */
async function supersedeOpenIntents(supabase: Supa, bookingId: string, keepLinkId: string | null) {
  const { data: open } = await supabase.from('payment_intents')
    .select('id, provider_ref, checkout_url')
    .eq('booking_id', bookingId).eq('provider', 'beam').eq('status', 'pending')
  for (const row of (open ?? []) as { id: string; provider_ref: string | null; checkout_url: string | null }[]) {
    const linkId = row.provider_ref ?? linkIdFromUrl(row.checkout_url)
    if (!linkId || linkId === keepLinkId) continue
    const res = await disablePaymentLink(linkId).catch(() => null)
    // Only recorded as closed once Beam has actually closed it. If the call
    // failed the link really is still payable, and a row left pending is both
    // the truth and the thing that makes the next sweep try again.
    if (res?.ok) {
      await supabase.from('payment_intents').update({ status: 'canceled' }).eq('id', row.id)
    }
  }
}
