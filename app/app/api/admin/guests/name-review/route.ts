// GET  /api/admin/guests/name-review — bookings whose ID card and guest record
//                                      disagree about the name.
// POST /api/admin/guests/name-review — settle one of them.
//
// lib/guest-identity copies the card onto the record only when it can show the
// two are one person written differently. Everything it cannot show lands here,
// because the cases it refuses are exactly the ones worth a human's eyes: a
// nickname against a legal name, an OCR misread, or the wrong photo on the
// booking entirely.
//
// The house rule is that the ID document wins — it is the only name the guest
// can be asked to prove — so "use the card" is the default action. Keeping the
// existing record is offered for the case the card is the thing that is wrong.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { sameNameDifferentShape, unusableName } from '@/lib/guest-identity'
import { audit } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const norm = (s?: string | null) =>
  String(s ?? '').replace(/^(MR|MRS|MS|MISS|MASTER|MSTR|DR|KHUN)\.?\s*/i, '')
    .toUpperCase().replace(/[^A-Z0-9฀-๿]/g, '')

export async function GET() {
  const guard = await requirePermission('guests'); if (guard) return guard
  const supabase = await createClient()

  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, status, booking_source, check_in_date, guest_id')
    .order('check_in_date', { ascending: false })
  const { data: cards } = await supabase.from('booking_guests')
    .select('booking_id, full_name, passport_number, nationality, passport_photo_url')
    .eq('guest_index', 1)
  const { data: records } = await supabase.from('guests')
    .select('id, full_name, passport_number, nationality')

  const C = new Map((cards ?? []).map(c => [c.booking_id, c]))
  const G = new Map((records ?? []).map(g => [g.id, g]))

  const items: Record<string, unknown>[] = []
  for (const b of bookings ?? []) {
    const card = C.get(b.id); const rec = b.guest_id ? G.get(b.guest_id) : null
    if (!card?.full_name?.trim() || !rec) continue
    if (norm(card.full_name) === norm(rec.full_name)) continue
    // Anything the gate would have taken on its own is not a question.
    if (sameNameDifferentShape(card.full_name, rec.full_name ?? '', card.passport_number, rec.passport_number)) continue

    // How many other bookings share this guest record — renaming it renames
    // every one of them, and the reviewer should know that before clicking.
    const shared = (bookings ?? []).filter(x => x.guest_id === b.guest_id).length
    items.push({
      bookingId: b.id, bookingRef: b.booking_ref, status: b.status,
      source: b.booking_source, checkIn: b.check_in_date,
      cardName: card.full_name, recordName: rec.full_name,
      cardId: card.passport_number, recordId: rec.passport_number,
      idMatch: !!(card.passport_number && rec.passport_number
        && String(card.passport_number).replace(/\W/g, '').toUpperCase()
        === String(rec.passport_number).replace(/\W/g, '').toUpperCase()),
      photoPath: card.passport_photo_url ?? null,
      // Stated rather than hidden: a card reading like an email address is the
      // reviewer's cue to keep the record and fix the card instead.
      cardWarning: unusableName(card.full_name),
      sharedBookings: shared,
    })
  }
  // The bucket is private: a stored path is not something a browser can load,
  // so each row carries a short-lived signed URL instead. Signed only for the
  // rows that survived the filter, not for all 374 cards.
  for (const it of items) {
    const path = it.photoPath as string | null
    if (!path) { it.photo = null; continue }
    const { data: signed } = await supabase.storage.from('passports').createSignedUrl(path, 3600)
    it.photo = signed?.signedUrl ?? null
  }
  return NextResponse.json({ count: items.length, items })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('guests'); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const bookingId = String(body.bookingId ?? '')
  const action = String(body.action ?? '')   // 'use_card' | 'keep_record'
  if (!bookingId || !['use_card', 'keep_record'].includes(action)) {
    return NextResponse.json({ error: 'bookingId และ action ไม่ถูกต้อง' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, guest_id').eq('id', bookingId).maybeSingle()
  if (!b?.guest_id) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const { data: card } = await supabase.from('booking_guests')
    .select('full_name, passport_number, nationality')
    .eq('booking_id', bookingId).eq('guest_index', 1).maybeSingle()
  const { data: rec } = await supabase.from('guests')
    .select('full_name, passport_number, nationality').eq('id', b.guest_id).maybeSingle()

  if (action === 'keep_record') {
    // Nothing to write. Recorded anyway, so the row stops coming back at the
    // next reviewer as though nobody had looked at it.
    await audit('guest.name_review', { type: 'booking', id: bookingId },
      { booking_ref: b.booking_ref, action, card: card?.full_name, record: rec?.full_name })
    return NextResponse.json({ ok: true, action })
  }

  if (!card?.full_name?.trim()) return NextResponse.json({ error: 'ไม่มีชื่อจากบัตร' }, { status: 400 })
  const patch: Record<string, string> = { full_name: card.full_name.trim() }
  if (card.passport_number) patch.passport_number = card.passport_number
  if (card.nationality) patch.nationality = card.nationality

  const { error } = await supabase.from('guests').update(patch).eq('id', b.guest_id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('guest.name_review', { type: 'booking', id: bookingId },
    { booking_ref: b.booking_ref, action, was: rec?.full_name, now: card.full_name })
  return NextResponse.json({ ok: true, action, name: card.full_name })
}
