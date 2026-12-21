// POST /api/admin/bookings/[id]/restore — put a cancelled booking back.
//
// Cancelling is easy and wrong often enough: the guest calls back, the OTA
// reinstates, or someone cancelled the wrong line. The status could always be
// changed back through the edit form, but that route is a trap — it writes the
// status straight in, and if the unit was resold in the meantime the only thing
// standing between the desk and two guests in one bed is a database trigger
// whose message is "DOUBLE_BOOK: unit already booked for these dates".
//
// So restoring is its own action: it checks the unit is still free, names the
// booking that took it if not, and says plainly what did NOT come back — the
// door code was revoked at cancellation and has to be re-issued.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { syncBedStatus } from '@/lib/bed-status'
import { NOT_A_STAY } from '@/lib/booking-status'

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Params { params: Promise<{ id: string }> }

/** Statuses that took the unit out of service and can be undone. */
const RESTORABLE = new Set(['cancelled', 'no_show'])

export async function POST(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  const { data: bk } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, room_id, bed_id, check_in_date, check_out_date, status, door_code, ota_guest_name, guests(full_name)')
    .eq('id', id).maybeSingle()
  if (!bk) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const b = bk as any
  if (!RESTORABLE.has(b.status)) {
    return NextResponse.json({
      error: `การจองนี้สถานะ "${b.status}" อยู่แล้ว — ไม่ต้องกู้คืน`,
    }, { status: 400 })
  }

  // Is the unit still free? The trigger would catch a clash anyway, but only
  // after the fact and without saying who is in the way.
  const unitId = b.bed_id ?? b.room_id
  if (unitId) {
    const col = b.bed_id ? 'bed_id' : 'room_id'
    const { data: clash } = await supabase.from('bookings')
      .select('booking_ref, check_in_date, check_out_date, status, ota_guest_name, guests(full_name)')
      .eq(col, unitId)
      .neq('id', id)
      .not('status', 'in', NOT_A_STAY)
      .lt('check_in_date', b.check_out_date)
      .gt('check_out_date', b.check_in_date)
      .limit(1)
    if (clash?.length) {
      const c = clash[0] as any
      const who = c.guests?.full_name || c.ota_guest_name || '—'
      return NextResponse.json({
        code: 'UNIT_TAKEN',
        error: `กู้คืนไม่ได้ — ยูนิตนี้ถูกขายไปแล้วช่วง ${b.check_in_date} → ${b.check_out_date} `
             + `(${c.booking_ref} · ${who} · ${c.check_in_date} → ${c.check_out_date}) `
             + `ให้ย้ายห้อง/เตียงก่อน แล้วค่อยกู้คืน`,
        clash: { ref: c.booking_ref, guest: who, check_in: c.check_in_date, check_out: c.check_out_date },
      }, { status: 409 })
    }
  }

  const wasNoShow = b.status === 'no_show'
  const { error } = await supabase.from('bookings').update({
    // Back to confirmed, never straight to checked_in: whether the guest is
    // actually standing there is a fact for the desk to assert, not for a
    // restore to assume.
    status: 'confirmed',
    cancelled_at: null,
    cancellation_reason: null,
    cancellation_notes: null,
  }).eq('id', id)
  if (error) {
    // The trigger fires on a status change, so a race that slipped past the
    // check above still lands here rather than double-booking the unit.
    const msg = /DOUBLE_BOOK/i.test(error.message)
      ? 'กู้คืนไม่ได้ — ยูนิตนี้เพิ่งถูกจองทับพอดี กรุณาย้ายห้อง/เตียงก่อน'
      : error.message
    return NextResponse.json({ error: msg }, { status: 409 })
  }

  await syncBedStatus(supabase, b.bed_id)

  await audit('booking.restore', { type: 'booking', id }, {
    booking_ref: b.booking_ref,
    from: b.status,
  })

  return NextResponse.json({
    ok: true,
    status: 'confirmed',
    was: b.status,
    // The two things a restore cannot silently put back, so the desk is told
    // rather than finding out when the guest is at the door.
    needsDoorCode: !b.door_code,
    note: wasNoShow
      ? 'กู้คืนเป็น Confirmed แล้ว — ตรวจยอดเงินใน Cashier ด้วย'
      : 'กู้คืนเป็น Confirmed แล้ว — รหัสประตูถูกยกเลิกตอนแคนเซิล ต้องออกใหม่ และอีเมลยืนยันไม่ได้ส่งอัตโนมัติ',
  })
}
