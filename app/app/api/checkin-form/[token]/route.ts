import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendHotelNotification } from '@/lib/email'
import { ocrEnabled } from '@/lib/passport-ocr'
import { issueDoorCode } from '@/lib/ttlock-booking'
import { EXTRA_PARKING_THB } from '@/lib/hatyai-parking'
import { sendCheckinEmail } from '@/lib/checkin-email'
import { markArrived } from '@/lib/auto-checkin'

interface Params { params: Promise<{ token: string }> }

interface GuestSubmission {
  guest_index: number
  full_name: string
  gender: string | null
  nationality: string | null
  date_of_birth: string | null
  passport_number: string
  passport_path: string | null
  is_primary: boolean
}

// GET — fetch booking info by token (sanitized for guest view)
export async function GET(_req: NextRequest, { params }: Params) {
  const { token } = await params
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('bookings')
    .select(`
      id, booking_ref, ota_reservation_number, booking_source, check_in_date, check_out_date, nights, num_guests,
      checkin_form_completed_at, ota_guest_name, status, door_code,
      guest_address, guest_occupation, arriving_from, going_to,
      guests(full_name, phone, email, gender, nationality, passport_number, date_of_birth, tm30_consent),
      properties(name, address, phone, lockbox_code)
    `)
    .eq('checkin_form_token', token)
    .single()

  if (error || !data) return NextResponse.json({ error: 'invalid or expired link' }, { status: 404 })
  // ocr_enabled tells the guest UI whether to show the "AI will auto-fill" prompt
  // (env-gated on ANTHROPIC_API_KEY — stays hidden until the key is set).
  return NextResponse.json({ booking: data, ocr_enabled: ocrEnabled() })
}

