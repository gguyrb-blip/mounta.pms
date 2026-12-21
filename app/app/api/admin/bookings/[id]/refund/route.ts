// /api/admin/bookings/[id]/refund — give a guest their money back, and book it.
//
// SANN00697 paid ฿350 through Beam for a male-only dorm bed, turned out to be a
// woman, and was refunded from the company account. There was no way to say so:
// "Refunded" sat in a dropdown with nothing behind it, so the ฿350 that left
// the bank appeared nowhere, and the ฿344.65 Beam still sent three days later
// had no booking left to land on.
//
// How the money went back decides what has to be recorded:
//
//   beam_void      Voided in the Beam dashboard before Beam paid us. No money
//                  moved either way — the booking simply stops expecting a
//                  payout. Only possible while that payout has not arrived.
//
//   bank_transfer  Sent from the company account (cash: from the till). The
//   cash           refund is a Cash Flow entry, money out, tied to the booking.
//                  If the guest had paid through Beam, Beam still sends its net
//                  later, so the booking STAYS on the City Ledger until that
//                  payout is received — and the gap Beam kept is then the
//                  gateway fee, which the accounts book as a cost.
//
// Part of it, too. A partial refund is money back on a sale that still stands
// — a discount, a night cut short, or a cancellation where we keep a fee — so
// what we keep is still revenue. It is written as a negative `refund` line on
// the booking, which lowers the total to what we keep, plus the same Cash Flow
// entry. Only from our own account or the till: Beam cannot void part of a
// charge. Whether the stay goes ahead or ends as a kept-fee cancellation is the
// desk's choice in the dialog; the latter is booked as a no-show, the one
// status that means "no night, money kept" (see the no-show route).
//
// GET  → what the dialog needs: how much was paid, and whether Beam is involved
// POST { method, amount?, date?, note? }   amount below what was paid = partial
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

type Params = { params: Promise<{ id: string }> }
const METHODS = ['beam_void', 'bank_transfer', 'cash'] as const
type Method = typeof METHODS[number]

const METHOD_LABEL: Record<Method, string> = {
  beam_void: 'Void บน Beam',
  bank_transfer: 'โอนจากบัญชีบริษัท',
  cash: 'เงินสด',
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** Did this booking's money come through Beam? A paid intent says so. */
async function paidViaBeam(supabase: any, id: string): Promise<boolean> {
  const { data } = await supabase.from('payment_intents')
    .select('id, booking_id, booking_ids')
    .eq('provider', 'beam').eq('status', 'paid')
    .or(`booking_id.eq.${id},booking_ids.cs.{${id}}`)
    .limit(1)
  return !!data?.length
}

async function load(supabase: any, id: string) {
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, status, payment_status, paid_amount, total_amount, net_amount, payout_id, extra_fees')
    .eq('id', id).maybeSingle()
  if (!b) return null
  // paid_amount is what reached us or the gateway; an older row marked paid
  // without it was paid in full.
  const settled = ['paid', 'paid_online', 'partial'].includes(String(b.payment_status))
  const paid = r2(Number(b.paid_amount) || (b.payment_status === 'paid' || b.payment_status === 'paid_online' ? Number(b.total_amount) || 0 : 0))
  const beam = await paidViaBeam(supabase, id)
  return { b, settled, paid, beam, beamPending: beam && !b.payout_id }
}

export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  const x = await load(supabase, id)
  if (!x) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  return NextResponse.json({
    paid: x.paid,
    refunded: x.b.payment_status === 'refunded',
    beam: x.beam,
    beam_payout_received: x.beam && !!x.b.payout_id,
    can_void: x.beamPending,
  })
}

