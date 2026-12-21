// /api/admin/sasani — the switch, the daily limit and the notes behind the
// booking chat on /stay (lib/sasani).
//
//   GET ?property_id=…  → { migrated, enabled, daily_limit, used_today, notes, key_set, hostel, model, advisor,
//                           funnel: { migrated, from, totals } — the last 7 days, lib/sasani-stats }
//   PUT { property_id, enabled?, daily_limit?, notes? }
//
// Behind the Settings permission, and every change is in the activity log: the
// switch decides whether a stranger on the public page can make a booking.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { claudeEnabled } from '@/lib/anthropic'
import { audit } from '@/lib/audit'
import { SASANI_MODEL, SASANI_ADVISOR } from '@/lib/sasani'
import { sasaniFunnel } from '@/lib/sasani-stats'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLS = 'id, property_type, sasani_enabled, sasani_daily_limit, sasani_usage_day, sasani_usage_count, sasani_notes'
const bangkokToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })

function shape(p: Record<string, unknown>) {
  return {
    migrated: true,
    enabled: !!p.sasani_enabled,
    daily_limit: Number(p.sasani_daily_limit) || 0,
    // The counter only resets on the first message of a day, so yesterday's
    // number must not be shown as today's.
    used_today: p.sasani_usage_day === bangkokToday() ? Number(p.sasani_usage_count) || 0 : 0,
    notes: (p.sasani_notes as string | null) ?? '',
    key_set: claudeEnabled(),
    hostel: p.property_type === 'hostel',
    model: SASANI_MODEL,
    advisor: SASANI_ADVISOR,
  }
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission('settings'); if (guard) return guard
  const id = req.nextUrl.searchParams.get('property_id')
  if (!id) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const supabase = await createClient()
  const { data, error } = await supabase.from('properties').select(COLS).eq('id', id).maybeSingle()
  if (error) {
    if (/sasani_/.test(error.message)) return NextResponse.json({ migrated: false, key_set: claudeEnabled() })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  // The last week of her funnel (migration 099); { migrated: false } until run.
  const funnel = await sasaniFunnel(supabase, id, 7)
  return NextResponse.json({ ...shape(data), funnel })
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission('settings'); if (guard) return guard
  const body = await req.json().catch(() => null)
  const id = String(body?.property_id ?? '')
  if (!id) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const patch: Record<string, unknown> = {}
  if (typeof body.enabled === 'boolean') patch.sasani_enabled = body.enabled
  if (body.daily_limit != null) {
    const n = Math.floor(Number(body.daily_limit))
    if (!(n >= 0 && n <= 5000)) return NextResponse.json({ error: 'daily limit must be 0–5000' }, { status: 400 })
    patch.sasani_daily_limit = n
  }
  if (typeof body.notes === 'string') patch.sasani_notes = body.notes.trim().slice(0, 6000) || null
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'nothing to change' }, { status: 400 })

  const supabase = await createClient()
  const { data, error } = await supabase.from('properties').update(patch).eq('id', id).select(COLS).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })

  await audit('sasani.settings', { type: 'property', id }, {
    ...('sasani_enabled' in patch ? { enabled: patch.sasani_enabled } : {}),
    ...('sasani_daily_limit' in patch ? { daily_limit: patch.sasani_daily_limit } : {}),
    ...('sasani_notes' in patch ? { notes_changed: true } : {}),
  })
  return NextResponse.json(shape(data))
}
