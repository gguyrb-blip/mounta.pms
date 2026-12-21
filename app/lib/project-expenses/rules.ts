// lib/project-expenses/rules — checks every row of the pre-company expense
// register (Google Sheet "SANN Project Management", tab 03 Receipt Register)
// for the mistakes we actually found in it on 15 Nov 2026.
//
// Pure functions, no imports: the page runs them on every load, and
// scripts/test-project-rules.ts runs them against a downloaded CSV.
//
// WHY THESE RULES
//
// The register was filled by a LINE bot that reads bills with AI. Reading 8
// originals by hand found the same handful of failure modes over and over:
// a bank slip and the tax invoice for the same purchase saved as two rows; the
// VAT figure saved as the amount paid; a discount read as VAT; the payer's own
// name read as the payee off a transfer slip; "พ.ค." read as "พ.ย."; and the
// Buddhist year read as 2023. Each rule below is one of those, so a row that
// trips it is worth a person's time — and nothing here edits the sheet. The
// sheet stays the record; this only says which rows to look at again.

export type Row = Record<string, string>

export interface Expense {
  id: string
  docDate: string
  docNo: string
  vendor: string
  project: string
  category: string
  description: string
  taxable: number | null
  vat: number | null
  total: number | null
  paid: number
  paidBy: string
  status: string
  sourceFile: string
  notes: string
  /** The date in the bill as best we can read it, ISO yyyy-mm-dd, or null. */
  date: string | null
  /** When the file reached the bot, from its name. More trustworthy than `date`. */
  uploaded: string | null
  /** The row exactly as the sheet shows it, column name → text. The edit form
   *  sends these back as "what I was looking at", so a stale page cannot
   *  overwrite a newer value. */
  raw: Row
}

export type IssueCode =
  | 'DUP_DOC' | 'DUP_FILE' | 'DUP_AMT'
  | 'AMT_VAT' | 'AMT_TOTAL' | 'AMT_DIFF'
  | 'PAYEE_SELF' | 'PAYER'
  | 'DATE' | 'CAT' | 'CAT_AI' | 'VENDOR_AI' | 'NO_FILE' | 'NO_DOC'

export interface Issue {
  code: IssueCode
  /** One sentence in Thai, for the admin. */
  message: string
  /** The other row, for duplicate pairs. */
  other?: string
  /** A value to offer as a one-click fix (the shop name read off the bill). */
  suggest?: string | null
}

export const ISSUE_LABEL: Record<IssueCode, string> = {
  DUP_DOC: 'น่าจะซ้ำ',
  DUP_FILE: 'น่าจะซ้ำ',
  DUP_AMT: 'น่าจะซ้ำ',
  AMT_VAT: 'ยอดไม่ตรง',
  AMT_TOTAL: 'ยอดไม่ตรง',
  AMT_DIFF: 'ยอดไม่ตรง',
  PAYEE_SELF: 'ผู้รับเป็นกรรมการ',
  PAYER: 'ไม่ระบุผู้จ่าย',
  DATE: 'วันที่ผิด',
  CAT: 'หมวดผิด',
  CAT_AI: 'หมวดไม่แน่ใจ',
  VENDOR_AI: 'ชื่อร้านไม่ตรงบิล',
  NO_FILE: 'ไม่มีไฟล์บิล',
  NO_DOC: 'รอเอกสาร',
}

/** Codes that mean the money itself may be wrong. The rest are paperwork. */
export const MONEY_CODES: IssueCode[] = ['DUP_DOC', 'DUP_FILE', 'DUP_AMT', 'AMT_VAT', 'AMT_TOTAL', 'AMT_DIFF', 'PAYEE_SELF', 'PAYER', 'VENDOR_AI']

/** The three directors, and the ways the bot has misspelled each of them. */
export const DIRECTORS: { name: string; short: string; spellings: RegExp }[] = [
  { name: 'นายภูวเนตร จันทร์อินทร์', short: 'ภูวเนตร', spellings: /ภู[วเ]?[วเม]?นตร|ภูวเนตร/ },
  { name: 'นางสาวชัญญฎา เจริญธนสิน', short: 'ชัญญฎา', spellings: /ชัญญ|ชัญญาภา/ },
  { name: 'นายณพัฒน์ภณ มุขเข็ม', short: 'ณพัฒน์ภณ', spellings: /ณพัฒน์ภณ|มุขเข็ม/ },
]

// ── parsing ──────────────────────────────────────────────────────────

export function money(s: string | undefined): number | null {
  const t = (s ?? '').replace(/[฿,\s]/g, '')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** RFC-4180 CSV, as Google's gviz endpoint writes it. */
export function parseCsv(text: string): Row[] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [head, ...body] = rows
  if (!head) return []
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}

