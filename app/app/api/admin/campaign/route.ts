// /api/admin/campaign — the owner's control panel for a voucher campaign.
//
// GET   → the stored row as it stands, and what the public page is doing with it
// PATCH → change the price, the window, the weekdays, or close the sale
// POST  → issue vouchers by hand, with no payment link
//
// WHY THIS EXISTS
//
// All of it used to be a constant in lib/vouchers.ts. On 9 Nov 2026 the owner
// wanted to walk buy → pay → redeem with real money before the launch, and the
// only way through was to edit a date in TypeScript, commit, push, wait for a
// build — then do the whole thing again in reverse. Two deployments to move one
// day, with the sale genuinely open to the public in between.
//
// WHAT A CHANGE HERE CANNOT DO
//
// It cannot alter a voucher already sold. stay_dows, surcharge_dows,
// surcharge_amount and expires_on are copied onto each voucher row at purchase,
// so the terms travel with the thing that was bought. That is what let
// SV-7FPN-A8DY keep its Friday after the weekend surcharge was withdrawn from
// the campaign hours later. Editing the campaign decides what the NEXT buyer
// gets and nothing else — which is the only honest way to let a price be
// edited at all.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { beamEnabled } from '@/lib/payments/beam'
import {
  loadCampaign, forgetCampaign, campaignFallback, uniqueCode, bkkDate, newOrderRef,
  type Voucher,
} from '@/lib/vouchers'
import { sendVoucherPurchasedEmail, redeemUrl } from '@/lib/email-voucher'
import { BRAND_NAME } from '@/lib/brand'

/* eslint-disable @typescript-eslint/no-explicit-any */

const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const dows = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.map(Number).filter(n => n >= 1 && n <= 7))].sort() : null

