// POST /api/admin/bookings/[id]/door-code — staff button to issue the door passcode
// on the booking property's TTLock lock and save it to bookings.door_code. Same logic
// the self check-in uses (lib/ttlock-booking.issueDoorCode): a lock-generated code
// valid check-in→check-out.
// Optional body { start, end } — Bangkok wall-clock "YYYY-MM-DDTHH:mm" — overrides
// that window, e.g. to let an early-arriving guest in before the usual check-in time.
// Optional body { custom_code } — program THESE digits instead of letting the lock
// pick. Needs the lock reachable over the air (WiFi built in, or a gateway), and
// sidesteps -1026 entirely because a custom code owes nothing to the window.
//
// A reservation sold as several units is several bookings sharing ONE front door,
// so the code and its window apply to the whole party: one press updates every
// booking under the same OTA reservation number, rather than leaving staff to
// repeat themselves five times and risk five different windows. Pass
// { scope: 'one' } to touch only this booking.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { issueDoorCode, issueCustomDoorCode } from '@/lib/ttlock-booking'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { NOT_A_STAY } from '@/lib/booking-status'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const startLocal = typeof body?.start === 'string' && body.start ? body.start : null
  const endLocal = typeof body?.end === 'string' && body.end ? body.end : null
  const custom = typeof body?.custom_code === 'string' ? body.custom_code.replace(/\D/g, '') : ''
  const groupWide = body?.scope !== 'one'
  const supabase = await createClient()

  // Re-issue over a passcode we could not remove. Refused by default — it
  // strands the old code on the lock with nothing left to find it by — so this
  // is staff deciding, and it is written into the audit line below.
  const force = body?.force === true
  const res = custom
    ? await issueCustomDoorCode(supabase, id, custom, { startLocal, endLocal, force })
    : await issueDoorCode(supabase, id, { startLocal, endLocal, force })
  if (!res.ok) {
    return NextResponse.json(
      { error: res.skip ? res.reason : `TTLock: ${res.reason}`, code: res.code },
      { status: res.skip ? 400 : 502 },
    )
  }

  // Copy onto the rest of the party. Only door_code and its expiry travel —
  // ttlock_passcode_id stays with the booking that owns the passcode on the
  // lock, because there is exactly one passcode, not one per bed.
  const siblings: string[] = []
  if (groupWide) {
    const { data: me0 } = await supabase.from('bookings')
      .select('property_id, check_in_date, check_out_date, guest_id, ota_reservation_number')
      .eq('id', id).maybeSingle()
    if (me0 && (me0.ota_reservation_number || me0.guest_id)) {
      let q = supabase.from('bookings').select('id, booking_ref')
        .eq('property_id', me0.property_id)
        .eq('check_in_date', me0.check_in_date).eq('check_out_date', me0.check_out_date)
        .not('status', 'in', NOT_A_STAY)
        .neq('id', id)
      q = me0.ota_reservation_number
        ? q.eq('ota_reservation_number', me0.ota_reservation_number)
        : q.eq('guest_id', me0.guest_id as string)
      const { data: rest } = await q
      for (const r of (rest ?? []) as { id: string; booking_ref: string }[]) {
        await supabase.from('bookings')
          .update({ door_code: res.door_code, door_pin_expires_at: res.expires_at })
          .eq('id', r.id)
        siblings.push(r.booking_ref)
      }
    }
  }

  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'booking.door_code.ttlock', { type: 'booking', id },
    { booking_ref: id, door_code: res.door_code, starts_at: res.starts_at, expires_at: res.expires_at, manual_window: !!(startLocal || endLocal), custom: !!custom, forced: force, also_updated: siblings })

  return NextResponse.json({
    ok: true, door_code: res.door_code, starts_at: res.starts_at, expires_at: res.expires_at,
    also_updated: siblings,
  })
}
