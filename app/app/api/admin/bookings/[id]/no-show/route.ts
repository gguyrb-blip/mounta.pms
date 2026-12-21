// POST /api/admin/bookings/[id]/no-show — the guest never arrived.
//
// Deliberately not the same as a cancellation. A cancellation is a booking that
// stopped existing; a no-show is a night that was held, not slept in, and
// usually still charged. So the money stays exactly as staff keyed it — this
// endpoint never touches total_amount, paid_amount or payment_status — and the
// booking keeps its place in the revenue reports.
//
// What it does take back is access: a door code issued to someone who never
// came must not keep opening the door, and the bed should stop being held.
import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { revokeBookingPasscode } from '@/lib/ttlock-booking'
import { audit } from '@/lib/audit'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const note = typeof body?.note === 'string' ? body.note.trim() : ''

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, status, bed_id, door_code, ttlock_passcode_id, total_amount, paid_amount, payment_status')
    .eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  if (b.status === 'no_show') return NextResponse.json({ ok: true, already: true })
  if (b.status === 'checked_in' || b.status === 'checked_out') {
    return NextResponse.json({
      error: `การจองนี้เช็คอินไปแล้ว (${b.status}) — ถ้าจะทำเป็น No show กรุณากด "ยกเลิกเช็คอิน" ก่อน`,
    }, { status: 400 })
  }

  // Take the door code back; a guest who never arrived keeps no access.
  const rev = await revokeBookingPasscode(supabase, id)
  // `shared` is not a failure: the passcode stays on the lock because OTHER
  // live guests hold the same one, and this booking's claim on it has already
  // been released. Flagging it as still live would send staff into the TTLock
  // app to delete it by hand — which is exactly how you lock three strangers
  // out of the building at midnight.
  let codeStillLive = false
  if (!rev.revoked && !rev.shared && b.door_code) {
    if (b.ttlock_passcode_id) codeStillLive = true
    else await supabase.from('bookings').update({ door_code: null, door_pin_expires_at: null }).eq('id', id)
  }

  const { error } = await supabase.from('bookings').update({
    status: 'no_show',
    // No reason CODE: cancellation_reason is constrained to the cancellation
    // codes (CXL/CXU), and writing NSH there fails the check constraint — which
    // would take the status change down with it. The status already says what
    // this is; the note and timestamp carry the rest.
    cancellation_notes: note || 'No show — ผู้เข้าพักไม่มาตามกำหนด',
    cancelled_at: new Date().toISOString(),
    hold_expires_at: null,
  }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Stop holding the bed.
  if (b.bed_id) {
    await syncBedStatus(supabase, b.bed_id)
  }

  await audit('booking.no_show', { type: 'booking', id }, {
    booking_ref: b.booking_ref, note: note || null,
    // Recorded, not changed: the charge is the point of a no-show.
    kept_total: b.total_amount, kept_paid: b.paid_amount, payment_status: b.payment_status,
    code_revoked: rev.revoked, code_still_live: codeStillLive,
    code_shared_with: rev.heldBy ?? null,
  })

  return NextResponse.json({ ok: true, revoked: rev.revoked, codeStillLive })
}
