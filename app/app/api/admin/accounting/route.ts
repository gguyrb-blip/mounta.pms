// /api/admin/accounting — monthly P&L + City Ledger (staff-auth)
// GET   ?property_id=&month=YYYY-MM
//   → income by source (accrual = net booked, cash = received), expenses by
//     category (split central vs per-booking), totals, the month's bookings
//     (with per-booking cost for net editing), 6-month trend, and the City
//     Ledger (all outstanding OTA receivables not yet settled).
// PATCH { booking_id, net_amount }                         → set a booking's net.
// POST  { settle: { source, payout_date, amount, reference?, note?, booking_ids[] } }
//   → record one payout and clear those bookings from the City Ledger.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { marginKind, type MarginKind } from '@/lib/booking-margin'
import { refundFees, feesIn, refundedBack } from '@/lib/refund-fee'
import { guestDisplayName } from '@/lib/guest-name'
import { isOperating } from '@/lib/expense-categories'
import { NOT_REVENUE, isRevenue } from '@/lib/booking-status'
import { isGivenAway, compValueOf, loadComps } from '@/lib/complimentary'

const monthBounds = (ym: string) => {
  const start = `${ym}-01`
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0))
  return { start, end: d.toISOString().slice(0, 10) }
}
const addMonths = (ym: string, n: number) => {
  const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}
const num = (v: unknown) => Number(v) || 0
const incomeOf = (b: { net_amount: unknown; total_amount: unknown }) =>
  b.net_amount != null ? num(b.net_amount) : num(b.total_amount)

