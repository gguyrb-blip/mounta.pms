// POST /api/admin/bookings/[id]/payment — record money received into our bank for
// this booking (full payment or a deposit). Creates a cashflow transaction (money
// in, with optional slip + note) AND updates the booking's paid_amount + status:
//   paid_amount + amount ≥ total → 'paid' (settled_at set)   ·   otherwise → 'partial'
// Body: { amount, date?, note?, slip_url? }
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'

const SRC_LABEL: Record<string, string> = {
  direct: 'Direct', walk_in: 'Walk-in', line_oa: 'LINE OA', travel_agent: 'Travel agent',
  airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda', trip_com: 'Trip.com',
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const amount = Math.round((Number(body.amount) || 0) * 100) / 100
  const date = (String(body.date ?? '').trim()) || new Date().toISOString().slice(0, 10)
  if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const { data: b, error: bErr } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, booking_source, total_amount, paid_amount').eq('id', id).maybeSingle()
  if (bErr || !b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const total = Number(b.total_amount) || 0
  const newPaid = Math.round(((Number(b.paid_amount) || 0) + amount) * 100) / 100
  const fullyPaid = total > 0 && newPaid >= total - 0.01
  const srcLabel = SRC_LABEL[b.booking_source] ?? (b.booking_source || 'Direct')

  // 1) Cashflow entry (money in), tied to this booking + slip.
  const { error: cErr } = await supabase.from('cash_entries').insert({
    property_id: b.property_id || null,
    date, direction: 'in', amount,
    label: `รับชำระ · ${b.booking_ref}${fullyPaid ? '' : ' (มัดจำ)'} · ${srcLabel}`,
    note: body.note ? String(body.note).trim() : null,
    booking_id: id,
    slip_url: body.slip_url ? String(body.slip_url) : null,
  })
  if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })

  // 2) Update the booking's payment state.
  const { error: uErr } = await supabase.from('bookings').update({
    paid_amount: newPaid,
    payment_status: fullyPaid ? 'paid' : 'partial',
    settled_at: fullyPaid ? new Date().toISOString() : null,
  }).eq('id', id)
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 500 })

  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'booking.payment', { type: 'booking', id },
    { amount, paid_amount: newPaid, status: fullyPaid ? 'paid' : 'partial', booking_ref: b.booking_ref })

  return NextResponse.json({
    ok: true,
    paid_amount: newPaid,
    payment_status: fullyPaid ? 'paid' : 'partial',
    remaining: Math.max(0, Math.round((total - newPaid) * 100) / 100),
  })
}
