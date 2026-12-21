// /api/admin/project-log — the history behind /project's Activity Log.
//
// GET ?id=R111      everything that touched one row (also merges INTO it)
//     ?limit=&offset=
//
// Reads staff_activity_log, actions project_*. Every route on /project that
// changes something (sheet edit, review decision, merge, category, AI runs)
// writes one line there, with before/after for sheet edits.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createAdminClient } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const id = sp.get('id')?.trim() ?? ''
  const limit = Math.min(Math.max(parseInt(sp.get('limit') || '100') || 100, 1), 300)
  const offset = Math.max(0, parseInt(sp.get('offset') || '0') || 0)
  if (id && !/^R\d+$/.test(id)) return NextResponse.json({ error: 'เลขรายการไม่ถูกต้อง' }, { status: 400 })

  const db = createAdminClient()
  let q = db.from('staff_activity_log')
    .select('id, staff_id, staff_email, action, target_id, meta, created_at')
    .like('action', 'project_%')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit) // one extra row → "is there more?"
  // A merge is logged on the folded row; the kept row's history should show it too.
  if (id) q = q.or(`target_id.eq.${id},meta->>into.eq.${id}`)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data ?? []
  const ids = [...new Set(rows.map(r => r.staff_id).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data: st } = await db.from('staff').select('id, full_name, email').in('id', ids)
    for (const s of st ?? []) names.set(s.id, s.full_name || s.email)
  }
  return NextResponse.json({
    items: rows.slice(0, limit).map(r => ({
      id: r.id, at: r.created_at, action: r.action, target: r.target_id, meta: r.meta ?? {},
      who: (r.staff_id && names.get(r.staff_id)) || r.staff_email || '—',
    })),
    more: rows.length > limit,
  })
}
