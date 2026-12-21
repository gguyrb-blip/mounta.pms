// /api/admin/accounting/financials — management financial statements (staff-auth)
// Derives a balanced double-entry view from existing transactions (no journal
// table). Posting rules:
//   revenue recognised (checkout) : Dr AR        / Cr Revenue
//   payment collected             : Dr Bank      / Cr AR
//   expense (paid from bank)      : Dr Expense   / Cr Bank
//   expense (director paid)       : Dr Expense   / Cr Director loan
//   reimburse director            : Dr Director loan / Cr Bank
// Owner's capital is the balancing figure (fresh start, no opening balances).
// GET ?property_id=&month=YYYY-MM → P&L (month + YTD), Balance Sheet, Trial Balance.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { marginKind, type MarginKind } from '@/lib/booking-margin'
import { EXPENSE_LABEL, isOperating } from '@/lib/expense-categories'
import { NOT_REVENUE, isRevenue } from '@/lib/booking-status'
import { refundFees, feesIn } from '@/lib/refund-fee'

const num = (v: unknown) => Number(v) || 0
const r2 = (n: number) => Math.round(n * 100) / 100
const incomeOf = (b: { net_amount: unknown; total_amount: unknown }) =>
  b.net_amount != null ? num(b.net_amount) : num(b.total_amount)
