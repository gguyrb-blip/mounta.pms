// POST /api/admin/bookings/[id]/undo-checkout — put a booking back to
// `checked_in` after a mis-click.
//
// The other half of undo-checkin. SANN00521 was checked out by accident with
// the guest still in the bed, and the only way back was the edit form's status
// field — which goes through none of this.
//
// Checking out takes nothing away that has to be given back: the door code is
// left on the lock (it expires on its own at the booked check-out, and
// expire-door-codes tidies it days later), and the folio is untouched. So the
// undo is the status, the recorded departure time, and the bed flag.
//
// It refuses once the stay is over — nobody is still in a bed whose booked
// check-out has passed, and "checked in" on a finished stay would put a ghost
// on the room board. And it refuses when the bed has been given to someone
// else since, naming who, as restore does.
import { NextRequest, NextResponse } from 'next/server'
import { syncBedStatus } from '@/lib/bed-status'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: bk } = await supabase.from('bookings')
    .select('id, booking_ref, status, room_id, bed_id, check_in_date, check_out_date, actual_check_out_at')
    .eq('id', id).maybeSingle()
  if (!bk) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  const b = bk as any
  if (b.status !== 'checked_out') {
    return NextResponse.json({ error: `การจองนี้ไม่ได้อยู่ในสถานะเช็คเอาต์ (ตอนนี้: ${b.status})` }, { status: 400 })
  }

  const today = bangkokToday()
  if (b.check_out_date < today) {
    return NextResponse.json({
      error: `ยกเลิกเช็คเอาต์ไม่ได้ — วันเช็คเอาต์ตามการจอง (${b.check_out_date}) ผ่านไปแล้ว `
           + 'ถ้าลูกค้ายังพักอยู่ ให้แก้วันเช็คเอาต์ในการจองก่อน',
    }, { status: 400 })
  }

  // Has the unit gone to somebody else for the rest of this stay?
  const unitId = b.bed_id ?? b.room_id
  if (unitId) {
    const from = b.check_in_date > today ? b.check_in_date : today
    const { data: clash } = await supabase.from('bookings')
      .select('booking_ref, check_in_date, check_out_date, ota_guest_name, guests(full_name)')
      .eq(b.bed_id ? 'bed_id' : 'room_id', unitId)
      .neq('id', id)
      .not('status', 'in', NOT_A_STAY)
      .lt('check_in_date', b.check_out_date)
      .gt('check_out_date', from)
      .limit(1)
    if (clash?.length) {
      const c = clash[0] as any
      const who = c.guests?.full_name || c.ota_guest_name || '—'
      return NextResponse.json({
        code: 'UNIT_TAKEN',
        error: `ยกเลิกเช็คเอาต์ไม่ได้ — ยูนิตนี้มีการจองอื่นแล้ว (${c.booking_ref} · ${who} · `
             + `${c.check_in_date} → ${c.check_out_date}) ให้ย้ายห้อง/เตียงก่อน`,
      }, { status: 409 })
    }
  }

  const { error } = await supabase.from('bookings')
    .update({ status: 'checked_in', actual_check_out_at: null })
    .eq('id', id)
  if (error) {
    const msg = /DOUBLE_BOOK/i.test(error.message)
      ? 'ยกเลิกเช็คเอาต์ไม่ได้ — ยูนิตนี้เพิ่งถูกจองทับพอดี กรุณาย้ายห้อง/เตียงก่อน'
      : error.message
    return NextResponse.json({ error: msg }, { status: 409 })
  }

  await syncBedStatus(supabase, b.bed_id)

  await audit('booking.checkout.undo', { type: 'booking', id },
    { booking_ref: b.booking_ref, was_checked_out_at: b.actual_check_out_at ?? null })

  return NextResponse.json({ ok: true, status: 'checked_in' })
}
