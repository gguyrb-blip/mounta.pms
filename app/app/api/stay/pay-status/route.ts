// GET /api/stay/pay-status?bookingIds=a,b — has this stay been paid yet?
//
// The webhook is the primary signal, but a guest standing at the door after a
// redirect should not wait on it. This asks Beam directly and settles from the
// answer, so payment lands whichever arrives first — and settleIntent() makes
// the loser a no-op.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { corsJson, preflight } from '@/lib/cors'
import { fromBeamAmount, getPaymentLink, linkIdFromUrl } from '@/lib/payments/beam'
import { settleIntent } from '@/lib/payments/settle'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// sannstay.com asks app.sannstay.com whether the payment landed after Beam
// redirects the guest back, so this needs the same CORS treatment as
// /api/public/* — without it the browser blocks the answer and a guest who
// just paid is told we haven't seen the money.
export function OPTIONS(req: NextRequest) { return preflight(req) }

const SETTLED = new Set(['paid', 'paid_online', 'refunded'])

export async function GET(req: NextRequest) {
  const ids = (req.nextUrl.searchParams.get('bookingIds') ?? '')
    .split(',').map(s => s.trim()).filter(Boolean)
  const ref = req.nextUrl.searchParams.get('ref')
  if (!ids.length && !ref) return corsJson(req, { error: 'bookingIds or ref required' }, 400)

  const supabase = await createClient()
  let bookingIds = ids
  if (!bookingIds.length && ref) {
    const { data } = await supabase.from('bookings').select('id').eq('booking_ref', ref).maybeSingle()
    if (!data) return corsJson(req, { error: 'ไม่พบการจอง' }, 404)
    bookingIds = [data.id]
  }

  // The booking engine needs enough to draw a real confirmation and to decide
  // whether to offer "check in now" — which only makes sense on arrival day.
  const { data: bk } = await supabase.from('bookings')
    .select('booking_ref, property_id, check_in_date, check_out_date, nights, num_guests, total_amount')
    .eq('id', bookingIds[0]).maybeSingle()
  const { data: prop } = bk
    ? await supabase.from('properties').select('name, slug, check_in_time, check_out_time').eq('id', bk.property_id).maybeSingle()
    : { data: null }
  const booking = bk ? {
    ref: bk.booking_ref,
    checkIn: bk.check_in_date, checkOut: bk.check_out_date,
    nights: bk.nights, guests: bk.num_guests, total: Number(bk.total_amount) || 0,
    property: prop?.name ?? null, propertySlug: prop?.slug ?? null,
    checkInTime: (prop?.check_in_time ?? '15:00').slice(0, 5),
    checkOutTime: (prop?.check_out_time ?? '12:00').slice(0, 5),
  } : null

  const isPaid = async () => {
    const { data } = await supabase.from('bookings')
      .select('payment_status').in('id', bookingIds)
    return (data ?? []).length > 0 && (data ?? []).every(b => SETTLED.has(b.payment_status))
  }

  if (await isPaid()) return corsJson(req, { paid: true, booking })

  // Not settled yet — ask Beam about the outstanding attempt.
  const { data: intent } = await supabase.from('payment_intents')
    .select('*').eq('booking_id', bookingIds[0]).eq('provider', 'beam').eq('status', 'pending')
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  // Intents created before Beam's link id was stored have no provider_ref; the
  // checkout URL still ends with it, so the poll keeps working for them.
  const linkId = intent?.provider_ref ?? linkIdFromUrl(intent?.checkout_url)
  if (!linkId) return corsJson(req, { paid: false, booking })

  const live = await getPaymentLink(linkId)
  if (!live.ok) return corsJson(req, { paid: false, booking })

  if (live.data.status === 'PAID') {
    const paidBaht = live.data.order?.netAmount != null
      ? fromBeamAmount(live.data.order.netAmount)
      : Number(intent.amount) || 0
    const r = await settleIntent(supabase, intent as never, paidBaht, {
      provider: 'beam', via: 'poll', paymentLinkId: linkId,
    })
    return corsJson(req, { paid: r.ok, via: 'poll', booking })
  }
  if (live.data.status === 'EXPIRED' || live.data.status === 'DISABLED') {
    await supabase.from('payment_intents').update({ status: 'expired' }).eq('id', intent.id)
  }
  return corsJson(req, { paid: false, linkStatus: live.data.status, booking })
}
