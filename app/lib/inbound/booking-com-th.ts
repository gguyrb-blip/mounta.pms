// lib/inbound/booking-com-th — the same Booking.com reservation, printed in Thai.
//
// The extranet exports in whatever language the staff member has it set to, so
// two people at the same desk produce two different documents for one channel.
// The LAYOUT is identical — same fields, same order, same money — only the
// labels change, which is why this translates rather than parses: one reservation
// parser stays the single source of truth about what a Booking.com PDF means.
//
// Everything here is a label, a month, or a room word. No number, date or amount
// is transformed — those are already in the same form in both languages.
//
// The double-sara-am artifact. Thai PDFs come out with "จำานวน" where the word
// is "จำนวน": the font draws ำ as two glyphs and the ToUnicode map hands both
// back. The sequence ำ+า is not valid Thai, so collapsing it is safe and has to
// happen before any label can match.

/** Labels, longest first so a prefix never eats a longer label. */
const LABELS: [RegExp, string][] = [
  [/ยอดที่นำมาคำนวณคอมมิชชั่น\s*:/g, 'Commissionable amount:'],
  [/เวลาโดยประมาณที่จะถึงที่พัก\s*:/g, 'Approximate arrival time:'],
  [/จำนวนยูนิต\s*\/\s*ห้องพักทั้งหมด\s*:/g, 'Total units/rooms:'],
  [/จำนวนผู้เข้าพักทั้งหมด\s*:/g, 'Total guests:'],
  [/ราคารวมของยูนิต\s*\/\s*ห้องพัก/g, 'Total unit/room price'],
  [/ภาษาที่ใช้สื่อสาร\s*:/g, 'Preferred language:'],
  [/ข้อมูลผู้เข้าพัก\s*:/g, 'Guest information:'],
  [/หมายเลขการจอง\s*:/g, 'Booking number:'],
  [/ระยะเวลาเข้าพัก\s*:/g, 'Length of stay:'],
  [/ระยะเข้าพัก\s*:/g, 'Length of stay:'],
  [/คอมมิชชั่นและค่าธรรมเนียม\s*:/g, 'Commission and charges:'],
  [/คอมมิชชั่น\s*:/g, 'Commission:'],
  [/ราคารวม\s*:/g, 'Total price:'],
  [/เช็คเอาท์\s*:/g, 'Check-out:'],
  [/เช็คเอาต์\s*:/g, 'Check-out:'],
  [/เช็คอิน\s*:/g, 'Check-in:'],
  [/ชื่อผู้เข้าพัก\s*:/g, 'Guest name:'],
  // Meal plans — the line that closes a unit's header block.
  [/ไม่รวมมื้ออาหาร/g, 'No meal'],
  [/รวมอาหารเช้า/g, 'Breakfast'],
  [/ยกเลิกแล้ว/g, 'cancelled'],
]

/** "1 คืน" → "1 night"; "ผู้ใหญ่ 1 ท่าน" → "1 adult" (Thai puts the noun first). */
const COUNTS: [RegExp, string][] = [
  [/ผู้ใหญ่\s*(\d+)\s*(?:ท่าน|คน)?/g, '$1 adult'],
  [/เด็ก\s*(\d+)\s*(?:ท่าน|คน)?/g, '$1 child'],
  [/(\d+)\s*คืน/g, '$1 night'],
  [/(\d+)\s*ท่าน/g, '$1 guest'],
]

/** ส.ค. → Aug. Booking.com prints Gregorian years in Thai too, so only the
 *  month name needs replacing. */
const MONTHS: [RegExp, string][] = [
  [/ม\.?ค\.?/g, 'Jan'], [/ก\.?พ\.?/g, 'Feb'], [/มี\.?ค\.?/g, 'Mar'],
  [/เม\.?ย\.?/g, 'Apr'], [/พ\.?ค\.?/g, 'May'], [/มิ\.?ย\.?/g, 'Jun'],
  [/ก\.?ค\.?/g, 'Jul'], [/ส\.?ค\.?/g, 'Aug'], [/ก\.?ย\.?/g, 'Sep'],
  [/ต\.?ค\.?/g, 'Oct'], [/พ\.?ย\.?/g, 'Nov'], [/ธ\.?ค\.?/g, 'Dec'],
]

/** Weekday names, dropped: the date parser reads "24 Aug 2026" and a leading
 *  "จันทร์" is only noise it has to skip. */
const WEEKDAYS = /(จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)/g

/**
 * Room words, not room names.
 *
 * The room is matched to ours by token overlap, so the job here is to produce
 * the WORDS that carry the meaning — "male", "dormitory", "bunk" — not a
 * polished translation. Longest first, because ห้องพักรวมชาย contains ห้องพัก.
 */
const ROOM_WORDS: [RegExp, string][] = [
  [/เตียงสองชั้น/g, 'Bunk Bed'],
  [/ห้องพักรวมชาย/g, 'Male Dormitory Room'],
  [/ห้องพักรวมหญิง/g, 'Female Dormitory Room'],
  [/ห้องพักรวม/g, 'Dormitory Room'],
  [/ห้องน้ำในตัว/g, 'Private Bathroom'],
  [/ห้องเตียงคู่/g, 'Double Room'],
  [/ห้องดับเบิล/g, 'Double Room'],
  [/ห้องแฟมิลี่/g, 'Family Room'],
  [/ห้องครอบครัว/g, 'Family Room'],
  [/ห้องเตียงแฝด/g, 'Twin Room'],
  [/ห้องพัก/g, 'Room'],
  [/เตียง/g, 'Bed'],
  [/ชาย/g, 'Male'],
  [/หญิง/g, 'Female'],
  [/พร้อม/g, 'with'],
  [/ใน/g, 'in'],
]

/** ำ drawn as two glyphs — "จำานวน" is "จำนวน". */
export const fixSaraAm = (s: string) => String(s ?? '').replace(/ำา/g, 'ำ')

/**
 * Is this a Booking.com document written in Thai?
 *
 * Keyed on the commissionable-amount line, which is Booking.com's own
 * accounting wording and appears on no other channel's sheet. The booking
 * number alone would not do: every channel prints one.
 */
export function isThaiBookingCom(text: string): boolean {
  const t = fixSaraAm(String(text ?? ''))
  if (/ยอดที่นำมาคำนวณคอมมิชชั่น/.test(t)) return true
  return /หมายเลขการจอง/.test(t) && /คอมมิชชั่น/.test(t)
}

/**
 * Thai reservation text → the English wording the parser already understands.
 * Applied to REFLOWED text: the extranet splits "จำนวนยูนิต/" and
 * "ห้องพักทั้งหมด:" across two lines, and a label cannot match until the
 * writer's own line breaks have been undone.
 */
export function thaiBookingComToEnglish(text: string): string {
  let t = fixSaraAm(text)
  for (const [re, to] of LABELS) t = t.replace(re, to)
  // Padded: Thai does not space its words, so "เตียงสองชั้นในห้องพักรวมชาย"
  // would come out as "Bunk BedinMale Dormitory Room" and lose the tokens the
  // room matcher counts. The trailing whitespace pass collapses the doubles.
  for (const [re, to] of ROOM_WORDS) t = t.replace(re, ` ${to} `)
  for (const [re, to] of COUNTS) t = t.replace(re, to)
  t = t.replace(WEEKDAYS, '')
  for (const [re, to] of MONTHS) t = t.replace(re, to)
  // Whitespace only — never touching line breaks, which carry the layout.
  return t.split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).join('\n')
}
