// /api/admin/bookings/[id]/folio — per-booking Cashier / Folio (Phase 1)
// GET    → { transactions, charges_total, settlements_total, balance }
// POST   { kind:'charge', type, amount, description?, posted_date? }
//        { kind:'settlement', type:'cash'|'bank_transfer'|'city_ledger'|'other',
//          amount, slip_url?, note?, posted_date? }
//          → cash/bank settlements also create a Cash Flow (cash_entries) row.
// DELETE ?txn_id=...&reason=...  → take a line off (and its linked Cash Flow
//        row, if any); what it was and why is kept in the activity log and
//        returned as `voided`
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { isOTA } from '@/lib/night-audit'
import { DEFERRED_SETTLEMENT } from '@/lib/folio-settlement'

const CHARGE_TYPES = new Set(['room', 'early_checkin', 'late_checkout', 'extra_bed', 'extra_person', 'cleaning', 'reserved_parking', 'minibar', 'laundry', 'damage', 'misc'])
// 'beam' is money the guest has paid but WE have not received: the gateway
// settles to us on its own payout cycle, exactly like City Ledger credit. It is
// a settlement of the folio, not cash in the bank.
const SETTLE_TYPES = new Set(['cash', 'bank_transfer', 'beam', 'city_ledger', 'other'])
/** Settlement types that are not money in our bank yet. */
const DEFERRED = DEFERRED_SETTLEMENT
const SETTLE_LABEL: Record<string, string> = { cash: 'เงินสด', bank_transfer: 'โอนเข้าบัญชี', beam: 'Beam (รอรับโอน)', city_ledger: 'City Ledger', other: 'อื่นๆ' }
const num = (v: unknown) => Number(v) || 0

// Keep the booking's payment_status / paid_amount in step with the folio so P&L
// (recognises cash when 'paid') and the City Ledger (receivable when not 'paid')
// stay correct — the Cashier is now the single place to record direct payments.
// Only runs when a folio settlement changes, so legacy bookings (no folio) are
// untouched. OTA keeps its paid_online / City-Ledger flow (handled elsewhere).
async function syncBookingPayment(supabase: Awaited<ReturnType<typeof createClient>>, bookingId: string) {
  const { data: b } = await supabase.from('bookings')
    .select('total_amount, booking_source, payment_status, payout_id').eq('id', bookingId).maybeSingle()
  if (!b || isOTA(b.booking_source)) return

  // The money is already in the bank — the folio does not get to say otherwise.
  //
  // These are two different questions. The folio answers "has the guest settled
  // with us"; `paid` answers "has the payout reached our account", which only
  // the City Ledger settlement knows and which stamps a payout_id here.
  //
  // Editing a settled folio recomputed the second answer from the first. A Beam
  // line reads as deferred, so re-adding one after deleting it flipped a banked
  // booking back to paid_online: SANN00243 reappeared in the City Ledger six
  // days after its ฿1,033.95 payout had cleared, one press away from being
  // "received" a second time and double-counting money that arrived once.
  //
  // A booking carrying a payout_id keeps its status. The folio still records
  // what the guest did; it simply stops overwriting what the bank did.
  if (b.payout_id) return
  const { data: setts } = await supabase.from('folio_transactions')
    .select('type, amount').eq('booking_id', bookingId).eq('kind', 'settlement')
  // Money collected into our bank = every settlement except City Ledger.
  const bankPaid = Math.round((setts ?? []).filter(s => !DEFERRED.has(s.type)).reduce((s, x) => s + num(x.amount), 0) * 100) / 100
  // Settled, but by someone who still owes us the money (Beam, City Ledger).
  const deferred = Math.round((setts ?? []).filter(s => DEFERRED.has(s.type)).reduce((s, x) => s + num(x.amount), 0) * 100) / 100
  const total = num(b.total_amount)
  const status = bankPaid >= total - 0.01 && total > 0 ? 'paid'
    : bankPaid > 0 ? 'partial'
    // paid_online, not pending: the guest has paid, and the booking belongs in
    // City Ledger · ค้างรับ until the payout lands.
    : deferred >= total - 0.01 && total > 0 ? 'paid_online'
    : 'pending'
  await supabase.from('bookings').update({
    // "Paid online amount": everything the guest has settled, whether or not it
    // has reached our bank yet — same convention as an OTA booking. What we
    // have actually banked is the `paid` status, not this number.
    paid_amount: Math.min(total || bankPaid + deferred, bankPaid + deferred),
    payment_status: status,
    settled_at: status === 'paid' ? new Date().toISOString() : null,
  }).eq('id', bookingId)
}

