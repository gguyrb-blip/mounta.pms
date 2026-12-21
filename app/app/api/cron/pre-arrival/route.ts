// Pre-arrival check-in invitation — sent the day before the guest travels.
//
// GET  — Vercel Cron (10:00 Asia/Bangkok = 03:00 UTC). Guarded by CRON_SECRET
//        when it is set, like the other two.
// POST — "Send now" from the admin, staff-authenticated, and accepts ?dry=1 to
//        report who would be written to without writing to anyone.
//
// WHY IT EXISTS
//
// Check-in used to begin when the guest was standing in the doorway with their
// luggage on the floor: photograph an ID, key in names, read and sign the house
// rules. All of it can be done the night before, and a guest who does it walks
// in and collects a code.
//
// THUNGSAO ONLY, by decision — the hostel is where guests arrive on their own
// and let themselves in. Hat Yai is a whole house let to one party, handled by
// hand, and does not want a mass mailing.
//
// SENDS ONCE. The guard is booking_emails: a booking that already has a
// 'pre_arrival' row is skipped, so re-running the cron, a retry after a
// timeout, or a staff member pressing Send now cannot mail the same guest
// twice. Nothing new is invented to remember it — the log we already keep IS
// the memory.
import { autoCheckinToday } from '@/lib/auto-checkin'
import { NextRequest, NextResponse } from 'next/server'
import { roomTypeLabel } from '@/lib/room-type'
import { createClient } from '@/lib/supabase/server'
import { requireStaff } from '@/lib/require-staff'
import { sendPreArrivalEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { guestCheckinUrl } from '@/lib/checkin-link'
import { balanceOf } from '@/lib/payments/amount-due'
import { buildStayInfo } from '@/lib/stay-info'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const PROPERTY_SLUG = 'thungsao'
const bangkokDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' })
    .format(new Date(Date.now() + offsetDays * 86_400_000))

interface Outcome { ref: string; to?: string; skipped?: string; ok?: boolean }

async function run(dry: boolean) {
  const supabase = await createClient()
  const tomorrow = bangkokDate(1)

  const { data: prop } = await supabase.from('properties')
    .select('id, name, check_in_time, check_out_time, maps_url')
    .eq('slug', PROPERTY_SLUG).maybeSingle()
  if (!prop) return { ok: false, error: 'property not found', date: tomorrow, sent: 0, results: [] }

  const { data: rows } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, guest_id, room_id, bed_id, num_guests, check_in_date, check_out_date, nights, status, total_amount, paid_amount, payment_status, rules_accepted_at, guests(full_name, email)')
    .eq('property_id', prop.id).eq('check_in_date', tomorrow)
    .not('status', 'in', '(cancelled,no_show,checked_in,checked_out)')

  const results: Outcome[] = []
  // A party sharing one guest record gets one letter, not one per bed.
  const seenGuest = new Set<string>()

  for (const b of rows ?? []) {
    const g = b.guests as unknown as { full_name?: string; email?: string } | null
    const to = g?.email?.trim() ?? ''
    if (!to) { results.push({ ref: b.booking_ref, skipped: 'no email on file' }); continue }

    // Already told. See the header — the log is the memory.
    const { data: already } = await supabase.from('booking_emails')
      .select('id').eq('booking_id', b.id).eq('kind', 'pre_arrival')
      .not('status', 'eq', 'failed').limit(1)
    if (already?.length) { results.push({ ref: b.booking_ref, skipped: 'already sent' }); continue }

    // Already done it. A guest who paid and signed through /stay days ago —
    // which is how SANN00375 and SANN00377 arrived — has given us everything
    // this letter asks for, and inviting them to do it again is the exact
    // duplication the form is meant to remove. They need their codes, not a
    // form: that is the check-in email, sent from the booking page.
    if (b.rules_accepted_at) {
      const { data: card } = await supabase.from('booking_guests')
        .select('id').eq('booking_id', b.id).eq('guest_index', 1)
        .not('passport_photo_url', 'is', null).limit(1)
      if (card?.length) { results.push({ ref: b.booking_ref, skipped: 'already checked in online' }); continue }
    }

    const groupKey = b.guest_id ?? b.id
    if (seenGuest.has(groupKey)) { results.push({ ref: b.booking_ref, skipped: 'same party, one email' }); continue }
    seenGuest.add(groupKey)

    if (dry) { results.push({ ref: b.booking_ref, to }); continue }

    const info = await buildStayInfo(supabase, b, 'en').catch(() => null)
    const r = await sendPreArrivalEmail({
      to,
      guestName: g?.full_name || 'Guest',
      bookingRef: b.booking_ref,
      propertyName: prop.name,
      roomType: await roomTypeLabel(supabase, [b.id], 'en').catch(() => null),
      checkIn: b.check_in_date,
      checkOut: b.check_out_date,
      nights: b.nights ?? null,
      guests: Number(b.num_guests) || 1,
      // The bed number itself is not promised here — it can still move before
      // arrival, and the stay pass is what carries the final answer.
      unitLabel: b.bed_id ? null : (info?.unitLabel ?? null),
      checkInTime: prop.check_in_time ?? null,
      checkOutTime: prop.check_out_time ?? null,
      // Through lib/checkin-link, like the confirmation email. This used to
      // build /checkin-form/<token> itself — the Hat Yai form, whose
      // parking, house rules and arrival steps are the house's, not the
      // hostel's — so SANN00402 was invited to check in to the wrong property.
      // Thungsao's self check-in is /stay?ref=.
      formUrl: await guestCheckinUrl(supabase, b, PROPERTY_SLUG),
      mapsUrl: prop.maps_url ?? null,
      balanceDue: balanceOf(b),
    })
    await recordGuestEmail(supabase, [b.id], 'pre_arrival', to, r)
    // Not stamping checkin_form_sent_at: that flag means staff asked the guest
    // to fill the form in, and an automatic nudge should not make the desk
    // think somebody did.
    const res = r as { ok?: boolean; skipped?: boolean }
    results.push({ ref: b.booking_ref, to, ok: res.ok !== false && !res.skipped })
  }

  return { ok: true, date: tomorrow, property: prop.name, sent: results.filter(r => r.ok).length, results }
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // Riding the same daily run: today's arrivals who checked in online days
  // ahead move to "checked in" (lib/auto-checkin.ts).
  const checkedIn = await autoCheckinToday(await createClient()).catch(() => [] as string[])
  return NextResponse.json({ ...(await run(false)), auto_checked_in: checkedIn })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  return NextResponse.json(await run(dry))
}
