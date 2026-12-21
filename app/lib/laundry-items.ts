// lib/laundry-items — the laundry's own form, transcribed.
//
// Eighteen lines from the ใบส่งผ้า that ซักทุกวัน hands over, in the order they
// are printed on it. The order matters more than it looks: the housekeeper is
// holding the paper slip in one hand and the phone in the other, and a list
// that reads top-to-bottom the same way is the difference between ticking and
// hunting. It used to be JJ Laundry's twenty-four lines, which stopped being
// the paper in the housekeeper's hand on 22 Sept 2026 — same job, different
// names, different order.
//
// Keys are stable and stored; labels are display only. So a line that exists
// on both slips keeps its key through the change: `bedsheet_s` was "ผ้าปูที่นอน
// (เล็ก)" and is now "ผ้าปูรัดมุม 3.5 ฟ", and its 172 recorded pieces are still
// its own. Lines only ซักทุกวัน has are new keys; lines only JJ had are in
// RETIRED_ITEMS below.
export interface LaundryItem {
  key: string
  no: number
  th: string
}

export const LAUNDRY_ITEMS: LaundryItem[] = [
  { no: 1,  key: 'flat_sheet_s',      th: 'ผ้าปูเล็ก' },
  { no: 2,  key: 'flat_sheet_l',      th: 'ผ้าปูใหญ่' },
  { no: 3,  key: 'bedsheet_s',        th: 'ผ้าปูรัดมุม 3.5 ฟ' },
  { no: 4,  key: 'bedsheet_l',        th: 'ผ้าปูใหญ่รัดมุม 5-6 ฟ' },
  { no: 5,  key: 'duvet_cover_s',     th: 'ปลอกนวมเล็ก' },
  { no: 6,  key: 'duvet_cover_l',     th: 'ปลอกนวมใหญ่' },
  { no: 7,  key: 'pillowcase_l',      th: 'ปลอกหมอน' },
  { no: 8,  key: 'bath_towel',        th: 'ผ้าเช็ดตัว' },
  { no: 9,  key: 'face_towel',        th: 'ผ้าเช็ดหน้า' },
  { no: 10, key: 'foot_towel',        th: 'ผ้าเช็ดเท้า' },
  { no: 11, key: 'mattress_pad_s',    th: 'กันเปื้อนเล็ก 3.5 ฟ' },
  { no: 12, key: 'mattress_pad_l',    th: 'กันเปื้อนใหญ่ 5-6 ฟ' },
  { no: 13, key: 'duvet_inner_s',     th: 'ไส้นวมเล็ก 3.5 ฟ' },
  { no: 14, key: 'duvet_inner_l',     th: 'ไส้นวมใหญ่ 5-6 ฟ' },
  { no: 15, key: 'blanket',           th: 'ผ้าห่มบาง' },
  { no: 16, key: 'duvet_s',           th: 'ผ้านวมเล็ก 3.5 ฟ' },
  { no: 17, key: 'duvet_l',           th: 'ผ้านวมใหญ่ 5-6 ฟ' },
  // Not on the printed slip, but on the bill: ซักทุกวัน charged ม่าน ฿80 and
  // ปูโต๊ะ ฿40 at ลีการ์เดนท์ in October. Without a line of their own the
  // housekeeper can only record them as อื่นๆ, which cannot carry a price —
  // four pieces worth ฿260 sat in the "no price" warning all month. They go
  // after the slip's eighteen so the paper order still reads top to bottom,
  // with อื่นๆ kept last as the catch-all it is.
  { no: 19, key: 'curtain',           th: 'ม่าน' },
  { no: 20, key: 'tablecloth_s',      th: 'ผ้าปูโต๊ะ' },
  { no: 21, key: 'other',             th: 'อื่นๆ' },
]

/**
 * Lines the form no longer offers, kept only so a stored count is never lost.
 *
 * Nine of JJ Laundry's twenty-four lines are not on ซักทุกวัน's slip. Two of
 * them have real counts behind them — ปลอกหมอนอิง (3 pieces, one batch) and
 * ผ้าคาดเตียง (1 piece, one batch) — and the other seven were never used.
 *
 * They stay here regardless of count, because everything that reads, totals,
 * prices or preserves is built from LAUNDRY_ALL_ITEMS, while the form is built
 * from LAUNDRY_ITEMS alone. Dropping a key outright would make cleanItems()
 * erase those pieces the moment a return was recorded against the batch, and
 * September's bill would quietly shrink by linen nobody could name.
 *
 * The numbers are 100+ so a retired line never collides with a slip line and
 * always sorts after them.
 */
