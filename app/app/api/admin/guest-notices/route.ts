// /api/admin/guest-notices — the Stay Pass pop-ups, for Admin → Settings.
//
//   GET    ?property_id=…           → { migrated, notices, roomTypes, units }
//   POST   { property_id, …fields } → { notice }
//   PATCH  { id, …fields }          → { notice }
//   DELETE ?id=…                    → { ok }
//   POST   { translate: { title, body } } → { title_en, body_en, title_zh, body_zh }
//
// Staff only. See lib/guest-notices for what the guest sees.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { translateNotice } from '@/lib/guest-notices'

const TYPE_LABEL: Record<string, string> = {
  male_dorm: 'ดอร์มชาย', female_dorm: 'ดอร์มหญิง', mixed_dorm: 'ดอร์มรวม',
  private_queen: 'ห้องส่วนตัว (Queen)', private_twin: 'ห้องส่วนตัว (Twin)',
}

/** Only the fields a notice has, cleaned; anything else in the body is ignored. */
function fields(body: Record<string, unknown>) {
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const opt = (v: unknown, max: number) => s(v, max) || null
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
  const target = body.target === 'type' || body.target === 'unit' ? body.target : 'all'
  const tone = body.tone === 'warning' || body.tone === 'lock' ? body.tone : 'info'
  return {
    title_th: s(body.title_th, 200), body_th: s(body.body_th, 4000),
    title_en: opt(body.title_en, 200), body_en: opt(body.body_en, 4000),
    title_zh: opt(body.title_zh, 200), body_zh: opt(body.body_zh, 4000),
    target,
    room_types: target === 'type' && Array.isArray(body.room_types) ? body.room_types.map(String).slice(0, 20) : [],
    unit_ids: target === 'unit' && Array.isArray(body.unit_ids) ? body.unit_ids.map(String).filter(x => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200) : [],
    tone,
    starts_on: date(body.starts_on), ends_on: date(body.ends_on),
    active: body.active !== false,
    sort: Number.isFinite(Number(body.sort)) ? Math.round(Number(body.sort)) : 0,
  }
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const supabase = await createClient()

  const { data: notices, error } = await supabase.from('guest_notices')
    .select('*').eq('property_id', propertyId).order('sort').order('created_at')
  if (error) return NextResponse.json({ migrated: false, notices: [], roomTypes: [], units: [] })

  // What can be targeted: the property's room types, and every room / bed.
  const { data: rooms } = await supabase.from('rooms')
    .select('id, room_number, type').eq('property_id', propertyId).eq('active', true).order('floor').order('room_number')
  const roomIds = (rooms ?? []).map(r => r.id)
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, room_id, bed_code').in('room_id', roomIds).order('bed_code')
    : { data: [] as { id: string; room_id: string; bed_code: string }[] }

  const types = [...new Set((rooms ?? []).map(r => r.type as string))]
  const units: { id: string; label: string }[] = []
  for (const r of rooms ?? []) {
    const rb = (beds ?? []).filter(b => b.room_id === r.id)
    if (rb.length) for (const b of rb) units.push({ id: b.id, label: `เตียง ${b.bed_code}` })
    else units.push({ id: r.id, label: String(r.room_number) })
  }
  return NextResponse.json({
    migrated: true,
    notices: notices ?? [],
    roomTypes: types.map(t => ({ value: t, label: TYPE_LABEL[t] ?? t })),
    units,
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({})) as Record<string, unknown>

  if (body.translate && typeof body.translate === 'object') {
    const t = body.translate as { title?: unknown; body?: unknown }
    const title = String(t.title ?? '').trim(), text = String(t.body ?? '').trim()
    if (!title && !text) return NextResponse.json({ error: 'ใส่หัวข้อหรือข้อความภาษาไทยก่อน' }, { status: 400 })
    const out = await translateNotice(title, text)
    return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: 502 })
  }

  const propertyId = String(body.property_id ?? '')
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const f = fields(body)
  if (!f.title_th || !f.body_th) return NextResponse.json({ error: 'ต้องมีหัวข้อและข้อความภาษาไทย' }, { status: 400 })
  const supabase = await createClient()
  const { data, error } = await supabase.from('guest_notices')
    .insert({ property_id: propertyId, ...f }).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ notice: data })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const id = String(body.id ?? '')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const f = fields(body)
  if (!f.title_th || !f.body_th) return NextResponse.json({ error: 'ต้องมีหัวข้อและข้อความภาษาไทย' }, { status: 400 })
  const supabase = await createClient()
  // A new updated_at is a new version: guests who acknowledged the old words see it again.
  const { data, error } = await supabase.from('guest_notices')
    .update({ ...f, updated_at: new Date().toISOString() }).eq('id', id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ notice: data })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = await createClient()
  const { error } = await supabase.from('guest_notices').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
