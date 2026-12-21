// /api/admin/project-category — an admin sets the category of one row, which
// overrides whatever the AI said. Backs the category picker on /project.
//
// POST { receipt_id, category }   category: a key from CATEGORIES, or null to
//                                 hand the row back to the AI's answer.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { CATEGORY_KEYS } from '@/lib/project-expenses/categories'

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as { receipt_id?: string; category?: string | null } | null
  const id = body?.receipt_id?.trim()
  const category = body?.category ?? null
  if (!id || !/^R\d+$/.test(id)) return NextResponse.json({ error: 'ไม่มีเลขรายการ' }, { status: 400 })
  if (category !== null && !CATEGORY_KEYS.includes(category)) return NextResponse.json({ error: 'ไม่รู้จักหมวดนี้' }, { status: 400 })

  const db = await createClient()
  const { data: existing } = await db.from('expense_categories').select('receipt_id').eq('receipt_id', id).maybeSingle()
  const patch = {
    final_category: category,
    decided_by: category ? (staff?.full_name || staff?.email || null) : null,
    decided_at: category ? new Date().toISOString() : null,
  }
  // A row the AI has not read yet still takes a person's answer; input_sig ''
  // means the AI will read it next run, and the admin's choice stays on top.
  const { error } = existing
    ? await db.from('expense_categories').update(patch).eq('receipt_id', id)
    : await db.from('expense_categories').insert({ receipt_id: id, input_sig: '', ...patch })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logActivity(staff, 'project_category', { type: 'expense_receipt', id }, { category })
  return NextResponse.json({ ok: true })
}