export async function GET() {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const supabase = await createClient()
  const fallback = campaignFallback()

  const { data: row, error } = await supabase.from('campaigns')
    .select('*').eq('key', fallback.key).maybeSingle()

  // Migration 090 not run, or the row deleted: the application is running on
  // the shipped constant and editing is impossible until the table exists.
  // Said plainly rather than showing an editable form that silently discards
  // every save.
  const stored = !error && !!row
  const C = await loadCampaign(supabase)
  const today = bkkDate()

  return NextResponse.json({
    stored,
    needsMigration: !!error,
    campaign: C,
    today,
    // What the landing page is showing right now, for the same reasons the
    // public GET gives four kinds of "no".
    live: {
      open: C.enabled && today >= C.salesOpenAt && today <= C.salesCloseAt && beamEnabled(),
      reason: !C.enabled ? 'paused'
        : !beamEnabled() ? 'payments_off'
        : today < C.salesOpenAt ? 'not_started'
        : today > C.salesCloseAt ? 'sales_closed' : null,
      paymentsConfigured: beamEnabled(),
    },
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const staff = await getCurrentStaff().catch(() => null)
  const body = await req.json().catch(() => null) as any
  if (!body) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const key = String(body.key ?? campaignFallback().key)
  const { data: before, error: readErr } = await supabase.from('campaigns')
    .select('*').eq('key', key).maybeSingle()
  if (readErr) {
    return NextResponse.json({ error: 'ยังไม่ได้รัน migration 090' }, { status: 503 })
  }
  if (!before) return NextResponse.json({ error: 'ไม่พบแคมเปญนี้' }, { status: 404 })

  const patch: Record<string, unknown> = {}

  // ── the master switch ───────────────────────────────────────────────
  // Its own field, deliberately. Closing a sale by dragging sales_close_at
  // into the past loses the real window and whoever reopens it has to
  // remember what the dates were.
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled

  if (body.name !== undefined) {
    const name = String(body.name).trim()
    if (!name) return NextResponse.json({ error: 'ชื่อแคมเปญว่างไม่ได้' }, { status: 400 })
    patch.name = name
  }

  // ── money ───────────────────────────────────────────────────────────
  if (body.price !== undefined) {
    const n = Number(body.price)
    if (!(n > 0 && n <= 100_000)) return NextResponse.json({ error: 'ราคาไม่ถูกต้อง' }, { status: 400 })
    patch.price = n
  }
  if (body.faceValue !== undefined) {
    const n = Number(body.faceValue)
    if (!(n > 0 && n <= 100_000)) return NextResponse.json({ error: 'ราคาปกติไม่ถูกต้อง' }, { status: 400 })
    patch.face_value = n
  }
  if (body.surcharge !== undefined) {
    const n = Number(body.surcharge)
    if (!(n >= 0 && n <= 100_000)) return NextResponse.json({ error: 'ค่าส่วนต่างไม่ถูกต้อง' }, { status: 400 })
    patch.surcharge_amount = n
  }

  // The offer must still BE an offer. A voucher that costs more than the rate
  // it stands in for is not a promotion, it is a complaint waiting to happen,
  // and the landing page prints the saving as a badge.
  const price = patch.price !== undefined ? Number(patch.price) : Number(before.price)
  const face  = patch.face_value !== undefined ? Number(patch.face_value) : Number(before.face_value)
  if (price >= face) {
    return NextResponse.json(
      { error: `ราคาขาย (฿${price}) ต้องต่ำกว่าราคาปกติ (฿${face})` }, { status: 400 })
  }

  // ── dates ───────────────────────────────────────────────────────────
  for (const [k, col] of [
    ['salesOpenAt', 'sales_open_at'], ['salesCloseAt', 'sales_close_at'], ['expiresOn', 'expires_on'],
  ] as const) {
    if (body[k] === undefined) continue
    if (!isDate(body[k])) return NextResponse.json({ error: `วันที่ ${k} ไม่ถูกต้อง` }, { status: 400 })
    patch[col] = body[k]
  }
  const openAt  = String(patch.sales_open_at  ?? before.sales_open_at).slice(0, 10)
  const closeAt = String(patch.sales_close_at ?? before.sales_close_at).slice(0, 10)
  const expires = String(patch.expires_on     ?? before.expires_on).slice(0, 10)
  if (closeAt < openAt) {
    return NextResponse.json({ error: 'วันปิดขายต้องไม่ก่อนวันเปิดขาย' }, { status: 400 })
  }
  // A voucher that expires before the sale ends is one somebody can buy on the
  // last day and never be able to use.
  if (expires < closeAt) {
    return NextResponse.json(
      { error: 'วันหมดอายุต้องไม่ก่อนวันปิดขาย — ไม่งั้นคนที่ซื้อวันสุดท้ายใช้ไม่ได้' }, { status: 400 })
  }

  // ── which nights ────────────────────────────────────────────────────
  if (body.stayDows !== undefined) {
    const d = dows(body.stayDows)
    if (!d?.length) return NextResponse.json({ error: 'ต้องเลือกวันที่เข้าพักได้อย่างน้อย 1 วัน' }, { status: 400 })
    patch.stay_dows = d
  }
  if (body.surchargeDows !== undefined) {
    const d = dows(body.surchargeDows)
    if (!d) return NextResponse.json({ error: 'วันที่จ่ายเพิ่มไม่ถูกต้อง' }, { status: 400 })
    patch.surcharge_dows = d
  }
  // The two sets decide the same question — may a stay begin on this weekday —
  // and a weekday in both would be free and surcharged at once. Checked here
  // because the redeem page reads stay_dows first and would quietly let the
  // surcharge go uncollected.
  const stay = (patch.stay_dows ?? before.stay_dows ?? []) as number[]
  const extra = (patch.surcharge_dows ?? before.surcharge_dows ?? []) as number[]
  const clash = extra.filter(d => stay.includes(d))
  if (clash.length) {
    return NextResponse.json(
      { error: `วัน ${clash.join(', ')} อยู่ทั้งในวันที่เข้าพักได้และวันที่จ่ายเพิ่ม — เลือกอย่างใดอย่างหนึ่ง` },
      { status: 400 })
  }
  const surcharge = patch.surcharge_amount !== undefined
    ? Number(patch.surcharge_amount) : Number(before.surcharge_amount)
  if (extra.length && surcharge <= 0) {
    return NextResponse.json({ error: 'เลือกวันที่จ่ายเพิ่มแล้ว ต้องกำหนดจำนวนเงินด้วย' }, { status: 400 })
  }

  if (body.maxPerOrder !== undefined) {
    const n = Math.floor(Number(body.maxPerOrder))
    if (!(n >= 1 && n <= 50)) return NextResponse.json({ error: 'จำนวนต่อคำสั่งซื้อต้องอยู่ระหว่าง 1–50' }, { status: 400 })
    patch.max_per_order = n
  }

  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: 'ไม่มีอะไรเปลี่ยน' }, { status: 400 })
  }

  patch.updated_at = new Date().toISOString()
  const { data: after, error } = await supabase.from('campaigns')
    .update(patch).eq('key', key).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The loader holds the row for ten seconds. Dropped here so the owner sees
  // "closed" on the public page while they are still looking at this one.
  forgetCampaign()

  // Only the fields that actually moved, with both values. A price change is
  // the kind of thing somebody asks about three weeks later.
  const changed = Object.fromEntries(
    Object.keys(patch).filter(k => k !== 'updated_at')
      .map(k => [k, { from: (before as any)[k], to: (after as any)[k] }]))
  await audit('campaign.updated', { type: 'campaign', id: key }, {
    by: staff?.full_name ?? null, changed,
  }).catch(() => null)

  return NextResponse.json({ ok: true, campaign: await loadCampaign(supabase, key), changed })
}