export const RETIRED_ITEMS: LaundryItem[] = [
  { no: 101, key: 'pillowcase_s',       th: 'ปลอกหมอน (ขนาดเล็ก · รวมเป็นปลอกหมอนแล้ว)' },
  { no: 102, key: 'hand_towel',         th: 'ผ้าเช็ดมือ 12*12 (ไม่มีในใบซักทุกวัน)' },
  { no: 103, key: 'robe',               th: 'เสื้อคลุม (ไม่มีในใบซักทุกวัน)' },
  // Not on ซักทุกวัน's slip under this name, but they do wash it and they do
  // charge for it: at ลีการ์เดนท์ it is billed on the ปูโต๊ะ line, ฿40. Kept
  // under its own key so the piece is called what it is, priced so the row
  // totals, and labelled so nobody has to ask again.
  { no: 104, key: 'bed_runner',         th: 'ผ้าคาดเตียง (ร้านคิดเป็น ปูโต๊ะ)' },
  { no: 105, key: 'cushion_cover',      th: 'ปลอกหมอนอิง (ไม่มีในใบซักทุกวัน)' },
  { no: 106, key: 'pillow_protector_s', th: 'ซองกันเปื้อนหมอนเล็ก (ไม่มีในใบซักทุกวัน)' },
  { no: 107, key: 'pillow_protector_l', th: 'ซองกันเปื้อนหมอนใหญ่ (ไม่มีในใบซักทุกวัน)' },
  // tablecloth_s is NOT here any more: ซักทุกวัน bills one unsized ปูโต๊ะ, so
  // that key came back to the form relabelled — the same move bedsheet_s made.
  // Its larger twin stays retired, priced the same so an old row still totals.
  { no: 109, key: 'tablecloth_l',       th: 'ผ้าปูโต๊ะใหญ่ (ไม่มีในใบซักทุกวัน)' },
  { no: 110, key: 'napkin',             th: 'ผ้าแนปกิ้น (ไม่มีในใบซักทุกวัน)' },
]

/** Everything a stored batch might refer to, in the printed form's order. */
export const LAUNDRY_ALL_ITEMS: LaundryItem[] =
  [...LAUNDRY_ITEMS, ...RETIRED_ITEMS].sort((a, b) => a.no - b.no)

export const LAUNDRY_ITEM_KEYS = LAUNDRY_ALL_ITEMS.map(i => i.key)
export const LAUNDRY_LABEL: Record<string, string> =
  Object.fromEntries(LAUNDRY_ALL_ITEMS.map(i => [i.key, i.th]))

/**
 * Who washes it — the ones we currently send to.
 *
 * More than one entry turns the housekeeper's single confirmation into a choice
 * with no default, which is what a changeover needs: while two laundries are
 * both live, picking the wrong one is a real bag of linen going to the wrong
 * van, and a pre-selected answer is how that happens.
 *
 * Switching supplier is moving one line between this list and RETIRED_VENDORS.
 * A retired laundry can be sent nothing new, while every batch it already
 * washed keeps reading as a name rather than a raw key — and it keeps the key
 * it always had, so coming back does not make it a second shop that happens to
 * share a name.
 */
export const LAUNDRY_VENDORS = [
  // Live since 22 Sept 2026. `sub` is the shop's registered company name and
  // this one's is not on file — left empty rather than guessed, because it is
  // printed on the housekeeper's confirmation screen.
  { key: 'everyday', th: 'โรงซักผ้าทุกวัน', sub: '' },
] as const

/**
 * Laundries we no longer use, kept only so their old batches still read as a
 * name. Dropping the label along with the option would turn every historical
 * row into a raw database key, which is a worse record than the one we had —
 * a batch that happened, happened, and the book has to keep saying who washed
 * it. They are absent from LAUNDRY_VENDORS, so nothing new can be sent to one.
 */
const RETIRED_VENDORS: Record<string, string> = {
  // Used until 22 Sept 2026, when the arrangement ended. Its batches are still
  // in the book and still have to read as a name; its LINE group is no longer
  // sent to, because a retired laundry is absent from LAUNDRY_VENDORS and
  // nothing new can be addressed to one.
  jj_laundry: 'JJ Laundry',
}

export type LaundryVendor = typeof LAUNDRY_VENDORS[number]['key']

