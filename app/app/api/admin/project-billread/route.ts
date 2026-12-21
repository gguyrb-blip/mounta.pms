// /api/admin/project-billread — have Claude read the next few bills of the
// pre-company register and check each row's shop name against the bill.
// Backs "AI อ่านบิล" on /project.
//
// POST {}            → read the next unread bills (a few per call)
// POST { id: 'R119' } → read that one bill again, whatever was stored
// POST { reader: 'haiku', id? , scope?: 'flagged' | 'all' }
//                    → the same, read by Claude Haiku instead. Without an id it
//                      re-reads, a few per call, every bill whose stored read
//                      is not Haiku's yet: 'flagged' (default) only those an
//                      admin would look at — name not a confident match, or
//                      the read failed — 'all' every bill. The Haiku read
//                      replaces the stored one; "อ่านใหม่" puts Opus back.
// → { done, flagged, remaining, failed, warning }
//
// A bill is unread when there is no stored read for the row's CURRENT Source
// File. Each call does at most PARALLEL bills so it stays inside the
// function's time limit; the page keeps calling until remaining is 0.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { loadRegister, loadBillReads, billUrl } from '@/lib/project-expenses/load'
import { callScript } from '@/lib/project-expenses/script'
import { readBill, isHaiku } from '@/lib/project-expenses/billread'
import { mergedInto } from '@/lib/project-expenses/merge'
import { vendorIssue, type BillReadRecord } from '@/lib/project-expenses/vendorcheck'
import type { Expense } from '@/lib/project-expenses/rules'

export const maxDuration = 60
const PARALLEL = 3

async function fetchBill(r: Expense): Promise<{ bytes: Buffer; mime: string } | { error: string }> {
  const date = r.uploaded ?? r.date
  let j = await callScript({ name: r.sourceFile, kind: 'full', date }, 20_000)
  if (!j.ok) return { error: String(j.error || 'ดึงบิลไม่ได้') }
  let mime = String(j.mime || '')
  // iPhone photos come as HEIC, which the model cannot take; Drive's own
  // rendering of the file (the thumbnail) is a JPEG it can.
  if (/heic|heif/i.test(mime)) {
    j = await callScript({ name: r.sourceFile, kind: 'thumb', date }, 20_000)
    if (!j.ok) return { error: String(j.error || 'ดึงบิลไม่ได้') }
    mime = String(j.mime || '')
  }
  return { bytes: Buffer.from(String(j.data || ''), 'base64'), mime }
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => ({})) as { id?: string; reader?: string; scope?: string }
  const reader = body.reader === 'haiku' ? 'haiku' : 'default'
  const scope = body.scope === 'all' ? 'all' : 'flagged'

  let rows: Expense[], reads: BillReadRecord[]
  try { [rows, reads] = await Promise.all([loadRegister(), loadBillReads()]) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }) }
  const have = new Map(reads.map(x => [x.receipt_id, x]))

  const readable = rows.filter(r => billUrl(r.sourceFile) && !mergedInto(r.notes))
  const unread = (r: Expense) => have.get(r.id)?.source_sig !== r.sourceFile
  // Worth a second look: no confident "match" on the current file.
  const doubtful = (r: Expense) => {
    const x = have.get(r.id)
    return !x || unread(r) || !!x.error || x.verdict !== 'match' || x.confidence !== 'high' || !!vendorIssue(x, r.vendor)
  }
  const todo = body.id
    ? readable.filter(r => r.id === body.id)
    : reader === 'haiku'
      ? readable.filter(r => !(isHaiku(have.get(r.id)?.model) && !unread(r)) && (scope === 'all' || doubtful(r)))
      : readable.filter(unread)
  if (body.id && !todo.length) return NextResponse.json({ error: `${body.id} ไม่มีไฟล์บิลให้อ่าน` }, { status: 404 })

  const batch = todo.slice(0, PARALLEL)
  const db = await createClient()
  let done = 0, flagged = 0, failed = 0
  let warning: string | null = null

  await Promise.all(batch.map(async r => {
    const base = { receipt_id: r.id, source_sig: r.sourceFile, read_at: new Date().toISOString() }
    const bill = await fetchBill(r)
    let rec: Record<string, unknown>
    if ('error' in bill) {
      rec = { ...base, error: bill.error, verdict: null }
      failed++
    } else {
      const res = await readBill(r, bill.bytes, bill.mime, reader)
      if (!res.ok) {
        // No key, or the API itself failing: stop here rather than stamping
        // every remaining row as unreadable.
        if (res.disabled || /ANTHROPIC|เรียกถี่|ต่อ Claude|ใช้เวลานาน/.test(res.error)) { warning = res.error; return }
        rec = { ...base, error: res.error, verdict: null }
        failed++
      } else {
        rec = { ...base, ...res.read, model: res.model, error: null }
        if (vendorIssue(rec as unknown as BillReadRecord, r.vendor)) flagged++
      }
    }
    let { error } = await db.from('expense_bill_reads').upsert(rec)
    // Before migration 101 the table has no taxable/vat: keep the read anyway.
    if (error && /taxable|vat/.test(error.message)) {
      const rest = Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'taxable' && k !== 'vat'))
      ;({ error } = await db.from('expense_bill_reads').upsert(rest))
    }
    if (error) { warning = `บันทึกผลไม่ได้: ${error.message} — รัน migration 096 แล้วหรือยัง`; return }
    done++
  }))

  if (!done && warning) return NextResponse.json({ error: warning }, { status: 502 })
  if (done) await logActivity(staff, 'project_billread', { type: 'expense_receipt', id: body.id }, { done, flagged, failed, ...(reader === 'haiku' ? { reader, scope: body.id ? undefined : scope } : {}) })
  return NextResponse.json({ done, flagged, failed, remaining: Math.max(0, todo.length - done), warning })
}