/**
 * Issue vouchers by hand — no payment link, no Beam, active immediately.
 *
 * For the cases a public buy button cannot cover: a guest paying cash at the
 * desk, a complimentary night for a bad stay, a giveaway. `pricePaid` is what
 * was ACTUALLY received, which for a comp is zero — the vouchers page reads it
 * as both cash taken and liability held, and putting ฿299 against a voucher
 * nobody paid for would invent revenue and a debt in the same stroke.
 *
 * It sends the same email the webhook sends a buyer, because the email IS the
 * voucher; an issued code nobody was told about is a code nobody can use.
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission('bookings'); if (guard) return guard
  const staff = await getCurrentStaff().catch(() => null)
  const body = await req.json().catch(() => null) as any
  if (!body) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const C = await loadCampaign(supabase, String(body.key ?? campaignFallback().key))

  const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
  const email = String(body.email ?? '').trim().toLowerCase()
  const phone = String(body.phone ?? '').replace(/\D/g, '')
  const qty = Math.floor(Number(body.qty) || 0)
  const note = String(body.note ?? '').trim()
  const pricePaid = body.pricePaid === undefined ? 0 : Number(body.pricePaid)

  if (!name) return NextResponse.json({ error: 'กรุณากรอกชื่อผู้ถือ Voucher' }, { status: 400 })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: 'รูปแบบอีเมลไม่ถูกต้อง' }, { status: 400 })
  }
  // A quantity box with no ceiling is a way to issue two thousand free nights
  // by holding a key down. Lower than the public limit on purpose: this path
  // takes no money, so a mistake here has nothing to reverse it.
  if (!(qty >= 1 && qty <= 20)) {
    return NextResponse.json({ error: 'ออกได้ครั้งละ 1–20 ใบ' }, { status: 400 })
  }
  if (!(pricePaid >= 0 && pricePaid <= 100_000)) {
    return NextResponse.json({ error: 'จำนวนเงินไม่ถูกต้อง' }, { status: 400 })
  }
  // Said out loud, because a free voucher is a cost with nothing to show for
  // it in any report unless somebody wrote down why.
  if (!note) {
    return NextResponse.json({ error: 'กรุณาระบุเหตุผล เช่น "ชดเชยห้องเสียงดัง" หรือ "ขายหน้าเคาน์เตอร์ เงินสด"' }, { status: 400 })
  }

  const { data: prop } = await supabase.from('properties')
    .select('id, name, check_in_time, check_out_time').eq('slug', C.propertySlug).maybeSingle()
  if (!prop) return NextResponse.json({ error: 'ไม่พบที่พักของแคมเปญนี้' }, { status: 500 })

  const { data: dorm } = await supabase.from('rooms')
    .select('id').eq('property_id', prop.id).eq('type', 'male_dorm').eq('active', true).maybeSingle()

  const orderRef = newOrderRef()
  const codes: string[] = []
  for (let i = 0; i < qty; i++) codes.push(await uniqueCode(supabase))

  const now = new Date().toISOString()
  const { data: rows, error } = await supabase.from('vouchers').insert(
    codes.map(code => ({
      code,
      campaign: C.key,
      property_id: prop.id,
      room_id: dorm?.id ?? null,
      nights: 1,
      beds: 1,
      face_value: C.faceValue,
      price_paid: pricePaid,
      buyer_name: name,
      buyer_email: email,
      buyer_phone: phone || null,
      order_ref: orderRef,
      payment_intent_id: null,
      // Active, not pending: there is no webhook coming to turn it on. This
      // is the one path that may do that, and it is why the route requires a
      // signed-in member of staff and writes an audit line with their name.
      status: 'active',
      paid_at: now,
      expires_on: C.expiresOn,
      // The terms travel with the voucher, exactly as they do for a purchase.
      stay_dows: C.stayDows,
      surcharge_dows: C.surchargeDows,
      surcharge_amount: C.surcharge,
      note: `ออกโดย ${staff?.full_name ?? 'admin'} · ${note}`,
    }))).select()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const issued = (rows ?? []) as Voucher[]
  let emailed = false, emailError: string | null = null
  const r = await sendVoucherPurchasedEmail({
    to: email,
    buyerName: name,
    vouchers: issued.map(x => ({ code: x.code, nights: x.nights, beds: x.beds, price_paid: x.price_paid })),
    orderRef,
    totalPaid: pricePaid * qty,
    faceValue: C.faceValue,
    propertyName: prop.name ?? `${BRAND_NAME}`,
    expiresOn: C.expiresOn,
    stayDows: C.stayDows,
    paidAt: new Date(),
    redeemUrlFor: redeemUrl,
    checkInTime: prop.check_in_time ?? null,
    checkOutTime: prop.check_out_time ?? null,
  }).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : 'send failed' } as any))

  const res = r as { skipped?: boolean; ok?: boolean; error?: string }
  if (res?.ok) emailed = true
  else emailError = res?.skipped ? 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' : (res?.error ?? 'ส่งอีเมลไม่สำเร็จ')

  // The vouchers are kept even when the email fails. They exist, they are
  // active, and deleting them to make this call look clean would destroy codes
  // that Admin → Vouchers can resend in one press.
  await audit('voucher.issued', { type: 'voucher_order', id: orderRef }, {
    by: staff?.full_name ?? null, campaign: C.key, qty,
    codes: issued.map(v => v.code), to: email,
    price_paid: pricePaid, complimentary: pricePaid === 0, note, emailed,
  }).catch(() => null)

  return NextResponse.json({
    ok: true, orderRef, qty, emailed, emailError,
    codes: issued.map(v => v.code),
  })
}
