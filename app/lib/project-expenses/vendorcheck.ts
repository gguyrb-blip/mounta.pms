// lib/project-expenses/vendorcheck — turn Claude's reading of a bill into
// "does an admin need to look at this row's shop name?". Client-safe, pure.
//
// The verdict was the model's judgement when it read the bill; what changes
// afterwards is the sheet. So this runs on every page load against the
// current Vendor: once an admin has applied the suggested name (or typed the
// same thing), the issue is gone without asking the model again.

export interface BillReadRecord {
  receipt_id: string
  source_sig: string
  kind: string | null
  vendor_on_bill: string | null
  vendor_tax_id: string | null
  document_no: string | null
  document_date: string | null
  total: number | null
  /** Migration 101; absent on reads stored before it. */
  taxable?: number | null
  vat?: number | null
  verdict: 'match' | 'spelling' | 'different' | 'unreadable' | null
  suggested_vendor: string | null
  confidence: 'high' | 'medium' | 'low' | null
  reason: string | null
  error: string | null
  model: string | null
  read_at: string
}

// Strict on purpose: the register's own duplicate matcher folds the bot's
// usual misspellings together (ซียาร์ซี = ซีอาร์ซี), which is right for finding
// duplicates and exactly wrong here — those misspellings are what this check
// is for. Only the legal wrapper, branch notes, spacing and punctuation go.
const WRAP = /บริษัท|บจก\.?|จำกัด|จํากัด|\(มหาชน\)|มหาชน|ห้างหุ้นส่วนจำกัด|หจก\.?|\(?สาขา[^)]*\)?|\(?สำนักงานใหญ่\)?|co\.?,?|ltd\.?|company|limited|[\s().,'"\-_/]/gi
const key = (s: string) => s.toLowerCase().replace(WRAP, '')
const same = (a: string, b: string) => {
  const x = key(a), y = key(b)
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))))
}

export const KIND_LABEL: Record<string, string> = {
  tax_invoice: 'ใบกำกับภาษี', receipt: 'ใบเสร็จ', transfer_slip: 'สลิปโอน', order_screenshot: 'หน้าคำสั่งซื้อ', other: 'อื่น ๆ',
}

/** Null when the shop name is fine; otherwise what to tell the admin, and
 *  the name to offer as a one-click fix when there is one. */
export function vendorIssue(rec: BillReadRecord | undefined, vendor: string): { message: string; suggest: string | null } | null {
  if (!rec || rec.error || !rec.verdict) return null
  const onBill = rec.vendor_on_bill ?? ''
  const suggest = rec.suggested_vendor || (rec.verdict !== 'match' ? onBill : '') || null
  if (rec.verdict === 'match' && rec.confidence !== 'low') return null
  // Already corrected in the sheet since the read.
  if (suggest && same(suggest, vendor)) return null
  const why = rec.reason ? ` — ${rec.reason}` : ''
  switch (rec.verdict) {
    case 'spelling':
      return { message: `ชื่อในชีตน่าจะสะกดผิด · ในบิล: "${onBill || suggest}"${why}`, suggest }
    case 'different':
      return { message: `ชื่อในชีตไม่ตรงกับบิล · ในบิลคือ "${onBill || suggest || '?'}"${why}`, suggest }
    case 'unreadable':
      return { message: `AI อ่านชื่อร้านจากบิลไม่ได้ — เปิดบิลตรวจด้วยตา${why}`, suggest: null }
    default:
      return { message: `AI ไม่แน่ใจว่าตรงกัน · ในบิล: "${onBill || '?'}"${why}`, suggest: onBill && !same(onBill, vendor) ? onBill : null }
  }
}