/**
 * Is there only one laundry to send to?
 *
 * Typed as a plain boolean on purpose. `LAUNDRY_VENDORS` is `as const`, so its
 * length is a literal type, and comparing it inline made TypeScript declare the
 * single-vendor branch unreachable the moment a second shop was added — an
 * error about a branch that has to keep working for the day one is retired.
 */
export const ONE_VENDOR: boolean = (LAUNDRY_VENDORS as readonly unknown[]).length === 1
export const LAUNDRY_VENDOR_KEYS = LAUNDRY_VENDORS.map(v => v.key) as readonly string[]
export const vendorLabel = (k: string) =>
  LAUNDRY_VENDORS.find(v => v.key === k)?.th ?? RETIRED_VENDORS[k] ?? k

/** What a batch's counts add up to. Used by the list, the return screen and the API. */
export interface LaundryCounts {
  sent: number
  returned: number
  /**
   * What the housekeeper counted, when the manager's recount disagreed.
   *
   * The manager writes the corrected figure into `returned`; this keeps what
   * it replaced. A correction that erases what it corrected tells you the
   * final number and nothing about whether anyone is miscounting.
   */
  returned_reported?: number
  /**
   * The same idea for the outbound count.
   *
   * A batch is measured against what left, so a dispatch keyed wrong makes
   * every shortfall on it wrong too — and it is discovered days later, when
   * the bundle comes back and the arithmetic does not fit. Correcting `sent`
   * has to be possible, and it has to leave the first figure visible: whether
   * linen went missing or somebody typed 22 for 25 are different problems.
   */
  sent_reported?: number
}

/** The stages a batch moves through, in order. */
export type LaundryStatus = 'sent' | 'returned' | 'verified'

export const LAUNDRY_STATUS: Record<LaundryStatus, { th: string; sub: string; fg: string; bg: string }> = {
  sent:     { th: 'รอผ้ากลับ',   sub: 'ส่งไปแล้ว ยังไม่ได้นับกลับ', fg: '#B45309', bg: '#FFF7ED' },
  returned: { th: 'รอตรวจสอบ',   sub: 'นับกลับแล้ว รอ HK Manager', fg: '#1D4ED8', bg: '#EFF6FF' },
  verified: { th: 'ตรวจสอบแล้ว', sub: 'ปิดรายการ',                 fg: '#047857', bg: '#ECFDF5' },
}

export function totalsOf(items: Record<string, Partial<LaundryCounts>> | null | undefined) {
  let sent = 0, returned = 0
  for (const k of LAUNDRY_ITEM_KEYS) {
    sent += Number(items?.[k]?.sent) || 0
    returned += Number(items?.[k]?.returned) || 0
  }
  // `short` is the whole reason both halves live on one row: pieces that left
  // and did not come back. Negative would mean the laundry returned more than
  // it took, which is worth seeing rather than clamping away.
  return { sent, returned, short: sent - returned }
}

/**
 * Line by line, only the lines that do not balance.
 *
 * The total tells the manager whether to look; this tells them where. A batch
 * that is level overall but three pillowcases short and three towels over is
 * a miscount, not a loss, and the totals alone hide exactly that.
 */
export function shortLines(items: Record<string, Partial<LaundryCounts>> | null | undefined) {
  const out: { key: string; th: string; sent: number; returned: number; short: number }[] = []
  for (const it of LAUNDRY_ALL_ITEMS) {
    const sent = Number(items?.[it.key]?.sent) || 0
    const returned = Number(items?.[it.key]?.returned) || 0
    if (sent !== returned) out.push({ key: it.key, th: it.th, sent, returned, short: sent - returned })
  }
  return out
}

