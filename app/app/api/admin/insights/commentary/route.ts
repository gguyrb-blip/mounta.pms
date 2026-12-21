// GET/PUT /api/admin/insights/commentary — the manager's own words on a month.
//
//   GET  ?scope=all|<property_id>&month=YYYY-MM  -> the saved row, or null
//   PUT  { scope, month, happened, why, actions, prepared_by, prepared_on }
//
// Behind the same permission as the report itself. One row per scope+month,
// upserted on the unique key, so re-saving edits in place instead of leaving a
// trail of half-written versions.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MONTH = /^\d{4}-\d{2}$/
/** Long enough for a real explanation, short enough not to be a dumping ground. */
const LIMIT = 8000

export async function GET(req: NextRequest) {
  const guard = await requirePermission('reports'); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const scope = sp.get('scope') ?? 'all'
  const month = sp.get('month') ?? ''
  if (!MONTH.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase.from('report_commentary')
    .select('*').eq('scope', scope).eq('month', month).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ commentary: data ?? null })
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission('reports'); if (guard) return guard
  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'bad body' }, { status: 400 })

  const scope = String(body.scope ?? 'all')
  const month = String(body.month ?? '')
  if (!MONTH.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 })

  const text = (v: unknown) => {
    const s = String(v ?? '').trim()
    return s ? s.slice(0, LIMIT) : null
  }
  const supabase = await createClient()
  const { data, error } = await supabase.from('report_commentary').upsert({
    scope, month,
    happened: text(body.happened), why: text(body.why), actions: text(body.actions),
    prepared_by: text(body.prepared_by),
    // A date the browser sent, or nothing — never today's date guessed on the
    // server, which would sign a report nobody signed.
    prepared_on: /^\d{4}-\d{2}-\d{2}$/.test(String(body.prepared_on ?? '')) ? String(body.prepared_on) : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'scope,month' }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, commentary: data })
}
