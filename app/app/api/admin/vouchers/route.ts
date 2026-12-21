// /api/admin/vouchers — what was sold, what is still owed, what was used.
//
// GET    → every voucher, newest first, with the campaign totals worked out
// PATCH  → cancel one, or resend the confirmation email
//
// The number this screen exists for is the LIABILITY: cash taken for nights
// not yet slept in. It is not revenue and the P&L must never show it as such
// (see migration 085), so it is stated here instead — the one place anyone
// looks when asking how the promotion is doing.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { totalsOf, normalizeCode, bkkDate, CAMPAIGN, type Voucher } from '@/lib/vouchers'
import { sendVoucherPurchasedEmail, redeemUrl } from '@/lib/email-voucher'
import { audit } from '@/lib/audit'
import { BRAND_NAME } from '@/lib/brand'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const supabase = await createClient()

  const campaign = req.nextUrl.searchParams.get('campaign') || CAMPAIGN.key
  const { data, error } = await supabase.from('vouchers')
    .select('*').eq('campaign', campaign)
    .order('created_at', { ascending: false }).limit(1000)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data ?? []) as Voucher[]

  // A pending row is an abandoned checkout, not a sale. Shown separately so
  // the list is not padded with baskets nobody paid for, but counted so an
  // unusual number of them is visible — that would mean the payment step is
  // failing, which looks like nothing at all from the sales figure alone.
  const pending = rows.filter(r => r.status === 'pending')
  const real = rows.filter(r => r.status !== 'pending')

  // Which booking each redeemed voucher became, so the row can link to it.
  const bookingIds = real.map(r => r.booking_id).filter(Boolean) as string[]
  const { data: bookings } = bookingIds.length
    ? await supabase.from('bookings')
        .select('id, booking_ref, check_in_date, check_out_date, status')
        .in('id', bookingIds)
    : { data: [] as any[] }
  const byId = new Map((bookings ?? []).map((b: any) => [b.id, b]))

  // How the money actually arrived.
  //
  // Everything here was already being stored and none of it was ever shown, so
  // reconciling a Beam payout against a voucher meant opening the Beam
  // dashboard and matching ฿299 lines by timestamp. The two ids that matter
  // are the ones Beam prints on its own receipt: provider_ref is the "Payment
  // ID" and raw_response.chargeId is the "Transaction ID". Staff read those
  // off a receipt or a payout line and need to find the voucher from them.
  const intentIds = real.map(r => (r as any).payment_intent_id).filter(Boolean) as string[]
  const { data: intents } = intentIds.length
    ? await supabase.from('payment_intents')
        .select('id, provider, status, amount, paid_amount, paid_at, partner_txn_ref, provider_ref, checkout_url, raw_response')
        .in('id', intentIds)
    : { data: [] as any[] }
  const intentById = new Map((intents ?? []).map((p: any) => [p.id, p]))

  const paymentOf = (v: any) => {
    const p = intentById.get(v.payment_intent_id)
    if (!p) return null
    const raw = (p.raw_response ?? {}) as Record<string, unknown>
    return {
      provider: p.provider ?? null,
      // Beam's QR links are PromptPay-only for this campaign, so the method is
      // not a guess — but it is read from the row rather than assumed, so a
      // future card payment does not get mislabelled.
      method: p.provider === 'beam' ? 'QR PromptPay' : (p.provider ?? null),
      status: p.status ?? null,
      amount: p.paid_amount ?? p.amount ?? null,
      paidAt: p.paid_at ?? null,
      /** Ours. Also the referenceId Beam was given. */
      orderRef: p.partner_txn_ref ?? null,
      /** Beam "Payment ID" — the short one in the checkout URL. */
      paymentId: p.provider_ref ?? null,
      /** Beam "Transaction ID" — the ch_… on the receipt. */
      chargeId: typeof raw.chargeId === 'string' ? raw.chargeId : null,
      checkoutUrl: p.checkout_url ?? null,
    }
  }

  return NextResponse.json({
    campaign,
    today: bkkDate(),
    totals: totalsOf(real),
    pendingCount: pending.length,
    vouchers: real.map(v => ({
      ...v,
      booking: v.booking_id ? byId.get(v.booking_id) ?? null : null,
      payment: paymentOf(v),
    })),
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const code = normalizeCode(body?.code)
  if (!code) return NextResponse.json({ error: 'รหัส Voucher ไม่ถูกต้อง' }, { status: 400 })

  const { data: v } = await supabase.from('vouchers').select('*').eq('code', code).maybeSingle()
  if (!v) return NextResponse.json({ error: 'ไม่พบ Voucher นี้' }, { status: 404 })

  // ── resend the only copy of the code ─────────────────────────────
  //
  // The email is the voucher. When it bounces, lands in spam or the buyer
  // deletes it, the alternative to this button is reading a code down the
  // phone and hoping.
  if (body.action === 'resend') {
    if (v.status !== 'active') {
      return NextResponse.json({ error: 'ส่งซ้ำได้เฉพาะ Voucher ที่ยังไม่ได้ใช้' }, { status: 400 })
    }
    // The whole order goes out again, not this one row: that is what the
    // buyer received the first time, and sending a single code from a
    // three-code order would read as the other two having been cancelled.
    const { data: order } = await supabase.from('vouchers')
      .select('*').eq('order_ref', v.order_ref).eq('status', 'active')
      .order('created_at')
    const rows = (order ?? []) as Voucher[]
    if (!rows.length) return NextResponse.json({ error: 'ไม่มี Voucher ที่ยังใช้ได้ในคำสั่งซื้อนี้' }, { status: 400 })

    const { data: prop } = await supabase.from('properties')
      .select('name, check_in_time, check_out_time').eq('id', v.property_id).maybeSingle()

    const to = String(body.email ?? '').trim() || rows[0].buyer_email
    const r = await sendVoucherPurchasedEmail({
      to,
      buyerName: rows[0].buyer_name,
      vouchers: rows.map(x => ({ code: x.code, nights: x.nights, beds: x.beds, price_paid: x.price_paid })),
      orderRef: rows[0].order_ref,
      totalPaid: rows.reduce((s, x) => s + Number(x.price_paid), 0),
      faceValue: Number(rows[0].face_value),
      propertyName: prop?.name ?? `${BRAND_NAME}`,
      expiresOn: rows[0].expires_on,
      stayDows: rows[0].stay_dows,
      paidAt: rows[0].paid_at ? new Date(rows[0].paid_at) : undefined,
      redeemUrlFor: redeemUrl,
      checkInTime: prop?.check_in_time ?? null,
      checkOutTime: prop?.check_out_time ?? null,
    })

    const res = r as { skipped?: boolean; ok?: boolean }
    if (res.skipped) return NextResponse.json({ error: 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' }, { status: 503 })
    if (res.ok === false) return NextResponse.json({ error: 'ส่งอีเมลไม่สำเร็จ' }, { status: 502 })

    await audit('voucher.resend', { type: 'voucher', id: v.id }, {
      code: v.code, order_ref: v.order_ref, to, count: rows.length,
      by: staff?.full_name ?? null,
    }).catch(() => null)
    return NextResponse.json({ ok: true, to, count: rows.length })
  }

  // ── cancel ───────────────────────────────────────────────────────
  //
  // For a refund, or a sale that should not have happened. A redeemed
  // voucher is not cancellable here: it has become a booking, and a booking
  // is cancelled on the booking — doing it from this side would leave a
  // stay in the calendar that the voucher says was never given.
  if (body.action === 'cancel') {
    if (v.status === 'redeemed') {
      return NextResponse.json({
        error: 'Voucher นี้ใช้ไปแล้ว — ยกเลิกที่การจองแทน',
        bookingId: v.booking_id,
      }, { status: 409 })
    }
    const reason = String(body.reason ?? '').trim().slice(0, 500)
    if (!reason) return NextResponse.json({ error: 'ต้องใส่เหตุผลที่ยกเลิก' }, { status: 400 })

    const { error } = await supabase.from('vouchers')
      .update({ status: 'cancelled', note: reason }).eq('id', v.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    await audit('voucher.cancel', { type: 'voucher', id: v.id }, {
      code: v.code, was: v.status, reason,
      price_paid: v.price_paid, buyer: v.buyer_email,
      by: staff?.full_name ?? null,
    })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'ไม่รู้จักคำสั่งนี้' }, { status: 400 })
}
