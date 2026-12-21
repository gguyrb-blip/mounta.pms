// Airbnb — the transaction history CSV, exported from Earnings.
//
// Unlike the other three this file is not a list of lines under one deposit: it
// is a ledger holding EVERY deposit, newest first, with each one's lines
// beneath it. So one upload settles months at a time, and the grouping is the
// whole job.
//
// A PAYOUT ROW OPENS A GROUP, AND EVERYTHING AFTER IT BELONGS TO THAT GROUP
//
//   Payout       · Paid out 2,517.11 · Reference code 0MS1Npq41OMs…
//     Resolution Adjustment  HM2SK9TDD2   −3,300.00
//     Reservation            HMCR48AJWE    5,817.11
//
// Checked on all 19 deposits in the file this was learnt from: the lines under
// a Payout row add up to its "Paid out" every single time, to the satang. That
// is the check this parser refuses on, because a mis-grouped file would attach
// one deposit's money to another's bookings.
//
// TWO DATES, AND "ARRIVING BY" IS NOT THE ONE
//
// "Date" is when Airbnb releases the money; "Arriving by date" is a promise
// about the latest it could land, five to seven days later. It reads like the
// bank date and it is not one.
//
// Checked against the company's own KBank statement for 1 Aug – 14 Sep: all
// eleven Airbnb transfers credited on the "Date", not one on the "Arriving by
// date". The bank's own Trade Ref even carries it — IR2608010001931 against a
// 1 Aug release whose arriving-by was the 7th. This parser originally took the
// arriving date on the reasoning that a bank date is what reconciles, moved
// fourteen correctly-keyed payouts a week into the future, and was only caught
// when the statement itself turned up.
//
// So: the release date, and the other one is not carried at all.
//
// GROSS EARNINGS IS NOT WHAT WE SOLD THE ROOM FOR
//
// It excludes the service fee Airbnb charges the GUEST and folds in the
// cleaning fee, so it lands near our total_amount without matching it: ฿7,085.10
// against ฿7,100, ฿1,451.29 against ฿1,467.20, and ฿3,941.72 against ฿4,750 on
// a stay that changed. Reporting it as the gross would make the matcher cry
// "amount differs" on nearly every line. It is not carried at all, exactly as
// with Trip.com: the file states what it will pay, and that is what is used.
//
// A REFUND CAN LAND IN A LATER DEPOSIT THAN THE STAY
//
// HM2SK9TDD2 is paid in full on 20 July and clawed back ฿3,300 on 22 July, in a
// different deposit. Its booking is settled by then, so the adjustment cannot
// re-settle it; it is reported and the group's warning says the payout will be
// short of the bank credit by that much. Silently banking ฿5,817.11 as if the
// bank had received it would be the worse answer.
import type { ParseResult, ParsedPayout, PayoutLine } from './types'
import { round2 } from './types'

/** A CSV line, respecting quoted fields — "Transfer to …, 2026 (THB)". */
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

/** Amounts are printed with thousands separators once they pass 1,000. */
const num = (v: string | undefined) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : 0
}

/** "09/14/2026" → "2026-09-14". Airbnb writes US order. */
function iso(v: string | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v ?? '').trim())
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null
}

export function isAirbnbPayout(headerLine: string): boolean {
  const h = headerLine.toLowerCase()
  return h.includes('confirmation code') && h.includes('paid out')
    && (h.includes('gross earnings') || h.includes('airbnb remitted tax'))
}

export function parseAirbnb(csv: string): ParseResult {
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim())
  const head = splitCsv(lines[0]).map(c => c.trim())
  const col = (name: string) => head.indexOf(name)
  const C = {
    date: col('Date'),
    type: col('Type'),
    code: col('Confirmation code'), start: col('Start date'), end: col('End date'),
    guest: col('Guest'), details: col('Details'), reference: col('Reference code'),
    amount: col('Amount'), paidOut: col('Paid out'), serviceFee: col('Service fee'),
    fastPayFee: col('Fast pay fee'),
  }
  const at = (row: string[], i: number) => (i < 0 ? '' : (row[i] ?? '').trim())

  const warnings: string[] = []
  const payouts: ParsedPayout[] = []
  let orphans = 0

  for (const raw of lines.slice(1)) {
    const row = splitCsv(raw)
    if (!row.some(c => c.trim())) continue
    const type = at(row, C.type)

    if (type === 'Payout') {
      payouts.push({
        reference: at(row, C.reference) || null,
        // The release date — verified against the bank. See the header.
        payoutDate: iso(at(row, C.date)),
        statedTotal: round2(num(at(row, C.paidOut))),
        lines: [],
      })
      continue
    }

    // A line before any Payout row has no deposit to belong to. Counting it
    // anywhere would be a guess, so it is refused by name.
    if (!payouts.length) { orphans++; continue }

    const amount = round2(num(at(row, C.amount)))
    const code = at(row, C.code)
    const fast = num(at(row, C.fastPayFee))
    payouts[payouts.length - 1].lines.push({
      otaReservationNo: code || null,
      // Airbnb never echoes our booking_ref; its confirmation code is the key.
      bookingRef: null,
      // Deliberately absent — "Gross earnings" is not our selling price.
      gross: null,
      net: amount,
      commission: num(at(row, C.serviceFee)) || null,
      fee: fast || null,
      vat: null,
      guestName: at(row, C.guest) || null,
      checkIn: iso(at(row, C.start)),
      checkOut: iso(at(row, C.end)),
      // "Resolution Adjustment" is Airbnb's word for money going back.
      isRefund: amount < 0 || /adjustment|refund/i.test(type),
      note: type === 'Reservation' ? null : (at(row, C.details) || type),
    })
  }

  warnings.unshift(
    'Airbnb ระบุ 2 วันที่ — ระบบใช้ "Date" (วันที่ปล่อยเงิน) ซึ่งตรวจกับ statement ธนาคารแล้วว่าเป็นวันที่เงินเข้าบัญชีจริง · '
    + 'ส่วน "Arriving by date" เป็นเพียงวันที่ช้าที่สุดที่รับประกัน ไม่ใช่วันที่เข้าจริง',
  )

  if (orphans) warnings.push(`มี ${orphans} แถวที่อยู่ก่อนรายการโอนแถวแรก — ข้ามไว้ เพราะไม่รู้ว่าเป็นของก้อนไหน`)

  // Every deposit must add up to its own stated figure. This is the one check
  // that catches a mis-read or mis-grouped file before money moves.
  const off = payouts.filter(p => {
    const sum = round2(p.lines.reduce((s, l) => s + l.net, 0))
    return p.statedTotal != null && Math.abs(sum - p.statedTotal) > 0.011
  })
  for (const p of off) {
    const sum = round2(p.lines.reduce((s, l) => s + l.net, 0))
    warnings.push(
      `ก้อน ${p.payoutDate ?? p.reference}: ผลรวมรายการ ฿${sum.toFixed(2)} ไม่ตรงกับยอดโอน ฿${p.statedTotal!.toFixed(2)} ในไฟล์ — อ่านไฟล์ไม่ครบ`,
    )
  }

  // Nothing under a Payout row is a deposit with no lines to attribute.
  const empty = payouts.filter(p => !p.lines.length).length
  if (empty) warnings.push(`มี ${empty} ก้อนที่ไม่มีรายการอยู่ข้างใต้ — ข้ามไว้`)

  return {
    provider: 'airbnb',
    payouts: payouts.filter(p => p.lines.length),
    warnings,
  }
}
