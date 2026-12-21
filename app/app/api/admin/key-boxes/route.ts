// /api/admin/key-boxes — the monthly key box combinations.
//
//   GET    ?property_id=        boxes with their live codes, the pending
//                               proposal if there is one, recent history, and
//                               who is in house right now
//   POST   { property_id, month }   draw a new set and save it as PENDING
//   PUT    { property_id, month }   apply the pending set to the live codes
//   DELETE ?property_id=&month=     discard a pending set
//
// Generating and applying are deliberately two steps. The locks are mechanical:
// if this wrote the new codes live the moment they were drawn, every guest
// would read a number off their Stay Pass that the dial in front of them did
// not accept. POST produces a list to carry down the corridor; PUT is pressed
// on the way back.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { proposeCodes, monthKey, nextMonth, type KeyBox, type ProposedCode } from '@/lib/key-box-codes'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MONTH = /^\d{4}-\d{2}$/

/** Every box at a property that needs a combination, with its live code. */
async function boxesOf(supabase: Awaited<ReturnType<typeof createClient>>, propertyId: string): Promise<KeyBox[]> {
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, type, active, key_box_code, key_box_number')
    .eq('property_id', propertyId).eq('active', true)
  const roomIds = (rooms ?? []).map(r => r.id)
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id, bed_code, status, key_box_code').in('room_id', roomIds)
    : { data: [] as { id: string; room_id: string; bed_code: string; status: string | null; key_box_code: string | null }[] }

  const out: KeyBox[] = []
  for (const b of beds ?? []) {
    out.push({ kind: 'bed', id: b.id, label: String(b.bed_code), name: `Bed ${b.bed_code}`, current: b.key_box_code ?? null })
  }
  // A private room only has a box if someone has given it a number — the dorm
  // beds carry theirs as bed_code, the rooms needed migration 055 to say so.
  for (const r of rooms ?? []) {
    if (!r.key_box_number) continue
    out.push({ kind: 'room', id: r.id, label: String(r.key_box_number), name: String(r.room_number ?? 'Room'), current: r.key_box_code ?? null })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
}

type RotationRow = {
  id: string; month: string; codes: ProposedCode[] & { previous?: string | null }[]
  generated_at: string | null; applied_at: string | null
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission('rooms'); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const boxes = await boxesOf(supabase, propertyId)
  const { data: rots } = await supabase.from('key_box_rotations')
    .select('id, month, codes, generated_at, applied_at')
    .eq('property_id', propertyId).order('month', { ascending: false }).limit(24)

  const rows = (rots ?? []) as RotationRow[]
  const applied = rows.filter(r => r.applied_at)
  const pending = rows.find(r => !r.applied_at) ?? null

  // Whoever is in house right now has their belongings behind one of these
  // dials. Changing a combination under them is the one way this goes wrong,
  // so the screen that does it has to be able to name them.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const { data: staying } = await supabase.from('bookings')
    .select('booking_ref, check_in_date, check_out_date, bed_id, room_id, guests(full_name)')
    .eq('property_id', propertyId)
    .in('status', ['checked_in', 'confirmed'])
    .lte('check_in_date', today).gt('check_out_date', today)

  const labelOf = new Map<string, string>()
  for (const b of boxes) labelOf.set(b.id, b.label)
  const inHouse = (staying ?? []).map(s => ({
    ref: s.booking_ref,
    guest: (s.guests as { full_name?: string } | null)?.full_name ?? null,
    box: labelOf.get(String(s.bed_id ?? '')) ?? labelOf.get(String(s.room_id ?? '')) ?? null,
    out: s.check_out_date,
  })).filter(x => x.box)

  return NextResponse.json({
    boxes,
    pending,
    lastApplied: applied[0] ?? null,
    history: applied.map(r => ({ month: r.month, applied_at: r.applied_at })),
    inHouse,
    thisMonth: monthKey(),
    suggestedMonth: nextMonth(monthKey()),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('rooms'); if (guard) return guard
  const body = await req.json().catch(() => null)
  const propertyId = String(body?.property_id ?? '')
  const month = String(body?.month ?? '')
  if (!propertyId || !MONTH.test(month)) {
    return NextResponse.json({ error: 'property_id and month (YYYY-MM) required' }, { status: 400 })
  }

  const supabase = await createClient()

  // A set that is already live is not re-drawn: the dials in the corridor are
  // set to it, and overwriting the record would lose what they are set to.
  const { data: existing } = await supabase.from('key_box_rotations')
    .select('id, applied_at').eq('property_id', propertyId).eq('month', month).maybeSingle()
  if (existing?.applied_at) {
    return NextResponse.json({ error: `${month} has already been applied — pick a later month` }, { status: 409 })
  }

  const boxes = await boxesOf(supabase, propertyId)
  if (!boxes.length) return NextResponse.json({ error: 'this property has no key boxes' }, { status: 400 })

  // Every code each box has carried, so a guest from March is not handed
  // March's number again.
  const { data: past } = await supabase.from('key_box_rotations')
    .select('codes').eq('property_id', propertyId).not('applied_at', 'is', null)
  const history: Record<string, string[]> = {}
  for (const r of (past ?? []) as { codes: { label: string; code: string }[] }[]) {
    for (const c of r.codes ?? []) (history[c.label] ??= []).push(c.code)
  }

  let proposed: ProposedCode[]
  try {
    proposed = proposeCodes(boxes, history)
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'could not draw codes' }, { status: 500 })
  }

  const codes = proposed.map(p => ({
    kind: p.kind, id: p.id, label: p.label, name: p.name, previous: p.current, code: p.next,
  }))
  const { data, error } = await supabase.from('key_box_rotations').upsert({
    property_id: propertyId, month, codes, generated_at: new Date().toISOString(), applied_at: null,
  }, { onConflict: 'property_id,month' }).select('id, month, codes, generated_at, applied_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The codes themselves never reach the activity log — lib/audit redacts
  // key_box_code for the same reason.
  await audit('key_box.proposed', { type: 'property', id: propertyId }, { month, boxes: codes.length })
  return NextResponse.json({ ok: true, pending: data })
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission('rooms'); if (guard) return guard
  const body = await req.json().catch(() => null)
  const propertyId = String(body?.property_id ?? '')
  const month = String(body?.month ?? '')
  if (!propertyId || !MONTH.test(month)) {
    return NextResponse.json({ error: 'property_id and month (YYYY-MM) required' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: rot } = await supabase.from('key_box_rotations')
    .select('id, codes, applied_at').eq('property_id', propertyId).eq('month', month).maybeSingle()
  if (!rot) return NextResponse.json({ error: 'nothing drawn for that month' }, { status: 404 })
  if (rot.applied_at) return NextResponse.json({ error: 'already applied' }, { status: 409 })

  const codes = (rot.codes ?? []) as { kind: string; id: string; label: string; code: string }[]
  const failed: string[] = []
  for (const c of codes) {
    const table = c.kind === 'bed' ? 'beds' : 'rooms'
    const { error } = await supabase.from(table).update({ key_box_code: c.code }).eq('id', c.id)
    if (error) failed.push(`${c.label}: ${error.message}`)
  }
  if (failed.length) {
    // Said out loud rather than swallowed: a half-applied set means some dials
    // in the corridor disagree with the Stay Pass, and somebody has to know
    // which ones.
    return NextResponse.json({ error: 'some boxes were not updated', failed }, { status: 500 })
  }

  const { error } = await supabase.from('key_box_rotations')
    .update({ applied_at: new Date().toISOString() }).eq('id', rot.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('key_box.applied', { type: 'property', id: propertyId }, { month, boxes: codes.length })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission('rooms'); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const propertyId = sp.get('property_id') ?? ''
  const month = sp.get('month') ?? ''
  if (!propertyId || !MONTH.test(month)) {
    return NextResponse.json({ error: 'property_id and month (YYYY-MM) required' }, { status: 400 })
  }
  const supabase = await createClient()
  // Only a set nobody has acted on. A applied rotation is the record of what
  // the locks are set to, and deleting it would lose that.
  const { error } = await supabase.from('key_box_rotations')
    .delete().eq('property_id', propertyId).eq('month', month).is('applied_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('key_box.discarded', { type: 'property', id: propertyId }, { month })
  return NextResponse.json({ ok: true })
}
