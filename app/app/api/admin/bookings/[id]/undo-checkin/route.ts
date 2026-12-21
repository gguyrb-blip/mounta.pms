// POST /api/admin/bookings/[id]/undo-checkin — put a booking back to `confirmed`
// after a mis-click.
//
// Not just a status flip: a check-in hands over a working door code, so undoing
// one has to take it back. The passcode is deleted from the lock and cleared
// from the booking; staff re-issue with 🔑 TTLock if the guest turns out to be
// checking in after all.
//
// What is NOT touched: rules_accepted_at, the signature, and the passport
// records. Those are the guest's own TM-30 submission — a staff mis-click is no
// reason to destroy them, and they are still true.
import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { revokeBookingPasscode } from '@/lib/ttlock-booking'
import { audit } from '@/lib/audit'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, status, bed_id, door_code, ttlock_passcode_id')
    .eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  if (b.status !== 'checked_in') {
    return NextResponse.json({ error: `การจองนี้ไม่ได้อยู่ในสถานะเช็คอิน (ตอนนี้: ${b.status})` }, { status: 400 })
  }

  // Take the door code back. revokeBookingPasscode clears door_code only when
  // the lock confirmed the delete — so a code left behind here is one that may
  // still open the door, and staff have to hear about it.
  const rev = await revokeBookingPasscode(supabase, id)
  let codeStillLive = false
  if (!rev.revoked && b.door_code) {
    if (b.ttlock_passcode_id) {
      codeStillLive = true   // on the lock, and we could not reach it
    } else {
      // Never programmed on the lock (typed by hand / provisional) — clearing it
      // is just tidying the record.
      await supabase.from('bookings').update({ door_code: null, door_pin_expires_at: null }).eq('id', id)
    }
  }

  const { error } = await supabase.from('bookings')
    .update({ status: 'confirmed', actual_check_in_at: null })
    .eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Release the bed if the legacy kiosk check-in marked it occupied.
  if (b.bed_id) {
    await syncBedStatus(supabase, b.bed_id)
  }

  await audit('booking.checkin.undo', { type: 'booking', id },
    { booking_ref: b.booking_ref, code_revoked: rev.revoked, code_still_live: codeStillLive, lock_error: rev.error })

  return NextResponse.json({ ok: true, revoked: rev.revoked, codeStillLive, lockError: rev.error ?? null })
}
