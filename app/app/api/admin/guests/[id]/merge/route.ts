// POST /api/admin/guests/[id]/merge { from } — fold a duplicate record into
// this one.
//
// One person stored twice is how a repeat guest reads as a stranger: the
// search shows two rows, the profile counts half the stays, and the passport
// captured last time is on the other record. Nothing merges on its own —
// guests/search explains why a name is never enough — so this is the button a
// human presses once they have decided the two ARE one person.
//
// What it does, in order:
//   1. fills blanks on this record from the other (never overwrites — what is
//      already here is what the desk has been correcting);
//   2. moves every booking of the other record onto this one. bookings is the
//      only table that points at a guest, so the stays, the registration cards
//      hanging off them and their photos all come along;
//   3. deletes the other record.
//
// It cannot be undone by a button. The removed record is written in full into
// the audit log, so what was lost is at least on file to be put back by hand.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Params { params: Promise<{ id: string }> }

const COLS = 'id, full_name, nationality, passport_number, phone, email, date_of_birth, gender, tm30_consent, is_vip, notes, created_at'
/** Filled from the duplicate only where this record has nothing. */
const FILL = ['nationality', 'passport_number', 'phone', 'email', 'date_of_birth', 'gender'] as const

const blank = (v: unknown) => v == null || String(v).trim() === ''

export async function POST(req: NextRequest, { params }: Params) {
  const guard = await requirePermission('guests'); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const fromId = typeof body?.from === 'string' ? body.from : ''
  if (!fromId) return NextResponse.json({ error: 'from required' }, { status: 400 })
  if (fromId === id) return NextResponse.json({ error: 'เลือกรายชื่อเดียวกัน — รวมไม่ได้' }, { status: 400 })

  const supabase = await createClient()
  const [{ data: keep }, { data: drop }] = await Promise.all([
    supabase.from('guests').select(COLS).eq('id', id).maybeSingle(),
    supabase.from('guests').select(COLS).eq('id', fromId).maybeSingle(),
  ])
  if (!keep || !drop) return NextResponse.json({ error: 'ไม่พบรายชื่อที่จะรวม' }, { status: 404 })
  const k = keep as any, d = drop as any

  // 1. Blanks first. If anything below fails, this record has only gained.
  const patch: Record<string, unknown> = {}
  for (const f of FILL) if (blank(k[f]) && !blank(d[f])) patch[f] = d[f]
  if (!k.is_vip && d.is_vip) patch.is_vip = true
  if (!k.tm30_consent && d.tm30_consent) patch.tm30_consent = true
  // Notes are what no count can know; losing the other record's would lose
  // exactly that. Both kept, the duplicate's marked as such.
  if (!blank(d.notes) && String(d.notes).trim() !== String(k.notes ?? '').trim()) {
    patch.notes = blank(k.notes) ? d.notes : `${String(k.notes).trim()}\n— (รวมจาก ${d.full_name}) ${String(d.notes).trim()}`
  }
  if (Object.keys(patch).length) {
    const { error } = await supabase.from('guests').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // 2. The stays.
  const { data: moved, error: moveErr } = await supabase.from('bookings')
    .update({ guest_id: id }).eq('guest_id', fromId).select('booking_ref')
  if (moveErr) return NextResponse.json({ error: moveErr.message }, { status: 500 })

  // 3. The duplicate. Should a reference this route does not know about still
  // hold it, the record stays rather than the merge failing half-way — the
  // stays have already moved, which is the part that mattered.
  const { error: delErr } = await supabase.from('guests').delete().eq('id', fromId)

  await audit('guest.merge', { type: 'guest', id }, {
    kept: { id, full_name: k.full_name },
    removed: d,                         // the whole record, to rebuild by hand if ever needed
    removed_deleted: !delErr,
    filled: Object.keys(patch),
    bookings_moved: (moved ?? []).map((b: any) => b.booking_ref),
  })

  return NextResponse.json({
    ok: true,
    moved: (moved ?? []).length,
    filled: Object.keys(patch),
    removed: !delErr,
    ...(delErr ? { warning: `ย้ายการจองแล้ว แต่ลบรายชื่อซ้ำไม่สำเร็จ: ${delErr.message}` } : {}),
  })
}
