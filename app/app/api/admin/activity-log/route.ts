// GET /api/admin/activity-log — the audit trail behind Admin → Activity log.
//
// ?limit= &offset=            paging (the page asks for one extra row to know
//                             whether a "load more" button is warranted)
// ?staff_id= &action=         exact match
// ?category=booking           everything under a prefix (booking.create, …)
// ?from=YYYY-MM-DD &to=       inclusive day range, Bangkok time
// ?q=                         free text over who / what / which reservation
//
// Also returns the distinct staff seen in the log so the page can offer a real
// dropdown instead of asking staff to type an email.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, getCurrentStaff } from '@/lib/auth'

const SELECT = 'id, staff_id, staff_email, action, target_type, target_id, meta, ip_address, created_at'

// Log timestamps are UTC; staff think in Bangkok days, so a filter of "10 Aug"
// has to mean 00:00–24:00 Bangkok, not UTC.
const TZ_OFFSET = '+07:00'
const dayStart = (d: string) => `${d}T00:00:00${TZ_OFFSET}`
const dayEnd = (d: string) => `${d}T23:59:59.999${TZ_OFFSET}`
const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s)

export async function GET(req: NextRequest) {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (me.role !== 'owner' && me.role !== 'manager') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const limit = Math.min(parseInt(sp.get('limit') || '100'), 500)
  const offset = Math.max(0, parseInt(sp.get('offset') || '0'))
  const staffId = sp.get('staff_id')
  const action = sp.get('action')
  const category = sp.get('category')
  const from = sp.get('from')
  const to = sp.get('to')
  const q = sp.get('q')?.trim()

  const admin = createAdminClient()
  let query = admin.from('staff_activity_log')
    .select(SELECT)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit)   // one extra row → "is there more?"

  if (staffId) query = query.eq('staff_id', staffId)
  if (action) query = query.eq('action', action)
  if (category) query = query.like('action', `${category}.%`)
  if (isDate(from)) query = query.gte('created_at', dayStart(from))
  if (isDate(to)) query = query.lte('created_at', dayEnd(to))
  if (q) {
    const like = `*${q.replace(/[*,()]/g, '')}*`
    query = query.or(
      `action.ilike.${like},staff_email.ilike.${like},target_id.ilike.${like},` +
      `meta->>booking_ref.ilike.${like},meta->>name.ilike.${like}`,
    )
  }

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data ?? []
  const hasMore = rows.length > limit

  // Small enough table that a distinct-by-hand pass beats a second round trip.
  const { data: staffRows } = await admin.from('staff_activity_log')
    .select('staff_id, staff_email')
    .not('staff_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1000)
  const seen = new Map<string, string>()
  for (const r of staffRows ?? []) {
    if (r.staff_id && !seen.has(r.staff_id)) seen.set(r.staff_id, r.staff_email ?? r.staff_id)
  }

  return NextResponse.json({
    entries: hasMore ? rows.slice(0, limit) : rows,
    hasMore,
    staff: [...seen].map(([id, email]) => ({ id, email })),
  })
}
