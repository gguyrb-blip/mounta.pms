// lib/project-expenses/fill — what the AI read off a bill, as edits to the
// row's form ("กรอกจากบิล" on /project). Client-safe, pure.
//
// Only fields where the bill says something the sheet does not are returned,
// in the sheet's own formats (dd/mm/yyyy, plain numbers). Nothing is saved
// here: the form opens with these filled in and highlighted, the admin checks
// them against the bill beside it, and Save writes them like any other edit.
import type { EditableField } from './edit'
import type { BillReadRecord } from './vendorcheck'

export type Fill = Partial<Record<EditableField, string>>

const num = (s: string | undefined) => {
  const t = String(s ?? '').replace(/[฿,\s]/g, '')
  return t === '' ? null : Number(t)
}
const sameNum = (raw: string | undefined, n: number) => { const a = num(raw); return a != null && Number.isFinite(a) && Math.abs(a - n) < 0.01 }
const fmt = (n: number) => n.toFixed(2)
const isoToSheet = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const sheetToIso = (s: string) => {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}
const docKey = (s: string) => s.toUpperCase().replace(/[\s\-_/.#]/g, '').replace(/^0+/, '')

export function billFill(raw: Record<string, string>, x: BillReadRecord | null | undefined): Fill {
  if (!x || x.error || !x.verdict || x.verdict === 'unreadable') return {}
  const out: Fill = {}
  const sheet = (f: EditableField) => (raw[f] ?? '').trim()

  // The name only when the AI judged the sheet's wrong (or the sheet is blank):
  // "match" covers the same shop written differently, which is fine as is.
  const name = x.verdict === 'match' ? null : (x.suggested_vendor || x.vendor_on_bill)
  if (name && name.trim() !== sheet('Vendor')) out['Vendor'] = name.trim()
  else if (!sheet('Vendor') && x.vendor_on_bill) out['Vendor'] = x.vendor_on_bill.trim()

  // The sheet keeps tax IDs as numbers, so 0107544000043 shows as
  // 107544000043; writing the zero back would not stick. Same ID either way.
  const taxKey = (t: string) => t.replace(/\D/g, '').replace(/^0+/, '')
  if (x.vendor_tax_id && taxKey(x.vendor_tax_id) !== taxKey(sheet('Vendor Tax ID'))) out['Vendor Tax ID'] = x.vendor_tax_id
  // A bank slip's reference is a 25-character code that the bot and the AI
  // each misread a letter of (l/I, O/0); neither is the better source, so on
  // a slip the number is only offered when the sheet has none.
  if (x.document_no && docKey(x.document_no) !== docKey(sheet('Document No.'))
    && (x.kind !== 'transfer_slip' || !sheet('Document No.'))) out['Document No.'] = x.document_no
  if (x.document_date && x.document_date !== sheetToIso(sheet('Document Date'))) out['Document Date'] = isoToSheet(x.document_date)

  if (x.total != null && !sameNum(raw['Document Total'], x.total)) out['Document Total'] = fmt(x.total)
  if (x.taxable != null && !sameNum(raw['Taxable Amount'], x.taxable)) out['Taxable Amount'] = fmt(x.taxable)
  if (x.vat != null && !sameNum(raw['VAT'], x.vat)) out['VAT'] = fmt(x.vat)
  // What was paid is not always the bill's total (deposits, instalments), so
  // only a transfer slip — which IS the payment — sets it.
  if (x.kind === 'transfer_slip' && x.total != null && !sameNum(raw['Paid Amount'], x.total)) out['Paid Amount'] = fmt(x.total)
  return out
}