const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    : null

/** d/m/y or y-m-d, Buddhist years folded to CE. Returns the year untouched,
 *  however wrong, so the DATE rule can see it. */
export function readDate(s: string): string | null {
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (!m) return null
  let y = +m[3]
  if (y < 100) y += y > 50 ? 2500 : 2000
  if (y > 2400) y -= 543
  return iso(y, +m[2], +m[1])
}

/** The bot names files WEB_yyyymmdd_… or LINE_<epoch ms>. */
export function uploadDate(file: string): string | null {
  let m = file.match(/WEB_(\d{4})(\d{2})(\d{2})_/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = file.match(/LINE_(\d{13})/)
  if (m) return new Date(+m[1] + 7 * 3600e3).toISOString().slice(0, 10)
  return null
}

export function toExpense(r: Row): Expense {
  return {
    id: r['ID'],
    docDate: r['Document Date'] ?? '',
    docNo: r['Document No.'] ?? '',
    vendor: r['Vendor'] ?? '',
    project: r['Project'] ?? '',
    category: r['Category'] ?? '',
    description: r['Description'] ?? '',
    taxable: money(r['Taxable Amount']),
    vat: money(r['VAT']),
    total: money(r['Document Total']),
    paid: money(r['Paid Amount']) ?? 0,
    paidBy: r['Paid By'] ?? '',
    status: r['Document Status'] ?? '',
    sourceFile: r['Source File'] ?? '',
    notes: r['Notes'] ?? '',
    date: readDate(r['Document Date'] ?? ''),
    uploaded: uploadDate(r['Source File'] ?? ''),
    raw: Object.fromEntries(Object.entries(r).filter(([k]) => k)),
  }
}

/** The date to file a row under on a chart. The bill's own date when it is
 *  believable; otherwise the day the file reached the bot, which the bot
 *  cannot misread. */
export function bestDate(r: Expense): string | null {
  if (r.date && r.date.startsWith('2026') && (!r.uploaded || Date.parse(r.date) - Date.parse(r.uploaded) <= 7 * 864e5)) return r.date
  return r.uploaded ?? r.date
}

// ── similarity ───────────────────────────────────────────────────────

const STOP = /บริษัท|บจก\.?|จำกัด|\(มหาชน\)|มหาชน|ห้างหุ้นส่วนจำกัด|หจก\.?|สาขา.*|สำนักงานใหญ่|co\.?,?|ltd\.?|official|store|shop|\(shopee\)|th\b|[\s().,]/gi
// Shops the bot writes in either script.
const ALIAS: [RegExp, string][] = [[/homepro/g, 'โฮมโปร'], [/bigc|big c/g, 'บิ๊กซี'], [/index living/g, 'อินเด็กซ์ลิฟวิ่ง'], [/ซียาร์ซี/g, 'ซีอาร์ซี'], [/ไทยวัสดุ/g, 'ไทวัสดุ']]
const norm = (s: string) => ALIAS.reduce((t, [re, to]) => t.replace(re, to), s.toLowerCase()).replace(STOP, '')

/** Dice coefficient over character bigrams. "ซีอาร์ซี ไทวัสดุ" and the bot's
 *  "ซียาร์ซี ไทยวัสดุ" score about 0.7; unrelated shops stay under 0.2. */
export function similar(a: string, b: string): number {
  const x = norm(a), y = norm(b)
  if (!x || !y) return 0
  if (x === y) return 1
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return 1
  const grams = (s: string) => { const g = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) ?? 0) + 1) } return g }
  const gx = grams(x), gy = grams(y)
  let hit = 0
  gx.forEach((n, k) => { hit += Math.min(n, gy.get(k) ?? 0) })
  return (2 * hit) / (Math.max(1, x.length - 1) + Math.max(1, y.length - 1))
}

const daysApart = (a: string | null, b: string | null) =>
  a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 864e5 : Infinity

const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// ── the rules ────────────────────────────────────────────────────────