/** How long a batch has been out, in whole days. */
export const daysOut = (sentDate: string, today: string) =>
  Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${sentDate}T00:00:00Z`)) / 86_400_000)

// ── What the laundry charges ───────────────────────────────────────────
//
// Two shops, two sets of rates, two VAT arrangements — and 23 batches already
// in the book under the first of them. A single price table would have costed
// JJ Laundry's September work at ซักทุกวัน's rates and restated a month that
// has been invoiced and paid.
//
// So a tariff carries its own start date, and a batch is costed on the tariff
// in force the day the linen went out. Adding a supplier, a price change or a
// change in how VAT is billed means adding ONE row. Never edit a row above it:
// those rows are what past months are made of.
//
// Costed against what was SENT, not what came back: the laundry washes what it
// is handed, and a piece that never returned was still processed. Linen that
// goes missing is a claim against the shop, which is a different conversation
// from this month's bill.
//
// Lines a tariff does not carry are left unpriced rather than guessed, and
// every screen that shows a total also says how many pieces it could not
// price. A bill that quietly undercounts is worse than one that admits what it
// does not know.
export interface LaundryTariff {
  /** First day this tariff applies, inclusive. */
  from: string
  vendor: string
  /** What to cite on screen. */
  ref: string
  date: string
  /** True when the unit prices already contain the tax. */
  /** True when there is nothing to add on top of the line totals. */
  vatIncluded: boolean
  vatRate: number
  /** What to say about tax when none is added, when "included" is not the
   *  reason. Left unset means the unit prices contain it. */
  vatNote?: string
  price: Record<string, number>
  note: string
}

const TARIFFS: LaundryTariff[] = [
  {
    from: '0000-01-01',
    vendor: 'jj_laundry',
    ref: 'ใบเสนอราคา QT-6903002',
    date: '16 มี.ค. 69',
    // The quote states VAT-inclusive prices. Adding 7% again would have been
    // wrong by exactly the amount nobody would notice.
    vatIncluded: true,
    vatRate: 0.07,
    note: 'JJ Laundry · ใช้ถึง 21 ก.ย. 69',
    price: {
      duvet_cover_l:  20,
      duvet_cover_s:  19,
      pillowcase_l:    3,
      pillowcase_s:    3,
      bedsheet_l:     13,
      bedsheet_s:     12,
      bath_towel:      7,
      face_towel:      4,
      foot_towel:      5,
      duvet_inner_s:  50,
      duvet_inner_l:  60,
      mattress_pad_s: 30,
      mattress_pad_l: 40,
    },
  },
  {
    from: '2026-09-22',
    vendor: 'everyday',
    ref: 'ใบวางบิล 30-9-2569',
    date: '30 ก.ย. 69',
    // ซักทุกวัน invoices a subtotal and adds 7% underneath it:
    //   ทุ่งเสา    1,978.00 + 138.46 = 2,116.46
    //   ลีการ์เดนท์  674.00 +  47.18 =   721.18
    // The owner has asked them to stop itemising it; when that lands, add a
    // row below with vatIncluded: true and the date it takes effect.
    vatIncluded: false,
    vatRate: 0.07,
    note: 'ซักทุกวัน · ตั้งแต่ 22 ก.ย. 69 · บวก VAT แยก',
    // Only the six lines that go out daily are on this invoice.
    price: {
      bedsheet_s:     15,   // ปูเล็ก · ผ้าปูรัดมุม 3.5 ฟ
      bedsheet_l:     15,   // ปูใหญ่ · ผ้าปูใหญ่รัดมุม 5-6 ฟ
      duvet_cover_s:  25,   // นวมเล็ก · ปลอกนวมเล็ก
      duvet_cover_l:  25,   // นวมใหญ่ · ปลอกนวมใหญ่
      pillowcase_l:    4,   // ปลอกหมอน
      pillowcase_s:    4,   // the retired size, priced the same so an old row still totals
      bath_towel:      8,   // ผ้าเช็ดตัว
    },
  },
  {
    from: '2026-10-01',
    vendor: 'everyday',
    ref: 'ใบวางบิล 31-10-2569',
    date: '31 ต.ค. 69',
    // VAT is gone, and not because it moved inside the price: the unit rates
    // are the same six figures as September. ซักทุกวัน simply stopped adding
    // it — the company is not VAT-registered, so the tax was pure cost. The
    // October bill is its line totals and nothing else:
    //   ทุ่งเสา      ฿9,110
    //   ลีการ์เดนท์   ฿2,804
    vatIncluded: true,
    vatRate: 0,
    vatNote: ' · ไม่มี VAT',
    note: 'ซักทุกวัน · ตั้งแต่ 1 ต.ค. 69 · ไม่บวก VAT',
    price: {
      // Four keys, two things. The slip prints ผ้าปูเล็ก/ผ้าปูใหญ่ and
      // ผ้าปูรัดมุม as separate rows, so our form offers all four — but the
      // hostel only owns fitted sheets, and the owner confirmed it: whichever
      // row a housekeeper ticks, the piece is the same. The invoice agrees,
      // billing one ปูเล็ก column and one ปูใหญ่ column at ฿15 each.
      //
      // Hence the same price on all four. Without it, a batch keyed on the
      // ผ้าปู rows priced at nothing — twelve of Lee Garden's pieces sat in
      // the "no price" warning for a line that was on the bill all along.
      bedsheet_s:     15,   // ผ้าปูรัดมุม 3.5 ฟ    → ปูเล็ก
      bedsheet_l:     15,   // ผ้าปูใหญ่รัดมุม 5-6 ฟ → ปูใหญ่
      flat_sheet_s:   15,   // ผ้าปูเล็ก            → ปูเล็ก
      flat_sheet_l:   15,   // ผ้าปูใหญ่            → ปูใหญ่
      duvet_cover_s:  25,   // นวมเล็ก · ปลอกนวมเล็ก
      duvet_cover_l:  25,   // นวมใหญ่ · ปลอกนวมใหญ่
      pillowcase_l:    4,   // ปลอกหมอน
      pillowcase_s:    4,   // the retired size, priced the same so an old row still totals
      bath_towel:      8,   // ผ้าเช็ดตัว
      // New on this invoice — the ลีการ์เดนท์ table carries three columns the
      // September one did not.
      duvet_s:        60,   // ผ้านวมเล็ก
      curtain:        80,   // ม่าน
      tablecloth_s:   40,   // ปูโต๊ะ
      tablecloth_l:   40,   // its retired twin, same price
      // ผ้าคาดเตียง at ลีการ์เดนท์ IS the ปูโต๊ะ the shop bills — the owner
      // confirmed it, 6 Nov 2026. It had sat in RETIRED_ITEMS unpriced since
      // JJ's slip went away, which is why its one piece showed as "ไม่มีราคา"
      // and why October's ปูโต๊ะ line had nothing behind it in our records.
      bed_runner:     40,
    },
  },
]

/** The tariff in force on a date. Newest match wins. */
export function tariffOn(date?: string): LaundryTariff {
  const d = date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  for (let i = TARIFFS.length - 1; i >= 0; i--) if (d >= TARIFFS[i].from) return TARIFFS[i]
  return TARIFFS[0]
}

/** The tariff a new batch would be costed on — what the form should cite. */
export const LAUNDRY_QUOTE = tariffOn()

/** Current unit prices, for the form's per-line hint. Historical batches are
 *  costed through costOf(), which resolves the tariff by date. */
export const LAUNDRY_PRICE: Record<string, number> = LAUNDRY_QUOTE.price

export interface LaundryCost {
  /** Line total before VAT — the figure the invoice calls รวม. */
  subtotal: number
  /** Added on top, when the supplier bills it that way. Zero when the unit
   *  prices already contain it. */
  vat: number
  /** True when `subtotal` already contains the tax, so `vat` is 0 by design. */
  vatIncluded: boolean
  vatRate: number
  /** What is actually paid. */
  total: number
  /** Pieces we could price, and pieces we could not. They must not be added. */
  pricedPieces: number
  unpricedPieces: number
  /** Which lines had no price, so a screen can name them rather than hide them. */
  unpriced: { key: string; th: string; qty: number }[]
  lines: { key: string; th: string; qty: number; unit: number; amount: number }[]
}

/** What a batch cost to wash, and what part of it we cannot say. */
export function costOf(
  items: Record<string, Partial<LaundryCounts>> | null | undefined,
  field: 'sent' | 'returned' = 'sent',
  /** The date the linen went out, so the VAT rule of that day applies. */
  onDate?: string,
): LaundryCost {
  const tariff = tariffOn(onDate)
  const lines: LaundryCost['lines'] = []
  const unpriced: LaundryCost['unpriced'] = []
  let subtotal = 0, pricedPieces = 0, unpricedPieces = 0
  for (const it of LAUNDRY_ALL_ITEMS) {
    const qty = Number(items?.[it.key]?.[field]) || 0
    if (!qty) continue
    const unit = tariff.price[it.key]
    if (unit == null) { unpriced.push({ key: it.key, th: it.th, qty }); unpricedPieces += qty; continue }
    const amount = Math.round(qty * unit * 100) / 100
    lines.push({ key: it.key, th: it.th, qty, unit, amount })
    subtotal += amount
    pricedPieces += qty
  }
  const sub = Math.round(subtotal * 100) / 100
  // When VAT is inside the unit price there is nothing to add: the subtotal
  // already is the total, and naming the tax inside it would be a guess at
  // how the supplier split it.
  const vat = tariff.vatIncluded ? 0 : Math.round(sub * tariff.vatRate * 100) / 100
  return {
    subtotal: sub, vat, total: Math.round((sub + vat) * 100) / 100,
    vatIncluded: tariff.vatIncluded, vatRate: tariff.vatRate,
    pricedPieces, unpricedPieces, unpriced, lines,
  }
}

export const thb = (n: number) =>
  '฿' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })
