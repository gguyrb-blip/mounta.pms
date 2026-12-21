// /api/admin/project-row — edit one row of the pre-company register from
// /project, written straight into the Google Sheet (tab 03 Receipt Register).
//
// POST { id: 'R111', set: { 'Paid By': '…', … }, expect: { 'Paid By': '<what the page showed>', … } }
//
// The sheet stays the record: the write goes to the sheet through the Apps
// Script (docs/project-bill-proxy.gs, action 'update'), and the page re-reads
// the sheet afterwards — there is no copy here to drift. `expect` carries the
// values the admin was looking at, and the script refuses if the sheet has
// moved on since (the LINE bot or someone in the sheet got there first), so an
// edit can never silently overwrite one it did not see.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { callScript } from '@/lib/project-expenses/script'
import { EDITABLE_FIELDS, NUMERIC_FIELDS, PROJECTS } from '@/lib/project-expenses/edit'
import { DIRECTORS } from '@/lib/project-expenses/rules'

export const maxDuration = 60

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const staff = await getCurrentStaff()

  const body = await req.json().catch(() => null) as { id?: string; set?: Record<string, unknown>; expect?: Record<string, unknown> } | null
  const id = body?.id?.trim() ?? ''
  if (!/^R\d+$/.test(id)) return NextResponse.json({ error: 'ไม่มีเลขรายการ' }, { status: 400 })

  const set: Record<string, string> = {}
  const expect: Record<string, string> = {}
  for (const [k, v] of Object.entries(body?.set ?? {})) {
    if (!(EDITABLE_FIELDS as readonly string[]).includes(k)) return NextResponse.json({ error: `แก้ ${k} ไม่ได้` }, { status: 400 })
    const s = v == null ? '' : String(v).trim()
    if (s.length > 500) return NextResponse.json({ error: `${k} ยาวเกินไป` }, { status: 400 })
    if ((NUMERIC_FIELDS as readonly string[]).includes(k) && s !== '' && !Number.isFinite(Number(s.replace(/[฿,\s]/g, ''))))
      return NextResponse.json({ error: `${k} ต้องเป็นตัวเลข` }, { status: 400 })
    if (k === 'Paid By' && s !== '' && !DIRECTORS.some(d => d.name === s))
      return NextResponse.json({ error: 'ผู้จ่ายต้องเป็นกรรมการ 3 คน หรือเว้นว่าง' }, { status: 400 })
    if (k === 'Project' && s !== '' && !PROJECTS.includes(s))
      return NextResponse.json({ error: 'ไม่รู้จักโครงการนี้' }, { status: 400 })
    if (k === 'Document Date' && s !== '' && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s))
      return NextResponse.json({ error: 'วันที่ต้องเป็นแบบ วว/ดด/ปปปป เช่น 05/05/2026' }, { status: 400 })
    set[k] = s
    expect[k] = body?.expect?.[k] == null ? '' : String(body.expect[k])
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: 'ไม่มีอะไรเปลี่ยน' }, { status: 400 })

  const r = await callScript({ action: 'update', id, set, expect })
  if (!r.ok) return NextResponse.json({ error: r.error || 'บันทึกลงชีตไม่ได้', conflict: !!r.conflict }, { status: r.conflict ? 409 : r.status })

  // Who changed what in the money record, kept on our side as well as the
  // sheet's own version history.
  await logActivity(staff, 'project_row_edit', { type: 'expense_receipt', id }, { before: r.before, after: r.after })
  return NextResponse.json({ ok: true, after: r.after })
}