export function checkAll(rows: Expense[]): Map<string, Issue[]> {
  const out = new Map<string, Issue[]>(rows.map(r => [r.id, []]))
  const add = (id: string, i: Issue) => out.get(id)!.push(i)

  // Duplicates are marked on the LATER row only, so that row is the one to
  // delete and the earlier one keeps standing — counting both as suspect
  // would take the purchase out of the verified total twice.
  const seenPair = new Set<string>()
  const pair = (a: Expense, b: Expense, code: IssueCode, why: string) => {
    const k = [a.id, b.id].sort().join('|')
    if (seenPair.has(k)) return
    seenPair.add(k)
    add(b.id, { code, other: a.id, message: `${why} กับ ${a.id} (${fmt(b.paid)} บาท) — ถ้าเป็นการซื้อครั้งเดียวกัน ให้ลบแถวนี้` })
  }
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j]
      if (a.docNo && a.docNo === b.docNo && a.docNo.length >= 4) pair(a, b, 'DUP_DOC', 'เลขที่เอกสารเดียวกัน')
      else if (a.sourceFile && a.sourceFile.replace(/^WEB_\d+_\d+_/, '') === b.sourceFile.replace(/^WEB_\d+_\d+_/, '')
        && !/^(tax_invoice|image\(\d+\)|lotuss_tax_invoice)\.(pdf|png)$/.test(a.sourceFile)
        && Math.abs(a.paid - b.paid) < 0.01) pair(a, b, 'DUP_FILE', 'ไฟล์บิลเดียวกัน')
      else if (a.paid >= 300 && Math.abs(a.paid - b.paid) < 0.01 && a.paidBy === b.paidBy
        && (similar(a.vendor, b.vendor) >= 0.45 || (a.date !== null && a.date === b.date)))
        pair(a, b, 'DUP_AMT', 'ยอดเท่ากัน ผู้จ่ายคนเดียวกัน ร้านเดียวกัน')
    }
  }

  for (const r of rows) {
    // The bot's own auto-fix wrote the VAT into Paid when the total read as 1.
    if (r.vat && r.vat > 0 && Math.abs(r.paid - r.vat) < 1 && r.paid > 0)
      add(r.id, { code: 'AMT_VAT', message: `ยอดจ่าย ${fmt(r.paid)} เท่ากับ VAT ในบิล — ยอดจริงน่าจะสูงกว่านี้มาก เปิดบิลดูยอดรวม` })
    else if (r.total !== null && r.total <= 2 && r.paid > 10)
      add(r.id, { code: 'AMT_TOTAL', message: `ยอดรวมในบิลอ่านได้ ${fmt(r.total)} แต่บันทึกจ่าย ${fmt(r.paid)} — เปิดบิลยืนยันยอด` })
    else if (r.total !== null && r.total > 2 && Math.abs(r.total - r.paid) > 1)
      add(r.id, { code: 'AMT_DIFF', message: `ยอดในบิล ${fmt(r.total)} ไม่เท่ายอดจ่าย ${fmt(r.paid)} — ส่วนลด/ค่าส่ง/มัดจำ? ระบุให้ชัด` })
    // A discount read as VAT: VAT nowhere near 7% of the pre-tax amount.
    if (r.vat && r.taxable && r.vat > 50 && Math.abs(r.vat - r.taxable * 0.07) > Math.max(5, r.vat * 0.03)
      && !out.get(r.id)!.some(i => i.code.startsWith('AMT')))
      add(r.id, { code: 'AMT_DIFF', message: `VAT ${fmt(r.vat)} ไม่ใช่ 7% ของ ${fmt(r.taxable)} — อาจเป็นส่วนลดที่ถูกอ่านเป็น VAT` })

    const self = DIRECTORS.find(d => d.spellings.test(r.vendor))
    if (self) add(r.id, { code: 'PAYEE_SELF', message: `ผู้รับเงินเป็นชื่อกรรมการ (${r.vendor}) — น่าจะเป็นชื่อผู้โอน ใส่ชื่อผู้รับเงินจริง` })
    if (!DIRECTORS.some(d => d.name === r.paidBy))
      add(r.id, { code: 'PAYER', message: `ผู้จ่าย "${r.paidBy || '—'}" ไม่ใช่กรรมการ 3 คน — ระบุว่าใครจ่าย` })

    const y = r.date ? +r.date.slice(0, 4) : NaN
    if (!r.date) add(r.id, { code: 'DATE', message: `อ่านวันที่ "${r.docDate}" ไม่ได้` })
    else if (y !== 2026) add(r.id, { code: 'DATE', message: `ปี ${y} — น่าจะเป็น 2026 (2569)${r.uploaded ? `; ไฟล์ส่งเข้าระบบ ${r.uploaded}` : ''}` })
    else if (r.uploaded && r.date > r.uploaded && daysApart(r.date, r.uploaded) > 7)
      add(r.id, { code: 'DATE', message: `วันที่ ${r.date} อยู่หลังวันส่งไฟล์ ${r.uploaded} — เดือนน่าจะอ่านผิด (พ.ค./พ.ย.)` })

    if (r.project === 'Company Registration' && r.category !== 'Legal / Admin')
      add(r.id, { code: 'CAT', message: `อยู่โครงการ Company Registration แต่เป็นหมวด ${r.category || '—'} (${r.description.slice(0, 40)})` })
    if (r.category === 'Lease / Key Money' && /ค่าเช่า/.test(r.description))
      add(r.id, { code: 'CAT', message: 'ค่าเช่ารายเดือน ไม่ใช่ค่าเซ้ง/สิทธิการเช่า — ย้ายหมวด' })

    if (!r.sourceFile || r.sourceFile === 'Director / Personal Advance' || r.sourceFile === 'For Review')
      add(r.id, { code: 'NO_FILE', message: 'ไม่มีไฟล์บิล/สลิปแนบ' })
    if (/need/i.test(r.status))
      add(r.id, { code: 'NO_DOC', message: `สถานะ "${r.status}"` })
  }
  return out
}

