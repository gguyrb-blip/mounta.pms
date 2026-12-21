// lib/lost-found-route — the one handler behind /api/admin/lost-found and
// /api/clean/lost-found.
//
// Same verbs for both, only the caller differs: a staff login or a
// housekeeper's PIN session. Who they are decides two things and nothing
// else — which properties they may touch, and whose name goes in `found_by`.
//
//   GET                       → { items }  this caller's properties, newest first
//   POST  multipart           → create, with an optional photo
//   PATCH { id, … }           → claim, un-claim, discard, or correct a field
//   DELETE { id }             → staff only; also removes the photo
//
// Deleting is the desk's alone. A housekeeper can record a thing, hand it
// back and say so; she cannot make the record of it disappear, because the
// record is what protects her when a guest says they left a watch.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { sendPush } from '@/lib/push'
import { SELECT, toView, type LostStatus } from '@/lib/lost-found'
import { BUCKET, putPhoto, signPhotos } from '@/lib/lost-found-store'

export interface LostOwner {
  /** The name written into found_by / claimed_by when they act. */
  name: string
  /** null = every property (an owner or unrestricted staff member). */
  propertyIds: string[] | null
  housekeeperId?: string
  /** Only the desk may destroy a record. */
  canDelete: boolean
}

const may = (o: LostOwner, propertyId: string) =>
  !o.propertyIds || o.propertyIds.includes(propertyId)

