// /api/admin/room-photos — photos shown on the public booking page (migration 050)
// POST   multipart { file, room_id }  → upload + append to rooms.photos
// DELETE ?room_id=&path=              → remove from the room and from storage
// PATCH  { room_id, photos: string[] }→ reorder / replace the whole list
//
// The bucket is PUBLIC (guests must load these without a signed URL), so only
// room photography belongs here — passports and receipts stay in their own
// private buckets.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { shrinkImage, extFor, ROOM_PHOTO } from '@/lib/image-shrink'

const BUCKET = 'room-photos'
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic',
}

const publicUrl = (supabase: Awaited<ReturnType<typeof createClient>>, path: string) =>
  supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl

async function readPhotos(supabase: Awaited<ReturnType<typeof createClient>>, roomId: string) {
  const { data } = await supabase.from('rooms').select('photos').eq('id', roomId).maybeSingle()
  return Array.isArray(data?.photos) ? (data!.photos as string[]) : []
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const roomId = req.nextUrl.searchParams.get('room_id')
  if (!roomId) return NextResponse.json({ error: 'room_id required' }, { status: 400 })
  const supabase = await createClient()
  const photos = await readPhotos(supabase, roomId)
  return NextResponse.json({ photos: photos.map(p => ({ path: p, url: publicUrl(supabase, p) })) })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const form = await req.formData()
  const file = form.get('file')
  const roomId = String(form.get('room_id') ?? '')
  if (!roomId) return NextResponse.json({ error: 'room_id required' }, { status: 400 })
  if (!file || !(file instanceof File)) return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 400 })
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 10 MB' }, { status: 400 })

  const supabase = await createClient()
  const ext = EXT[file.type] ?? (file.name.split('.').pop()?.toLowerCase() ?? 'jpg')
  // A public bucket: every visitor to the booking page downloads these, so the
  // size here is a CDN bill as much as a storage one.
  const shrunk = await shrinkImage(await file.arrayBuffer(), file.type, ROOM_PHOTO)
  const path = `${roomId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFor(shrunk, ext)}`

  const { error: upErr } = await supabase.storage.from(BUCKET)
    .upload(path, shrunk.bytes, { contentType: shrunk.contentType, upsert: false })
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

  const photos = [...await readPhotos(supabase, roomId), path]
  const { error } = await supabase.from('rooms').update({ photos }).eq('id', roomId)
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])   // don't orphan the file
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  await audit('room.photo.add', { type: 'room', id: roomId }, { file: file.name, total: photos.length })
  return NextResponse.json({ ok: true, path, url: publicUrl(supabase, path), photos })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { room_id, photos } = await req.json().catch(() => ({}))
  if (!room_id || !Array.isArray(photos)) {
    return NextResponse.json({ error: 'room_id + photos[] required' }, { status: 400 })
  }
  const supabase = await createClient()
  // Only paths already on this room — a reorder must never introduce a new file.
  const current = new Set(await readPhotos(supabase, room_id))
  const next = photos.map(String).filter(p => current.has(p))
  const { error } = await supabase.from('rooms').update({ photos: next }).eq('id', room_id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await audit('room.photo.reorder', { type: 'room', id: room_id }, { total: next.length })
  return NextResponse.json({ ok: true, photos: next })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const roomId = sp.get('room_id'); const path = sp.get('path')
  if (!roomId || !path) return NextResponse.json({ error: 'room_id + path required' }, { status: 400 })

  const supabase = await createClient()
  const photos = (await readPhotos(supabase, roomId)).filter(p => p !== path)
  const { error } = await supabase.from('rooms').update({ photos }).eq('id', roomId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await supabase.storage.from(BUCKET).remove([path])
  await audit('room.photo.delete', { type: 'room', id: roomId }, { path, remaining: photos.length })
  return NextResponse.json({ ok: true, photos })
}
