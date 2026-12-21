// Booking.com — payout statement PDF.
//
// The cleanest of the three to match, because every line carries the booking
// number and the document carries a Payout ID of its own: re-uploading the same
// statement is recognised before a single line is read.
//
// WHAT THE LAYOUT DOES
//
// Extracted text is one value per line, and a reservation is a block:
//
//   Reservation / 6659891958 / Reservation / <dates> / <guest> /
//   Booking.com B.V. / THB / 9847.76 / -1464.04 / -246.19 / -119.71 / 8017.82
//
// Two things stop this being read by line offset, and both were found in real
// files rather than imagined:
//
//   · A date breaks across lines differently from file to file — "4 / Sept /
//     2026" in one, "31 Aug / 2026" in another — so the block's head is
//     rejoined into one string and the dates lifted out with a regex.
//   · A guest name is one line or two ("lim su ghee" against "SITI NURSYAHIDAH
//     / HAZIRAH SHAFIE"), so what remains after the dates come out IS the name,
//     cut at the payments provider.
//
// The five amounts are the only bare decimals in a block, in a fixed order, so
// those are read positionally — and the statement's own "Total payout" is the
// check on all of it: if the lines do not add up to it, the file is refused
// rather than half-believed.
import type { ParseResult, ParsedPayout, PayoutLine } from './types'
import { round2 } from './types'

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}
const DATE_RE = /\d{1,2}\s+[A-Za-z]{3,5}\.?\s+\d{4}/g

function iso(s: string): string | null {
  const m = /(\d{1,2})\s+([A-Za-z]{3,5})\.?\s+(\d{4})/.exec(s)
  if (!m) return null
  const mon = MONTHS[m[2].toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()]
  if (!mon) return null
  return `${m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

const money = (s: string) => round2(Number(s.replace(/,/g, '').replace(/THB/i, '').trim()))

export function isBookingComPayout(text: string): boolean {
  return /Payout statement/i.test(text) && /Payout ID/i.test(text)
}

export function parseBookingCom(text: string): ParseResult {
  const lines = text.split('\n').map(l => l.trim())
  const warnings: string[] = []

  const after = (label: RegExp) => {
    const i = lines.findIndex(l => label.test(l))
    if (i < 0) return null
    // The value is on the label's own line or the next one — "Payout date " is
    // printed with its trailing space and the date beneath it.
    const same = lines[i].replace(label, '').trim()
    return same || lines[i + 1]?.trim() || null
  }

  const reference = after(/^Payout ID\s*/i)
  const payoutDate = iso(after(/^Payout date\s*/i) ?? '')
  const totalRaw = after(/^Total payout\s*/i)
  const statedTotal = totalRaw ? money(totalRaw) : null

  // A block starts "Reservation / <digits> / Reservation".
  const starts: number[] = []
  for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i] === 'Reservation' && /^\d{6,}$/.test(lines[i + 1]) && lines[i + 2] === 'Reservation') {
      starts.push(i)
    }
  }

  const parsed: PayoutLine[] = []
  for (let n = 0; n < starts.length; n++) {
    const s = starts[n]
    const end = n + 1 < starts.length
      ? starts[n + 1]
      : (lines.findIndex((l, i) => i > s && /^Totals/i.test(l)) + 1 || lines.length)
    const blk = lines.slice(s, end)

    const nums = blk.filter(x => /^-?[\d,]+\.\d{2}$/.test(x))
    if (nums.length < 5) {
      warnings.push(`ข้ามรายการ ${blk[1]} — อ่านตัวเลขได้ไม่ครบ 5 ช่อง`)
      continue
    }
    const ci = blk.indexOf('THB')
    const head = blk.slice(3, ci < 0 ? blk.length : ci).join(' ')
    const dates = (head.match(DATE_RE) ?? []).slice(0, 2).map(iso)
    // Cut at the provider rather than deleting it: "B.V." ends in a full stop,
    // so a \b word boundary after it never matches and the tail leaks in.
    const name = head.split('Booking.com')[0]
      .replace(DATE_RE, ' ').replace(/\bReservation\b/g, ' ')
      .replace(/\s{2,}/g, ' ').trim()

    const gross = money(nums[0])
    const net = money(nums[4])
    parsed.push({
      otaReservationNo: blk[1],
      bookingRef: null,
      gross,
      net,
      // Printed as negatives; carried as positive costs.
      commission: Math.abs(money(nums[1])),
      fee: Math.abs(money(nums[2])),
      vat: Math.abs(money(nums[3])),
      guestName: name || null,
      checkIn: dates[0] ?? null,
      checkOut: dates[1] ?? null,
      // A cancellation appears as a negative net rather than its own row type.
      isRefund: net < 0,
    })
  }

  const sum = round2(parsed.reduce((a, l) => a + l.net, 0))
  if (statedTotal != null && Math.abs(sum - statedTotal) > 0.01) {
    // Refused rather than half-trusted: a mis-read line would attach real money
    // to the wrong booking, which is far worse than asking for the file again.
    warnings.push(
      `ผลรวมรายการ ฿${sum.toFixed(2)} ไม่ตรงกับ Total payout ฿${statedTotal.toFixed(2)} ในไฟล์ — อ่านไฟล์ไม่ครบ กรุณาส่งไฟล์ให้ผู้ดูแลระบบตรวจ`,
    )
  }

  return {
    provider: 'booking_com',
    payouts: parsed.length ? [{ reference, payoutDate, statedTotal, lines: parsed }] : [],
    warnings,
  }
}
