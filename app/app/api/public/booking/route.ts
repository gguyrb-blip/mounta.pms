// PUBLIC booking endpoint — called by the marketing website (sannstay.com)
// Creates a booking with source 'direct' and status 'pending' (owner confirms in admin).
//
// POST body: {
//   property_id?  | property_slug?   (defaults to first active property)
//   check_in_date, check_out_date    (YYYY-MM-DD)
//   num_guests?
//   guest: { full_name, email?, phone?, nationality? }
//   note?                             (guest's message)
//   via?                              'sasani' when the /stay booking chat made it
// }
//
// The response carries `pay_url` — the same Beam link the hold email sends — so
// a caller can show it on screen. One link per booking: a caller that minted a
// second one would leave two links that could each be paid.
import { NextRequest } from 'next/server'
import { roomTypeLabel } from '@/lib/room-type'
import { createClient } from '@/lib/supabase/server'
import { computeQuote } from '@/lib/pricing'
import { getHostelAvailability } from '@/lib/hostel-availability'
import { sendBookingConfirmed, sendHotelNotification } from '@/lib/email'
import { corsJson, preflight } from '@/lib/cors'
import { nextSannRef } from '@/lib/booking-ref'
import { holdFields } from '@/lib/payments/holds'
import { sendBookingConfirmedEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { createBookingPaymentLink } from '@/lib/payments/booking-link'
import { guestCheckinUrl } from '@/lib/checkin-link'

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')

export async function OPTIONS(req: NextRequest) {
  return preflight(req)
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return corsJson(req, { error: 'invalid JSON' }, 400) }

  const supabase = await createClient()

  // ── Validate dates ──
  const checkIn = String(body.check_in_date ?? '')
  const checkOut = String(body.check_out_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) {
    return corsJson(req, { error: 'check_in_date และ check_out_date ต้องเป็น YYYY-MM-DD' }, 400)
  }
  const ci = new Date(checkIn + 'T00:00:00Z').getTime()
  const co = new Date(checkOut + 'T00:00:00Z').getTime()
  const nights = Math.round((co - ci) / 86_400_000)
  if (isNaN(ci) || isNaN(co) || nights < 1) {
    return corsJson(req, { error: 'ช่วงวันที่ไม่ถูกต้อง (เช็กเอาต์ต้องหลังเช็กอิน)' }, 400)
  }
  // No bookings in the past
  const todayStr = new Date().toISOString().slice(0, 10)
  if (checkIn < todayStr) {
    return corsJson(req, { error: 'ไม่สามารถจองวันย้อนหลังได้' }, 400)
  }

  // ── Validate guest ──
  const guest = (body.guest ?? {}) as Record<string, string>
  const fullName = (guest.full_name ?? '').toString().trim()
  if (!fullName) return corsJson(req, { error: 'กรุณากรอกชื่อผู้จอง' }, 400)
  if (!guest.email && !guest.phone) {
    return corsJson(req, { error: 'กรุณากรอกอีเมลหรือเบอร์โทรอย่างน้อย 1 อย่าง' }, 400)
  }

  // ── Resolve property ──
  let propertyId = body.property_id ? String(body.property_id) : null
  if (!propertyId && body.property_slug) {
    const { data: p } = await supabase.from('properties').select('id').eq('slug', String(body.property_slug)).maybeSingle()
    propertyId = p?.id ?? null
  }
  if (!propertyId) {
    // Default to the website property (Hatyai) — NOT "first active", so activating
    // another property (e.g. Thungsao) never hijacks public bookings.
    const { data: p } = await supabase.from('properties').select('id').eq('slug', 'hatyai').maybeSingle()
    propertyId = p?.id ?? null
  }
  if (!propertyId) return corsJson(req, { error: 'ไม่พบที่พัก' }, 404)

  const { data: prop } = await supabase.from('properties')
    .select('property_type').eq('id', propertyId).maybeSingle()
  const isHostel = prop?.property_type === 'hostel'

  // One row per booking we're about to create. A house books as a single row; a
  // hostel books one row PER BED so each bed keeps its own lane in the calendar
  // and the double-book trigger can protect it.
  interface PendingBooking {
    room_id: string | null; bed_id: string | null; room_type: string | null
    num_guests: number; total: number
    rate_lines: { date: string; rate: number }[]
    extra_fees: { label: string; amount: number }[]
  }
  const pending: PendingBooking[] = []
  let total = 0
  let unitSummary = ''

  // Spread a unit's stay total evenly across its nights, forcing the lines to sum
  // back to the exact total (yield overrides make a plain division drift).
  const evenLines = (stayTotal: number, dates: string[]) => {
    const per = Math.round((stayTotal / dates.length) * 100) / 100
    return dates.map((date, i) =>
      ({ date, rate: i === dates.length - 1 ? Math.round((stayTotal - per * (dates.length - 1)) * 100) / 100 : per }))
  }
  const stayDates = Array.from({ length: nights }, (_, i) =>
    new Date(ci + i * 86_400_000).toISOString().slice(0, 10))

  if (isHostel) {
    // ── Hostel: guest picked quantities; the SERVER assigns the actual beds ──
    const wanted = Array.isArray(body.units) ? body.units as { key?: unknown; qty?: unknown }[] : []
    const picks = wanted
      .map(u => ({ key: String(u?.key ?? ''), qty: Math.floor(Number(u?.qty) || 0) }))
      .filter(u => u.key && u.qty > 0)
    if (!picks.length) return corsJson(req, { error: 'กรุณาเลือกห้องหรือเตียงอย่างน้อย 1 รายการ' }, 400)

    const avail = await getHostelAvailability(supabase, propertyId, checkIn, checkOut)
    if (avail.closed) return corsJson(req, { error: 'ช่วงวันนี้ปิดรับเข้าพัก', code: 'UNAVAILABLE' }, 409)

    for (const pick of picks) {
      const unit = avail.units.find(u => u.key === pick.key)
      if (!unit) return corsJson(req, { error: 'ไม่พบห้อง/เตียงที่เลือก กรุณาเลือกใหม่' }, 400)
      if (pick.qty > unit.availableCount) {
        return corsJson(req, { error: `"${unit.label}" เหลือ ${unit.availableCount} — เพิ่งถูกจองไป กรุณาเลือกใหม่`, code: 'UNAVAILABLE' }, 409)
      }
      if (unit.kind === 'dorm') {
        // One booking per bed, taking beds off the free list (never exposed to the client).
        for (const bed of (unit.freeBeds ?? []).slice(0, pick.qty)) {
          pending.push({
            room_id: unit.roomId, bed_id: bed.id, room_type: unit.type,
            num_guests: 1, total: unit.total,
            rate_lines: evenLines(unit.total, stayDates), extra_fees: [],
          })
        }
        unitSummary += `${unitSummary ? ' · ' : ''}${unit.label} × ${pick.qty}`
      } else {
        if (pick.qty > 1) return corsJson(req, { error: `"${unit.label}" จองได้ครั้งละ 1 ห้อง` }, 400)
        pending.push({
          room_id: unit.roomId, bed_id: null, room_type: unit.type,
          num_guests: Math.min(Number(body.num_guests) || 1, unit.capacity), total: unit.total,
          rate_lines: evenLines(unit.total, stayDates), extra_fees: [],
        })
        unitSummary += `${unitSummary ? ' · ' : ''}${unit.label}`
      }
    }
    total = pending.reduce((s, p) => s + p.total, 0)
  } else {
    // ── House: the whole property, priced by the daily-rate ladder ──
    const quote = await computeQuote(supabase, propertyId, checkIn, checkOut)
    if (!quote.available) {
      return corsJson(req, { error: quote.reason ?? 'ช่วงวันที่นี้จองไม่ได้', code: 'UNAVAILABLE' }, 409)
    }
    const { data: rooms } = await supabase
      .from('rooms').select('id, type').eq('property_id', propertyId).eq('active', true).order('created_at').limit(1)
    total = quote.total
    unitSummary = 'ทั้งหลัง'
    pending.push({
      room_id: rooms?.[0]?.id ?? null, bed_id: null, room_type: rooms?.[0]?.type ?? null,
      num_guests: body.num_guests ? Number(body.num_guests) : 1,
      total: quote.total,
      rate_lines: quote.lines.map(l => ({ date: l.date, rate: l.price })),
      extra_fees: quote.cleaning_fee > 0 ? [{ label: 'Cleaning fee', amount: quote.cleaning_fee }] : [],
    })
  }

  // ── Create guest ──
  const { data: g, error: gErr } = await supabase.from('guests').insert({
    full_name: fullName,
    email: guest.email ? String(guest.email).trim() : null,
    phone: guest.phone ? String(guest.phone).trim() : null,
    nationality: guest.nationality ? String(guest.nationality).trim() : null,
  }).select('id').single()
  if (gErr) return corsJson(req, { error: 'บันทึกข้อมูลผู้จองไม่สำเร็จ' }, 500)

  // ── Booking ref — global SANN##### ──
  const ref = await nextSannRef(supabase)

  // ── PromptPay slip details (website QR payment step) ──
  const slipPath = body.slip_path ? String(body.slip_path) : null
  const transferAmount = body.transfer_amount != null && body.transfer_amount !== '' ? Number(body.transfer_amount) : null
  const transferTime = body.transfer_time ? String(body.transfer_time) : null
  const slipNote = slipPath
    ? ` | แจ้งโอน PromptPay: ฿${(transferAmount ?? 0).toLocaleString()} เวลา ${transferTime ?? '—'} (สลิปแนบในอีเมลแจ้งการจอง)`
    : ''

  // ── Insert booking(s) — auto-confirmed. A hostel stay becomes one row per bed,
  //    each with its own SANN ref, so the first one represents the group. ──
  const viaSasani = body.via === 'sasani'
  const noteText = (viaSasani
    ? `[ซาซานิ · แชท /stay]${body.note ? ` ${String(body.note)}` : ''}`
    : body.note ? `[เว็บ] ${String(body.note)}` : '[จองผ่านเว็บไซต์ sannstay.com]')
    + (unitSummary ? ` | ${unitSummary}` : '') + slipNote

  // Held while the guest pays on the gateway; confirmed when the money lands.
  const hold = await holdFields(supabase)

  const created: { id: string; booking_ref: string }[] = []
  for (const p of pending) {
    const bookingRef = created.length === 0 ? ref : await nextSannRef(supabase)
    const { data: row, error } = await supabase.from('bookings').insert({
      booking_ref: bookingRef,
      property_id: propertyId,
      room_id: p.room_id,
      bed_id: p.bed_id,
      room_type: p.room_type,
      guest_id: g.id,
      booked_at: todayStr,
      check_in_date: checkIn,
      check_out_date: checkOut,
      nights,
      num_guests: p.num_guests,
      total_amount: p.total,
      paid_amount: 0,
      payment_status: 'pending',
      booking_source: 'direct',
      ...hold,
      lang: body.lang === 'en' ? 'en' : 'th',
      ota_guest_name: fullName,
      internal_notes: noteText,
      rate_lines: p.rate_lines,
      extra_fees: p.extra_fees,
    }).select('id, booking_ref').single()

    if (error || !row) {
      // Roll back anything already created so a partial group never survives —
      // the beds would stay blocked with no way for the guest to complete.
      for (const c of created) await supabase.from('bookings').delete().eq('id', c.id)
      await supabase.from('guests').delete().eq('id', g.id)
      const clash = /DOUBLE_BOOK/i.test(error?.message ?? '')
      return corsJson(req, {
        error: clash ? 'ห้อง/เตียงเพิ่งถูกจองไป กรุณาเลือกใหม่' : 'สร้างการจองไม่สำเร็จ ลองใหม่อีกครั้ง',
        code: clash ? 'UNAVAILABLE' : undefined,
      }, clash ? 409 : 500)
    }
    created.push(row)
  }
  const booking = created[0]

  // Log activity (best-effort)
  await supabase.from('staff_activity_log').insert({
    action: 'booking.create',
    target_type: 'booking',
    target_id: booking.id,
    meta: { booking_ref: booking.booking_ref, guest_name: fullName, source: viaSasani ? 'sasani' : 'website' },
  }).then(() => null, () => null)

  // Fetch the transfer slip (if the guest attached one) to include in the email
  let slipAttachment: { filename: string; content: string }[] | undefined
  if (slipPath) {
    try {
      const { data: slipFile } = await supabase.storage.from('passports').download(slipPath)
      if (slipFile) {
        const buf = Buffer.from(await slipFile.arrayBuffer())
        const ext = slipPath.split('.').pop() || 'jpg'
        slipAttachment = [{ filename: `slip-${booking.booking_ref}.${ext}`, content: buf.toString('base64') }]
      }
    } catch (e) { console.error('[public/booking] slip download failed', e) }
  }

  // Notify the hotel inbox (sannascent.co@gmail.com) of the new direct booking
  await sendHotelNotification(`การจองใหม่จาก${viaSasani ? 'ซาซานิ' : 'เว็บไซต์'} · ${booking.booking_ref}`, {
    'ช่องทาง': viaSasani ? 'ซาซานิ — แชทจองห้องบน /stay (Direct)' : 'เว็บไซต์ (Direct)',
    'แขก': fullName,
    'ห้อง/เตียง': unitSummary || '—',
    'เลขจอง': created.map(c => c.booking_ref).join(', '),
    'เช็กอิน': checkIn,
    'เช็กเอาต์': checkOut,
    'จำนวนคืน': nights,
    'ผู้เข้าพัก': body.num_guests ? Number(body.num_guests) : 1,
    'ยอดรวม': '฿' + total.toLocaleString(),
    'ยอดที่แจ้งโอน (PromptPay)': transferAmount != null ? '฿' + transferAmount.toLocaleString() : undefined,
    'เวลาที่โอน': transferTime || undefined,
    'สลิปโอนเงิน': slipAttachment ? '📎 แนบมากับอีเมลนี้ — กรุณาตรวจสอบกับ statement ก่อนกดรับชำระ' : (slipPath ? 'อัปโหลดแล้วแต่แนบไม่สำเร็จ (ดูใน storage)' : undefined),
    'เบอร์โทร': guest.phone || '—',
    'อีเมล': guest.email || '—',
    'หมายเหตุ': body.note ? String(body.note) : '—',
  }, {
    attachments: slipAttachment,
    push: {
      topic: 'booking', title: `การจองใหม่ · เว็บไซต์ · ${booking.booking_ref}`,
      body: `${fullName} · ${unitSummary || 'ห้อง/เตียง'} · ${checkIn} → ${checkOut} · ฿${total.toLocaleString()}`,
      url: `/admin/bookings/${booking.id}`, propertyId, tag: `booking-${booking.id}`,
    },
  }).catch(() => null)

  // Two different emails, depending on whether the money is in.
  //   held  → "we're holding your room", with a button to finish paying and the
  //           time the hold lapses. This is the safety net for a guest whose
  //           redirect to the gateway failed or who closed the tab.
  //   paid  → the confirmation, sent from lib/payments/settle when the webhook
  //           lands. Never sent from here: it would promise a room to someone
  //           who may never pay.
  let payUrl: string | null = null
  if (guest.email) {
    const { data: propInfo } = await supabase.from('properties')
      .select('name, slug, check_in_time, check_out_time').eq('id', propertyId).maybeSingle()
    const lang = body.lang === 'en' ? 'en' : 'th'
    const common = {
      to: String(guest.email).trim(),
      lang: lang as 'th' | 'en',
      guestName: fullName,
      bookingRef: booking.booking_ref,
      propertyName: propInfo?.name ?? null,
      roomType: await roomTypeLabel(supabase, created.map(c => c.id), lang).catch(() => null),
      checkIn, checkOut, nights,
      guests: body.num_guests ? Number(body.num_guests) : 1,
      totalAmount: total,
      checkInTime: propInfo?.check_in_time ?? null,
      checkOutTime: propInfo?.check_out_time ?? null,
      checkInUrl: await guestCheckinUrl(supabase, booking, propInfo?.slug),
    }
    if (hold.status === 'confirmed') {
      const sent = await sendBookingConfirmedEmail({ ...common, paid: true }).catch(() => null)
      await recordGuestEmail(supabase, created.map(c => c.id), 'booking_confirmed', common.to, sent)
    } else {
      payUrl = await createBookingPaymentLink(supabase, created.map(c => c.id), {
        purpose: 'booking',
        redirectUrl: `${SITE_URL}/book?paid=${encodeURIComponent(booking.booking_ref)}`,
      }).then(r => r.url ?? null).catch(() => null)
      const sent = await sendBookingConfirmedEmail({
        ...common, paid: false, payUrl, holdUntil: hold.hold_expires_at ?? null,
      }).catch(() => null)
      await recordGuestEmail(supabase, created.map(c => c.id), 'booking_confirmed', common.to, sent)
    }
  }

  return corsJson(req, {
    ok: true,
    booking_ref: booking.booking_ref,
    booking_refs: created.map(c => c.booking_ref),
    unit_summary: unitSummary || null,
    status: 'confirmed',
    message: 'จองสำเร็จแล้ว! ทางเราจะส่งรายละเอียดการเข้าพักให้ทางอีเมลค่ะ',
    total_amount: total,
    nights,
    // New fields, ignored by the website. `status` above stays as it was for it.
    payment_status: hold.status === 'pending' ? 'pending_payment' : 'confirmed',
    hold_until: hold.hold_expires_at ?? null,
    pay_url: payUrl,
  })
}
