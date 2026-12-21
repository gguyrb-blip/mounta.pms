// Shared builder for the accounting-firm reports. Each report is a 2D array
// (header row + data rows). Used by the CSV export (one file per report) and by
// the Google Sheets export (all reports at once, one tab each).
import { guestDisplayName } from '@/lib/guest-name'
import { receiptLink, receiptImageUrl } from '@/lib/receipt-link'
import { EXPENSE_LABEL, isOperating } from '@/lib/expense-categories'
import { NOT_REVENUE, isRevenue } from '@/lib/booking-status'
import { refundFees } from '@/lib/refund-fee'

// Image types Google Sheets =IMAGE() can render as an in-cell thumbnail.
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])
const isRenderableImage = (path?: string | null) =>
  IMG_EXT.has(String(path ?? '').split('.').pop()?.toLowerCase() ?? '')

export interface BuildOpts {
  billImages?: boolean   // add =IMAGE() thumbnail column (Google Sheets only, not CSV)
  // ZIP package only: maps a stored receipt path to its filename inside the
  // archive, so each expense row points at the scan shipped alongside it.
  billFileFor?: (receiptUrl: string) => string | null
  // ZIP package only: every document attached to one row, pipe-separated. A
  // transaction can have a slip AND a receipt AND a tax invoice.
  billFilesForExpense?: (expenseId: string) => string
  billFilesForBooking?: (bookingId: string) => string
}

const num = (v: unknown) => Number(v) || 0
const r2 = (n: number) => Math.round(n * 100) / 100
const incomeOf = (b: { net_amount: unknown; total_amount: unknown }) =>
  b.net_amount != null ? num(b.net_amount) : num(b.total_amount)

export const monthBounds = (ym: string) => {
  const start = `${ym}-01`
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0))
  return { start, end: d.toISOString().slice(0, 10) }
}

const SRC: Record<string, string> = {
  direct: 'Direct', airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda',
  trip_com: 'Trip.com', line_oa: 'LINE OA', walk_in: 'Walk-in', travel_agent: 'Travel agent', other: 'Other',
}
const CAT = EXPENSE_LABEL
const DIRECTOR: Record<string, string> = { naphatphon: 'ณพัฒน์ภณ', phuwanate: 'ภูวเนตร', chanyada: 'ชัญญฎา' }
const PAY: Record<string, string> = { paid: 'รับเงินแล้ว', paid_online: 'จ่ายออนไลน์ (รอเข้าบัญชี)', pending: 'ยังไม่จ่าย', partial: 'จ่ายบางส่วน', refunded: 'คืนเงิน' }

