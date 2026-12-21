// /api/admin/project-categorize — have Claude put the next unread rows of the
// pre-company register into categories. Backs "ให้ AI จัดหมวด" on /project.
//
// POST {} → { done, remaining, unsure }
//
// Does at most a few batches per call so one request stays well inside the
// function's time limit; the page calls again until `remaining` is 0. Rows are
// "unread" when the AI has never seen them or their text has changed since.
import { NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { loadRegister, loadLineItems, loadCategories } from '@/lib/project-expenses/load'
import { categorize, inputSig, BATCH } from '@/lib/project-expenses/categorize'

export const maxDuration = 60
const PARALLEL = 3

export async function POST() {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()

  let rows, items, cats
  try { [rows, items, cats] = await Promise.all([loadRegister(), loadLineItems(), loadCategories()]) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }) }

  const have = new Map(cats.map(c => [c.receipt_id, c]))
  const todo = rows
    .map(r => ({ r, items: items.get(r.id) ?? [] }))
    .filter(({ r, items }) => { const c = have.get(r.id); return !c?.ai_at || c.input_sig !== inputSig(r, items) })

  const now = todo.slice(0, BATCH * PARALLEL)
  const chunks = Array.from({ length: Math.ceil(now.length / BATCH) }, (_, i) => now.slice(i * BATCH, i * BATCH + BATCH))
  const answers = await Promise.all(chunks.map(categorize))

  const failed = answers.find(a => !a.ok)
  const db = await createClient()
  const stamp = new Date().toISOString()
  let done = 0, unsure = 0
  for (let i = 0; i < chunks.length; i++) {
    const a = answers[i]
    if (!a.ok) continue
    const upserts = a.results.map(x => {
      const src = chunks[i].find(c => c.r.id === x.id)!
      if (x.category === 'unsure' || x.confidence === 'low') unsure++
      return {
        receipt_id: x.id,
        input_sig: inputSig(src.r, src.items),
        ai_category: x.category,
        ai_confidence: x.confidence,
        ai_reason: x.reason,
        model: a.model,
        ai_at: stamp,
        // An admin's choice outlives a re-read; only the AI's columns change.
        final_category: have.get(x.id)?.final_category ?? null,
        decided_by: have.get(x.id)?.decided_by ?? null,
        decided_at: have.get(x.id)?.decided_at ?? null,
      }
    })
    if (!upserts.length) continue
    const { error } = await db.from('expense_categories').upsert(upserts)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    done += upserts.length
  }

  if (done === 0 && failed && !failed.ok)
    return NextResponse.json({ error: failed.error, disabled: failed.disabled ?? false }, { status: failed.disabled ? 503 : 502 })

  if (done) await logActivity(staff, 'project_categorize', { type: 'expense_receipt' }, { done, unsure })
  return NextResponse.json({ done, unsure, remaining: Math.max(0, todo.length - done), warning: failed && !failed.ok ? failed.error : null })
}