// ── what a review decision does to a row ─────────────────────────────

export type ReviewStatus = 'open' | 'fixed' | 'confirmed' | 'delete'

export interface Review {
  receipt_id: string
  issue_code: string
  status: ReviewStatus
  note: string | null
  /** The row's values when the decision was made. */
  signature: string
  updated_by: string | null
  updated_at: string
}

/** What the decision was made about. If any of these change in the sheet, a
 *  "confirmed" stops counting — the thing that was confirmed is gone. */
export function signature(r: Expense): string {
  return [r.paid, r.total, r.vat, r.vendor, r.paidBy, r.docDate, r.docNo, r.project, r.category, r.status].join('|')
}

export type RowState = 'ok' | 'confirmed' | 'open' | 'reopened' | 'delete'

export interface CheckedIssue extends Issue {
  state: 'open' | 'reopened' | 'confirmed' | 'delete'
  review?: Review
}

/**
 * Lay the admins' decisions over the issues found today.
 *
 * - An issue the rules no longer find is gone, whatever its review said —
 *   that is what "แก้แล้ว" is supposed to lead to.
 * - "แก้แล้ว" on an issue the rules still find comes back as reopened.
 * - "ยืนยันว่าถูก" and "ลบ (ซ้ำ)" hold only while the row is unchanged.
 */
export function overlay(r: Expense, issues: Issue[], reviews: Review[]): CheckedIssue[] {
  const sig = signature(r)
  return issues.map(i => {
    const rv = reviews.find(v => v.receipt_id === r.id && v.issue_code === i.code)
    if (!rv || rv.status === 'open') return { ...i, state: 'open', review: rv }
    if (rv.status === 'fixed') return { ...i, state: 'reopened', review: rv }
    if (rv.signature !== sig) return { ...i, state: 'reopened', review: rv }
    return { ...i, state: rv.status === 'delete' ? 'delete' : 'confirmed', review: rv }
  })
}

export function rowState(issues: CheckedIssue[]): RowState {
  if (issues.some(i => i.state === 'delete')) return 'delete'
  if (issues.some(i => i.state === 'reopened')) return 'reopened'
  if (issues.some(i => i.state === 'open')) return 'open'
  return issues.length ? 'confirmed' : 'ok'
}

// ── totals ───────────────────────────────────────────────────────────

export interface PayerTotal {
  payer: string
  short: string
  recorded: number
  verified: number
  pending: number
  /** Rows marked or suspected duplicate — money that should come off. */
  duplicate: number
  rows: number
}

export function totals(rows: Expense[], checked: Map<string, CheckedIssue[]>) {
  const by = new Map<string, PayerTotal>()
  const get = (p: string) => {
    if (!by.has(p)) by.set(p, { payer: p, short: DIRECTORS.find(d => d.name === p)?.short ?? (p || 'ไม่ระบุ'), recorded: 0, verified: 0, pending: 0, duplicate: 0, rows: 0 })
    return by.get(p)!
  }
  const all = { recorded: 0, verified: 0, pending: 0, duplicate: 0, openRows: 0, dupRows: 0, rows: rows.length }
  for (const r of rows) {
    const t = get(r.paidBy)
    // A missing category is bookkeeping, not money: it does not hold a row
    // back from the verified total.
    const is = (checked.get(r.id) ?? []).filter(i => i.code !== 'CAT_AI')
    const st = rowState(is)
    const dup = st === 'delete' || is.some(i => i.code.startsWith('DUP') && i.state !== 'confirmed')
    t.rows++; t.recorded += r.paid; all.recorded += r.paid
    if (dup) { t.duplicate += r.paid; all.duplicate += r.paid; all.dupRows++ }
    else if (st === 'ok' || st === 'confirmed') { t.verified += r.paid; all.verified += r.paid }
    else { t.pending += r.paid; all.pending += r.paid }
    if (st === 'open' || st === 'reopened') all.openRows++
  }
  const order = DIRECTORS.map(d => d.name)
  const payers = [...by.values()].sort((a, b) => (order.indexOf(a.payer) + 1 || 99) - (order.indexOf(b.payer) + 1 || 99))
  return { all, payers }
}
