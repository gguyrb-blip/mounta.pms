// lib/email-log — write down every guest email we attempt, per booking.
//
// The send helpers return { skipped } when email is not configured and
// { ok: false } when the provider refused. Both used to vanish, so the admin
// screen showed the same nothing whether the guest had the confirmation in
// hand or had never been written to at all.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type GuestEmailKind = 'booking_confirmed' | 'checkin_complete' | 'booking_cancelled' | 'pre_arrival' | 'post_stay' | 'folio'

/** What the send helpers return — all of them share this shape. */
export interface SendResult {
  skipped?: boolean
  ok?: boolean
  /** The rendered body, kept so the admin can read back what was sent. */
  html?: string
  subject?: string
}

export const EMAIL_KIND_LABEL: Record<GuestEmailKind, string> = {
  booking_confirmed: 'ยืนยันการจอง',
  checkin_complete: 'เช็คอินสำเร็จ (รหัสเข้าพัก)',
  booking_cancelled: 'แจ้งยกเลิกการจอง',
  pre_arrival: 'เชิญเช็คอินออนไลน์ (ก่อนถึงวันเข้าพัก)',
  post_stay: 'ขอบคุณหลังเข้าพัก + ขอรีวิว Google',
  folio: 'ใบแจ้งยอด (Folio)',
}

function statusOf(r: SendResult | null | undefined): { status: string; error: string | null } {
  if (!r) return { status: 'failed', error: 'no result' }
  if (r.skipped) return { status: 'skipped', error: 'ยังไม่ได้ตั้งค่าระบบอีเมล หรือไม่มีอีเมลผู้เข้าพัก' }
  if (r.ok === false) return { status: 'failed', error: 'ผู้ให้บริการอีเมลปฏิเสธ' }
  return { status: 'sent', error: null }
}

/**
 * Record one attempt against every booking it covers — a group check-in sends
 * ONE email for five beds, and staff opening any one of those bookings should
 * see that it went out.
 *
 * Never throws: logging a send must not be able to fail the thing it describes.
 */
export async function recordGuestEmail(
  supabase: any,
  bookingIds: (string | null | undefined)[],
  kind: GuestEmailKind,
  to: string | null | undefined,
  result: SendResult | null | undefined,
  sentBy?: string | null,
): Promise<void> {
  try {
    const ids = [...new Set(bookingIds.filter(Boolean) as string[])]
    if (!ids.length) return
    const { status, error } = statusOf(result)
    await supabase.from('booking_emails').insert(
      ids.map(booking_id => ({
        booking_id, kind, to_email: to ?? null, status, error, sent_by: sentBy ?? null,
        // What the guest was actually shown. A log that says an email went out
        // and cannot show it is only half an answer when a guest says the code
        // never arrived, or arrived wrong.
        subject: result?.subject ?? null,
        html: result?.html ?? null,
      })),
    )
  } catch (e) {
    console.error('[email-log] could not record send (non-fatal)', e)
  }
}