export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const method = String(body?.method ?? '') as Method
  if (!METHODS.includes(method)) return NextResponse.json({ error: 'เลือกวิธีคืนเงิน' }, { status: 400 })
  const date = String(body?.date ?? '').trim() || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })
  const note = body?.note ? String(body.note).trim() : null

  const supabase = await createClient()
  const x = await load(supabase, id)
  if (!x) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  const { b, paid } = x
  if (b.payment_status === 'refunded') return NextResponse.json({ error: 'การจองนี้คืนเงินไปแล้ว' }, { status: 409 })
  if (!x.settled || !(paid > 0)) return NextResponse.json({ error: 'การจองนี้ยังไม่มียอดที่ชำระ — ไม่มีอะไรให้คืน' }, { status: 400 })

  const asked = body?.amount == null || body.amount === '' ? paid : r2(Number(body.amount))
  if (!(asked > 0)) return NextResponse.json({ error: 'จำนวนเงินที่คืนต้องมากกว่า 0' }, { status: 400 })
  if (asked > paid + 0.005) return NextResponse.json({ error: `คืนได้ไม่เกินยอดที่ชำระ ฿${paid.toLocaleString()}` }, { status: 400 })

  if (asked < paid - 0.005) {
    if (method === 'beam_void') return NextResponse.json({ error: 'Beam void ได้ทั้งรายการเท่านั้น — คืนบางส่วนให้โอนจากบัญชีบริษัทหรือเงินสด' }, { status: 400 })
    const { error: cErr } = await supabase.from('cash_entries').insert({
      property_id: b.property_id || null,
      date, direction: 'out', amount: asked,
      label: `คืนเงินบางส่วน · ${b.booking_ref} · ${METHOD_LABEL[method]}`,
      note, booking_id: id,
    })
    if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })
    // The sale shrinks to what we keep. Net (if a payout already wrote one)
    // shrinks by the same amount, so total − net stays the channel's fee.
    const fees = Array.isArray(b.extra_fees) ? b.extra_fees : []
    const patch: Record<string, unknown> = {
      extra_fees: [...fees, { type: 'refund', label: `คืนเงินบางส่วน ${date}`, amount: -asked }],
      total_amount: r2((Number(b.total_amount) || 0) - asked),
      paid_amount: r2(paid - asked),
    }
    if (b.net_amount != null) patch.net_amount = r2(Number(b.net_amount) - asked)
    const { error } = await supabase.from('bookings').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('booking.refund', { type: 'booking', id }, {
      booking_ref: b.booking_ref, method, amount: asked, partial: true, kept: r2(paid - asked), date, note,
    })
    return NextResponse.json({ ok: true, partial: true, amount: asked, kept: r2(paid - asked), method, beam_payout_pending: false })
  }

  if (method === 'beam_void') {
    if (!x.beam) return NextResponse.json({ error: 'การจองนี้ไม่ได้ชำระผ่าน Beam' }, { status: 400 })
    if (b.payout_id) {
      return NextResponse.json({ error: 'Beam โอนเงินของการจองนี้เข้าบัญชีแล้ว — Void ไม่ได้ ให้เลือกโอนคืนจากบัญชีบริษัท' }, { status: 409 })
    }
    // Nothing reached us and nothing will: no payout to wait for, no fee.
    const { error } = await supabase.from('bookings')
      .update({ payment_status: 'refunded', paid_amount: 0, net_amount: 0, settled_at: null }).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  } else {
    const { error: cErr } = await supabase.from('cash_entries').insert({
      property_id: b.property_id || null,
      date, direction: 'out', amount: paid,
      label: `คืนเงิน · ${b.booking_ref} · ${METHOD_LABEL[method]}`,
      note, booking_id: id,
    })
    if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })
    // paid_amount stays: the money did come in. Revenue goes because the
    // booking is cancelled; the refund itself is the cash entry above.
    const { error } = await supabase.from('bookings').update({ payment_status: 'refunded' }).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await audit('booking.refund', { type: 'booking', id }, {
    booking_ref: b.booking_ref, method, amount: paid, date, note,
    beam: x.beam, beam_payout_pending: method !== 'beam_void' && x.beamPending,
  })

  return NextResponse.json({
    ok: true, amount: paid, method,
    // Tells the desk what still has to happen: Beam's own transfer is coming.
    beam_payout_pending: method !== 'beam_void' && x.beamPending,
  })
}