async function summary(supabase: Awaited<ReturnType<typeof createClient>>, bookingId: string) {
  const { data } = await supabase.from('folio_transactions')
    .select('id, posted_date, kind, type, description, amount, slip_url, note, cash_entry_id, ref, created_at')
    .eq('booking_id', bookingId)
    .order('posted_date', { ascending: true }).order('created_at', { ascending: true })
  const txns = data ?? []
  // Lines taken off the folio, kept in the activity log with what they were and
  // why — so a correction shows as one, struck through, instead of vanishing.
  const { data: gone } = await supabase.from('staff_activity_log')
    .select('created_at, staff_email, meta').eq('action', 'folio.void')
    .eq('target_type', 'booking').eq('target_id', bookingId)
    .order('created_at', { ascending: true })
  const voided = (gone ?? []).map(v => ({ ...(v.meta as Record<string, unknown>), voided_at: v.created_at, voided_by: v.staff_email }))
  const charges = txns.filter(t => t.kind === 'charge').reduce((s, t) => s + num(t.amount), 0)
  const settlements = txns.filter(t => t.kind === 'settlement').reduce((s, t) => s + num(t.amount), 0)
  return {
    transactions: txns,
    voided,
    charges_total: Math.round(charges * 100) / 100,
    settlements_total: Math.round(settlements * 100) / 100,
    balance: Math.round((charges - settlements) * 100) / 100,
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  return NextResponse.json(await summary(supabase, id))
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const kind = String(body.kind ?? '')
  const type = String(body.type ?? '')
  const amount = Math.round((Number(body.amount) || 0) * 100) / 100
  const postedDate = (String(body.posted_date ?? '').trim()) || undefined
  if (kind !== 'charge' && kind !== 'settlement') return NextResponse.json({ error: 'kind ไม่ถูกต้อง' }, { status: 400 })
  if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })
  if (kind === 'charge' && !CHARGE_TYPES.has(type)) return NextResponse.json({ error: 'ประเภทค่าใช้จ่ายไม่ถูกต้อง' }, { status: 400 })
  if (kind === 'settlement' && !SETTLE_TYPES.has(type)) return NextResponse.json({ error: 'วิธีตัดจ่ายไม่ถูกต้อง' }, { status: 400 })
  if (postedDate && !/^\d{4}-\d{2}-\d{2}$/.test(postedDate)) return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings').select('id, booking_ref, property_id').eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  // Only real money into our bank goes to Cash Flow. Beam and City Ledger are
  // promises, and posting them there would show cash we do not have.
  let cashEntryId: string | null = null
  if (kind === 'settlement' && !DEFERRED.has(type)) {
    const { data: ce, error: ceErr } = await supabase.from('cash_entries').insert({
      property_id: b.property_id || null,
      date: postedDate || new Date().toISOString().slice(0, 10),
      direction: 'in', amount,
      label: `รับชำระ · ${b.booking_ref} · ${SETTLE_LABEL[type]}`,
      note: body.note ? String(body.note).trim() : null,
      booking_id: id,
      slip_url: body.slip_url ? String(body.slip_url) : null,
    }).select('id').single()
    if (ceErr) return NextResponse.json({ error: ceErr.message }, { status: 500 })
    cashEntryId = ce.id
  }

  const { data: txn, error } = await supabase.from('folio_transactions').insert({
    booking_id: id,
    property_id: b.property_id || null,
    ...(postedDate ? { posted_date: postedDate } : {}),
    kind, type,
    description: body.description ? String(body.description).trim() : null,
    amount,
    slip_url: body.slip_url ? String(body.slip_url) : null,
    note: body.note ? String(body.note).trim() : null,
    cash_entry_id: cashEntryId,
  }).select('id').single()
  if (error) {
    if (cashEntryId) await supabase.from('cash_entries').delete().eq('id', cashEntryId) // roll back the cashflow row
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // A settlement changed how much is collected → refresh the booking's payment state.
  if (kind === 'settlement') await syncBookingPayment(supabase, id)

  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'folio.post', { type: 'booking', id }, { kind, type, amount, ref: b.booking_ref })

  return NextResponse.json({ ok: true, id: txn.id, ...(await summary(supabase, id)) })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const txnId = req.nextUrl.searchParams.get('txn_id')
  if (!txnId) return NextResponse.json({ error: 'txn_id required' }, { status: 400 })

  const supabase = await createClient()
  // Why it is coming off. Required: a folio line that disappears without a
  // reason is the first thing anyone asks about when the cash does not add up.
  const reason = (req.nextUrl.searchParams.get('reason') ?? '').trim().slice(0, 200)
  if (!reason) return NextResponse.json({ error: 'กรุณาระบุเหตุผลที่ยกเลิกรายการ' }, { status: 400 })
  const { data: txn } = await supabase.from('folio_transactions')
    .select('id, kind, type, amount, description, posted_date, cash_entry_id').eq('id', txnId).eq('booking_id', id).maybeSingle()
  if (!txn) return NextResponse.json({ error: 'ไม่พบรายการ' }, { status: 404 })

  if (txn.cash_entry_id) await supabase.from('cash_entries').delete().eq('id', txn.cash_entry_id)
  const { error } = await supabase.from('folio_transactions').delete().eq('id', txnId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Removing a settlement changes how much is collected → refresh payment state.
  if (txn.kind === 'settlement') await syncBookingPayment(supabase, id)

  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'folio.void', { type: 'booking', id }, {
    kind: txn.kind, type: txn.type, amount: num(txn.amount), description: txn.description,
    posted_date: txn.posted_date, reason, cash_flow_removed: !!txn.cash_entry_id,
  })

  return NextResponse.json({ ok: true, ...(await summary(supabase, id)) })
}
