// lib/inbound/airbnb-th — the same Airbnb reservation, printed in Thai.
//
// Airbnb renders the host page in whatever language the host has set, so two
// people at one desk export two different documents for one reservation. The
// LAYOUT is identical — same fields, same order, same money — only the labels
// change, which is why this translates rather than parses: one Airbnb parser
// stays the single source of truth about what the page means.
//
// Nothing but labels, months and count words is touched. Every number, date and
// amount already arrives in the same form in both languages.
//
// THE SPACES
//
// Thai has no word spaces, but this PDF is full of them: "เช็คอิ น", "2 คื น",
// "ส . ค .". Chrome's print path emits a separate text run per glyph cluster and
// the extractor, which cannot know Thai, joins runs with a space. Nothing
// matches until those are closed up — and they can only be closed BETWEEN Thai
// letters, because the spaces around Latin words and numbers are real.
import type { OtaReservation } from './ota-pdf'

/** Thai letters and the marks that hang off them. */
const TH = '\\u0E00-\\u0E7F'

/**
 * Close the spaces the renderer inserted inside Thai words.
 *
 * Only a space with a Thai character on BOTH sides is removed, so
 * "เกสต์ 1 คน" keeps the spaces around the digit while "คื น" becomes "คืน".
 * Run repeatedly: "ส . ค ." needs three passes, each closing one gap.
 */
export function closeThaiSpaces(s: string): string {
  // ◌ํ + า drawn where the font means ำ. The renderer emits the two component
  // glyphs and the ToUnicode map hands both back, so "ชําระ" arrives where the
  // word is "ชำระ". The pair is not valid Thai on its own, so folding it is
  // safe — and it has to happen before any label can match.
  let out = String(s ?? '').replace(/\u0E4D\u0E32/g, '\u0E33')
  const re = new RegExp(`([${TH}])[ \\t]+(?=[${TH}])`, 'g')
  for (let i = 0; i < 6; i++) {
    const next = out.replace(re, '$1')
    if (next === out) break
    out = next
  }
  // "ส.ค ." and "ส . ค." both collapse to "ส.ค." once the letters have joined.
  return out.replace(new RegExp(`([${TH}])[ \\t]*\\.[ \\t]*`, 'g'), '$1.')
}

/** Labels, longest first so a prefix never eats a longer label. */
const LABELS: [RegExp, string][] = [
  // Before เกสต์ below, which would otherwise eat the second half of it. This
  // heading is what the guest's name sits under, and on a page saved after the
  // stay it is the only anchor left: the "About <name>" block that the English
  // parser prefers comes through this renderer with its tone marks dropped, so
  // neither spelling of เกี่ยวกับ survives to be matched.
  [/รีวิวเกสต์/g, 'Review guest'],
  [/การรับเงินของโฮสต์/g, 'Host payout'],
  [/ค่าบริการโฮสต์/g, 'Host service fee'],
  [/ค่าบริการเกสต์/g, 'Guest service fee'],
  [/ค่าทำความสะอาด/g, 'Cleaning fee'],
  [/รายละเอียดการจอง/g, 'Booking details'],
  [/นโยบายยกเลิกการจอง/g, 'Cancellation policy'],
  [/รหัสประตูที่แนะนำ/g, 'Suggested door code'],
  [/ยอดรวม/g, 'Total'],
  [/เกสต์ชำระ/g, 'Guest paid'],
  [/รหัสยืนยัน/g, 'Confirmation code'],
  [/วันที่จอง/g, 'Booking date'],
  [/เช็คเอาท์/g, 'Checkout'],
  [/เช็คเอาต์/g, 'Checkout'],
  [/เช็คอิน/g, 'Check-in'],
  [/ค่าห้อง/g, 'room fee'],
  [/ยกเลิกแล้ว/g, 'cancelled'],
  // "วันนี้" is Airbnb's relative date for whichever end is today. Left as the
  // English word so the parser's own "Today dates nothing" path handles it and
  // recovers the day by counting nights from the other end.
  [/วันนี้?/g, 'Today'],
  [/เบอร์โทร/g, 'Phone'],
  [/เกสต์/g, 'Guests'],
]