export async function lostGet(req: NextRequest, owner: LostOwner) {
  const supabase = await createClient()
  const status = req.nextUrl.searchParams.get('status')
  const propertyId = req.nextUrl.searchParams.get('property_id')

  let q = supabase.from('lost_items').select(SELECT)
    .order('found_on', { ascending: false }).order('created_at', { ascending: false }).limit(300)
  if (owner.propertyIds) q = q.in('property_id', owner.propertyIds)
  if (propertyId && may(owner, propertyId)) q = q.eq('property_id', propertyId)
  if (status && status !== 'all') q = q.eq('status', status)

  const { data, error } = await q
  if (error) {
    const missing = /lost_items/.test(error.message)
    return NextResponse.json(
      { error: missing ? 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับ Lost & Found (migration 087)' : error.message },
      { status: missing ? 503 : 500 })
  }
  const rows = (data ?? []) as any[]
  const signed = await signPhotos(supabase, rows).catch(() => new Map<string, string>())
  return NextResponse.json({ items: rows.map(r => toView(r, r.photo_path ? signed.get(r.photo_path) ?? null : null)) })
}

export async function lostPost(req: NextRequest, owner: LostOwner) {
  const form = await req.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'ส่งข้อมูลไม่สำเร็จ' }, { status: 400 })

  const str = (k: string) => {
    const v = form.get(k)
    return typeof v === 'string' && v.trim() ? v.trim() : null
  }
  const propertyId = str('property_id')
  const item = str('item')
  if (!propertyId || !item) return NextResponse.json({ error: 'ต้องระบุสาขาและสิ่งของ' }, { status: 400 })
  if (!may(owner, propertyId)) return NextResponse.json({ error: 'ไม่มีสิทธิ์ในสาขานี้' }, { status: 403 })

  const file = form.get('photo')
  // Vercel refuses a body over 4.5 MB before this handler runs, so a file that
  // arrives here has already passed that gate; this is the floor under it for
  // a client that skipped the browser-side shrink.
  if (file instanceof File && file.size > 4.5 * 1024 * 1024) {
    return NextResponse.json({ error: 'รูปใหญ่เกิน 4.5 MB' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: row, error } = await supabase.from('lost_items').insert({
    property_id: propertyId,
    item,
    found_place: str('found_place'),
    room_id: str('room_id'),
    bed_id: str('bed_id'),
    found_on: str('found_on') ?? undefined,
    stored_at: str('stored_at'),
    note: str('note'),
    booking_id: str('booking_id'),
    found_by: owner.name,
    found_by_housekeeper: owner.housekeeperId ?? null,
  }).select(SELECT).single()
  if (error) {
    const missing = /lost_items/.test(error.message)
    return NextResponse.json(
      { error: missing ? 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับ Lost & Found (migration 087)' : error.message },
      { status: missing ? 503 : 400 })
  }

  // The photo needs the row's id for its path, so it goes up second. A failed
  // upload leaves the record standing: a written-down charger with no picture
  // still beats no charger.
  let photoPath: string | null = null
  if (file instanceof File && file.size > 0) {
    try {
      photoPath = await putPhoto(supabase, (row as any).id, file)
      await supabase.from('lost_items').update({ photo_path: photoPath }).eq('id', (row as any).id)
    } catch (e) {
      console.error('[lost-found] photo failed', e)
    }
  }

  const { data: prop } = await supabase.from('properties').select('name').eq('id', propertyId).maybeSingle()
  await audit('lost.item.found', { type: 'property', id: propertyId }, {
    lost_item_id: (row as any).id, item, property_id: propertyId, property: prop?.name ?? null,
    found_place: str('found_place'), stored_at: str('stored_at'), found_by: owner.name,
  }).catch(() => null)
  await sendPush({
    topic: 'housekeeping',
    title: `🧳 Lost & Found · ${item}`,
    body: [prop?.name, str('found_place'), str('stored_at') ? `เก็บไว้ที่ ${str('stored_at')}` : null, `พบโดย ${owner.name}`]
      .filter(Boolean).join(' · '),
    url: '/admin/lost-found',
    propertyId,
    tag: `lost-${(row as any).id}`,
  }).catch(() => null)

  const signed = photoPath ? await signPhotos(supabase, [{ photo_path: photoPath }]).catch(() => new Map()) : new Map()
  return NextResponse.json({
    ok: true,
    item: toView({ ...(row as any), photo_path: photoPath }, photoPath ? signed.get(photoPath) ?? null : null),
  })
}

export async function lostPatch(req: NextRequest, owner: LostOwner) {
  const body = await req.json().catch(() => ({}))
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: before } = await supabase.from('lost_items').select(SELECT).eq('id', id).maybeSingle()
  if (!before) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })
  if (!may(owner, (before as any).property_id)) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ในสาขานี้' }, { status: 403 })
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const k of ['item', 'found_place', 'stored_at', 'note', 'claimed_by', 'claimed_note', 'booking_id', 'found_on'] as const) {
    if (k in body) patch[k] = body[k] === '' ? null : body[k]
  }

  const status = body.status as LostStatus | undefined
  if (status) {
    if (!['stored', 'claimed', 'discarded'].includes(status)) {
      return NextResponse.json({ error: 'สถานะไม่ถูกต้อง' }, { status: 400 })
    }
    patch.status = status
    if (status === 'claimed') {
      patch.claimed_at = (before as any).claimed_at ?? new Date().toISOString()
      // Whoever pressed it, unless they typed a name. "Returned by" is not a
      // field: the person who pressed the button is the person who handed it
      // over, and a second name nobody fills in is a second empty column.
      if (!patch.claimed_by && !(before as any).claimed_by) patch.claimed_by = `รับไปแล้ว (บันทึกโดย ${owner.name})`
    } else {
      // Pressed by mistake: putting it back in the drawer clears the trail
      // rather than leaving a collection date on a thing still in the drawer.
      patch.claimed_at = null
      patch.claimed_by = null
      patch.claimed_note = null
    }
  }

  const { data: after, error } = await supabase.from('lost_items')
    .update(patch).eq('id', id).select(SELECT).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  if (status && status !== (before as any).status) {
    await audit(status === 'claimed' ? 'lost.item.claimed' : 'lost.item.status', {
      type: 'property', id: (before as any).property_id,
    }, {
      lost_item_id: id, item: (after as any).item, from: (before as any).status, to: status,
      by: owner.name, property_id: (before as any).property_id,
    }).catch(() => null)
  }

  const signed = await signPhotos(supabase, [after]).catch(() => new Map<string, string>())
  return NextResponse.json({
    ok: true,
    item: toView(after as any, (after as any).photo_path ? signed.get((after as any).photo_path) ?? null : null),
  })
}

export async function lostDelete(req: NextRequest, owner: LostOwner) {
  if (!owner.canDelete) return NextResponse.json({ error: 'ลบได้เฉพาะเจ้าหน้าที่' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: row } = await supabase.from('lost_items').select(SELECT).eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })
  if (!may(owner, (row as any).property_id)) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ในสาขานี้' }, { status: 403 })
  }

  const { error } = await supabase.from('lost_items').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  if ((row as any).photo_path) {
    await supabase.storage.from(BUCKET).remove([(row as any).photo_path]).catch(() => null)
  }
  await audit('lost.item.deleted', { type: 'property', id: (row as any).property_id }, {
    lost_item_id: id, item: (row as any).item, status: (row as any).status, by: owner.name,
  }).catch(() => null)
  return NextResponse.json({ ok: true })
}
