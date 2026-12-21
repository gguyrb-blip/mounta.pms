// POST /api/public/voucher — buy 11.11 vouchers.
//
// { name, email, phone, qty } → { payUrl, orderRef }
//
// Unauthenticated, because the buyer is a stranger on the marketing site. What
// an open endpoint can do here is bounded: it creates `pending` rows and a Beam
// link, and a pending voucher is worth nothing. The code is issued, emailed and
// made usable only by the webhook, after Beam says the money arrived.
//
// PROMPTPAY ONLY, and this is the reason: the voucher sells at ฿299 against a
// ฿350 rate, so the ฿51 of margin is the whole promotion. A card fee of around
// 3.65% plus VAT on ฿299 is roughly ฿11.7 — a fifth of it — while PromptPay
// costs nothing. The owner would rather not offer a button that quietly takes
// that, so this link asks Beam for qrPromptPay alone. Ordinary bookings are
// untouched and still offer every method.
//
// GET → whether the campaign is open, for the landing page to read.
import { NextRequest } from 'next/server'
import { corsJson, preflight } from '@/lib/cors'
import { createClient } from '@/lib/supabase/server'
import { createPaymentLink, beamEnabled } from '@/lib/payments/beam'
import {
  loadCampaign, newOrderRef, uniqueCode, bkkDate, thb, thDate,
} from '@/lib/vouchers'
import { audit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')

const mailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)
/** Ten digits beginning 0, however it was typed or pasted. */
const telDigits = (v: string) => {
  const d = v.replace(/\D/g, '')
  return d.startsWith('66') ? '0' + d.slice(2) : d
}

/* The marketing site is on sannstay.com and this API on app.sannstay.com, so
 * every call here is cross-origin and the browser asks permission first.
 * Without this the buy button fails silently in the console. */
export async function OPTIONS(req: NextRequest) { return preflight(req) }

