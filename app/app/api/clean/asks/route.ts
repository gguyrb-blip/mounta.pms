// POST /api/clean/asks { id } — the housekeeper says a guest's request is done.
//
// A guest asks for a clean room or fresh towels from their stay pass; the
// request lands in staff_activity_log as `stay.request`, and from there on the
// admin bell and the /clean card. Nothing could say it had been dealt with, so
// the bell kept ringing for a room made up hours ago, and the next housekeeper
// on the round could not tell a request still waiting from one already done.
//
// Written onto the request's own log row (meta.done_at / meta.done_by) rather
// than a table of its own — the way a desk dismissal is meant to be marked in
// lib/stay-requests: the log already IS the record of the request, and the
// readers already hold that row.
//
// Cleaning and towels only. "I have left" is not a housekeeping job to tick
// off; it is closed by checking the stay out, which is the desk's.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentHousekeeper, canAccess } from '@/lib/housekeeper'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

const DONE_KINDS = new Set(['cleaning', 'towels'])

export async function POST(req: NextRequest) {
  const hk = await getCurrentHousekeeper(req)
  if (!hk) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const id = typeof body?.id === 'string' || typeof body?.id === 'number' ? String(body.id) : ''
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: row } = await supabase.from('staff_activity_log')
    .select('id, action, meta').eq('id', id).maybeSingle()
  const meta = (row as any)?.meta ?? {}
  if (!row || (row as any).action !== 'stay.request' || !DONE_KINDS.has(meta.kind)) {
    return NextResponse.json({ error: 'ไม่พบคำขอนี้' }, { status: 404 })
  }

  // Only a housekeeper who works the property may close its requests.
  const { data: bk } = await supabase.from('bookings')
    .select('property_id').eq('id', meta.booking_id).maybeSingle()
  if (!bk || !canAccess(hk, (bk as any).property_id)) {
    return NextResponse.json({ error: 'No access to this booking' }, { status: 403 })
  }

  // Pressed twice, or by two people at once: the first one stands.
  if (meta.done_at) return NextResponse.json({ ok: true, doneAt: meta.done_at, doneBy: meta.done_by ?? null })

  const doneAt = new Date().toISOString()
  const { error } = await supabase.from('staff_activity_log')
    .update({ meta: { ...meta, done_at: doneAt, done_by: hk.name, done_by_housekeeper_id: hk.id } })
    .eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, doneAt, doneBy: hk.name })
}
