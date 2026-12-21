// /api/admin/cashflow — bank cash-flow ledger (staff-auth)
// Combines payouts (money in) + expenses (money out) + manual cash_entries into
// one chronological ledger with a running balance, so the system balance can be
// reconciled against the real bank statement.
// GET    ?property_id=&month=YYYY-MM
// POST   { property_id, date, direction:'in'|'out', amount, label?, note? }  → manual entry
// DELETE ?id=...                                                             → manual entry
// POST   { deposit: true, property_id, date, amount, note? }                  → cash to the bank
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { EXPENSE_LABEL } from '@/lib/expense-categories'
import { cashOnHand, DEPOSIT_LABEL, CASH_SUFFIX } from '@/lib/cash-on-hand'

const num = (v: unknown) => Number(v) || 0
const monthBounds = (ym: string) => {
  const start = `${ym}-01`
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0))
  return { start, end: d.toISOString().slice(0, 10) }
}
const SRC: Record<string, string> = {
  direct: 'Direct', airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda',
  trip_com: 'Trip.com', line_oa: 'LINE OA', walk_in: 'Walk-in', travel_agent: 'Travel agent', other: 'Other',
}
const CAT = EXPENSE_LABEL

interface Move { date: string; kind: 'payout' | 'expense' | 'manual'; label: string; sub: string | null; inAmt: number; outAmt: number; id: string; booking_id: string | null; slip_url?: string | null; deletable: boolean }

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const month = url.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  const { start: mStart, end: mEnd } = monthBounds(month)
  const today = new Date().toISOString().slice(0, 10)

  const supabase = await createClient()

  let pq = supabase.from('payouts').select('id, payout_date, amount, source, reference')
  let eq = supabase.from('expenses').select('id, date, amount, category, note, booking_id, paid_by')
  let mq = supabase.from('cash_entries').select('id, date, direction, amount, label, note, director, booking_id, slip_url')
  if (propertyId) { pq = pq.eq('property_id', propertyId); eq = eq.eq('property_id', propertyId); mq = mq.eq('property_id', propertyId) }
  const [{ data: payouts }, { data: expenses }, { data: manual }] = await Promise.all([pq, eq, mq])

  // Which bookings each payout paid for.
  //
  // A payout lands on the statement date, not the day it was keyed — one
  // entered today for money that arrived on the 29th files itself mid-month,
  // which is correct and also exactly where nobody looks for it. Without the
  // reference there is nothing on the row to search for, so reconciling against
  // the bank means opening payouts one at a time.
  //
  // Read from bookings.payout_id rather than from payouts.reference, which
  // belongs to the bank/OTA ("Payout ID 010644784417") and is not ours to
  // overwrite — and this way every payout ever recorded gains its refs without
  // touching a single stored row.
  const refsByPayout = new Map<string, string[]>()
  const payoutIds = (payouts ?? []).map(p => p.id)
  if (payoutIds.length) {
    const { data: paidFor } = await supabase.from('bookings')
      .select('booking_ref, payout_id').in('payout_id', payoutIds)
    for (const b of paidFor ?? []) {
      if (!b.payout_id) continue
      const list = refsByPayout.get(b.payout_id) ?? []
      list.push(b.booking_ref)
      refsByPayout.set(b.payout_id, list)
    }
  }
  /** "SANN00281" · "SANN00239 + SANN00240 + SANN00243" · 8 refs → "…+5 อื่น ๆ". */
  const refLabel = (id: string): string | null => {
    const refs = (refsByPayout.get(id) ?? []).sort()
    if (!refs.length) return null
    return refs.length <= 3 ? refs.join(' + ') : `${refs.slice(0, 3).join(' + ')} +${refs.length - 3} อื่น ๆ`
  }

  const moves: Move[] = []
  for (const p of payouts ?? []) {
    const refs = refLabel(p.id)
    moves.push({
      date: p.payout_date, kind: 'payout',
      label: `รับชำระ · ${SRC[p.source || 'other'] ?? p.source ?? '—'}${refs ? ` · ${refs}` : ''}`,
      // The bank's own reference stays visible beside ours when there is one.
      sub: [refs, p.reference].filter(Boolean).join(' · ') || null,
      inAmt: num(p.amount), outAmt: 0, id: p.id, booking_id: null, deletable: false,
    })
  }
  for (const e of expenses ?? [])
    // Director-paid expenses never touched the bank → not a bank movement.
    if (!e.paid_by || e.paid_by === 'bank')
      moves.push({ date: e.date, kind: 'expense', label: CAT[e.category] ?? e.category, sub: e.note, inAmt: 0, outAmt: num(e.amount), id: e.id, booking_id: e.booking_id, deletable: false })
  for (const m of manual ?? [])
    // Booking-linked entries (deposits/payments) are managed from the booking, so
    // they're not freely deletable here — otherwise the booking's paid_amount drifts.
    moves.push({ date: m.date, kind: 'manual', label: m.label || (m.direction === 'in' ? 'เงินเข้า' : 'เงินออก'), sub: m.note, inAmt: m.direction === 'in' ? num(m.amount) : 0, outAmt: m.direction === 'out' ? num(m.amount) : 0, id: m.id, booking_id: m.booking_id ?? null, slip_url: m.slip_url ?? null, deletable: !m.booking_id })

  // ── Director payable (กรรมการสำรองจ่าย) — what the company still owes each
  // director: expenses they fronted minus reimbursements paid back to them.
  const dp: Record<string, number> = {}
  for (const e of expenses ?? []) if (e.paid_by && e.paid_by !== 'bank') dp[e.paid_by] = (dp[e.paid_by] || 0) + num(e.amount)
  for (const m of manual ?? []) if (m.director && m.direction === 'out') dp[m.director] = (dp[m.director] || 0) - num(m.amount)
  const director_payable = Object.entries(dp)
    .map(([director, amount]) => ({ director, amount: Math.round(amount * 100) / 100 }))
    .filter(d => Math.abs(d.amount) > 0.005)

  const net = (m: Move) => m.inAmt - m.outAmt
  // opening balance = everything before this month
  const opening = moves.filter(m => m.date < mStart).reduce((s, m) => s + net(m), 0)
  // balance available right now (all movements up to today)
  const balanceToday = moves.filter(m => m.date <= today).reduce((s, m) => s + net(m), 0)

  const order = { manual: 0, payout: 1, expense: 2 } as const
  const monthMoves = moves.filter(m => m.date >= mStart && m.date <= mEnd)
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind])

  let running = opening
  const entries = monthMoves.map(m => { running += net(m); return { ...m, balance: Math.round(running * 100) / 100 } })
  const closing = running
  const inTotal = monthMoves.reduce((s, m) => s + m.inAmt, 0)
  const outTotal = monthMoves.reduce((s, m) => s + m.outAmt, 0)

  // Cash still in the drawer is in the total but not yet in the bank.
  const inHand = cashOnHand((manual ?? []) as { date: string; direction: string; amount: unknown; label: string | null }[], today)

  return NextResponse.json({
    month,
    cashOnHand: inHand,
    bankToday: Math.round((balanceToday - inHand) * 100) / 100,
    opening: Math.round(opening * 100) / 100,
    closing: Math.round(closing * 100) / 100,
    balanceToday: Math.round(balanceToday * 100) / 100,
    inTotal: Math.round(inTotal * 100) / 100,
    outTotal: Math.round(outTotal * 100) / 100,
    entries,
    director_payable,
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const date = String(body.date ?? '')
  const direction = String(body.direction ?? '')
  const amount = Number(body.amount)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })
  if (!['in', 'out'].includes(direction)) return NextResponse.json({ error: 'direction ไม่ถูกต้อง' }, { status: 400 })
  if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })

  const supabase = await createClient()

  // Carrying the till to the bank: out of the cash, into the account, same day,
  // same amount. Two rows so the total stays put and only the split moves.
  if (body.deposit) {
    const note = body.note ? String(body.note).trim() : null
    const base = { property_id: body.property_id || null, date, amount, note, slip_url: body.slip_url ? String(body.slip_url) : null }
    const { data, error } = await supabase.from('cash_entries').insert([
      { ...base, direction: 'out', label: `${DEPOSIT_LABEL} ${CASH_SUFFIX}` },
      { ...base, direction: 'in', label: `${DEPOSIT_LABEL} · เข้าบัญชีธนาคาร` },
    ]).select()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ entries: data })
  }

  const { data, error } = await supabase.from('cash_entries').insert({
    property_id: body.property_id || null,
    date, direction, amount,
    director: body.director ? String(body.director) : null,
    label: body.label ? String(body.label).trim() : null,
    note: body.note ? String(body.note).trim() : null,
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ entry: data })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = await createClient()
  // A deposit is a pair; taking back one half would leave money in the bank
  // that never left the till, or the other way round.
  const { data: row } = await supabase.from('cash_entries').select('date, amount, label, property_id, direction').eq('id', id).maybeSingle()
  if (row && String(row.label ?? '').startsWith(DEPOSIT_LABEL)) {
    let q = supabase.from('cash_entries').select('id').eq('date', row.date).eq('amount', row.amount)
      .neq('direction', row.direction).like('label', `${DEPOSIT_LABEL}%`).limit(1)
    q = row.property_id ? q.eq('property_id', row.property_id) : q.is('property_id', null)
    const { data: twin } = await q
    if (twin?.[0]) await supabase.from('cash_entries').delete().eq('id', twin[0].id)
  }
  const { error } = await supabase.from('cash_entries').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