const monthBounds = (ym: string) => {
  const start = `${ym}-01`
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0))
  return { start, end: d.toISOString().slice(0, 10) }
}
const CAT = EXPENSE_LABEL

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const month = url.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  const { start: mStart, end: mEnd } = monthBounds(month)
  const today = new Date().toISOString().slice(0, 10)
  const yearStart = month.slice(0, 4) + '-01-01'
  const supabase = await createClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pf = (q: any) => (propertyId ? q.eq('property_id', propertyId) : q)

  const [{ data: bookings }, { data: expenses }, { data: payouts }, { data: manual }] = await Promise.all([
    // A paid no-show is revenue — the night was held and the money kept — so
    // it is filtered by payment below rather than dropped by status here.
    pf(supabase.from('bookings').select('total_amount, net_amount, paid_amount, payment_status, check_out_date, booking_source, status').not('status', 'in', NOT_REVENUE)),
    pf(supabase.from('expenses').select('date, category, amount, paid_by')),
    pf(supabase.from('payouts').select('payout_date, amount')),
    pf(supabase.from('cash_entries').select('date, direction, amount, director')),
  ])
  // The gateway fee on a refunded Beam payment: the guest got it all back, Beam kept its cut.
  const RF = await refundFees(supabase, propertyId)

  type Bk = { total_amount: number | string | null; net_amount: number | string | null; paid_amount: number | string | null; payment_status: string | null; check_out_date: string; booking_source: string | null; status: string | null }
  type Ex = { date: string; category: string; amount: number | string | null; paid_by: string | null }
  type Po = { payout_date: string; amount: number | string | null }
  type Mv = { date: string; direction: string; amount: number | string | null; director: string | null }
  const B = ((bookings ?? []) as Bk[]).filter(isRevenue), E = (expenses ?? []) as Ex[], P = (payouts ?? []) as Po[], M = (manual ?? []) as Mv[]

  // ── Revenue (accrual, recognised at check-out) — GROSS. The gross-to-net gap
  //    is booked as an expense, so the entry is Dr AR(net) + Dr cost = Cr
  //    Revenue(gross). WHICH cost depends on the channel: a commission where
  //    someone took a cut of the sale, the gateway's fee plus VAT where we sold
  //    it ourselves and Beam processed the card. ──
  const grossOf = (x: Bk) => num(x.total_amount)
  const commOf = (x: Bk) => Math.max(0, grossOf(x) - incomeOf(x))
  const revIn = (a: string, b: string) => B.filter(x => x.check_out_date >= a && x.check_out_date <= b).reduce((s, x) => s + grossOf(x), 0)
  const marginIn = (a: string, b: string, kind: MarginKind) =>
    B.filter(x => x.check_out_date >= a && x.check_out_date <= b && marginKind(x.booking_source) === kind)
      .reduce((s, x) => s + commOf(x), 0)
  const revMonth = revIn(mStart, mEnd)
  const revYtd = revIn(yearStart, today)
  const revCum = B.filter(x => x.check_out_date <= today).reduce((s, x) => s + grossOf(x), 0)
  const commMonth = marginIn(mStart, mEnd, 'commission')
  const feeMonth = marginIn(mStart, mEnd, 'payment_fee') + feesIn(RF, mStart, mEnd)
  const commYtd = marginIn(yearStart, today, 'commission')
  const feeYtd = marginIn(yearStart, today, 'payment_fee') + feesIn(RF, yearStart, today)
  const commCum = marginIn('0000-01-01', today, 'commission')
  const feeCum = marginIn('0000-01-01', today, 'payment_fee') + feesIn(RF, '0000-01-01', today)

  // ── Expenses (operating + OTA commission as a derived category) ──
  // Capital rows are skipped here and only here: a refundable deposit is cash
  // out but not a cost, so it must not touch the P&L. It reappears below as an
  // asset, which is what keeps the balance sheet balanced — profit rises by
  // the deposit and so do the assets.
  const expByCat = (a: string, b: string) => {
    const m: Record<string, number> = {}
    for (const e of E) if (e.date >= a && e.date <= b && isOperating(e.category)) {
      m[e.category] = (m[e.category] || 0) + num(e.amount)
    }
    return m
  }
  const sumCat = (m: Record<string, number>) => Object.values(m).reduce((s, v) => s + v, 0)
  const expMonthCat = expByCat(mStart, mEnd)
  if (commMonth > 0) expMonthCat.commission = (expMonthCat.commission || 0) + commMonth
  if (feeMonth > 0) expMonthCat.payment_fee = (expMonthCat.payment_fee || 0) + feeMonth
  const expMonth = sumCat(expMonthCat)
  const expYtd = E.filter(e => e.date >= yearStart && e.date <= today && isOperating(e.category))
    .reduce((s, e) => s + num(e.amount), 0) + commYtd + feeYtd
  const expCumCat = expByCat('0000-01-01', today)
  if (commCum > 0) expCumCat.commission = (expCumCat.commission || 0) + commCum
  if (feeCum > 0) expCumCat.payment_fee = (expCumCat.payment_fee || 0) + feeCum
  const expCum = sumCat(expCumCat)

  // ── Balance sheet figures (as of today) ──
  const bankIn = P.filter(p => p.payout_date <= today).reduce((s, p) => s + num(p.amount), 0)
    + M.filter(m => m.direction === 'in' && m.date <= today).reduce((s, m) => s + num(m.amount), 0)
  const bankOut = E.filter(e => (!e.paid_by || e.paid_by === 'bank') && e.date <= today).reduce((s, e) => s + num(e.amount), 0)
    + M.filter(m => m.direction === 'out' && m.date <= today).reduce((s, m) => s + num(m.amount), 0)
  const bank = bankIn - bankOut

  const ar = B.filter(x => x.check_out_date <= today && x.payment_status !== 'paid')
    .reduce((s, x) => s + Math.max(incomeOf(x) - num(x.paid_amount), 0), 0)

  const directorLoan = E.filter(e => e.paid_by && e.paid_by !== 'bank').reduce((s, e) => s + num(e.amount), 0)
    - M.filter(m => m.director && m.direction === 'out').reduce((s, m) => s + num(m.amount), 0)

  // Deposits paid out and not yet returned. The other side of the entry the
  // P&L no longer makes: Dr Deposits / Cr Bank instead of Dr Expense / Cr Bank.
  const deposits = E.filter(e => !isOperating(e.category) && e.date <= today)
    .reduce((s, e) => s + num(e.amount), 0)

  const retained = revCum - expCum
  const capital = (bank + ar + deposits) - directorLoan - retained // balancing figure

  const assets = [
    { name: 'เงินสด / ธนาคาร', amount: r2(bank) },
    { name: 'ลูกหนี้การค้า (City Ledger)', amount: r2(ar) },
    ...(deposits ? [{ name: 'เงินมัดจำและเงินประกัน', amount: r2(deposits) }] : []),
  ]
  const liabilities = [{ name: 'เจ้าหนี้กรรมการ (เงินสำรองจ่าย)', amount: r2(directorLoan) }]
  const equity = [
    { name: 'ทุน / เงินลงทุนเจ้าของ (สุทธิ)', amount: r2(capital) },
    { name: 'กำไรสะสม', amount: r2(retained) },
  ]
  const assetsTotal = r2(bank + ar + deposits)
  const liabilitiesTotal = r2(directorLoan)
  const equityTotal = r2(capital + retained)

  // ── Trial balance (cumulative, as of today) ──
  const tbRows: { name: string; dr: number; cr: number }[] = [
    { name: 'เงินสด / ธนาคาร', dr: Math.max(bank, 0), cr: Math.max(-bank, 0) },
    { name: 'ลูกหนี้การค้า', dr: Math.max(ar, 0), cr: Math.max(-ar, 0) },
    ...(deposits ? [{ name: 'เงินมัดจำและเงินประกัน', dr: r2(deposits), cr: 0 }] : []),
    { name: 'เจ้าหนี้กรรมการ', dr: Math.max(-directorLoan, 0), cr: Math.max(directorLoan, 0) },
    { name: 'ทุน / เงินลงทุนเจ้าของ', dr: Math.max(-capital, 0), cr: Math.max(capital, 0) },
    { name: 'รายได้ค่าห้อง', dr: 0, cr: r2(revCum) },
    ...Object.entries(expCumCat).map(([k, v]) => ({ name: CAT[k] ?? k, dr: r2(v), cr: 0 })),
  ]
  const drTotal = r2(tbRows.reduce((s, r) => s + r.dr, 0))
  const crTotal = r2(tbRows.reduce((s, r) => s + r.cr, 0))

  return NextResponse.json({
    month,
    pnl: {
      period: { income: r2(revMonth), byCat: Object.fromEntries(Object.entries(expMonthCat).map(([k, v]) => [k, r2(v)])), expense: r2(expMonth), net: r2(revMonth - expMonth) },
      ytd: { income: r2(revYtd), expense: r2(expYtd), net: r2(revYtd - expYtd) },
    },
    balanceSheet: { assets, assetsTotal, liabilities, liabilitiesTotal, equity, equityTotal, balanced: Math.abs(assetsTotal - (liabilitiesTotal + equityTotal)) < 0.5 },
    trialBalance: { rows: tbRows.map(r => ({ name: r.name, dr: r2(r.dr), cr: r2(r.cr) })), drTotal, crTotal },
  })
}
