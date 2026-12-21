// /api/admin/project-merge — fold a duplicate row into the row that keeps the
// tax invoice, or undo that. Writes the sheet through the Apps Script's
// 'update' action; see lib/project-expenses/merge for what gets written.
//
// POST { keep: 'R119', merge: 'R184' }   merge R184 into R119
// POST { undo: 'R184' }                  put R184 back as it was
//
// Two rows change, one after the other. The folded row goes first: if the
// second write fails, the money is already out of the totals (the part that
// matters) and the kept row is only missing its pointer, which the response
// says so it can be retried.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { loadRegister } from '@/lib/project-expenses/load'
import { callScript } from '@/lib/project-expenses/script'
import { foldedNotes, keptTag, mergedInto, readFolded, withoutKeptTag } from '@/lib/project-expenses/merge'
import type { Expense } from '@/lib/project-expenses/rules'

export const maxDuration = 60

const bad = (status: number, error: string) => NextResponse.json({ error }, { status })

function one(rows: Expense[], id: string): Expense | string {
  const hit = rows.filter(r => r.id === id)
  if (!hit.length) return `ไม่พบ ${id} ในชีต`
  if (hit.length > 1) return `${id} ซ้ำ ${hit.length} แถวในชีต แก้เลขให้ไม่ซ้ำก่อน`
  return hit[0]
}

async function update(r: Expense, set: Record<string, string>) {
  const expect = Object.fromEntries(Object.keys(set).map(k => [k, r.raw[k] ?? '']))
  return callScript({ action: 'update', id: r.id, set, expect })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as { keep?: string; merge?: string; undo?: string } | null

  let rows: Expense[]
  try { rows = await loadRegister() } catch (e) { return bad(502, (e as Error).message) }

  // ── undo ──
  if (body?.undo) {
    const f = one(rows, body.undo.trim()); if (typeof f === 'string') return bad(404, f)
    const into = mergedInto(f.notes)
    const before = readFolded(f.notes)
    if (!into || !before) return bad(409, `${f.id} ไม่ได้ถูกรวมไว้`)
    const r1 = await update(f, { 'Paid Amount': before.paid, Notes: before.rest })
    if (!r1.ok) return bad(r1.conflict ? 409 : r1.status, r1.error || 'ยกเลิกไม่สำเร็จ')
    const k = one(rows, into)
    let warning: string | null = null
    if (typeof k !== 'string') {
      const r2 = await update(k, { Notes: withoutKeptTag(k.notes, f.id) })
      if (!r2.ok) warning = `คืน ${f.id} แล้ว แต่ลบหมายเหตุใน ${into} ไม่สำเร็จ: ${r2.error}`
    }
    await logActivity(staff, 'project_unmerge', { type: 'expense_receipt', id: f.id }, { into })
    return NextResponse.json({ ok: true, warning })
  }

  // ── merge ──
  const keepId = body?.keep?.trim() ?? '', mergeId = body?.merge?.trim() ?? ''
  if (!/^R\d+$/.test(keepId) || !/^R\d+$/.test(mergeId) || keepId === mergeId) return bad(400, 'เลือกแถวที่จะเก็บและแถวที่จะรวม')
  const k = one(rows, keepId); if (typeof k === 'string') return bad(404, k)
  const m = one(rows, mergeId); if (typeof m === 'string') return bad(404, m)
  if (mergedInto(k.notes)) return bad(409, `${keepId} ถูกรวมเข้าแถวอื่นไปแล้ว`)
  if (mergedInto(m.notes)) return bad(409, `${mergeId} ถูกรวมไปแล้ว`)

  const r1 = await update(m, {
    'Paid Amount': '0',
    Notes: foldedNotes(keepId, m.raw['Paid Amount'] ?? String(m.paid), m.status, m.notes),
  })
  if (!r1.ok) return bad(r1.conflict ? 409 : r1.status, r1.error || 'รวมไม่สำเร็จ')
  const r2 = await update(k, { Notes: (k.notes + keptTag(mergeId, m.sourceFile)).trim() })
  const warning = r2.ok ? null : `รวม ${mergeId} แล้ว แต่เขียนหมายเหตุใน ${keepId} ไม่สำเร็จ: ${r2.error}`

  await logActivity(staff, 'project_merge', { type: 'expense_receipt', id: mergeId }, { into: keepId, paid: m.raw['Paid Amount'] })
  return NextResponse.json({ ok: true, warning })
}