export async function GET(req: NextRequest) {
  // The campaign now comes from the database (migration 090) so the owner can
  // move a date or close the sale without a deployment, and falls back to the
  // shipped constant when that row is missing.
  const supabase = await createClient()
  const C = await loadCampaign(supabase)
  const today = bkkDate()
  const notYet = today < C.salesOpenAt
  const over = today > C.salesCloseAt
  return corsJson(req, {
    campaign: C.key,
    name: C.name,
    open: C.enabled && !notYet && !over && beamEnabled(),
    // Four kinds of "no", because the page says four different things: the
    // owner has switched it off, come back on the 10th, you have missed it,
    // or we are broken.
    reason: !C.enabled ? 'paused'
      : !beamEnabled() ? 'payments_off'
      : notYet ? 'not_started'
      : over ? 'sales_closed' : null,
    today,
    opensOn: C.salesOpenAt,
    closesOn: C.salesCloseAt,
    price: C.price,
    faceValue: C.faceValue,
    expiresOn: C.expiresOn,
    stayDows: C.stayDows,
    maxPerOrder: C.maxPerOrder,
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return corsJson(req, { error: 'ข้อมูลไม่ถูกต้อง' }, 400)

  // Checked here as well as in the browser: a clock in a browser is a
  // suggestion, and this one decides whether money changes hands.
  const today = bkkDate()
  // Every gate below reads the owner's row, so the client is made first. The
  // window is checked HERE as well as on the GET that draws the button: the
  // button is a courtesy to the person looking at it, and this is the thing
  // that actually decides whether money may be taken.
  const supabase = await createClient()
  const C = await loadCampaign(supabase)

  if (!C.enabled) {
    return corsJson(req, { error: 'โปรโมชั่นนี้ปิดรับชั่วคราว' }, 423)
  }
  if (today < C.salesOpenAt) {
    return corsJson(req, { error: `โปรโมชั่นนี้เริ่มขาย ${thDate(C.salesOpenAt)}` }, 425)
  }
  if (today > C.salesCloseAt) {
    return corsJson(req, { error: 'โปรโมชั่นนี้ปิดการขายแล้ว' }, 410)
  }
  if (!beamEnabled()) {
    return corsJson(req, { error: 'ระบบชำระเงินยังไม่พร้อมใช้งาน' }, 503)
  }

  // ── the buyer ──────────────────────────────────────────────────────
  // Validated here as well as in the browser: the browser's check is a
  // courtesy to the person typing, not a guarantee to us.
  const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
  const email = String(body.email ?? '').trim().toLowerCase()
  const phone = telDigits(String(body.phone ?? ''))

  if (name.split(' ').filter(Boolean).length < 2) {
    return corsJson(req, { error: 'กรุณากรอกทั้งชื่อและนามสกุล' }, 400)
  }
  if (!mailOk(email)) {
    return corsJson(req, { error: 'รูปแบบอีเมลไม่ถูกต้อง' }, 400)
  }
  if (phone.length !== 10 || !phone.startsWith('0')) {
    return corsJson(req, { error: 'เบอร์โทรศัพท์ไม่ถูกต้อง' }, 400)
  }

  const qty = Math.floor(Number(body.qty) || 0)
  if (!(qty >= 1 && qty <= C.maxPerOrder)) {
    return corsJson(req,
      { error: `สั่งซื้อได้ครั้งละ 1–${C.maxPerOrder} ใบ` }, 400)
  }

  // ── what is being sold ─────────────────────────────────────────────
  // Read from the database, not hard-coded: the voucher buys a bed in a
  // specific room at a specific property, and if that room is ever renamed or
  // replaced the campaign constant should not be the thing that decides.
  const { data: prop } = await supabase.from('properties')
    .select('id, name').eq('slug', C.propertySlug).maybeSingle()
  if (!prop) {
    console.error('[voucher] campaign property missing:', C.propertySlug)
    return corsJson(req, { error: 'ระบบขัดข้อง กรุณาลองใหม่' }, 500)
  }
  const { data: dorm } = await supabase.from('rooms')
    .select('id, room_number').eq('property_id', prop.id)
    .eq('type', 'male_dorm').eq('active', true).maybeSingle()

  const amount = C.price * qty
  const orderRef = newOrderRef()

  // ── the intent ─────────────────────────────────────────────────────
  // purpose 'voucher' and booking_id null: the Beam webhook keys off this to
  // know it is settling vouchers, not a stay. settleIntent() would otherwise
  // find no bookings and do nothing.
  const { data: intent, error: intentErr } = await supabase.from('payment_intents')
    .insert({
      booking_id: null,
      property_id: prop.id,
      provider: 'beam',
      purpose: 'voucher',
      partner_txn_ref: orderRef,
      amount,
      status: 'pending',
    }).select('id').single()
  if (intentErr || !intent) {
    console.error('[voucher] intent insert failed', intentErr)
    return corsJson(req, { error: 'สร้างรายการชำระเงินไม่สำเร็จ' }, 500)
  }

  // ── the vouchers, still pending ────────────────────────────────────
  // Rows first, link second. A row with no link is an abandoned basket that
  // costs nothing; a paid link with no rows is money taken for nothing, and
  // the webhook would have nothing to mark.
  const codes: string[] = []
  for (let i = 0; i < qty; i++) codes.push(await uniqueCode(supabase))

  const { error: vErr } = await supabase.from('vouchers').insert(
    codes.map(code => ({
      code,
      campaign: C.key,
      property_id: prop.id,
      room_id: dorm?.id ?? null,
      nights: 1,
      beds: 1,
      face_value: C.faceValue,
      price_paid: C.price,
      buyer_name: name,
      buyer_email: email,
      buyer_phone: phone,
      order_ref: orderRef,
      payment_intent_id: intent.id,
      status: 'pending',
      expires_on: C.expiresOn,
      // All three rules travel WITH the voucher, never looked up again
      // at redemption: a voucher is a promise made on the day it was sold, and
      // the next campaign must not be able to change what this buyer was told.
      //
      // Leaving the surcharge pair out was a real bug, not a tidy default. The
      // columns default to '{}' and 0, so the first voucher sold after the
      // weekend rule shipped (SV-G36S-AMWS, 9 Nov 2026) could not be used on a
      // Friday or Saturday at ANY price, while the page that sold it promised
      // those nights for 30 baht more.
      stay_dows: C.stayDows,
      surcharge_dows: C.surchargeDows,
      surcharge_amount: C.surcharge,
    })))
  if (vErr) {
    console.error('[voucher] insert failed', vErr)
    await supabase.from('payment_intents').delete().eq('id', intent.id)
    return corsJson(req, { error: 'สร้าง Voucher ไม่สำเร็จ' }, 500)
  }

  // ── the payment link ───────────────────────────────────────────────
  // All of them up to three, then the first two and a count — the same rule
  // lib/payments/booking-link uses for booking refs, because a receipt line
  // with ten codes on it is a receipt line nobody reads.
  const codeList = codes.length <= 3
    ? codes.join(' + ')
    : `${codes.slice(0, 2).join(' + ')} +${codes.length - 2} more`

  const link = await createPaymentLink({
    amountBaht: amount,
    referenceId: orderRef,
    // The order reference goes in the DESCRIPTION, not only in referenceId.
    //
    // referenceId was already being sent and Beam keeps it, but neither the
    // buyer's receipt nor the settlement line prints it — the receipt shows
    // Beam's own payment and transaction ids, which exist nowhere in our
    // database. So two people buying one voucher on the same day produced two
    // identical ฿299 lines with nothing to tell them apart, and reconciling a
    // payout meant guessing by timestamp.
    //
    // orderRef is the join: every voucher row carries it in `order_ref`.
    //
    // The CODES go in too, the same way lib/payments/booking-link names every
    // booking a link is paying for. orderRef is ours; the code is the thing
    // the buyer was emailed and the only identifier anyone says out loud, so
    // a desk matching a Beam line to "the SV-G36S-AMWS one" can do it without
    // a second lookup. Same truncation rule as bookings, because ten codes
    // would not fit on a receipt line.
    description: `${C.name} · ${codeList} · ${orderRef}`,
    internalNote: `${C.key} voucher × ${qty} · ${name} · ${email} · ${orderRef} · ${codes.join(', ')}`,
    redirectUrl: `${SITE}/1111/thanks?ref=${encodeURIComponent(orderRef)}`,
    // The whole point. See the note at the top of this file.
    methods: ['qrPromptPay'],
    // One line per voucher, NAMED with its code, so the Beam dashboard and the
    // buyer's own receipt show exactly which vouchers this payment bought
    // rather than a single opaque total.
    //
    // The codes are visible before the money arrives, which is safe: a voucher
    // is created `pending` and redemption requires `active`, a state only the
    // payment webhook can set. A code read off an unpaid page opens nothing.
    // What it does buy is a second copy of the codes, on a page the buyer
    // keeps, for the day the confirmation email goes to spam.
    items: codes.map(code => ({
      name: `Voucher เตียงดอร์ม 1 คืน · ${code}`,
      amountBaht: C.price,
    })),
    // A voucher link is for paying now; an abandoned one should not sit around
    // claimable for a day.
    expiresAt: new Date(Date.now() + 60 * 60_000),
  })

  if (!link.ok) {
    console.error('[voucher] beam link failed', link.error)
    // The pending rows are harmless, but leaving them makes the admin list
    // read as sales that never happened.
    await supabase.from('vouchers').delete().eq('order_ref', orderRef)
    await supabase.from('payment_intents').delete().eq('id', intent.id)
    return corsJson(req, { error: 'สร้างลิงก์ชำระเงินไม่สำเร็จ กรุณาลองใหม่' }, 502)
  }

  await supabase.from('payment_intents')
    .update({ provider_ref: link.data.paymentLinkId, checkout_url: link.data.url })
    .eq('id', intent.id)
    .then(() => null, () => null)

  await audit('voucher.purchase_started', { type: 'voucher_order', id: orderRef }, {
    campaign: C.key, qty, amount: thb(amount),
    buyer: email, property: prop.name,
    methods: link.data.methods,
  }).catch(() => null)

  // ── who sent them here ─────────────────────────────────────────────
  // `e` is a marketing-email recipient token, carried from /r/<token> into
  // /1111?e=<token> and posted back with the order. It is the only link
  // between "we mailed 192 people" and "this is what the mail earned".
  //
  // Best-effort on purpose, and deliberately not a gate: a bad token, a
  // missing table, a recipient who forwarded the mail to a friend — none of
  // those may stop somebody paying. A lost statistic costs nothing; a refused
  // sale costs ฿299.
  //
  // `converted_at` is stamped here, when the ORDER is placed, not when the
  // money lands. The dashboard separates the two by looking at the voucher's
  // own status, so an abandoned QR code never reads as a sale.
  const emailToken = String(body.e ?? '').trim()
  if (/^[0-9a-f]{20,64}$/i.test(emailToken)) {
    await supabase.from('email_recipients')
      .update({ converted_at: new Date().toISOString(), order_ref: orderRef })
      .eq('token', emailToken)
      .is('converted_at', null)   // keep the FIRST order they placed
      .then(() => null, () => null)
  }

  return corsJson(req, {
    ok: true,
    orderRef,
    qty,
    amount,
    payUrl: link.data.url,
    // Said back so the page can show it: if Beam ever refuses PromptPay the
    // buyer should not be told "PromptPay" while looking at a card form.
    methods: link.data.methods ?? ['qrPromptPay'],
  })
}
