import { NextRequest, NextResponse, after } from 'next/server'
import { sendPostStay } from '@/lib/post-stay'
import { cleanRequests } from '@/lib/special-requests'
import { cleanPlates } from '@/lib/vehicle'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { sendBookingConfirmed, sendBookingCancelled } from '@/lib/email'
import { roomTypeLabel } from '@/lib/room-type'
import { recordGuestEmail } from '@/lib/email-log'
import { syncBedStatus } from '@/lib/bed-status'
import { ensureStayToken } from '@/lib/stay-pass-token'
import { folioBalance, folioCoverage } from '@/lib/folio'
import { revokeBookingPasscode } from '@/lib/ttlock-booking'
import { audit, auditChanges, diffFields } from '@/lib/audit'
import { isSannRef } from '@/lib/booking-ref'
import { guestNotices } from '@/lib/stay-requests'
import { sameNameDifferentShape } from '@/lib/guest-identity'
import { pendingMoveNotices } from '@/lib/move-notice'
import { paymentSources } from '@/lib/payment-source'

interface Params { params: Promise<{ id: string }> }

// GET — one booking with full join
// Fallback path: if agents table/relation doesn't exist (migration 007 not yet
// run), retry without that join so the page still loads.
export async function GET(_req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()

  // Try full query first (with agents join)
  const fullSelect = `
    *,
    guests(*),
    rooms(*, beds(*)),
    properties(*),
    agents(id, name, company_name, contact_person, phone, email, commission_rate, payment_terms)
  `
  const first = await supabase.from('bookings').select(fullSelect).eq('id', id).single()

  // How the money actually arrived (Beam link / cash / transfer), so staff don't
  // have to infer it from a bare "paid".
  const sources = await paymentSources(supabase, id).catch(() => [])

  // What the guest pressed on their own stay pass. Since check-out from the
  // pass only NOTIFIES, this is the only place the desk can see they said they
  // had gone — an email nobody opened is not a record.
  const notices = await guestNotices(supabase, id).catch(() => [])
  // Moved after being told their bed, and not yet told about the move.
  const moveNotice = (await pendingMoveNotices(supabase, [id]))[0] ?? null

  // Which guest emails were attempted for this booking, newest first.
  const { data: emails } = await supabase.from('booking_emails')
    .select('id, kind, to_email, status, error, sent_by, created_at, subject, html')
    .eq('booking_id', id).order('created_at', { ascending: false })

  // The body is swapped for a flag: ten emails at 10 KB each would put 100 KB
  // of markup on every booking page for the sake of one somebody might open.
  const emailList = (emails ?? []).map(({ html, ...e }: any) => ({ ...e, has_body: !!html }))

  if (first.data) return NextResponse.json({ booking: first.data, payment_sources: sources, emails: emailList, guest_notices: notices, move_notice: moveNotice })

  // Detect "missing relation / table" errors and retry without agents
  const msg = first.error?.message ?? ''
  const isMissingAgents = /agents/i.test(msg) && /(relationship|schema|table)/i.test(msg)

  if (isMissingAgents) {
    const fallback = await supabase
      .from('bookings')
      .select(`*, guests(*), rooms(*, beds(*)), properties(*)`)
      .eq('id', id)
      .single()
    if (fallback.data) return NextResponse.json({ booking: fallback.data, payment_sources: sources, emails: emailList, guest_notices: notices, move_notice: moveNotice })
    return NextResponse.json({ error: fallback.error?.message ?? 'Not found' }, { status: 404 })
  }

  return NextResponse.json({ error: msg || 'Not found' }, { status: 404 })
}