export const REPORTS = ['revenue', 'expenses', 'cashflow', 'receivables', 'director', 'pnl'] as const
export const REPORT_LABEL: Record<string, string> = {
  revenue: 'รายได้', expenses: 'ค่าใช้จ่าย', cashflow: 'เดินบัญชี', receivables: 'ลูกหนี้ค้างรับ', director: 'ค้างจ่ายกรรมการ', pnl: 'สรุป P&L',
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function buildReport(supabase: any, propertyId: string | null, month: string, report: string, opts: BuildOpts = {}): Promise<unknown[][]> {
  const { start: mStart, end: mEnd } = monthBounds(month)
  const today = new Date().toISOString().slice(0, 10)
  const propFilter = (q: any) => (propertyId ? q.eq('property_id', propertyId) : q)

  if (report === 'revenue') {
    const { data } = await propFilter(supabase.from('bookings')
      .select('id, booking_ref, ota_reservation_number, ota_guest_name, booking_source, status, check_in_date, check_out_date, total_amount, net_amount, paid_amount, payment_status, guests(full_name)')
      .gte('check_out_date', mStart).lte('check_out_date', mEnd).not('status', 'in', NOT_REVENUE))
    const wantBookingFiles = !!opts.billFilesForBooking
    const rows: unknown[][] = [['วันที่เช็กเอาต์', 'เลขจอง', 'OTA Reservation No.', 'แขก', 'ช่องทาง', 'ยอดเต็ม', 'Net (หลังหัก comm.)', 'Commission & fee', 'รับเงินแล้ว (cash)', 'สถานะ',
      ...(wantBookingFiles ? ['เอกสารแนบ (ในโฟลเดอร์ bills/)'] : [])]]
    for (const b of (data ?? []).filter(isRevenue).sort((a: any, b: any) => a.check_out_date.localeCompare(b.check_out_date))) {
      // Said on the row, not left to be inferred: the accountant is looking at a
      // sale with no stay behind it, and will be asked about it at some point.
      const state = (PAY[b.payment_status] ?? b.payment_status)
        + (b.status === 'no_show' ? ' · ไม่มาเข้าพัก (No-show — เก็บเงินตามเงื่อนไข)' : '')
      rows.push([b.check_out_date, b.booking_ref, b.ota_reservation_number ?? '', guestDisplayName(b), SRC[b.booking_source] ?? b.booking_source,
        r2(num(b.total_amount)), r2(incomeOf(b)), r2(num(b.total_amount) - incomeOf(b)), b.payment_status === 'paid' ? r2(incomeOf(b)) : 0, state,
        ...(wantBookingFiles ? [opts.billFilesForBooking!(b.id) || 'ไม่มีเอกสาร'] : [])])
    }
    return rows
  }
  if (report === 'expenses') {
    const { data } = await propFilter(supabase.from('expenses').select('id, date, category, amount, vendor, note, booking_id, paid_by, receipt_url')
      .gte('date', mStart).lte('date', mEnd).order('date'))
    const wantImg = !!opts.billImages
    const wantFile = !!opts.billFileFor
    const rows: unknown[][] = [['วันที่', 'หมวด', 'ผู้จ่าย', 'ผู้ขาย/Vendor', 'จำนวนเงิน',
      ...(wantFile ? ['ไฟล์บิล (ในโฟลเดอร์ bills/)'] : ['บิล/ใบเสร็จ (ลิงก์)']),
      ...(wantImg ? ['รูปบิล'] : []), 'ผูกการจอง', 'หมายเหตุ']]
    for (const e of data ?? []) {
      const payer = !e.paid_by || e.paid_by === 'bank' ? 'บัญชีบริษัท' : (DIRECTOR[e.paid_by] ?? e.paid_by) + ' (สำรองจ่าย)'
      // In the ZIP the documents travel with the CSV, so name the local files —
      // a link would need our server up and the accountant online. Every
      // attachment is listed; receipt_url only ever held the first one.
      const files = opts.billFilesForExpense?.(e.id) ?? ''
      const bill = wantFile
        ? (files || (e.receipt_url ? (opts.billFileFor!(e.receipt_url) ?? 'ดึงไฟล์ไม่ได้') : 'ไม่มีบิล'))
        // A bill that exists but has no link means the signing key is not
        // configured, and the cell says so rather than a bare "มี" that reads
        // like the link was simply not wanted. It is the first place anyone
        // would look, and the next monthly pull puts it in front of them.
        : (e.receipt_url ? (receiptLink(e.receipt_url) ?? 'มี (ยังไม่ได้ตั้ง RECEIPT_LINK_SECRET)') : '')
      // Sheets thumbnail: =IMAGE() renders the bill in-cell (image types only).
      // Guarded on the URL, not just on the file type: with no signing key
      // there is no URL, and =IMAGE("null") renders as a red #ERROR! in every
      // row of the sheet the accountant opens.
      const thumbUrl = wantImg && e.receipt_url && isRenderableImage(e.receipt_url)
        ? receiptImageUrl(e.receipt_url) : null
      const thumb = thumbUrl ? `=IMAGE("${thumbUrl}")` : ''
      rows.push([e.date, CAT[e.category] ?? e.category, payer, e.vendor ?? '', r2(num(e.amount)), bill, ...(wantImg ? [thumb] : []), e.booking_id ? 'ใช่' : '', e.note ?? ''])
    }
    // Not keyed in by anyone, so not in the expenses table: the fee Beam kept
    // on a payment we then refunded in full from our own account. The P&L
    // books it (lib/refund-fee); without a row here the accountant's sheet
    // would be ฿5.35 short of it with nothing to explain why.
    for (const f of (await refundFees(supabase, propertyId)).filter(f => f.check_out_date >= mStart && f.check_out_date <= mEnd)) {
      rows.push([f.check_out_date, CAT.payment_fee, 'หักจากยอดที่ Beam โอนเข้า', 'Beam', r2(f.fee),
        wantFile ? 'ดูรายการโอนของ Beam' : '', ...(wantImg ? [''] : []), 'ใช่',
        `${f.booking_ref} — คืนเงินลูกค้าเต็มจำนวน ฿${r2(f.paid).toFixed(2)} จากบัญชีบริษัท · Beam โอนเข้า ฿${r2(f.net).toFixed(2)} ไม่คืนค่าธรรมเนียม`])
    }
    return rows
  }
  if (report === 'cashflow') {
    const [{ data: payouts }, { data: expenses }, { data: manual }] = await Promise.all([
      propFilter(supabase.from('payouts').select('payout_date, amount, source, reference')),
      propFilter(supabase.from('expenses').select('date, amount, category, note, paid_by')),
      propFilter(supabase.from('cash_entries').select('date, direction, amount, label, director')),
    ])
    interface M { date: string; label: string; inAmt: number; outAmt: number }
    const moves: M[] = []
    for (const p of payouts ?? []) moves.push({ date: p.payout_date, label: `รับชำระ · ${SRC[p.source || 'other'] ?? p.source}`, inAmt: num(p.amount), outAmt: 0 })
    for (const e of expenses ?? []) if (!e.paid_by || e.paid_by === 'bank') moves.push({ date: e.date, label: CAT[e.category] ?? e.category, inAmt: 0, outAmt: num(e.amount) })
    for (const m of manual ?? []) moves.push({ date: m.date, label: m.label || (m.direction === 'in' ? 'เงินเข้า' : 'เงินออก'), inAmt: m.direction === 'in' ? num(m.amount) : 0, outAmt: m.direction === 'out' ? num(m.amount) : 0 })
    const net = (m: M) => m.inAmt - m.outAmt
    const opening = moves.filter(m => m.date < mStart).reduce((s, m) => s + net(m), 0)
    const monthMoves = moves.filter(m => m.date >= mStart && m.date <= mEnd).sort((a, b) => a.date.localeCompare(b.date))
    const rows: unknown[][] = [['วันที่', 'รายการ', 'เงินเข้า', 'เงินออก', 'คงเหลือ'], ['', 'ยอดยกมาต้นเดือน', '', '', r2(opening)]]
    let run = opening
    for (const m of monthMoves) { run += net(m); rows.push([m.date, m.label, m.inAmt ? r2(m.inAmt) : '', m.outAmt ? r2(m.outAmt) : '', r2(run)]) }
    rows.push(['', 'ยอดปลายเดือน', '', '', r2(run)])
    return rows
  }
  if (report === 'receivables') {
    const { data } = await propFilter(supabase.from('bookings')
      .select('booking_ref, ota_reservation_number, ota_guest_name, booking_source, status, check_in_date, check_out_date, total_amount, net_amount, paid_amount, payment_status, guests(full_name)')
      .not('status', 'in', NOT_REVENUE).neq('payment_status', 'paid').lte('check_in_date', today).order('check_out_date'))
    const rows: unknown[][] = [['เลขจอง', 'OTA Reservation No.', 'แขก', 'ช่องทาง', 'เช็กอิน', 'เช็กเอาต์', 'สถานะ', 'ค้างรับ']]
    for (const b of (data ?? []).filter(isRevenue)) {
      const owed = r2(incomeOf(b) - num(b.paid_amount))
      if (owed <= 0) continue
      rows.push([b.booking_ref, b.ota_reservation_number ?? '', guestDisplayName(b), SRC[b.booking_source] ?? b.booking_source, b.check_in_date, b.check_out_date, PAY[b.payment_status] ?? b.payment_status, owed])
    }
    return rows
  }
  if (report === 'director') {
    const [{ data: expenses }, { data: manual }] = await Promise.all([
      propFilter(supabase.from('expenses').select('amount, paid_by')),
      propFilter(supabase.from('cash_entries').select('amount, direction, director')),
    ])
    const dp: Record<string, number> = {}
    for (const e of expenses ?? []) if (e.paid_by && e.paid_by !== 'bank') dp[e.paid_by] = (dp[e.paid_by] || 0) + num(e.amount)
    for (const m of manual ?? []) if (m.director && m.direction === 'out') dp[m.director] = (dp[m.director] || 0) - num(m.amount)
    const rows: unknown[][] = [['กรรมการ', 'ค้างจ่ายคงเหลือ']]
    for (const [k, v] of Object.entries(dp)) if (Math.abs(v) > 0.005) rows.push([DIRECTOR[k] ?? k, r2(v)])
    return rows
  }
  // pnl summary — gross revenue + commission expense, both bases
  const { data: bookingRows } = await propFilter(supabase.from('bookings').select('total_amount, net_amount, paid_amount, payment_status, status, check_out_date')
    .gte('check_out_date', mStart).lte('check_out_date', mEnd).not('status', 'in', NOT_REVENUE))
  const bookings = (bookingRows ?? []).filter(isRevenue)
  // Category comes back so a refundable deposit can be left out of the profit
  // lines below — it is an asset, not a cost of trading.
  const { data: expenses } = await propFilter(supabase.from('expenses').select('amount, category').gte('date', mStart).lte('date', mEnd))
  const gross = (b: any) => num(b.total_amount)
  const commOf = (b: any) => Math.max(0, num(b.total_amount) - incomeOf(b))
  const incAccrual = bookings.reduce((s: number, b: any) => s + gross(b), 0)
  const incCash = bookings.reduce((s: number, b: any) => s + (b.payment_status === 'paid' ? gross(b) : 0), 0)
  const commAccrualBk = bookings.reduce((s: number, b: any) => s + commOf(b), 0)
  const commCashBk = bookings.reduce((s: number, b: any) => s + (b.payment_status === 'paid' ? commOf(b) : 0), 0)
  const expOp = (expenses ?? []).filter((e: any) => isOperating(e.category))
    .reduce((s: number, e: any) => s + num(e.amount), 0)
  // A refunded Beam payment's fee: the payout has landed, so it is cash too.
  const rf = (await refundFees(supabase, propertyId))
    .filter(f => f.check_out_date >= mStart && f.check_out_date <= mEnd).reduce((s, f) => s + f.fee, 0)
  const commAccrual = commAccrualBk + rf
  const commCash = commCashBk + rf
  return [
    ['รายการ', 'จำนวนเงิน'],
    [`สรุปงบเดือน ${month}`, ''],
    ['รายได้ ยอดเต็ม — เกณฑ์คงค้าง (Accrual)', r2(incAccrual)],
    ['รายได้ ยอดเต็ม — เงินเข้าจริง (Cash)', r2(incCash)],
    ['ค่าคอมมิชชั่น OTA — Accrual', r2(commAccrual)],
    ['ค่าคอมมิชชั่น OTA — Cash', r2(commCash)],
    ...(rf > 0 ? [['  (รวมค่าธรรมเนียม Beam ของการจองที่คืนเงินลูกค้า)', r2(rf)]] : []),
    ['รายจ่ายดำเนินงาน', r2(expOp)],
    ['รายจ่ายรวม (รวมคอมฯ) — Accrual', r2(expOp + commAccrual)],
    ['กำไรสุทธิ — เกณฑ์คงค้าง (Accrual)', r2(incAccrual - expOp - commAccrual)],
    ['กำไรสุทธิ — เงินสด (Cash)', r2(incCash - expOp - commCash)],
  ]
}