// Categorise an extra-fee row (supports new {type} + legacy {label}).
const REV_CATS = ['room_rate', 'extra_bed', 'extra_person', 'early_checkin', 'late_checkout', 'cleaning', 'reserved_parking', 'damage', 'misc'] as const
const ADR_CATS = new Set(['room_rate', 'extra_bed', 'extra_person']) // accommodation revenue → feeds ADR
function feeType(f: unknown): string {
  const o = (f ?? {}) as { type?: string; label?: string }
  if (typeof o.type === 'string' && o.type) return o.type
  const l = String(o.label ?? '').toLowerCase()
  if (l.includes('clean')) return 'cleaning'
  if (l.includes('bed')) return 'extra_bed'
  if (l.includes('person') || l.includes('guest') || l.includes('pax')) return 'extra_person'
  if (l.includes('park')) return 'reserved_parking'
  if (l.includes('early')) return 'early_checkin'
  if (l.includes('late')) return 'late_checkout'
  if (l.includes('damage')) return 'damage'
  return 'misc'
}
const nightsOf = (ci: string, co: string) => Math.max(1, Math.round((Date.parse(co) - Date.parse(ci)) / 86_400_000))

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const month = url.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  const { start: mStart, end: mEnd } = monthBounds(month)
  const trendStart = monthBounds(addMonths(month, -5)).start

  const supabase = await createClient()
  // Empty until migration 081 is run — see lib/complimentary.
  const comps = await loadComps(supabase, propertyId)

  let bq = supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, ota_guest_name, booking_source, status, check_in_date, check_out_date, nights, total_amount, net_amount, paid_amount, payment_status, extra_fees, guests(full_name)')
    .gte('check_out_date', trendStart)
    .lte('check_out_date', mEnd)
    // A no-show the guest PAID for is revenue: the night was held, nobody
    // arrived, and we kept the money. Dropping the whole row lost the sale, the
    // payment fee and the reconciliation against the bank — ฿344.65 that
    // reached the account and appeared nowhere in the accounts.
    //
    // An unpaid no-show is not revenue and stays out, along with everything
    // cancelled and every abandoned payment hold.
    //
    // open_date is out too, and for a different reason: the guest HAS paid, but
    // no night has been delivered. That is money received in advance, not
    // revenue earned — and its dates are a placeholder, so letting it into a
    // month would book the sale in a month chosen at random.
    .not('status', 'in', NOT_REVENUE)
  if (propertyId) bq = bq.eq('property_id', propertyId)
  const { data: bookings, error: bErr } = await bq
  if (bErr) return NextResponse.json({ error: bErr.message }, { status: 500 })

  let eq = supabase.from('expenses').select('date, category, amount, booking_id').gte('date', trendStart).lte('date', mEnd)
  if (propertyId) eq = eq.eq('property_id', propertyId)
  const { data: expenses, error: eErr } = await eq
  if (eErr) return NextResponse.json({ error: eErr.message }, { status: 500 })

  // Per-booking direct costs (all-time, so a cost entered any date counts to its booking)
  let pcq = supabase.from('expenses').select('booking_id, amount').not('booking_id', 'is', null)
  if (propertyId) pcq = pcq.eq('property_id', propertyId)
  const { data: perBookingCosts } = await pcq
  const costByBooking: Record<string, number> = {}
  for (const e of perBookingCosts ?? []) costByBooking[e.booking_id as string] = (costByBooking[e.booking_id as string] || 0) + num(e.amount)

  const inMonth = (d: string) => d >= mStart && d <= mEnd

  // ── Income by source (current month, by check-out) ──
  const bySource: Record<string, { accrual: number; cash: number; count: number }> = {}
  const revCat: Record<string, { accrual: number; cash: number }> = {}
  for (const c of REV_CATS) revCat[c] = { accrual: 0, cash: 0 }
  let incAccrual = 0, incCash = 0, commAccrual = 0, commCash = 0
  // The gross-to-net gap, split by what it actually is on that channel.
  const margin: Record<MarginKind, { accrual: number; cash: number }> = {
    commission: { accrual: 0, cash: 0 },
    payment_fee: { accrual: 0, cash: 0 },
  }
  // Two different denominators, and they are NOT the same set of nights:
  //   soldNights   what we were paid for   -> ADR        (no-show counts)
  //   stayedNights what was slept in       -> occupancy  (comp counts)
  let soldNights = 0, stayedNights = 0, accomRev = 0
  let compNights = 0, compValue = 0 // given away: occupied, but never sold
  const bookingRows = (bookings ?? []).filter(isRevenue)
  const monthBookings = bookingRows.filter(b => inMonth(b.check_out_date))
  for (const b of monthBookings) {
    const src = b.booking_source || 'other'
    // Revenue is GROSS (full selling price) for accurate ADR; the gap between
    // gross and net is surfaced separately below as an expense — as commission
    // on a channel that takes a cut, and as the payment gateway's fee (plus VAT
    // on the fee) on anything we sold ourselves.
    const gross = num(b.total_amount)
    const comm = Math.max(0, gross - incomeOf(b))
    const kind = marginKind(src)
    // Cash = money actually collected into our bank (payment_status 'paid').
    // "paid_online" is NOT cash yet — it's still a City Ledger receivable.
    const paid = b.payment_status === 'paid'
    const grossCash = paid ? gross : 0
    ;(bySource[src] ??= { accrual: 0, cash: 0, count: 0 })
    bySource[src].accrual += gross; bySource[src].cash += grossCash; bySource[src].count++
    incAccrual += gross; incCash += grossCash
    margin[kind].accrual += comm
    if (paid) margin[kind].cash += comm
    commAccrual += comm; commCash += paid ? comm : 0

    // Split gross into revenue categories: positive extra_fees by type;
    // negatives (discounts / promotions / fee adjustments) stay folded into
    // room_rate so they reduce room revenue rather than showing as negative misc.
    let feeSum = 0, accomExtra = 0
    for (const f of Array.isArray(b.extra_fees) ? b.extra_fees : []) {
      const amt = num((f as { amount?: unknown }).amount)
      if (amt <= 0) continue
      const t = feeType(f)
      ;(revCat[t] ??= { accrual: 0, cash: 0 })
      revCat[t].accrual += amt; if (paid) revCat[t].cash += amt
      feeSum += amt
      if (ADR_CATS.has(t)) accomExtra += amt
    }
    const roomRate = gross - feeSum
    revCat.room_rate.accrual += roomRate; if (paid) revCat.room_rate.cash += roomRate
    const n = num(b.nights) || nightsOf(b.check_in_date, b.check_out_date)
    // A room given away sold no night — dividing by it reports a rate nobody
    // was ever charged. It still occupied the room, so occupancy keeps it.
    if (isGivenAway(b, comps)) { compNights += n; compValue += compValueOf(b, comps) }
    else soldNights += n
    // A no-show is the mirror image: sold (the non-refundable rate is ours to
    // keep) but never slept in, so it counts for ADR and not for occupancy.
    if (b.status !== 'no_show') stayedNights += n
    accomRev += roomRate + accomExtra
  }
  // A refunded Beam payment still cost Beam's fee — see lib/refund-fee.
  const RF = await refundFees(supabase, propertyId)
  const rfMonth = feesIn(RF, mStart, mEnd)
  margin.payment_fee.accrual += rfMonth; margin.payment_fee.cash += rfMonth
  commAccrual += rfMonth; commCash += rfMonth
  const daysInMonth = Math.round((Date.parse(mEnd) - Date.parse(mStart)) / 86_400_000) + 1
  const adr = soldNights > 0 ? Math.round(accomRev / soldNights) : 0
  // Occupancy counts every night the room was actually used — giveaways in,
  // no-shows out.
  const occupancy = daysInMonth > 0 ? Math.min(100, Math.round((stayedNights / daysInMonth) * 100)) : 0
  const revpar = daysInMonth > 0 ? Math.round(accomRev / daysInMonth) : 0
  const income_by_source = Object.entries(bySource)
    .map(([source, v]) => ({ source, accrual: Math.round(v.accrual), cash: Math.round(v.cash), count: v.count }))
    .sort((a, b) => b.accrual - a.accrual)

  // ── Expenses by category (current month) + central vs per-booking split ──
  const byCat: Record<string, number> = {}
  let expTotal = 0, expCentral = 0, expDirect = 0
  for (const e of expenses ?? []) {
    // A refundable deposit is cash out, not a cost — it belongs on the balance
    // sheet, so it stays out of every expense and profit figure here.
    if (!inMonth(e.date) || !isOperating(e.category)) continue
    byCat[e.category] = (byCat[e.category] || 0) + num(e.amount)
    expTotal += num(e.amount)
    if (e.booking_id) expDirect += num(e.amount); else expCentral += num(e.amount)
  }
  // Derived expenses, cash basis — recognised when the money actually lands.
  // Two categories, because "what the OTAs cost" and "what card acceptance
  // costs" are different questions with different answers.
  if (margin.commission.cash > 0) byCat['commission'] = Math.round(margin.commission.cash)
  if (margin.payment_fee.cash > 0) byCat['payment_fee'] = Math.round(margin.payment_fee.cash)

  // ── 6-month trend (both bases) ──
  const trend: { month: string; income: number; incomeCash: number; expense: number; profit: number; profitCash: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const ym = addMonths(month, -i)
    const { start, end } = monthBounds(ym)
    const inMo = bookingRows.filter(b => b.check_out_date >= start && b.check_out_date <= end)
    const inc = inMo.reduce((s, b) => s + num(b.total_amount), 0)
    const incCash = inMo.reduce((s, b) => s + (b.payment_status === 'paid' ? num(b.total_amount) : 0), 0)
    const comm = inMo.reduce((s, b) => s + Math.max(0, num(b.total_amount) - incomeOf(b)), 0) + feesIn(RF, start, end)
    const rf = feesIn(RF, start, end)
    const commC = inMo.reduce((s, b) => s + (b.payment_status === 'paid' ? Math.max(0, num(b.total_amount) - incomeOf(b)) : 0), 0) + rf
    const exp = (expenses ?? []).filter(e => e.date >= start && e.date <= end && isOperating(e.category))
      .reduce((s, e) => s + num(e.amount), 0)
    trend.push({ month: ym, income: Math.round(inc), incomeCash: Math.round(incCash), expense: Math.round(exp + commC), profit: Math.round(inc - exp - comm), profitCash: Math.round(incCash - exp - commC) })
  }

  // ── Bookings list for net editing (with per-booking direct cost) ──
  const list = monthBookings
    .sort((a, b) => b.check_out_date.localeCompare(a.check_out_date))
    .map(b => {
      const cost = Math.round(costByBooking[b.id] || 0)
      return {
        id: b.id, booking_ref: b.booking_ref, ota_res: b.ota_reservation_number ?? null, guest: guestDisplayName(b),
        source: b.booking_source, check_in: b.check_in_date, check_out: b.check_out_date,
        total: num(b.total_amount), net: b.net_amount != null ? num(b.net_amount) : null,
        paid: num(b.paid_amount), payment_status: b.payment_status,
        cost, profit: Math.round(incomeOf(b) - cost),
      }
    })

  // ── City Ledger — money we HAVE taken that has not reached the bank yet.
  //
  // A receivable here is a payout in flight: the guest has paid the channel or
  // the gateway, the folio is settled, and we are waiting on the transfer. It
  // is not "a guest who has not paid" — that is a debt from the guest, it is
  // collected at the desk, and putting it on the same list made the total
  // unusable for reconciling against the bank.
  //
  // Hence payment_status must be paid_online exactly: `pending` is nobody's
  // payout, and an abandoned hold is not a booking at all.
  //
  // An open-dated booking DOES belong here once paid: the money is in flight
  // like any other and has to reconcile against the bank. Its placeholder dates
  // are meaningless, so it is admitted regardless of the check-in gate below.
  //
  // No-shows stay in when they were paid: the money is in flight like any
  // other. Cancellations are out — a cancelled stay owes nothing.
  const today = new Date().toISOString().slice(0, 10)
  // What settles a booking is the payout, not the label.
  //
  // This list used to be keyed on payment_status alone, and that status is
  // RECOMPUTED from the folio every time anyone touches it — so a Beam
  // settlement re-added after a delete, or a room charge posted late, quietly
  // flipped a banked booking back to paid_online and put it here again. Twice
  // now (SANN00243, SANN00269) money that had already cleared reappeared as a
  // receivable, one press away from being received a second time.
  //
  // payout_id is the fact: it exists only because someone pressed "รับเงินเข้า
  // บัญชี", and nothing recomputes it. A booking that has one is finished with
  // this list no matter what its label says afterwards.
  let lq = supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, ota_guest_name, booking_source, status, check_in_date, check_out_date, total_amount, net_amount, paid_amount, payment_status, guests(full_name)')
    .not('status', 'in', '(cancelled,pending)')
    .eq('payment_status', 'paid_online')
    .is('payout_id', null)
    .or(`check_in_date.lte.${today},status.eq.open_date`)
    .order('check_out_date', { ascending: true })
  if (propertyId) lq = lq.eq('property_id', propertyId)
  const { data: open } = await lq

  // Refunded from our own account, but paid through Beam: Beam's transfer is
  // still on its way, and it has to land on this booking or the batch it comes
  // in will not add up. It leaves the list when that payout is received.
  let rq = supabase.from('bookings')
    .select('id, booking_ref, ota_reservation_number, ota_guest_name, booking_source, status, check_in_date, check_out_date, total_amount, net_amount, paid_amount, payment_status, guests(full_name)')
    .eq('status', 'cancelled').eq('payment_status', 'refunded')
    .is('payout_id', null).gt('paid_amount', 0)
  if (propertyId) rq = rq.eq('property_id', propertyId)
  const { data: refundedOpen } = await rq
  let awaitingBeam: typeof refundedOpen = []
  if (refundedOpen?.length) {
    const rids = refundedOpen.map(b => b.id)
    const { data: intents } = await supabase.from('payment_intents')
      .select('booking_id, booking_ids').eq('provider', 'beam').eq('status', 'paid')
      .or(`booking_id.in.(${rids.join(',')}),booking_ids.ov.{${rids.join(',')}}`)
    const viaBeam = new Set<string>()
    for (const it of intents ?? []) {
      if (it.booking_id) viaBeam.add(it.booking_id)
      for (const x of (it.booking_ids ?? []) as string[]) viaBeam.add(x)
    }
    awaitingBeam = refundedOpen.filter(b => viaBeam.has(b.id))
  }

  const ledgerBookings = [...(open ?? []), ...(awaitingBeam ?? [])]
    .map(b => ({
      id: b.id, booking_ref: b.booking_ref, ota_res: b.ota_reservation_number ?? null, guest: guestDisplayName(b),
      source: b.booking_source || 'other', payment_status: b.payment_status || 'pending',
      status: b.status || 'confirmed',
      check_in: b.check_in_date, check_out: b.check_out_date,
      owed: Math.round(incomeOf(b) * 100) / 100,
    }))
    .filter(b => b.owed > 0)
  const ledgerBySource: Record<string, { count: number; amount: number }> = {}
  let ledgerTotal = 0
  for (const b of ledgerBookings) {
    ;(ledgerBySource[b.source] ??= { count: 0, amount: 0 })
    ledgerBySource[b.source].count++; ledgerBySource[b.source].amount += b.owed; ledgerTotal += b.owed
  }
  const city_ledger = {
    total: ledgerTotal,
    by_source: Object.entries(ledgerBySource)
      .map(([source, v]) => ({ source, count: v.count, amount: v.amount }))
      .sort((a, b) => b.amount - a.amount),
    bookings: ledgerBookings,
  }

  return NextResponse.json({
    month,
    totals: {
      income_accrual: Math.round(incAccrual),
      income_cash: Math.round(incCash),
      commission_accrual: Math.round(margin.commission.accrual),
      commission_cash: Math.round(margin.commission.cash),
      payment_fee_accrual: Math.round(margin.payment_fee.accrual),
      payment_fee_cash: Math.round(margin.payment_fee.cash),
      // Both together — what every channel costs us, kept so anything reading
      // the old single figure still gets the same total.
      margin_accrual: Math.round(commAccrual),
      margin_cash: Math.round(commCash),
      expense: Math.round(expTotal + commCash),
      expense_operating: Math.round(expTotal),
      expense_central: Math.round(expCentral),
      expense_direct: Math.round(expDirect + commCash),
      profit_accrual: Math.round(incAccrual - expTotal - commAccrual),
      profit_cash: Math.round(incCash - expTotal - commCash),
    },
    income_by_source,
    expense_by_category: byCat,
    revenue_by_category: REV_CATS.map(k => ({ key: k, accrual: Math.round(revCat[k].accrual), cash: Math.round(revCat[k].cash) })),
    // room_nights stays the OCCUPANCY numerator — it is printed under the
    // occupancy figure as "x/31 คืน", so it has to be the same nights.
    metrics: {
      adr, revpar, occupancy, room_nights: stayedNights, days_in_month: daysInMonth,
      accommodation_revenue: Math.round(accomRev),
      sold_nights: soldNights, comp_nights: compNights, comp_value: Math.round(compValue),
    },
    bookings: list,
    trend,
    city_ledger,
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const id = body.booking_id
  if (!id) return NextResponse.json({ error: 'booking_id required' }, { status: 400 })
  const net = body.net_amount === null || body.net_amount === '' ? null : Number(body.net_amount)
  if (net != null && !(net >= 0)) return NextResponse.json({ error: 'net_amount ไม่ถูกต้อง' }, { status: 400 })

  const supabase = await createClient()
  const { error } = await supabase.from('bookings').update({ net_amount: net }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// POST — settle a batch of City Ledger bookings against one bank payout.
export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const s = body.settle
  if (!s) return NextResponse.json({ error: 'settle payload required' }, { status: 400 })
  const ids: string[] = Array.isArray(s.booking_ids) ? s.booking_ids.filter(Boolean) : []
  const payoutDate = String(s.payout_date ?? '')
  const amount = Number(s.amount)
  if (!ids.length) return NextResponse.json({ error: 'เลือกการจองอย่างน้อย 1 รายการ' }, { status: 400 })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payoutDate)) return NextResponse.json({ error: 'วันที่เงินเข้าไม่ถูกต้อง' }, { status: 400 })
  if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })

  const supabase = await createClient()

  // Fetch the bookings being settled so we can credit each its net owed.
  const { data: rows, error: fErr } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, total_amount, net_amount, paid_amount, payout_id, payment_status, extra_fees').in('id', ids)
  if (fErr) return NextResponse.json({ error: fErr.message }, { status: 500 })
  if (!rows?.length) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  // Received once already.
  //
  // Nothing stopped this before: the handler read the bookings, inserted a
  // payout and stamped it on, without ever asking whether one was already
  // there. Pressing twice therefore recorded the same bank credit twice, and a
  // duplicate payout is worse than a duplicate folio line — the Cash Flow reads
  // the payouts table directly, so the second one is money that never arrived.
  const alreadyPaid = rows.filter(b => b.payout_id)
  if (alreadyPaid.length) {
    const { data: prev } = await supabase.from('payouts')
      .select('id, payout_date, amount').in('id', alreadyPaid.map(b => b.payout_id))
    const when = (id: string) => {
      const p = (prev ?? []).find(x => x.id === id)
      return p ? `${p.payout_date} ฿${Number(p.amount).toLocaleString()}` : '—'
    }
    return NextResponse.json({
      code: 'ALREADY_SETTLED',
      error: `รับเงินเข้าบัญชีไปแล้ว — ${alreadyPaid.map(b => `${b.booking_ref} (${when(b.payout_id as string)})`).join(' · ')}`
        + ' · กดซ้ำจะสร้างรายการเงินเข้าซ้ำในงบกระแสเงินสด',
      booking_refs: alreadyPaid.map(b => b.booking_ref),
    }, { status: 409 })
  }

  const { data: payout, error: pErr } = await supabase.from('payouts').insert({
    property_id: s.property_id || rows[0].property_id || null,
    source: s.source ? String(s.source) : null,
    payout_date: payoutDate,
    amount,
    reference: s.reference ? String(s.reference).trim() : null,
    note: s.note ? String(s.note).trim() : null,
  }).select('id').single()
  if (pErr) return NextResponse.json({ error: pErr.message }, { status: 500 })

  // ── The payout IS what we received; the shortfall IS the cost ────────
  //
  // Settling recorded the bank amount and stopped there, so every booking kept
  // net = gross and the gap read as zero. Beam's fee had never once reached the
  // P&L: 23 direct and walk-in stays in August, all showing a cost of nothing.
  //
  // The bank credited one number for this batch, so that number, split across
  // the batch, is what each booking actually earned. Only rows with no net are
  // filled — a figure typed off an OTA statement is per-booking and
  // authoritative, and a proportional guess must not overwrite it.
  const now = new Date().toISOString()
  const blanks = rows.filter(b => b.net_amount == null)
  const known = rows.reduce((t, b) => t + (b.net_amount != null ? num(b.net_amount) : 0), 0)
  const remaining = Math.round((amount - known) * 100) / 100
  // What the channel charged for each — a partial refund we paid ourselves lowered the total, not their line.
  const charged = (b: typeof rows[number]) => num(b.total_amount) + refundedBack(b.extra_fees)
  const blankGross = blanks.reduce((t, b) => t + charged(b), 0)
  const netFor = new Map<string, number>()
  // A payout smaller than the nets already recorded means those figures and
  // this batch disagree. That is a question for a human, not something to
  // resolve by spreading a negative number across the bookings.
  if (blanks.length && blankGross > 0 && remaining >= 0) {
    let left = remaining
    blanks.forEach((b, i) => {
      const share = i === blanks.length - 1
        ? Math.round(left * 100) / 100                      // last one absorbs the rounding
        : Math.round((remaining * (charged(b) / blankGross)) * 100) / 100
      // Net of the refund too, so total − net is the channel's fee and nothing else.
      netFor.set(b.id, Math.max(0, Math.round((share - refundedBack(b.extra_fees)) * 100) / 100))
      left = Math.round((left - share) * 100) / 100
    })
  }

  for (const b of rows) {
    // Collected into our bank → 'paid'. (paid_amount keeps the online amount;
    // cash income is recognised from payment_status, not paid_amount.)
    const patch: Record<string, unknown> = {
      // A refunded booking's payout is Beam's transfer arriving after we paid
      // the guest back ourselves; it is money in, but the booking stays refunded.
      payment_status: b.payment_status === 'refunded' ? 'refunded' : 'paid',
      settled_at: now,
      payout_id: payout.id,
    }
    if (netFor.has(b.id)) patch.net_amount = netFor.get(b.id)
    await supabase.from('bookings').update(patch).eq('id', b.id)
  }

  const grossTotal = rows.reduce((t, b) => t + num(b.total_amount), 0)
  return NextResponse.json({
    ok: true,
    payout_id: payout.id,
    settled: rows.length,
    // What the desk needs to see: the batch sold this much, the bank sent that
    // much, and the difference is now a recorded cost rather than invisible.
    gross_total: Math.round(grossTotal * 100) / 100,
    net_filled: netFor.size,
    fee_total: netFor.size ? Math.round((blankGross - remaining) * 100) / 100 : 0,
  })
}
