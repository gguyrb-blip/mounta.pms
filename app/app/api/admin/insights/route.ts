// GET /api/admin/insights — the figures behind both Insights screens.
//
// One route for two pages, because the Business Review and the Manager Report
// disagreeing about September would be worse than either of them being a day
// out of date. Everything it returns is derived in lib/insights, which reuses
// the rules the rest of the admin already applies rather than inventing its
// own: see that file's header for which rule comes from where.
import { NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { buildInsights } from '@/lib/insights'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  const guard = await requirePermission('reports'); if (guard) return guard
  const supabase = await createClient()
  try {
    // Property is not a query parameter: both screens switch scope in the
    // browser, and sending the whole set once is cheaper than re-deriving a
    // year of months every time someone presses a different tab.
    return NextResponse.json(await buildInsights(supabase))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'insights failed' }, { status: 500 })
  }
}
