// POST /api/admin/bookings/[id]/no-show-night — the guest missed the first
// night but the rest of the stay is still theirs.
//
// The full no-show at ../no-show is all-or-nothing: it flips the status, which
// takes the booking out of NOT_A_STAY, releases the unit for EVERY remaining
// night and revokes the door code. That is right when nobody is coming. It is
// wrong when a guest phones to say they land tomorrow — one press and the room
// they still hold has been given away, with the code that would have let them
// in already dead.
//
// So this endpoint does not change the status at all. It moves the arrival
// date forward by one night, which is the honest description of what happened:
// the night that was held and not slept in is over, and the booking now starts
// tomorrow. Everything that follows falls out of that one edit —
//
//   • the unit stops being held for the missed night, so it can be resold
//   • the unit stays held for every night that remains
//   • the door code keeps working, because the guest is still expected
//   • `nights` drops by one; `total_amount` does NOT, because a no-show night
//     is charged. The amount is left exactly as staff keyed it, the same
//     promise the full no-show makes.
//
// The missed night would otherwise vanish — a two-night booking arriving
// tomorrow looks like it was always a two-night booking arriving tomorrow. So
// the original arrival date is written into internal_notes, where the desk
// reads it, as well as the audit log.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { syncBedStatus } from '@/lib/bed-status'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

const bkkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

/** Plain YYYY-MM-DD arithmetic, parsed as UTC so no timezone can shift a day. */
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

const nightsBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const note = typeof body?.note === 'string' ? body.note.trim() : ''

  const supabase = await createClient()
  const { data: bk } = await supabase.from('bookings')
    .select('id, booking_ref, status, check_in_date, check_out_date, nights, bed_id, room_id, total_amount, paid_amount, internal_notes')
    .eq('id', id).maybeSingle()
  if (!bk) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const b = bk as any

  // Only a booking that is still merely booked. A guest who checked in did not
  // miss the night, and a cancelled or already-no-showed booking holds nothing
  // left to move.
  if (b.status !== 'confirmed') {
    return NextResponse.json({
      error: b.status === 'checked_in' || b.status === 'checked_out'
        ? `การจองนี้เช็คอินไปแล้ว (${b.status}) — ถ้าจะทำเป็น No show กรุณากด "ยกเลิกเช็คอิน" ก่อน`
        : `สถานะปัจจุบันคือ "${b.status}" — ใช้ No show คืนแรกได้เฉพาะการจองที่ยังเป็น Confirmed`,
    }, { status: 400 })
  }

  const today = bkkToday()

  // The night has to be over. Marking tonight a no-show at three in the
  // afternoon writes off a night the guest can still turn up for.
  if (b.check_in_date >= today) {
    return NextResponse.json({
      error: `วันเข้าพักคือ ${b.check_in_date} ซึ่งยังไม่ผ่านไป — ทำ No show คืนแรกได้ตั้งแต่วันถัดจากวันเข้าพัก`,
    }, { status: 400 })
  }

  const newCheckIn = addDays(b.check_in_date, 1)

  // Nothing left to hold: every night has been missed, so this IS a full
  // no-show and the other endpoint is the honest one to use. Silently doing it
  // here would produce a zero-night booking that still holds a unit.
  if (newCheckIn >= b.check_out_date) {
    return NextResponse.json({
      code: 'WHOLE_STAY',
      error: `การจองนี้เหลือคืนเดียว (${b.check_in_date} → ${b.check_out_date}) — `
           + 'การเลื่อนไปอีกคืนจะไม่เหลืออะไรให้เก็บห้องไว้ กรุณาใช้ปุ่ม "👻 No show" แทน',
    }, { status: 400 })
  }

  const newNights = nightsBetween(newCheckIn, b.check_out_date)

  // Appended, never replaced: a second missed night must not erase the record
  // of the first.
  const stamp = `[${today}] No show คืน ${b.check_in_date} — เลื่อนวันเข้าพักเป็น ${newCheckIn}, `
              + `ยอดเงินคงเดิม ${Number(b.total_amount ?? 0).toLocaleString()} บาท`
              + (note ? ` · ${note}` : '')
  const internal_notes = [b.internal_notes, stamp].filter(Boolean).join('\n')

  const { error } = await supabase.from('bookings').update({
    check_in_date: newCheckIn,
    nights: newNights,
    internal_notes,
    // total_amount, paid_amount, payment_status and door_code are all left
    // alone on purpose — see the header. The charge stands and the guest can
    // still get in.
  }).eq('id', id)
  if (error) {
    // The double-book trigger fires on a date change. Shrinking a range cannot
    // create a clash, but the booking that took the missed night could have
    // been written in the same moment.
    const msg = /DOUBLE_BOOK/i.test(error.message)
      ? 'เลื่อนวันไม่สำเร็จ — ยูนิตนี้เพิ่งถูกจองทับพอดี'
      : error.message
    return NextResponse.json({ error: msg }, { status: 409 })
  }

  // The missed night is released and the remaining nights stay held; both come
  // out of the same derivation the desk's own edits use.
  await syncBedStatus(supabase, b.bed_id)

  await audit('booking.no_show_night', { type: 'booking', id }, {
    booking_ref: b.booking_ref,
    missed_night: b.check_in_date,
    check_in_from: b.check_in_date, check_in_to: newCheckIn,
    nights_from: b.nights, nights_to: newNights,
    // Recorded, not changed: the charge is the point of a no-show.
    kept_total: b.total_amount, kept_paid: b.paid_amount,
    note: note || null,
  })

  return NextResponse.json({
    ok: true,
    missed_night: b.check_in_date,
    check_in_date: newCheckIn,
    check_out_date: b.check_out_date,
    nights: newNights,
  })
}