// PATCH — update booking fields (guest info, status, door_code, notes…)
export async function PATCH(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json()
  const supabase = await createClient()

  // Pull out guest info to update separately if present
  const { guest, ...bookingPatch } = body

  // Re-pointing the booking at a guest already on file — the desk picked a
  // returning guest in Guest information. Without this the pick only copied
  // text into the form, and saving then wrote the returning guest's details
  // over whatever record this booking already had: two people's history still
  // in two places, one of them now wearing the other's name.
  let linkTo: string | null = null
  if (typeof bookingPatch.guest_id === 'string' && bookingPatch.guest_id) {
    const { data: g } = await supabase.from('guests').select('id').eq('id', bookingPatch.guest_id).maybeSingle()
    if (!g) return NextResponse.json({ error: 'ไม่พบผู้เข้าพักที่เลือก' }, { status: 404 })
    linkTo = g.id
  } else {
    delete bookingPatch.guest_id
  }

  // Update guest if needed
  if (guest && Object.keys(guest).length > 0) {
    const { data: booking } = await supabase
      .from('bookings').select('guest_id').eq('id', id).single()

    const target = linkTo ?? booking?.guest_id
    if (target) {
      // A `guests` row is one PERSON, and more than one booking may hang off
      // it — a repeat visitor keeps a single record on purpose. An OTA group
      // reservation lands on one row too: Trip.com sent three beds under
      // reservation 1433815798014201, the import made one guest, and all three
      // bookings pointed at it. Renaming the guest on one of those bookings
      // therefore renamed the other two, and the owner found out by doing it:
      // beds 101 and 106 both started showing the man asleep in 108.
      //
      // So before writing a name onto a shared row, ask which of the two
      // things the edit is. lib/guest-identity already draws that line for ID
      // cards: the same name in another shape (reordered, a misspelling, Thai
      // for Latin) is a correction and belongs on the person; anything else is
      // a different human and belongs on a record of their own.
      //
      // Splitting rather than refusing, because the desk is right either way:
      // this booking really is that person. Only the sharing was wrong.
      const rename = typeof guest.full_name === 'string' && guest.full_name.trim() ? guest.full_name.trim() : null
      let splitFrom: Record<string, unknown> | null = null
      if (rename && !linkTo) {
        const [{ data: current }, { count: sharers }] = await Promise.all([
          supabase.from('guests').select('*').eq('id', target).maybeSingle(),
          supabase.from('bookings').select('id', { count: 'exact', head: true })
            .eq('guest_id', target).neq('id', id),
        ])
        const old = (current as { full_name?: string | null; passport_number?: string | null } | null)
        if ((sharers ?? 0) > 0 && old?.full_name
          && !sameNameDifferentShape(rename, old.full_name, guest.passport_number ?? null, old.passport_number ?? null)) {
          splitFrom = { ...(current as Record<string, unknown>) }
          delete splitFrom.id
          delete splitFrom.created_at
        }
      }

      if (splitFrom) {
        // Carry the shared row's contact details over: on a group booking the
        // phone and email belong to whoever made it, and that is still the
        // number to ring about any of the beds.
        const { data: newGuest, error } = await supabase.from('guests')
          .insert({ ...splitFrom, ...guest }).select('id, full_name').single()
        if (error || !newGuest) {
          return NextResponse.json({ error: `แยกผู้เข้าพักไม่สำเร็จ: ${error?.message ?? 'unknown'}` }, { status: 400 })
        }
        bookingPatch.guest_id = newGuest.id
        await audit('booking.guest.split', { type: 'booking', id }, {
          from_guest_id: target, to_guest_id: newGuest.id,
          was: splitFrom.full_name, now: newGuest.full_name,
          reason: 'ชื่อใหม่เป็นคนละคนกับที่แถวนี้เก็บไว้ และแถวนี้ใช้ร่วมกับการจองอื่น',
        })
      } else {
        await supabase.from('guests').update(guest).eq('id', target)
      }
    } else {
      const { data: newGuest } = await supabase.from('guests').insert(guest).select().single()
      if (newGuest) bookingPatch.guest_id = newGuest.id
    }
  }

  // Our reservation number is the key the folio, the check-in link and every
  // guest email hang off. Staff paste the OTA's number in here by reflex; it has
  // its own field, and Trip.com issues two different numbers per booking so
  // there would be nothing stable left to identify the stay by.
  //
  // It is not editable at all now. Requiring the SANN shape stopped the OTA
  // number being pasted in, but left one SANN number swappable for another —
  // and the number is the booking's identity, not a field about it. Changing it
  // orphans the folio's history, the guest's check-in link and every email
  // already sent, in exchange for nothing a note could not record.
  //
  // SANN00172 was renamed to a Trip.com number by hand and spent a month as the
  // only reservation in the system that did not look like one.
  //
  // The form submits every field, so an unchanged value is dropped rather than
  // refused; only an actual change is an error.
  if (bookingPatch.booking_ref !== undefined) {
    const { data: cur } = await supabase
      .from('bookings').select('booking_ref').eq('id', id).maybeSingle()
    if (cur && String(bookingPatch.booking_ref).trim() !== cur.booking_ref) {
      return NextResponse.json({
        error: `หมายเลขการจอง ${cur.booking_ref} เปลี่ยนไม่ได้ — เป็นรหัสที่ folio ลิงก์เช็คอิน และอีเมลถึงลูกค้าอ้างอิงอยู่ทั้งหมด`
          + ' · เลขของ OTA ให้ใส่ในช่อง “OTA Reservation No.”',
      }, { status: 409 })
    }
    delete bookingPatch.booking_ref
  }

  // Only the four known tags, in a fixed order, never a duplicate. The column
  // has its own CHECK, but a 500 from Postgres is a worse answer than simply
  // dropping a value nobody should have sent.
  if (bookingPatch.special_requests !== undefined) {
    bookingPatch.special_requests = cleanRequests(bookingPatch.special_requests)
  }

  // Plates arrive from the desk as one line of text — the edit form splits it,
  // this trims and de-duplicates. Empty becomes NULL rather than an empty
  // array, so "no car" is one value everywhere instead of two that look the
  // same on screen and behave differently in a query. Bay order is preserved:
  // the first is the car in the included space.
  if (bookingPatch.vehicle_plates !== undefined) {
    const plates = cleanPlates(bookingPatch.vehicle_plates)
    bookingPatch.vehicle_plates = plates.length ? plates : null
  }

  // Early departure: checking out before the booked check-out date ends the
  // stay TODAY. Without this the remaining nights stayed "occupied" — a
  // checked-out booking still holds its dates everywhere availability is read —
  // so a bed the guest had left, cleaned and set VC could not be sold again
  // (bed 108). The money is left exactly as it was (no refund implied); the
  // booked date is kept in the internal notes.
  let earlyDeparture: string | null = null
  if (bookingPatch.status === 'checked_out' && bookingPatch.check_out_date === undefined) {
    const todayTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
    const { data: cur } = await supabase.from('bookings')
      .select('check_in_date, check_out_date, internal_notes').eq('id', id).maybeSingle()
    if (cur?.check_in_date && cur.check_out_date && cur.check_out_date > todayTH) {
      // At least the first night: a stay that began today still used tonight.
      const firstOut = new Date(Date.parse(`${cur.check_in_date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
      const newOut = todayTH > firstOut ? todayTH : firstOut
      if (newOut < cur.check_out_date) {
        earlyDeparture = cur.check_out_date
        bookingPatch.check_out_date = newOut
        const prevNotes = cur.internal_notes ? String(cur.internal_notes).trim() + '\n' : ''
        bookingPatch.internal_notes = prevNotes
          + `[เช็คเอาท์ก่อนกำหนด · ${todayTH}] เดิมจองถึง ${cur.check_out_date} · ปล่อยคืนที่เหลือกลับมาขาย · ยอดเงินคงเดิม`
      }
    }
  }

  // Recompute nights if dates were edited
  if (bookingPatch.check_in_date || bookingPatch.check_out_date) {
    const { data: existing } = await supabase
      .from('bookings').select('check_in_date, check_out_date').eq('id', id).single()
    const ciStr = bookingPatch.check_in_date  ?? existing?.check_in_date
    const coStr = bookingPatch.check_out_date ?? existing?.check_out_date
    if (ciStr && coStr) {
      const ci = new Date(ciStr + 'T00:00:00Z').getTime()
      const co = new Date(coStr + 'T00:00:00Z').getTime()
      if (co <= ci) {
        return NextResponse.json({ error: 'Check-out must be after check-in' }, { status: 400 })
      }
      bookingPatch.nights = Math.max(1, Math.round((co - ci) / 86_400_000))
    }
  }

  // If rate_lines or extra_fees provided, recompute total_amount from sum
  if (Array.isArray(bookingPatch.rate_lines) || Array.isArray(bookingPatch.extra_fees)) {
    // Use provided lines if any, otherwise pull from existing booking
    const { data: existing } = await supabase
      .from('bookings').select('rate_lines, extra_fees').eq('id', id).single()
    const lines = Array.isArray(bookingPatch.rate_lines)
      ? bookingPatch.rate_lines
      : (existing?.rate_lines ?? [])
    const fees = Array.isArray(bookingPatch.extra_fees)
      ? bookingPatch.extra_fees
      : (existing?.extra_fees ?? [])
    const sumLines = lines.reduce((s: number, r: { rate: number | string }) => s + (Number(r.rate) || 0), 0)
    const sumFees  = fees.reduce ((s: number, f: { amount: number | string }) => s + (Number(f.amount) || 0), 0)
    bookingPatch.total_amount = Math.round((sumLines + sumFees) * 100) / 100
  }

  // When a guest is checked out, record WHEN. Nothing wrote this any more —
  // the stay pass used to, and it stopped closing stays — so an early
  // departure left no trace of the day it happened, and the room board had
  // only the booked dates to go on.
  if (bookingPatch.status === 'checked_out' && bookingPatch.actual_check_out_at === undefined) {
    const { data: prev } = await supabase
      .from('bookings').select('actual_check_out_at').eq('id', id).maybeSingle()
    if (!prev?.actual_check_out_at) bookingPatch.actual_check_out_at = new Date().toISOString()
  }

  // If status flipped to/from cancelled, manage cancelled_at timestamp
  if (bookingPatch.status === 'cancelled' && bookingPatch.cancelled_at === undefined) {
    bookingPatch.cancelled_at = new Date().toISOString()
  } else if (bookingPatch.status && bookingPatch.status !== 'cancelled') {
    // Un-cancelling — clear the timestamp
    bookingPatch.cancelled_at = null
  }

  // Detect a pending → confirmed transition (to email the guest after update)
  let justConfirmed = false
  if (bookingPatch.status === 'confirmed') {
    const { data: prevStatus } = await supabase
      .from('bookings').select('status').eq('id', id).single()
    if (prevStatus && prevStatus.status !== 'confirmed') justConfirmed = true
  }

  // NOTE: payment_status is NOT auto-derived from paid_amount anymore.
  // paid_amount now means "paid online amount" (what the guest paid the channel),
  // which is not the same as "collected into our bank". Payment status is set
  // explicitly via the payment buttons / City Ledger collection, so editing the
  // amount here must NOT silently flip the status back to "paid".

  // ── Two checkout gates, and they ask different questions ─────────────
  // Checking in without a phone number.
  //
  // Both guest-facing check-ins have always demanded one — /stay and the
  // check-in form both refuse under eight digits — but the desk could mark a
  // booking checked_in with nothing on file, and ten of the eleven stays in the
  // whole history that hold a door code and no phone got there this way.
  //
  // It is not a formality. The phone is how the desk reaches a guest whose
  // code does not work at midnight, and it is what the central check-in link
  // asks for before it will reopen a stay pass — a booking with none is a
  // booking whose pass anybody can open with a name and a sequential number.
  if (bookingPatch.status === 'checked_in') {
    const { data: bk } = await supabase.from('bookings')
      .select('guests(phone)').eq('id', id).maybeSingle()
    const { data: regs } = await supabase.from('booking_guests')
      .select('phone').eq('booking_id', id)
    const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
    const known = [
      (bk as { guests?: { phone?: string | null } | null } | null)?.guests?.phone,
      ...((regs ?? []) as { phone: string | null }[]).map(g => g.phone),
    ].filter(p => digits(p).length >= 8)
    if (!known.length) {
      return NextResponse.json({
        error: 'ยังไม่มีเบอร์โทรของผู้เข้าพัก — กรุณากรอกเบอร์โทรในข้อมูลผู้เข้าพักก่อนเช็คอิน',
        code: 'PHONE_REQUIRED',
      }, { status: 409 })
    }
  }

  //
  // The balance gate below asks "has the bill been paid". It cannot see a bill
  // nobody wrote: charges 0 − settlements 0 = 0, so a stay whose room charge
  // was never posted reads as settled and goes out clean. Four did exactly
  // that, each short one night because the night audit never ran for that date.
  //
  // So the posting gate runs FIRST. Nothing is owed until the nights are on the
  // folio, and asking for payment of a bill that is still missing a night is
  // the wrong question to put to the desk.
  if (bookingPatch.status === 'checked_out') {
    // An early departure is checked against the nights actually stayed: the
    // released nights were never going to be posted, so the booked total is
    // not the bar there — only a stayed night left unposted is.
    const cov = await folioCoverage(supabase, id,
      earlyDeparture ? { nights: Number(bookingPatch.nights) || undefined } : undefined)
    // An empty folio is not a lighter version of this fault, it is the worst
    // one — a stay billed for nothing at all. Only a booking with no price on
    // it is exempt, because there is nothing to post.
    if (cov.total > 0.005 && (earlyDeparture ? cov.missingNights.length > 0 : cov.shortfall > 0.005)) {
      const nights = cov.missingNights
      return NextResponse.json({
        error: nights.length
          ? `ยังไม่ได้ปิดรอบวันของคืน ${nights.join(', ')} — ค่าห้องยังไม่ถูกโพสต์ `
            + `(โพสต์แล้ว ฿${cov.charges.toLocaleString()} จากยอดจอง ฿${cov.total.toLocaleString()} ขาดอีก ฿${cov.shortfall.toLocaleString()}) `
            + 'กรุณาไปปิดรอบวันก่อนเช็คเอาต์'
          : `ค่าใช้จ่ายบนโฟลิโอยังไม่ครบ — โพสต์แล้ว ฿${cov.charges.toLocaleString()} จากยอดจอง ฿${cov.total.toLocaleString()} `
            + `ขาดอีก ฿${cov.shortfall.toLocaleString()} กรุณาโพสต์ให้ครบก่อนเช็คเอาต์`,
        code: 'FOLIO_UNPOSTED',
        shortfall: cov.shortfall, charges: cov.charges, total: cov.total,
        missingNights: nights,
      }, { status: 409 })
    }

    const bal = await folioBalance(supabase, id)
    if (bal > 0.005) {
      return NextResponse.json({
        error: `ยังมียอดค้างใน Cashier ฿${bal.toLocaleString()} — กรุณาตัดจ่ายให้ครบ (ยอดคงเหลือ 0) ก่อนเช็คเอาต์`,
        code: 'FOLIO_UNSETTLED', balance: bal,
      }, { status: 409 })
    }
  }

  // Update booking
  if (Object.keys(bookingPatch).length > 0) {
    const { data: before } = await supabase.from('bookings')
      .select('*').eq('id', id).maybeSingle()
    const { error } = await supabase.from('bookings').update(bookingPatch).eq('id', id)
    // Checking out or cancelling releases the bed; moving beds frees the old
    // one and fills the new. Derived, so no path has to remember which.
    if (!error) {
      await syncBedStatus(supabase, (before as { bed_id?: string | null } | null)?.bed_id)
      if (bookingPatch.bed_id) await syncBedStatus(supabase, String(bookingPatch.bed_id))
    }
    if (error) {
      // Friendly message for unique-constraint violation on booking_ref
      if (error.code === '23505' && /booking_ref/i.test(error.message)) {
        return NextResponse.json({
          error: `Reservation number "${bookingPatch.booking_ref}" is already used by another booking. Pick a different one.`
        }, { status: 409 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    await auditChanges('booking.update', { type: 'booking', id },
      diffFields(before, bookingPatch), { booking_ref: before?.booking_ref })
  }
  if (guest && Object.keys(guest).length > 0) {
    await audit('guest.update', { type: 'booking', id }, { fields: Object.keys(guest) })
  }

  // Ending a stay before it happens → take the door passcode off the lock, so a
  // guest who is not coming cannot get in. Best-effort; never fails the update.
  //
  // no_show belongs here as much as cancelled. It was missing, and the status
  // dropdown is a perfectly ordinary way to mark one — SANN00159 went that way
  // and kept a live passcode for a month because this test named only one of
  // the two endings.
  //
  // The result is recorded when it fails. It used to be thrown away, which is
  // why nobody could tell a revoke that worked from one that never ran.
  // Checked out → thank the guest and ask for a Google review (chat, phone,
  // email). After the response, and once per stay: lib/post-stay.
  if (bookingPatch.status === 'checked_out') {
    after(() => sendPostStay(supabase, id).then(() => undefined))
  }

  if (bookingPatch.status === 'cancelled' || bookingPatch.status === 'no_show') {
    const rev = await revokeBookingPasscode(supabase, id)
    if (rev.error) {
      // Only on the failure path, so the extra read costs nothing in normal use.
      // The ref is what makes a log line legible a month later.
      const { data: r } = await supabase.from('bookings').select('booking_ref').eq('id', id).maybeSingle()
      await audit('booking.door_code.revoke_failed', { type: 'booking', id },
        { booking_ref: r?.booking_ref, status: bookingPatch.status, error: rev.error })
    }
  }

  // Checking in mints the stay-pass token if the booking has none. A guest
  // checked in BY STAFF never filled in a form, so nothing had ever created one
  // — and that is precisely the guest who rings back later having forgotten the
  // door code, with no link for the desk to send.
  if (bookingPatch.status === 'checked_in') {
    await ensureStayToken(supabase, id)
  }

  // Return refreshed booking
  const { data: refreshed } = await supabase
    .from('bookings')
    .select('*, guests(*), rooms(*), properties(*)')
    .eq('id', id)
    .single()

  // Send confirmation email to guest if this PATCH just confirmed the booking
  if (justConfirmed && refreshed) {
    const g = (refreshed as { guests?: { email?: string; full_name?: string } | null }).guests
    const guestEmail = g?.email
    if (guestEmail) {
      const r = refreshed as {
        booking_ref: string; check_in_date: string; check_out_date: string
        num_guests?: number; total_amount?: number; ota_guest_name?: string
      }
      const sent = await sendBookingConfirmed({
        to: guestEmail,
        guestName: g?.full_name || r.ota_guest_name || 'ลูกค้า',
        bookingRef: r.booking_ref,
        checkIn: r.check_in_date,
        checkOut: r.check_out_date,
        guests: r.num_guests ?? null,
        totalAmount: r.total_amount ?? null,
      }).catch(() => null)
      await recordGuestEmail(supabase, [id], 'booking_confirmed', guestEmail, sent)
    }
  }

  return NextResponse.json({ booking: refreshed })
}

// DELETE — soft cancel with reason
// Body: { reason: 'CXL' | 'CXU', notes?: string }
export async function DELETE(req: NextRequest, { params }: Params) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  let reason: string | null = null
  let notes:  string | null = null
  try {
    const body = await req.json()
    reason = body?.reason ?? null
    notes  = body?.notes  ?? null
  } catch { /* DELETE may have no body */ }

  if (reason && !['CXL', 'CXU'].includes(reason)) {
    return NextResponse.json({ error: 'reason must be CXL or CXU' }, { status: 400 })
  }

  const supabase = await createClient()
  // Grab guest + booking details first (for the cancellation email), then cancel.
  const { data: bk } = await supabase
    .from('bookings')
    .select('booking_ref, check_in_date, check_out_date, ota_guest_name, status, payment_status, guests(full_name, email)')
    .eq('id', id).single()

  const { error } = await supabase.from('bookings').update({
    status: 'cancelled',
    cancellation_reason: reason,
    cancellation_notes:  notes,
    cancelled_at:        new Date().toISOString(),
  }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await audit('booking.cancel', { type: 'booking', id }, {
    booking_ref: (bk as { booking_ref?: string } | null)?.booking_ref,
    reason, notes,
  })

  // Revoke the TTLock door passcode from the lock (best-effort) so the cancelled
  // guest can no longer enter. A failure is recorded rather than discarded: the
  // passcode is still on the door, and that is not something to find out six
  // weeks later from the lock's own list.
  const rev = await revokeBookingPasscode(supabase, id)
  if (rev.error) {
    await audit('booking.door_code.revoke_failed', { type: 'booking', id },
      { booking_ref: (bk as { booking_ref?: string } | null)?.booking_ref, status: 'cancelled', error: rev.error })
  }

  // Notify the guest by email — best-effort, only when we have a real address and
  // the booking wasn't already cancelled. Never let email failure fail the cancel.
  let emailed = false
  try {
    const b = bk as { booking_ref?: string; check_in_date?: string; check_out_date?: string; ota_guest_name?: string; status?: string; payment_status?: string; guests?: { full_name?: string; email?: string } | null } | null
    const guestEmail = b?.guests?.email
    // An unpaid hold is someone who walked away from the payment page — they
    // never had a reservation, so telling them one was "cancelled" invents a
    // booking they don't remember making.
    const abandonedHold = b?.status === 'pending' &&
      !['paid', 'paid_online', 'refunded'].includes(String(b?.payment_status))
    if (guestEmail && b?.status !== 'cancelled' && !abandonedHold) {
      const r = await sendBookingCancelled({
        to: guestEmail,
        guestName: b?.guests?.full_name || b?.ota_guest_name || 'Guest',
        bookingRef: b?.booking_ref || '',
        roomType: await roomTypeLabel(supabase, [id], 'en').catch(() => null),
        checkIn: b?.check_in_date,
        checkOut: b?.check_out_date,
        reason,
      })
      await recordGuestEmail(supabase, [id], 'booking_cancelled', guestEmail, r)
      emailed = 'ok' in r && r.ok === true
    }
  } catch (e) {
    console.error('[cancel] guest email failed', e)
  }
  return NextResponse.json({ ok: true, emailed })
}
