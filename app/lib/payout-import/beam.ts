// Beam — Transaction History CSV.
//
// TWO EXPORTS, ONLY ONE OF THEM USABLE
//
// Beam offers a "balances" export as well, and it is the wrong file: it lists
// PAYMENT and PAYOUT amounts with timestamps and NO reference to any booking,
// so eight ฿350 payments in one month cannot be told apart. The transactions
// export carries reference_id, which is the reference OUR OWN payment link was
// minted with ("SANN00382-mtwo4k0m" — see lib/payments/booking-link), so this
// is not matching by guesswork, it is reading our own number back.
//
// settlement_date IS the bank date. Checked against the balances export on four
// separate days: the sum of net_amount for one settlement_date equals that
// day's PAYOUT to the penny, every time. It is not the day the guest paid —
// PromptPay lands next morning, Internet Banking takes two or three days — so
// the date must be read, never derived from the transaction date.
//
// A row that is not SETTLED is money Beam still holds; it is reported so the
// desk can see it coming, but never settled against the ledger.
import type { ParseResult, ParsedPayout, PayoutLine } from './types'
import { round2 } from './types'
import { OWN_REF_LENGTH, OWN_REF_START } from '@/lib/booking-ref'

/** A CSV line, respecting quoted fields. Beam quotes descriptions with commas. */
function splitCsv(line: string): string[] {
  const out: string[] = []
  let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out
}

const num = (v: string | undefined) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : 0
}

export function isBeamTransactions(headerLine: string): boolean {
  const h = headerLine.toLowerCase()
  return h.includes('reference_id') && h.includes('settlement_date') && h.includes('net_amount')
}

/** True for the export that cannot be used — recognised so we can say why. */
export function isBeamBalances(headerLine: string): boolean {
  const h = headerLine.toLowerCase()
  return h.includes('balance_type') && h.includes('accumulated_amount') && !h.includes('reference_id')
}

export function parseBeam(csv: string): ParseResult {
  const lines = csv.replace(/^﻿/, '').trim().split(/\r?\n/).filter(Boolean)
  const cols = splitCsv(lines[0]).map(c => c.trim())
  const at = (row: string[], name: string) => {
    const i = cols.indexOf(name)
    return i < 0 ? '' : (row[i] ?? '').trim()
  }

  const warnings: string[] = []
  const bySettlement = new Map<string, PayoutLine[]>()
  const netOnly: { bookingRef: string; gross: number | null; net: number }[] = []
  let pending = 0

  for (const raw of lines.slice(1)) {
    const row = splitCsv(raw)
    if (!row.some(c => c.trim())) continue
    const type = at(row, 'transaction_type').toUpperCase()
    // REFUND rows carry a negative amount and reduce that day's deposit.
    const isRefund = type === 'REFUND'
    if (type && type !== 'PAYMENT' && !isRefund) continue

    const ref = at(row, 'reference_id')
    const settled = at(row, 'settlement_status').toUpperCase() === 'SETTLED'
    const date = at(row, 'settlement_date')
    if (!settled || !date) {
      pending++
      // No bank date means no payout — but the net is already known, and it is
      // what the P&L fee line is derived from. Kept aside rather than dropped.
      if (OWN_REF_START.test(ref) && !isRefund) {
        netOnly.push({
          bookingRef: ref.slice(0, OWN_REF_LENGTH),
          gross: num(at(row, 'transaction_amount')) || null,
          net: round2(num(at(row, 'net_amount'))),
        })
      }
      continue
    }

    const line: PayoutLine = {
      // "SANN00382-mtwo4k0m" — our booking_ref is everything before the dash.
      bookingRef: OWN_REF_START.test(ref) ? ref.slice(0, OWN_REF_LENGTH) : null,
      otaReservationNo: ref || null,
      gross: num(at(row, 'transaction_amount')) || null,
      net: round2(num(at(row, 'net_amount'))),
      commission: null,
      fee: num(at(row, 'fee_amount')) || null,
      vat: num(at(row, 'vat_amount')) || null,
      guestName: at(row, 'card_holder_name') || null,
      checkIn: null, checkOut: null,
      isRefund,
      note: at(row, 'payment_method') || null,
    }
    if (!bySettlement.has(date)) bySettlement.set(date, [])
    bySettlement.get(date)!.push(line)
  }

  if (pending) {
    warnings.push(
      `มี ${pending} รายการที่ Beam ยังไม่โอน (ไม่ใช่ SETTLED) — ยังรับเงินเข้าบัญชีไม่ได้` +
      (netOnly.length ? ` แต่จะเติม net ให้ ${netOnly.length} การจอง เพื่อให้ค่าธรรมเนียมขึ้นใน P&L ทันที` : ''))
  }

  const payouts: ParsedPayout[] = [...bySettlement.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, lines]) => ({
      // Beam gives the deposit no id of its own, so the date names it — which
      // is also exactly how it appears on the statement: one line per day.
      reference: `BEAM-${date}`,
      payoutDate: date,
      // Nothing in this file states a deposit total; it is the sum of its lines.
      statedTotal: null,
      lines,
    }))

  return { provider: 'beam', payouts, warnings, netOnly }
}
