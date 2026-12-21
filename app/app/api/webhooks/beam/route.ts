// POST /api/webhooks/beam — Beam Checkout's payment result.
//
// This, not the browser redirect, is what settles a booking: a guest who pays
// by PromptPay and closes the tab never comes back to our return page, but this
// call still arrives. Beam retries, so it must be idempotent — settleIntent()
// makes the second delivery a no-op.
//
// Configure in Beam Lighthouse → Webhooks:
//   URL     https://app.sannstay.com/api/webhooks/beam
//   Events  payment_link.paid · charge.succeeded · charge.failed
// and put the HMAC key it shows into BEAM_WEBHOOK_SECRET.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { fromBeamAmount, verifyWebhookSignature } from '@/lib/payments/beam'
import { settleIntent } from '@/lib/payments/settle'
import { settleVoucherOrder } from '@/lib/payments/settle-voucher'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Pull our reference and Beam's ids out of whichever event shape arrived. */
function extract(body: Record<string, unknown>) {
  const data = (body.data ?? body) as Record<string, unknown>
  const order = (data.order ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const num = (v: unknown) => (typeof v === 'number' ? v : null)
  return {
    event: str(body.eventType) ?? str(body.event) ?? str(body.type) ?? '',
    referenceId: str(order.referenceId) ?? str(data.referenceId) ?? null,
    paymentLinkId: str(data.paymentLinkId) ?? null,
    chargeId: str(data.chargeId) ?? str(data.id) ?? null,
    amount: num(order.netAmount) ?? num(data.amount) ?? null,
    status: str(data.status) ?? null,
  }
}

export async function POST(req: NextRequest) {
  // The signature covers the exact bytes sent — parse only after verifying.
  const raw = await req.text()
  const signature = req.headers.get('x-beam-signature')

  if (!(await verifyWebhookSignature(raw, signature))) {
    // Anyone can POST here; an unverified body is not evidence of payment.
    console.warn('[beam webhook] bad or missing signature')
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }) }

  const ev = extract(body)
  const supabase = await createClient()

  // Match our intent by Beam's id first, then by the reference we set.
  let intent = null as null | Record<string, unknown>
  for (const [col, val] of [['provider_ref', ev.paymentLinkId ?? ev.chargeId], ['partner_txn_ref', ev.referenceId]] as const) {
    if (intent || !val) continue
    const { data } = await supabase.from('payment_intents').select('*').eq(col, val).maybeSingle()
    intent = data ?? null
  }
  if (!intent) {
    // Ack anyway: retrying forever will not conjure a row we never created.
    console.warn('[beam webhook] no matching intent', ev.event, ev.referenceId, ev.paymentLinkId)
    return NextResponse.json({ ok: true, matched: false })
  }

  const failed = /fail/i.test(ev.event) || ev.status === 'FAILED'
  if (failed) {
    await supabase.from('payment_intents')
      .update({ status: 'failed', raw_response: body as never })
      .eq('id', intent.id as string)
    return NextResponse.json({ ok: true, status: 'failed' })
  }

  const paidBaht = ev.amount != null ? fromBeamAmount(ev.amount) : Number(intent.amount) || 0

  // A voucher order has no booking behind it — settleIntent would find no ids
  // and do nothing, and the buyer would wait forever for a code. The codes are
  // issued here, because this is the first moment we know the money arrived.
  if (intent.purpose === 'voucher') {
    const r = await settleVoucherOrder(
      supabase,
      intent as never,
      paidBaht,
      { provider: 'beam', event: ev.event, paymentLinkId: ev.paymentLinkId, chargeId: ev.chargeId },
    )
    return NextResponse.json({
      ok: r.ok, vouchers: r.codes.length, already: r.alreadySettled, emailed: r.emailed,
    })
  }

  const result = await settleIntent(
    supabase,
    intent as never,
    paidBaht,
    { provider: 'beam', event: ev.event, paymentLinkId: ev.paymentLinkId, chargeId: ev.chargeId },
  )

  return NextResponse.json({ ok: result.ok, settled: result.bookingIds.length, already: result.alreadySettled })
}