// POST — submit form (multi-guest)
export async function POST(req: NextRequest, { params }: Params) {
  const { token } = await params
  const body = await req.json()
  const supabase = await createClient()

  // Verify token
  const { data: booking, error: bErr } = await supabase
    .from('bookings').select('id, guest_id, booking_ref, property_id, check_in_date, check_out_date, status, checkin_form_completed_at').eq('checkin_form_token', token).single()
  if (bErr || !booking) return NextResponse.json({ error: 'invalid link' }, { status: 404 })

  const guestList: GuestSubmission[] = Array.isArray(body.guests) ? body.guests : []
  if (guestList.length === 0) {
    return NextResponse.json({ error: 'No guest data provided' }, { status: 400 })
  }

  // One document, one guest. The form blocks this before it sends, and it is
  // checked again here because what lands in booking_guests is the guest
  // register itself: a duplicate number means one occupant of this booking was
  // never registered, and neither TM.30 nor the Hotel Act register has anyone
  // else to catch it.
  const idKey = (x: unknown) => String(x ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  const seenIds = new Map<string, number>()
  for (const g of guestList) {
    const k = idKey(g.passport_number)
    if (!k) continue
    const first = seenIds.get(k)
    if (first !== undefined) {
      return NextResponse.json({
        error: `ผู้เข้าพักคนที่ ${first} กับคนที่ ${g.guest_index} มีเลขเอกสารตรงกัน — ผู้เข้าพักแต่ละท่านต้องใช้เอกสารของตัวเอง`,
      }, { status: 400 })
    }
    seenIds.set(k, g.guest_index)
  }

  const primary = guestList.find(g => g.is_primary) ?? guestList[0]

  // Upsert primary guest into legacy `guests` table for backward compat (used by Overview, etc.)
  const primaryPatch = {
    full_name: primary.full_name,
    gender: primary.gender,
    nationality: primary.nationality,
    date_of_birth: primary.date_of_birth,
    passport_number: primary.passport_number,
    phone: body.phone || null,
    email: body.email || null,
    tm30_consent: !!body.tm30_consent,
  }

  let guestId = booking.guest_id
  if (guestId) {
    await supabase.from('guests').update(primaryPatch).eq('id', guestId)
  } else {
    const { data: newGuest } = await supabase.from('guests').insert(primaryPatch).select('id').single()
    guestId = newGuest?.id ?? null
  }

  // Clear any previous booking_guests for this booking, then re-insert
  await supabase.from('booking_guests').delete().eq('booking_id', booking.id)

  const bookingGuestRows = guestList.map(g => ({
    booking_id: booking.id,
    guest_index: g.guest_index,
    full_name: g.full_name,
    gender: g.gender,
    nationality: g.nationality,
    date_of_birth: g.date_of_birth,
    passport_number: g.passport_number,
    passport_photo_url: g.passport_path,           // storage path; signed URL generated on read
    phone: g.is_primary ? (body.phone || null) : null,
    email: g.is_primary ? (body.email || null) : null,
    is_primary: g.is_primary,
  }))

  const { error: bgErr } = await supabase.from('booking_guests').insert(bookingGuestRows)
  if (bgErr) return NextResponse.json({ error: `Failed to save guests: ${bgErr.message}` }, { status: 500 })

  // Update booking
  const bookingPatch: Record<string, unknown> = {
    checkin_form_completed_at: new Date().toISOString(),
    rules_accepted_at: new Date().toISOString(),
    num_guests: body.num_guests ?? guestList.length,
    digital_signature: body.signature ?? null,
  }
  // ร.ร.4 register details, asked once on the lead guest's page. Optional:
  // a blank answer prints as a ruled line for the desk to fill in.
  const clip = (v: unknown, n: number) => { const x = typeof v === 'string' ? v.trim().slice(0, n) : ''; return x || null }
  if ('guest_address' in body) bookingPatch.guest_address = clip(body.guest_address, 300)
  if ('guest_occupation' in body) bookingPatch.guest_occupation = clip(body.guest_occupation, 100)
  if ('arriving_from' in body) bookingPatch.arriving_from = clip(body.arriving_from, 120)
  if ('going_to' in body) bookingPatch.going_to = clip(body.going_to, 120)
  if (!booking.guest_id && guestId) bookingPatch.guest_id = guestId

  const { error: uErr } = await supabase.from('bookings').update(bookingPatch).eq('id', booking.id)
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 500 })

  // Self check-in: auto-issue the door code on the property's TTLock lock, so staff
  // don't have to press the button in admin. Applies to every property that has a
  // lock configured (see lockIdFor); others are a soft no-op. Best-effort — it
  // never blocks check-in, a failure just leaves the code for staff to issue later.
  let doorCode: string | null = null
  try {
    const dc = await issueDoorCode(supabase, booking.id)
    if (dc.ok) doorCode = dc.door_code
  } catch (e) { console.error('[checkin-form] door code issue failed', e) }

  // A working door code handed over IS the check-in, as on the Thungsao self
  // check-in (/api/stay/pay): the booking says so from the arrival window on,
  // instead of sitting at "confirmed" while the guest is inside and the stay
  // pass refuses their requests (SANN00786). A form finished further ahead is
  // checked in on the arrival day by the daily job (lib/auto-checkin.ts).
  if (doorCode) await markArrived(supabase, booking).catch(e => console.error('[checkin-form] check-in failed', e))

  // The guest's own copy of the code, the key box and the Stay Pass link —
  // the first time the form is finished only. This used to go to the hotel
  // inbox alone, so the guest had the code on one screen and nowhere else.
  let guestEmailed = false
  if (doorCode && !booking.checkin_form_completed_at) {
    const r = await sendCheckinEmail(supabase, booking.id, { email: body.email || null, lang: body.lang ?? null, sentBy: 'checkin-form' })
      .catch(e => { console.error('[checkin-form] guest email failed', e); return null })
    guestEmailed = !!r?.ok
    if (r && !r.ok) console.warn(`[checkin-form] ${booking.booking_ref}: guest email not sent — ${r.error}`)
  }

  // ── Extra reserved parking ──
  //
  // ONE reserved space comes with the house (its key hangs behind the fridge),
  // so everything here is about the cars BEYOND that one, charged per car per
  // night. The amount is recomputed from the parts rather than trusted: it
  // arrives from a page a guest can edit.
  const wantParking = !!body.want_parking
  const parkingCars = Number(body.parking_cars) || 0
  const parkingDays = Number(body.parking_days) || 0
  const parkingPlates: string[] = Array.isArray(body.parking_plates)
    ? body.parking_plates.map((p: unknown) => String(p ?? '').trim()).filter(Boolean).slice(0, 9)
    : []
  const parkingAmount = EXTRA_PARKING_THB * Math.max(0, parkingCars) * Math.max(0, parkingDays)
  const parkingSlipPath = body.parking_slip_path ? String(body.parking_slip_path) : null
  const parkingTransferTime = body.parking_transfer_time ? String(body.parking_transfer_time) : null
  const plateList = parkingPlates.length ? parkingPlates.join(', ') : 'ไม่ได้แจ้ง'

  // The plates go in their own column, in bay order, so the booking can carry a
  // car tag and the gate can be answered by a lookup rather than by reading a
  // paragraph. The note is still written alongside, because what was CHARGED
  // and whether a slip arrived is a sentence for a human, not a field.
  //
  // Both happen whenever a car is named, not only when something is charged:
  // the plate of the car in the INCLUDED space costs nothing and would
  // otherwise leave no trace anywhere.
  if (wantParking || parkingPlates.length > 0) {
    const update: Record<string, unknown> = { vehicle_plates: parkingPlates.length ? parkingPlates : null }

    const { data: cur } = await supabase.from('bookings').select('internal_notes').eq('id', booking.id).maybeSingle()
    const prev = cur?.internal_notes ? String(cur.internal_notes).trim() + '\n' : ''
    update.internal_notes = prev + (wantParking
      ? `[ที่จอด] ฟรี 1 คัน + เพิ่ม ${parkingCars} คัน × ${parkingDays} คืน × ฿${EXTRA_PARKING_THB} = ฿${parkingAmount.toLocaleString()} · ทะเบียน ${plateList}${parkingSlipPath ? ' · แนบสลิปแล้ว' : ' · ยังไม่แนบสลิป'}${parkingTransferTime ? ` · โอน ${parkingTransferTime}` : ''}`
      : `[ที่จอด] ใช้ที่จอดฟรี 1 คัน · ทะเบียน ${plateList}`)

    const { error: parkErr } = await supabase.from('bookings').update(update).eq('id', booking.id)
    // Migration 078 adds vehicle_plates. If it has not been run yet, keep the
    // note rather than losing the whole thing — the plates are in its text.
    if (parkErr) {
      console.error('[checkin-form] vehicle_plates update failed, writing the note only', parkErr)
      await supabase.from('bookings').update({ internal_notes: update.internal_notes }).eq('id', booking.id)
    }
  }

  // Attach the parking slip to the hotel email (stored in the private 'passports' bucket).
  let parkingSlip: { filename: string; content: string }[] | undefined
  if (wantParking && parkingSlipPath) {
    try {
      const { data: slipFile } = await supabase.storage.from('passports').download(parkingSlipPath)
      if (slipFile) {
        const buf = Buffer.from(await slipFile.arrayBuffer())
        const ext = parkingSlipPath.split('.').pop() || 'jpg'
        parkingSlip = [{ filename: `parking-slip-${booking.booking_ref}.${ext}`, content: buf.toString('base64') }]
      }
    } catch (e) { console.error('[checkin-form] parking slip download failed', e) }
  }

  // Notify the hotel inbox that the guest completed the online check-in form
  await sendHotelNotification(`ลูกค้ากรอก Check-in form แล้ว · ${booking.booking_ref}`, {
    'เลขจอง': booking.booking_ref,
    'แขก (หลัก)': primary.full_name,
    'จำนวนผู้เข้าพัก': guestList.length,
    'เช็กอิน': booking.check_in_date,
    'เช็กเอาต์': booking.check_out_date,
    'เบอร์โทร': body.phone || '—',
    'อีเมล': body.email || '—',
    'TM30 consent': body.tm30_consent ? 'ยินยอม' : '—',
    'รหัสประตู': doorCode ? `ออกแล้ว${guestEmailed ? ' · ส่งอีเมลให้ลูกค้าแล้ว' : ' · ยังไม่ได้ส่งอีเมลให้ลูกค้า'}` : 'ยังไม่ออก — ออกรหัสในหน้าการจอง',
    'ที่จอดรถ': wantParking
      ? `✅ ฟรี 1 คัน + เพิ่ม ${parkingCars} คัน × ${parkingDays} คืน × ฿${EXTRA_PARKING_THB} = ฿${parkingAmount.toLocaleString()}`
      : (parkingPlates.length ? 'ใช้ที่จอดฟรี 1 คัน' : '— ไม่ได้นำรถมา'),
    'ทะเบียนรถ': parkingPlates.length ? plateList : undefined,
    'สลิปค่าที่จอด': wantParking ? (parkingSlip ? '📎 แนบมากับอีเมลนี้ — โปรดตรวจสอบกับ statement' : (parkingSlipPath ? 'อัปโหลดแล้วแต่แนบไม่สำเร็จ (ดูใน storage)' : 'ยังไม่แนบสลิป')) : undefined,
    'เวลาที่โอน (ที่จอด)': wantParking ? (parkingTransferTime || undefined) : undefined,
  }, {
    attachments: parkingSlip,
    push: {
      topic: 'checkin', title: `กรอกฟอร์มเช็คอินแล้ว · ${booking.booking_ref}`,
      body: `${primary.full_name} · ${guestList.length} ท่าน · ${booking.check_in_date} → ${booking.check_out_date}${wantParking ? ' · ขอที่จอดเพิ่ม' : ''}`,
      url: `/admin/bookings/${booking.id}`, propertyId: booking.property_id, tag: `checkin-${booking.id}`,
    },
  }).catch(() => null)

  return NextResponse.json({ ok: true, guests_saved: guestList.length, door_code: doorCode })
}
