// Which channel sent this file, and hand it to the right reader.
//
// Decided from the CONTENT, never the filename or the extension. Staff rename
// downloads, and two of the three channels use formats the other could also
// have used — a .csv is Beam's shape or it is not, whatever it is called.
//
// Beam publishes two exports and only one of them can be used. The wrong one is
// recognised on purpose so it can be refused by name, rather than parsed into
// an empty result that reads as "this file has nothing in it".
import { pdfToText } from '@/lib/inbound/pdf-text'
import * as XLSX from 'xlsx'
import type { ParseResult } from './types'
import { isBeamTransactions, isBeamBalances, parseBeam } from './beam'
import { isBookingComPayout, parseBookingCom } from './booking-com'
import { isTripComPrepay, parseTripCom } from './trip-com'
import { isAirbnbPayout, parseAirbnb } from './airbnb'

export * from './types'

export class UnreadableFile extends Error {}

export function parsePayoutFile(buf: Buffer, filename = ''): ParseResult {
  // A PDF announces itself in its first bytes.
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    const text = pdfToText(buf)
    if (!text.trim()) {
      throw new UnreadableFile('อ่านข้อความใน PDF ไม่ได้ — ไฟล์อาจเป็นรูปสแกน')
    }
    if (isBookingComPayout(text)) return parseBookingCom(text)
    throw new UnreadableFile('PDF นี้ไม่ใช่ Payout statement ของ Booking.com')
  }

  // Excel — both the modern zip container and the legacy OLE2 .xls.
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b
  const isOle = buf.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1'
  if (isZip || isOle) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(
      XLSX.read(buf, { type: 'buffer' }).Sheets[XLSX.read(buf, { type: 'buffer' }).SheetNames[0]],
      { header: 1, defval: '' },
    )
    if (isTripComPrepay(rows)) return parseTripCom(buf)
    throw new UnreadableFile('ไฟล์ Excel นี้ไม่ใช่ Prepay statement ของ Trip.com')
  }

  // Everything else is read as text.
  const text = buf.toString('utf8').replace(/^﻿/, '')
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  if (isBeamTransactions(first)) return parseBeam(text)
  if (isAirbnbPayout(first)) return parseAirbnb(text)
  if (isBeamBalances(first)) {
    throw new UnreadableFile(
      'นี่คือไฟล์ Balances ของ Beam ซึ่งไม่มีเลขอ้างอิงการจอง จับคู่กับรายการไม่ได้ — '
      + 'กรุณาดาวน์โหลด Transaction History แทน',
    )
  }
  throw new UnreadableFile(
    `ไม่รู้จักรูปแบบไฟล์นี้${filename ? ` (${filename})` : ''} — รองรับ Beam Transaction History (CSV), `
    + 'Airbnb Earnings (CSV), Booking.com Payout statement (PDF) และ Trip.com Prepay statement (XLS)',
  )
}