/** "2 คืน" → "2 nights"; "ผู้ใหญ่ 1 คน" → "1 adult" (Thai puts the noun first). */
const COUNTS: [RegExp, string][] = [
  [/ผู้ใหญ่\s*(\d+)\s*(?:ท่าน|คน)?/g, '$1 adult'],
  [/เด็ก\s*(\d+)\s*(?:ท่าน|คน)?/g, '$1 child'],
  [/ทารก\s*(\d+)\s*(?:ท่าน|คน)?/g, '$1 infant'],
  [/(\d+)\s*คืน/g, '$1 nights'],
]

/** ส.ค. → Aug. Airbnb prints Gregorian years in Thai too. */
// `S` between the letters: the extractor puts every drawn run on its own line,
// so "ส.ค." reaches us as four lines. Months are unambiguous enough to be
// matched across that; labels are not, and are left alone.
const S = '[\\s.]*'
const mon = (a: string, b: string) => new RegExp(a + S + b + S, 'g')
const MONTHS: [RegExp, string][] = [
  [mon('มี', 'ค'), ' Mar '], [mon('เม', 'ย'), ' Apr '], [mon('มิ', 'ย'), ' Jun '],
  [mon('ม', 'ค'), ' Jan '],  [mon('ก', 'พ'), ' Feb '],  [mon('พ', 'ค'), ' May '],
  [mon('ก', 'ค'), ' Jul '],  [mon('ส', 'ค'), ' Aug '],  [mon('ก', 'ย'), ' Sep '],
  [mon('ต', 'ค'), ' Oct '],  [mon('พ', 'ย'), ' Nov '],  [mon('ธ', 'ค'), ' Dec '],
]

/**
 * Weekday prefixes, dropped.
 *
 * "ส. 29 Aug 2026" only gives the date parser a word to trip over — and the
 * letter, the dot and the day number each arrive on their own line, so the
 * whitespace here has to be as permissive as the month patterns above.
 */
const WEEKDAYS = /(?:^|\s)(จ|อ|พฤ|พ|ศ|ส|อา)\s*\.\s*(?=\d)/g

/**
 * Is this an Airbnb page written in Thai?
 *
 * Keyed on the confirmation-code label together with one of Airbnb's own money
 * headings — either alone appears on other channels' Thai documents.
 */
export function isThaiAirbnb(text: string): boolean {
  const t = closeThaiSpaces(String(text ?? ''))
  return /รหัสยืนยัน/.test(t) && /(เกสต์ชำระ|การรับเงินของโฮสต์)/.test(t)
}

const MON = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec'

/**
 * Put the translated words back into the SHAPE the English page has.
 *
 * Translating the labels is only half the job. The extractor emits one line per
 * drawn run, and Thai draws in different places than English does, so a label
 * and its value can end up sharing a line while a date is split across two.
 * The Airbnb parser reads "label, newline, value" and wants a whole date on one
 * line — perfectly reasonable of it, and cheaper to satisfy here than to teach
 * the parser two layouts.
 */
function relineate(t: string): string {
  return t
    // "Check-in 29" → the value belongs on its own line.
    .replace(/(Check-in|Checkout|Booking date|Confirmation code)[ \t]+(?=\S)/g, '$1\n')
    // "29\nAug 2026" → one date.
    .replace(new RegExp(`(\\d{1,2})[ \\t]*\\n[ \\t]*(?=(?:${MON})\\b)`, 'g'), '$1 ')
    // "Total\n(THB)" → the heading the money blocks are keyed on.
    .replace(/Total[\s]*\([\s]*THB[\s]*\)/g, 'Total (THB)')
}

/** Thai page in, the English wording the Airbnb parser already reads out. */
export function airbnbThToEnglish(text: string): string {
  let t = closeThaiSpaces(String(text ?? ''))
  t = t.replace(WEEKDAYS, ' ')
  for (const [re, en] of LABELS) t = t.replace(re, en)
  for (const [re, en] of COUNTS) t = t.replace(re, en)
  for (const [re, en] of MONTHS) t = t.replace(re, en)
  return relineate(t)
}

/** Convenience for callers that already hold a parsed reservation. */
export type { OtaReservation }
