// Trip.com — Prepay statement, a real .xls (BIFF), read with the xlsx package
// already in the project.
//
// THE FILE SAYS NOTHING ABOUT WHEN THE MONEY ARRIVES
//
// Trip.com does not push a payout; an admin presses Collect and the transfer
// lands whenever it lands. There is no payout id and no settlement date
// anywhere in the export — only "Status: Paid", which means Trip.com considers
// it payable, not that it reached the bank. So payoutDate is null here and the
// person importing types the date off their own statement.
//
// That also decides how duplicates are caught. With no payout id to recognise,
// the guard is per booking: a booking already carrying a payout_id is skipped
// however many times the same statement is uploaded. The whole period can be
// exported every time without trimming it to the new rows.
//
// TWO TABLES IN ONE SHEET
//
// Rows run: a header, the reservations, a blank row, then "Campaigns" — a
// completely different table of TripPlus / Mobile Rate / XPOS balances whose
// columns do not line up with the first. Reading past the blank row books
// marketing balances as room revenue, so the blank row ends the read.
//
// REFUNDS ARE THEIR OWN ROWS
//
// A shortened stay appears twice: the original "Regular reservation" at full
// value and a "Refund" row with a negative amount against the same reservation
// number. Both belong to the deposit; reading only the positive rows overstates
// it by the refund.
//
// CONFIRMATION NO. IS NOT A KEY
//
// It looks like our booking_ref, and it is not one: an admin types it into the
// Trip.com extranet by hand to confirm the reservation. In the file this was
// learnt from, 47 of 60 rows had it empty and one of the 13 that were filled in
// was simply wrong — reservation 1433813599967581 (Suknisa/Saa, 1 Sep, ฿604.51)
// claims SANN00123, which in our system is a cancelled DIRECT booking for a
// different guest in April 2027. The booking that really holds that reservation
// number is SANN00124.
//
// So it travels as `statedRef` — shown, cross-checked, never matched on. The
// reservation number is the only key here, and it is Trip.com's own.
import * as XLSX from 'xlsx'
import type { ParseResult, ParsedPayout, PayoutLine } from './types'
import { round2 } from './types'
import { OWN_REF } from '@/lib/booking-ref'

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

/** "14-Aug-2026" → "2026-08-14". */
function iso(v: unknown): string | null {
  const s = String(v ?? '').trim()
  const m = /^(\d{1,2})-([A-Za-z]{3,5})-(\d{4})$/.exec(s)
  if (!m) return null
  const mon = MONTHS[m[2].toLowerCase()]
  return mon ? `${m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}

const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) ? n : 0
}

export function isTripComPrepay(rows: unknown[][]): boolean {
  const flat = rows.slice(0, 4).flat().map(v => String(v ?? '').toLowerCase())
  return flat.some(v => v.includes('prepay statement'))
    || (flat.some(v => v === 'reservation no.') && flat.some(v => v === 'confirmation no.'))
}

export function parseTripCom(buf: ArrayBuffer | Uint8Array): ParseResult {
  const wb = XLSX.read(buf, { type: 'array' })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' })
  const warnings: string[] = []

  const headerAt = rows.findIndex(r =>
    String(r?.[0] ?? '').trim() === 'Reservation type' && String(r?.[1] ?? '').trim() === 'Reservation no.')
  if (headerAt < 0) {
    return { provider: 'trip_com', payouts: [], warnings: ['ไม่พบหัวตารางรายการจองในไฟล์'] }
  }
  const head = rows[headerAt].map(c => String(c ?? '').trim())
  const col = (name: string) => head.indexOf(name)
  const C = {
    type: col('Reservation type'), res: col('Reservation no.'), conf: col('Confirmation no.'),
    ci: col('Check-in'), co: col('Check-out'), guest: col('Guest name(s)'),
    amount: col('Settlement amount'), status: col('Status'),
  }

  // The statement's own figure, printed above the table.
  let statedTotal: number | null = null
  for (const r of rows.slice(0, headerAt)) {
    const m = /Total prepaid amount\s+THB\s+([\d,]+\.?\d*)/i.exec(r.map(c => String(c ?? '')).join(' '))
    if (m) statedTotal = round2(num(m[1]))
  }

  const lines: PayoutLine[] = []
  let unpaid = 0
  for (let i = headerAt + 1; i < rows.length; i++) {
    const r = rows[i]
    const type = String(r?.[C.type] ?? '').trim()
    // The blank row before "Campaigns" is the end of the reservations.
    if (!type || type === 'Campaigns') break

    const status = String(r?.[C.status] ?? '').trim()
    if (status && status.toLowerCase() !== 'paid') { unpaid++; continue }

    const amount = round2(num(r?.[C.amount]))
    const isRefund = type.toLowerCase() === 'refund' || amount < 0
    const conf = String(r?.[C.conf] ?? '').trim()
    lines.push({
      otaReservationNo: String(r?.[C.res] ?? '').trim() || null,
      // Never a key here — see the header.
      bookingRef: null,
      statedRef: OWN_REF.test(conf) ? conf : null,
      // The statement gives one figure only: what Trip.com will pay. The gross
      // and the commission are not in this file, so they are not invented.
      gross: null,
      net: amount,
      commission: null, fee: null, vat: null,
      guestName: String(r?.[C.guest] ?? '').trim() || null,
      checkIn: iso(r?.[C.ci]), checkOut: iso(r?.[C.co]),
      isRefund,
      note: isRefund ? 'Refund' : null,
    })
  }

  if (unpaid) warnings.push(`มี ${unpaid} รายการที่ยังไม่เป็น Paid — ข้ามไว้ก่อน`)
  warnings.push('ไฟล์ Trip.com ไม่ได้ระบุวันที่เงินเข้าบัญชี — กรุณากรอกวันที่จาก statement ธนาคาร')

  const sum = round2(lines.reduce((a, l) => a + l.net, 0))
  if (statedTotal != null && Math.abs(sum - statedTotal) > 0.01) {
    warnings.push(`ผลรวมรายการ ฿${sum.toFixed(2)} ไม่ตรงกับยอดในไฟล์ ฿${statedTotal.toFixed(2)}`)
  }

  return {
    provider: 'trip_com',
    payouts: lines.length ? [{ reference: null, payoutDate: null, statedTotal, lines }] : [],
    warnings,
  }
}
