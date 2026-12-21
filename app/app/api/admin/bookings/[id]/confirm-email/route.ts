// POST /api/admin/bookings/[id]/confirm-email — send the guest their booking
// confirmation on demand.
//
// Bookings taken over the phone are keyed in by staff, so nothing ever emails
// the guest: the gateway path only fires when a payment lands, and an OTA sends
// its own. This is the same email, sent when staff ask for it — paid or unpaid,
// with the Pay button when there is still a balance, and the reservation
// confirmation PDF attached.
import { NextRequest, NextResponse } from 'next/server'
import { roomTypeLabel } from '@/lib/room-type'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { sendBookingConfirmedEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { getCurrentStaff } from '@/lib/auth'
import { createBookingPaymentLink } from '@/lib/payments/booking-link'
import { beamEnabled } from '@/lib/payments/beam'
import { audit } from '@/lib/audit'
import { guestCheckinUrl } from '@/lib/checkin-link'
import { loadConfirmation, renderConfirmationPdf, confirmationFilename } from '@/lib/confirmation-pdf'

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')
const SETTLED = new Set(['paid', 'paid_online', 'refunded'])

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings')
    .select('*, guests(full_name, email), properties(name, slug, check_in_time, check_out_time)')
    .eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  if (b.status === 'cancelled') {
    return NextResponse.json({ error: 'การจองนี้ถูกยกเลิกแล้ว' }, { status: 400 })
  }

  const g = b.guests as { full_name?: string; email?: string } | null
  // Staff can type an address for a booking whose guest record has none yet.
  const to = String(body.email ?? '').trim() || g?.email || ''
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json({ error: 'ไม่มีอีเมลผู้เข้าพัก — กรอกอีเมลในข้อมูลผู้เข้าพักก่อน' }, { status: 400 })
  }
  // Typed in here → remember it, so the next email doesn't need it again.
  if (to !== g?.email && b.guest_id) {
    await supabase.from('guests').update({ email: to }).eq('id', b.guest_id)
  }

  const paid = SETTLED.has(String(b.payment_status))
  const prop = b.properties as { name?: string; slug?: string; check_in_time?: string; check_out_time?: string } | null

  // Unpaid → give them a way to settle it. Best-effort: a gateway that is off or
  // refuses just means the email goes out without a Pay button.
  let payUrl: string | null = null
  if (!paid && beamEnabled()) {
    const link = await createBookingPaymentLink(supabase, [id], { purpose: 'booking' }).catch(() => null)
    if (link?.ok && link.url) payUrl = link.url
  }

  // Staff pick the language at send time. The booking's own lang is what the
  // guest chose while booking, which is a good default and a poor rule: a
  // phone booking taken in Thai can be for someone who reads only English, and
  // the person on the phone is the one who knows.
  const asked = body.lang === 'en' ? 'en' : body.lang === 'th' ? 'th' : null
  const lang: 'th' | 'en' = asked ?? ((b.lang as 'th' | 'en' | null) ?? 'th')
  // Remember it, so the check-in email and anything sent later agree with what
  // the guest has already received.
  if (asked && asked !== b.lang) {
    await supabase.from('bookings').update({ lang: asked }).eq('id', id).then(() => null, () => null)
  }

  // The PDF goes with it, in the same language. A PDF that fails to build must
  // not stop the email: the email alone is what this button always sent.
  let attachments: { filename: string; content: string }[] | undefined
  try {
    const c = await loadConfirmation(supabase, id)
    if (c) attachments = [{ filename: confirmationFilename(c.ref, lang), content: (await renderConfirmationPdf(c, lang)).toString('base64') }]
  } catch (e) {
    console.error('[confirm-email] pdf failed', e)
  }

  const r = await sendBookingConfirmedEmail({
    to,
    lang,
    guestName: g?.full_name || b.ota_guest_name || 'Guest',
    bookingRef: b.booking_ref,
    propertyName: prop?.name ?? null,
    roomType: await roomTypeLabel(supabase, [id], lang).catch(() => null),
    checkIn: b.check_in_date,
    checkOut: b.check_out_date,
    nights: b.nights ?? null,
    guests: Number(b.num_guests) || 1,
    totalAmount: Number(b.total_amount) || 0,
    paidAmount: Number(b.paid_amount) || 0,
    checkInTime: prop?.check_in_time ?? null,
    checkOutTime: prop?.check_out_time ?? null,
    checkInUrl: await guestCheckinUrl(supabase, b, prop?.slug),
    payUrl,
    holdUntil: b.hold_expires_at ?? null,
    paid,
    attachments,
  })

  // Recorded before the early returns below, so a refused send leaves a row
  // saying so instead of leaving staff to guess.
  await recordGuestEmail(supabase, [id], 'booking_confirmed', to, r,
    await getCurrentStaff().then(x => x?.email ?? null).catch(() => null))

  // A skipped send means no RESEND_API_KEY — say so rather than reporting a
  // success that never left the building.
  const res = r as { skipped?: boolean; ok?: boolean }
  if (res.skipped) return NextResponse.json({ error: 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' }, { status: 503 })
  if (res.ok === false) return NextResponse.json({ error: 'ส่งอีเมลไม่สำเร็จ' }, { status: 502 })

  await audit('booking.confirm_email', { type: 'booking', id },
    { booking_ref: b.booking_ref, to, paid, pay_link: !!payUrl, pdf: !!attachments })

  return NextResponse.json({ ok: true, to, paid, payLink: !!payUrl, lang, pdf: !!attachments })
}
