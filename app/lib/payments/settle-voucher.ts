// lib/payments/settle-voucher — turn a paid voucher order into usable codes.
//
// The counterpart of settleIntent for an intent with no booking behind it.
// Beam retries its webhook, and the return page polls, so this must be safe to
// run twice: the claim is a single conditional UPDATE on the intent, exactly as
// settleIntent does it and for the same reason — two callers arriving together
// both saw `pending` once before, and one guest got four emails.
//
// Claiming BEFORE the work is deliberate. A crash after the claim leaves paid
// vouchers that were never emailed, which the admin screen shows and a human
// can fix; the other order emails the same codes twice and looks fine.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { sendVoucherPurchasedEmail, redeemUrl } from '@/lib/email-voucher'
import { CAMPAIGN } from '@/lib/vouchers'
import { audit } from '@/lib/audit'
import { sendHotelNotification } from '@/lib/email'
import { BRAND_NAME } from '@/lib/brand'

export interface VoucherSettleResult {
  ok: boolean
  alreadySettled: boolean
  codes: string[]
  orderRef?: string
  emailed?: boolean
  reason?: string
}

export async function settleVoucherOrder(
  supabase: any,
  intent: { id: string; partner_txn_ref: string; amount: number | string; status: string },
  paidAmountBaht: number,
  meta: Record<string, unknown> = {},
): Promise<VoucherSettleResult> {
  const orderRef = intent.partner_txn_ref

  // The claim. Only one caller can move the row off `pending`; everyone else
  // is told the order is already settled and does nothing.
  const { data: claimed } = await supabase.from('payment_intents')
    .update({
      status: 'paid',
      paid_amount: paidAmountBaht,
      paid_at: new Date().toISOString(),
      raw_response: meta as never,
    })
    .eq('id', intent.id).eq('status', 'pending')
    .select('id').maybeSingle()

  if (!claimed) {
    const { data: rows } = await supabase.from('vouchers')
      .select('code').eq('order_ref', orderRef)
    return {
      ok: true, alreadySettled: true, orderRef,
      codes: (rows ?? []).map((r: any) => r.code),
    }
  }

  // ── the vouchers become real ───────────────────────────────────────
  const paidAt = new Date().toISOString()
  const { data: vouchers, error } = await supabase.from('vouchers')
    .update({ status: 'active', paid_at: paidAt })
    .eq('order_ref', orderRef).eq('status', 'pending')
    .select('*')

  if (error || !vouchers?.length) {
    console.error('[voucher settle] no pending vouchers for', orderRef, error)
    return { ok: false, alreadySettled: false, codes: [], orderRef, reason: 'no vouchers' }
  }

  const first = vouchers[0] as any
  const { data: prop } = await supabase.from('properties')
    .select('name, check_in_time, check_out_time, phone')
    .eq('id', first.property_id).maybeSingle()

  // ── the only copy of the codes ─────────────────────────────────────
  // Sent after the rows are active, so a resend from the admin screen finds
  // the same state the first attempt did. A failure here is logged and
  // surfaced rather than retried silently: the money is taken and the codes
  // exist, so what is wrong is that the buyer cannot see them, and that is a
  // thing staff must be told about.
  let emailed = false
  try {
    const r = await sendVoucherPurchasedEmail({
      to: first.buyer_email,
      buyerName: first.buyer_name,
      vouchers: vouchers.map((v: any) => ({
        code: v.code, nights: v.nights, beds: v.beds, price_paid: v.price_paid,
      })),
      orderRef,
      totalPaid: paidAmountBaht || vouchers.reduce((s: number, v: any) => s + Number(v.price_paid), 0),
      faceValue: Number(first.face_value) || CAMPAIGN.faceValue,
      propertyName: prop?.name ?? `${BRAND_NAME}`,
      expiresOn: first.expires_on,
      stayDows: first.stay_dows ?? CAMPAIGN.stayDows,
      paidAt: new Date(paidAt),
      redeemUrlFor: redeemUrl,
      // A TIME column comes back as HH:MM:SS; the email says HH:MM.
      checkInTime: prop?.check_in_time ? String(prop.check_in_time).slice(0, 5) : null,
      checkOutTime: prop?.check_out_time ? String(prop.check_out_time).slice(0, 5) : null,
      phone: (prop as any)?.phone ?? null,
    })
    emailed = !(r as any).skipped && (r as any).ok !== false
    if (!emailed) console.error('[voucher settle] email not sent for', orderRef, r)
  } catch (e) {
    console.error('[voucher settle] email threw for', orderRef, e)
  }

  await audit('voucher.paid', { type: 'voucher_order', id: orderRef }, {
    campaign: first.campaign,
    codes: vouchers.map((v: any) => v.code),
    qty: vouchers.length,
    amount: paidAmountBaht,
    buyer: first.buyer_email,
    emailed,
    ...meta,
  }).catch(() => null)

  // Tell the house a voucher sold.
  //
  // Until now a sale left a trace in the audit log and nowhere else: money
  // arrived, a stranger held a code against a bed, and the only way anyone
  // found out was by opening Admin → Vouchers and noticing the count had
  // moved. A campaign is worth watching while it runs, and a run of sales —
  // or an hour of silence after the ads went live — is the thing worth
  // knowing within the hour rather than at the end of the week.
  //
  // `emailed` is in the notification because it is the one failure that is
  // invisible to the buyer and to us alike: the money is taken and the codes
  // exist, but nobody can see them. A false here needs a human the same day.
  const codeList = vouchers.map((v: any) => v.code)
  await sendHotelNotification(
    `ขาย Voucher ${first.campaign} · ${vouchers.length} ใบ · ฿${Number(paidAmountBaht).toLocaleString()}`,
    {
      'Voucher': codeList.join(', '),
      'ผู้ซื้อ': first.buyer_name,
      'อีเมล': first.buyer_email,
      'เบอร์โทร': first.buyer_phone || '—',
      'จำนวน': `${vouchers.length} ใบ`,
      'ยอดชำระ': `฿${Number(paidAmountBaht).toLocaleString()}`,
      'เลขคำสั่งซื้อ': orderRef,
      ...(emailed ? {} : { 'อีเมลถึงลูกค้า': '⚠️ ส่งไม่สำเร็จ — ลูกค้ายังไม่เห็นรหัส' }),
    },
    {
      property: prop?.name ?? null,
      banner: emailed
        ? { text: `ขาย Voucher ${vouchers.length} ใบ`, sub: `฿${Number(paidAmountBaht).toLocaleString()} · ส่งรหัสให้ลูกค้าแล้ว`, tone: 'good' }
        : { text: `ขาย Voucher ${vouchers.length} ใบ`, sub: 'ส่งอีเมลรหัสไม่สำเร็จ — ต้องส่งซ้ำจาก Admin → Vouchers', tone: 'warn' },
      push: {
        // A sale is money in, which is what the booking topic already means
        // to whoever subscribed to it.
        topic: 'booking',
        title: `ขาย Voucher ${vouchers.length} ใบ · ฿${Number(paidAmountBaht).toLocaleString()}`,
        body: [
          emailed ? null : '⚠️ อีเมลรหัสส่งไม่สำเร็จ',
          first.buyer_name,
          codeList.join(', '),
        ].filter(Boolean).join(' · '),
        url: '/admin/vouchers',
        propertyId: first.property_id,
        tag: `voucher-sold-${orderRef}`,
      },
    },
  ).catch(e => console.error('[voucher settle] staff notification failed', e))

  return {
    ok: true, alreadySettled: false, orderRef, emailed,
    codes: vouchers.map((v: any) => v.code),
  }
}
