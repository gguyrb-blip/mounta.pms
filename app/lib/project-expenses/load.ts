// lib/project-expenses/load — read the register from Google Sheets and the
// admins' decisions from Supabase, and run the checks. Server-only.
//
// The sheet is read through Google's gviz CSV endpoint, which needs no key
// because the sheet is shared "anyone with the link can view". If that sharing
// is ever tightened, this is the one place that breaks, and it breaks loudly:
// the page shows the error instead of an empty register that looks clean.
import { createClient } from '@/lib/supabase/server'
import {
  parseCsv, toExpense, checkAll, overlay, rowState, totals,
  type Expense, type CheckedIssue, type Issue, type Review, type RowState,
} from './rules'
import { categoryOf, effectiveCategory, needsCategoryReview, type CategoryRecord } from './categories'
import { inputSig } from './categorize'
import { mergedInto, readFolded } from './merge'
import { vendorIssue, type BillReadRecord } from './vendorcheck'

/** SANN Project Management. Override with PROJECT_SHEET_ID. */
const DEFAULT_SHEET = '1gBSqi5cGTM6Hvtmyk7oBMENNsuFkwlP0ZBj609kcpRM'
const TAB = '03 Receipt Register'

export const sheetId = () => process.env.PROJECT_SHEET_ID || DEFAULT_SHEET
export const sheetUrl = () => `https://docs.google.com/spreadsheets/d/${sheetId()}/edit`

/** Drive search for the bill's file name. Opens for anyone signed in to the
 *  Google account that owns the bot's folder; the sheet stores names, not IDs. */
export const billUrl = (file: string) =>
  // A bill that came by email: the name carries the Gmail thread, so open that.
  /^EMAIL_[0-9a-f]{16}_/.test(file)
    ? `https://mail.google.com/mail/u/0/#all/${file.slice(6, 22)}`
    : file && !/^(Director|For Review|Personal)/.test(file)
    ? `https://drive.google.com/drive/search?q=${encodeURIComponent(file.replace(/\.(jpe?g|png|pdf|heic)$/i, ''))}`
    : null

export async function loadRegister(): Promise<Expense[]> {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId()}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TAB)}`
  // No cache: an admin fixes a row in the sheet, comes back, and expects to
  // see it gone. 240 rows is one small request.
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`อ่านชีตไม่ได้ (HTTP ${res.status})`)
  const text = await res.text()
  if (text.trimStart().startsWith('<')) throw new Error('อ่านชีตไม่ได้ — ชีตอาจไม่ได้แชร์แบบ "ทุกคนที่มีลิงก์ดูได้" แล้ว')
  const rows = parseCsv(text).filter(r => /^R\d+/.test(r['ID'] ?? ''))
  if (!rows.length) throw new Error(`ไม่พบรายการในแท็บ "${TAB}"`)
  return rows.map(toExpense)
}

const gviz = (tab: string) =>
  `https://docs.google.com/spreadsheets/d/${sheetId()}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`

/** Item names per receipt, from tab 04. The AI reads these; a slip that only
 *  says "การโอนเงิน" often has its real story here. Missing tab = no items. */
export async function loadLineItems(): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  try {
    const res = await fetch(gviz('04 Receipt Line Items'), { cache: 'no-store' })
    if (!res.ok) return out
    for (const r of parseCsv(await res.text())) {
      const id = r['Receipt ID'], item = r['Item']
      if (!id || !item) continue
      out.set(id, [...(out.get(id) ?? []), item])
    }
  } catch { /* the categories still work from the register alone */ }
  return out
}

export async function loadCategories(): Promise<CategoryRecord[]> {
  const db = await createClient()
  const { data, error } = await db.from('expense_categories').select('*')
  if (error) throw new Error(`อ่านหมวดไม่ได้: ${error.message} — รัน migration 095 แล้วหรือยัง`)
  return (data ?? []) as CategoryRecord[]
}

