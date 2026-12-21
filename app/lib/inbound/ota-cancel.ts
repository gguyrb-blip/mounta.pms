// Cancel a booking because its OTA said so — the Trip.com and Airbnb inbound
// routes call this when the email is a cancellation.
//
// These used to stop at "please cancel it yourself", which meant a cancelled
// bed stayed sold, kept its door code, and kept blocking a guest who wanted it
// until somebody happened to read the email.
//
// What it will and won't do:
//   • matches on the OTA reservation number ONLY — never on name or dates,
//     where two different guests can look alike
//   • a stay that has already begun (checked in / out) is NOT cancelled: the
//     guest is in the building, so that is a conversation, not a status change
//   • every unit of a multi-bed reservation is cancelled together
//   • the door code comes off the lock and the bed is released, as the admin
//     cancel does — but the guest is NOT emailed: the OTA has already told them,
//     and our address for an OTA guest is often the OTA's relay
//   • replays are harmless: a row already cancelled is left alone
import { audit } from '@/lib/audit'
import { syncBedStatus } from '@/lib/bed-status'
import { revokeBookingPasscode } from '@/lib/ttlock-booking'
import { sendHotelNotification } from '@/lib/email'

export type OtaCancelResult =
  | { kind: 'cancelled'; refs: string[]; ids: string[]; property: string | null; checkIn: string | null; checkOut: string | null; doorFailed: string[] }
  | { kind: 'already'; refs: string[] }
  | { kind: 'not_found' }
  | { kind: 'in_house'; refs: string[]; status: string }

const STARTED = ['checked_in', 'checked_out']

/** Marks a row this module cancelled. The forwarder re-reads old mail, so the
 *  original confirmation arrives again after the cancellation — and without
 *  this, the inbound route would book the cancelled stay all over again. */
export const OTA_CANCEL_NOTE = 'ยกเลิกอัตโนมัติจากอีเมล'

/** Was this reservation cancelled by its OTA's own email? */
export function cancelledByOta(rows: { status?: string | null; cancellation_notes?: string | null }[]): boolean {
  return rows.some(r => r.status === 'cancelled' && String(r.cancellation_notes ?? '').startsWith(OTA_CANCEL_NOTE))
}

/** The hotel's "done for you" email + push, after a successful cancel. */
export async function notifyOtaCancelled(
  c: Extract<OtaCancelResult, { kind: 'cancelled' }>,
  info: { channel: string; reservationNo: string; guestName: string | null },
) {
  await sendHotelNotification(`🚫 ${info.channel}: ยกเลิกการจอง ${c.refs.join(' + ')} ให้แล้ว`, {
    [`เลขจอง ${info.channel}`]: info.reservationNo,
    'ผู้เข้าพัก': info.guestName ?? '—',
    'ที่พัก': c.property ?? '—',
    'วันที่': c.checkIn ? `${c.checkIn} → ${c.checkOut}` : '—',
    'ทำให้แล้ว': 'เปลี่ยนสถานะเป็น Cancelled · ปล่อยเตียง/ห้องกลับมาขาย · ลบรหัสประตู',
    'รหัสประตู': c.doorFailed.length ? `ลบไม่สำเร็จ (${c.doorFailed.join(', ')}) — กรุณาลบใน TTLock เอง` : undefined,
    'หมายเหตุ': 'ไม่ได้ส่งอีเมลหาลูกค้า (OTA แจ้งลูกค้าแล้ว) · ถ้ายกเลิกผิด กด Restore ในหน้าการจองได้',
  }, {
    property: c.property ?? undefined,
    push: {
      topic: 'booking', title: `ยกเลิกแล้ว · ${info.channel} · ${c.refs.join(' + ')}`,
      body: `${info.guestName ?? 'ผู้เข้าพัก'} · ${c.checkIn ?? ''} → ${c.checkOut ?? ''}`,
      url: `/admin/bookings/${c.ids[0]}`, tag: `booking-${c.ids[0]}`,
    },
  }).catch(() => null)
}

export async function cancelFromOta(
  supabase: any,
  opts: { reservationNo: string; channel: 'trip_com' | 'airbnb'; label: string },
): Promise<OtaCancelResult> {
  const { data } = await supabase.from('bookings')
    .select('id, booking_ref, bed_id, status, check_in_date, check_out_date, properties(name)')
    .eq('ota_reservation_number', opts.reservationNo)
  const rows = (data ?? []) as any[]
  if (!rows.length) return { kind: 'not_found' }

  const open = rows.filter(r => !['cancelled', 'no_show'].includes(r.status))
  if (!open.length) return { kind: 'already', refs: rows.map(r => r.booking_ref) }

  const started = open.filter(r => STARTED.includes(r.status))
  if (started.length) return { kind: 'in_house', refs: open.map(r => r.booking_ref), status: started[0].status }

  const now = new Date().toISOString()
  const done: any[] = []
  const doorFailed: string[] = []
  for (const b of open) {
    const { error } = await supabase.from('bookings').update({
      status: 'cancelled',
      cancellation_reason: 'CXL',
      cancellation_notes: `${OTA_CANCEL_NOTE} ${opts.label}`,
      cancelled_at: now,
    }).eq('id', b.id).not('status', 'in', '(cancelled,no_show,checked_in,checked_out)')
    if (error) continue
    done.push(b)
    await syncBedStatus(supabase, b.bed_id).catch(() => null)
    await audit('booking.cancel', { type: 'booking', id: b.id },
      { booking_ref: b.booking_ref, reason: 'CXL', source: `${opts.channel}_email`, ota: opts.reservationNo }).catch(() => null)
    const rev = await revokeBookingPasscode(supabase, b.id)
    if (rev.error) {
      doorFailed.push(b.booking_ref)
      await audit('booking.door_code.revoke_failed', { type: 'booking', id: b.id },
        { booking_ref: b.booking_ref, status: 'cancelled', error: rev.error }).catch(() => null)
    }
  }
  if (!done.length) return { kind: 'already', refs: open.map(r => r.booking_ref) }

  return {
    kind: 'cancelled',
    refs: done.map(b => b.booking_ref), ids: done.map(b => b.id),
    property: done[0].properties?.name ?? null,
    checkIn: done[0].check_in_date ?? null, checkOut: done[0].check_out_date ?? null,
    doorFailed,
  }
}
