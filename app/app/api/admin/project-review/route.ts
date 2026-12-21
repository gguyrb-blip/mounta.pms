// /api/admin/project-review — record an admin's decision on one flagged issue
// in the pre-company expense register. Backs the queue on /project.
//
// POST { receipt_id, issue_code, status: 'fixed'|'confirmed'|'delete'|'open', note? }
//
// The row's signature is taken from the sheet as it is NOW, on the server,
// never from the browser: a confirmation has to be about the numbers that are
// actually in the register, not about whatever the page showed an hour ago.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { loadRegister } from '@/lib/project-expenses/load'
import { checkAll, signature, type ReviewStatus } from '@/lib/project-expenses/rules'

const STATUSES: ReviewStatus[] = ['open', 'fixed', 'confirmed', 'delete']

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()

  const body = await req.json().catch(() => null) as
    { receipt_id?: string; issue_code?: string; status?: ReviewStatus; note?: string } | null
  const id = body?.receipt_id?.trim()
  const code = body?.issue_code?.trim()
  const status = body?.status
  const note = body?.note?.trim() || null
  if (!id || !code || !status || !STATUSES.includes(status))
    return NextResponse.json({ error: 'ข้อมูลไม่ครบ' }, { status: 400 })
  // "It's right" with no reason is a click, not a review. The meeting will
  // ask why, and the note is the answer.
  if (status === 'confirmed' && !note)
    return NextResponse.json({ error: 'ใส่เหตุผลว่าทำไมรายการนี้ถูกต้อง' }, { status: 400 })

  let rows
  try { rows = await loadRegister() } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
  const row = rows.find(r => r.id === id)
  if (!row) return NextResponse.json({ error: `ไม่พบ ${id} ในชีต` }, { status: 404 })
  // VENDOR_AI is raised from the stored bill read, not by the rules, so it
  // is not in checkAll's answer; any row the AI has read may carry it.
  if (code !== 'VENDOR_AI' && !(checkAll(rows).get(id) ?? []).some(i => i.code === code))
    return NextResponse.json({ error: 'ปัญหานี้หายไปแล้ว — รีเฟรชหน้า' }, { status: 409 })

  const db = await createClient()
  const { error } = await db.from('expense_reviews').upsert({
    receipt_id: id,
    issue_code: code,
    status,
    note,
    signature: signature(row),
    updated_by: staff?.full_name || staff?.email || null,
    updated_at: new Date().toISOString(),
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logActivity(staff, 'project_review', { type: 'expense_receipt', id }, { issue_code: code, status, note })
  return NextResponse.json({ ok: true })
}
