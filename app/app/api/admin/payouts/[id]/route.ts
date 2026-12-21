// PATCH  /api/admin/payouts/[id] — correct the date money reached the bank
// DELETE /api/admin/payouts/[id] — undo the receive entirely
//
// Receiving used to be one-way. A payout could be created and never corrected,
// so a date keyed a day out — which is easy, because the statement date is not
// the day you press the button — meant editing the database by hand. Cash Flow
// files by that date, and reconciling against the statement depends on it.
//
// The two operations are deliberately different in weight. Changing the date
// moves one row in Cash Flow and touches nothing about the booking; undoing
// puts the money back into the City Ledger as still-owed. So the date is a
// small correction and the undo is a reversal, and the endpoint keeps them
// apart rather than making the desk delete-and-recreate to fix a typo.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

interface Params { params: Promise<{ id: string }> }

/** The bookings a payout paid for, and the payout itself. */
async function load(supabase: any, id: string) {
  const { data: payout } = await supabase.from('payouts')
    .select('id, payout_date, amount, source, reference, property_id').eq('id', id).maybeSingle()
  if (!payout) return { payout: null, bookings: [] as any[] }
  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, payment_status, net_amount, total_amount').eq('payout_id', id)
  return { payout, bookings: (bookings ?? []) as any[] }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({})) as any
  const date = String(body?.payout_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })
  }

  const supabase = await createClient()
  const { payout, bookings } = await load(supabase, id)
  if (!payout) return NextResponse.json({ error: 'ไม่พบรายการรับเงินนี้' }, { status: 404 })
  if (payout.payout_date === date) {
    return NextResponse.json({ ok: true, action: 'unchanged', payout_date: date })
  }

  const { error } = await supabase.from('payouts').update({ payout_date: date }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('payout.date_changed', { type: 'payout', id }, {
    from: payout.payout_date, to: date, amount: payout.amount,
    booking_refs: bookings.map(b => b.booking_ref),
  }).catch(() => null)

  return NextResponse.json({
    ok: true, action: 'moved', from: payout.payout_date, payout_date: date,
    booking_refs: bookings.map(b => b.booking_ref),
  })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const { id } = await params

  const supabase = await createClient()
  const { payout, bookings } = await load(supabase, id)
  if (!payout) return NextResponse.json({ error: 'ไม่พบรายการรับเงินนี้' }, { status: 404 })

  // Put the bookings back where they were before the button was pressed.
  //
  // Done BEFORE the payout row goes, so a failure here leaves the payout intact
  // and the pair still consistent — the other order would strand bookings
  // pointing at a payout that no longer exists, which is the one state nothing
  // else in the system knows how to read.
  //
  // net_amount is deliberately left alone. Settling only fills it where it was
  // blank, and for an OTA booking it may have been typed off a statement long
  // before this payout existed; clearing it here would destroy a figure this
  // action never created.
  for (const b of bookings) {
    await supabase.from('bookings').update({
      payout_id: null,
      settled_at: null,
      // Back to a receivable: the guest has paid, the money has not reached us.
      payment_status: 'paid_online',
    }).eq('id', b.id)
  }

  const { error } = await supabase.from('payouts').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('payout.deleted', { type: 'payout', id }, {
    payout_date: payout.payout_date, amount: payout.amount, source: payout.source,
    booking_refs: bookings.map(b => b.booking_ref),
  }).catch(() => null)

  return NextResponse.json({
    ok: true, action: 'reversed',
    amount: payout.amount, payout_date: payout.payout_date,
    booking_refs: bookings.map(b => b.booking_ref),
    restored: bookings.length,
  })
}