export async function loadBillReads(): Promise<BillReadRecord[]> {
  const db = await createClient()
  const { data, error } = await db.from('expense_bill_reads').select('*')
  // A missing table means migration 096 has not been run yet: the page works
  // without AI reads rather than failing outright.
  if (error) return []
  return (data ?? []) as BillReadRecord[]
}

export async function loadReviews(): Promise<Review[]> {
  const db = await createClient()
  const { data, error } = await db.from('expense_reviews').select('*')
  if (error) throw new Error(`อ่านผลรีเช็คไม่ได้: ${error.message} — รัน migration 094 แล้วหรือยัง`)
  return (data ?? []) as Review[]
}

export interface CheckedRow {
  row: Expense
  issues: CheckedIssue[]
  state: RowState
  bill: string | null
  /** The category to count it under, or null when nobody can say yet. */
  category: string | null
  cat: CategoryRecord | null
  /** True when the AI has not read this row's current text. */
  catStale: boolean
  /** Rows folded into this one (the duplicate slips), oldest first. */
  folded: FoldedRow[]
  /** What Claude read off this row's current bill, if it has. */
  read: BillReadRecord | null
  /** The row has a bill the AI has not read (or the bill changed since). */
  readStale: boolean
}

/** A duplicate row merged into another. Kept in the sheet, out of the totals. */
export interface FoldedRow {
  id: string
  into: string
  vendor: string
  description: string
  docDate: string
  sourceFile: string
  /** What it said it paid before the merge set Paid Amount to 0. */
  paid: string
  bill: string | null
}

export async function loadChecked() {
  const [all, reviews, cats, items, reads] = await Promise.all([loadRegister(), loadReviews(), loadCategories(), loadLineItems(), loadBillReads()])
  const readBy = new Map(reads.map(x => [x.receipt_id, x]))
  // Merged duplicates stay in the sheet but leave the checks and the totals;
  // they hang off the row they were merged into instead.
  const folded: FoldedRow[] = []
  const rows = all.filter(r => {
    const into = mergedInto(r.notes)
    if (!into) return true
    folded.push({
      id: r.id, into, vendor: r.vendor, description: r.description, docDate: r.docDate,
      sourceFile: r.sourceFile, paid: readFolded(r.notes)?.paid ?? '', bill: billUrl(r.sourceFile),
    })
    return false
  })
  const found = checkAll(rows)
  const catBy = new Map(cats.map(c => [c.receipt_id, c]))
  const checked = new Map<string, CheckedIssue[]>()
  const list: CheckedRow[] = rows.map(r => {
    const c = catBy.get(r.id)
    const extra: Issue[] = needsCategoryReview(c)
      ? [{ code: 'CAT_AI', message: c!.ai_category === 'unsure'
          ? `AI จัดหมวดไม่ได้${c!.ai_reason ? ` — ${c!.ai_reason}` : ''} เลือกหมวดให้รายการนี้`
          : `AI เดาว่า "${categoryOf(c!.ai_category)?.label ?? c!.ai_category}" แต่ไม่มั่นใจ${c!.ai_reason ? ` — ${c!.ai_reason}` : ''} ยืนยันหรือเลือกหมวดใหม่` }]
      : []
    const rec = readBy.get(r.id)
    const current = rec && rec.source_sig === r.sourceFile ? rec : undefined
    const v = vendorIssue(current, r.vendor)
    if (v) extra.push({ code: 'VENDOR_AI', message: v.message, suggest: v.suggest })
    const issues = overlay(r, [...(found.get(r.id) ?? []), ...extra], reviews)
    checked.set(r.id, issues)
    return {
      row: r, issues, state: rowState(issues), bill: billUrl(r.sourceFile),
      category: effectiveCategory(c), cat: c ?? null,
      catStale: !c || !c.ai_at || c.input_sig !== inputSig(r, items.get(r.id) ?? []),
      folded: folded.filter(f => f.into === r.id),
      read: current ?? null,
      readStale: !!billUrl(r.sourceFile) && !current,
    }
  })
  return { list, folded, summary: totals(rows, checked), checkedAt: new Date().toISOString() }
}
