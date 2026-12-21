// POST /api/stay/pay — finalize a Thungsao stay: charge → mark paid → issue the
// main-door PIN → return the check-in info (unit, PIN, key boxes, locker/water).
// Used by BOTH walk-in and self check-in. Idempotent: safe to call again.
// Body: { bookingId } or { bookingIds: string[] }  (dorm group = one booking per bed,
// paid together with ONE charge; all share the same door PIN — one lock, one stay).
import { NextRequest, NextResponse } from 'next/server'
import { roomTypeLabel } from '@/lib/room-type'
import { amountDue, unpaidRows } from '@/lib/payments/amount-due'
import { randomBytes } from 'crypto'
import { APP_URL } from '@/lib/app-url'
import { createClient } from '@/lib/supabase/server'
import { createCharge } from '@/lib/payments'
import { issueDoorCode, issueCustomDoorCode } from '@/lib/ttlock-booking'
import { ttlockEnabled } from '@/lib/ttlock'
import { stayOpensAt } from '@/lib/stay-times'
import { buildStayInfo, drinkingWaterLine, type StayInfo } from '@/lib/stay-info'
import { sendHotelNotification, sendBookingConfirmed } from '@/lib/email'
import { sendCheckinCompleteEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { guestCheckinUrl } from '@/lib/checkin-link'
import { SASANI_MARK } from '@/lib/sasani-mark'
import { countSasani } from '@/lib/sasani-stats'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const body = await req.json()
  const lang = body.lang != null && body.lang !== 'th' ? 'en' : 'th'
  const m = (th: string, en: string) => (lang === 'en' ? en : th)
  const ids: string[] = Array.isArray(body.bookingIds) && body.bookingIds.length
    ? body.bookingIds.map(String)
    : body.bookingId ? [String(body.bookingId)] : []
  if (!ids.length) return NextResponse.json({ error: 'bookingId required' }, { status: 400 })

  const supabase = await createClient()
  const idLast4 = String(body.idLast4 ?? '').replace(/\s/g, '').toUpperCase()
  const { data: bookings } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, total_amount, paid_amount, payment_status, room_id, bed_id, door_code, door_pin_expires_at, ttlock_passcode_id, check_in_date, check_out_date, status, guest_id, booking_source, num_guests, lang, booked_at')
    .in('id', ids)
  if (!bookings || bookings.length !== ids.length) return NextResponse.json({ error: m('ไม่พบการจอง', 'Booking not found') }, { status: 404 })
  if (bookings.some(b => b.status === 'cancelled')) return NextResponse.json({ error: m('การจองนี้ถูกยกเลิกแล้ว', 'This booking was cancelled') }, { status: 409 })
  // keep client order
  bookings.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  const primary = bookings[0]

  // Re-opening a finished check-in only redisplays codes, and the lookup that
  // gets here can be a name plus an arrival date — both things a stranger could
  // know. So this one path asks for something only the guest has: the last 4 of
  // the ID they registered with. The first check-in is unaffected: there are no
  // codes to show yet, and the guest is standing here proving who they are.
  const finished = bookings.every(b => b.status === 'checked_in' && b.door_code)
  if (finished) {
    const { data: regs } = await supabase.from('booking_guests')
      .select('passport_number').in('booking_id', ids)
    const known = (regs ?? [])
      .map(g => String(g.passport_number ?? '').replace(/\s/g, '').toUpperCase())
      .filter(v => v.length >= 4)
      .map(v => v.slice(-4))
    // Nobody registered an ID (legacy stay) → nothing to check against.
    if (known.length > 0 && !known.includes(idLast4)) {
      return NextResponse.json({
        error: m('กรุณากรอกเลข 4 ตัวท้ายของบัตรประชาชน/พาสปอร์ตที่ใช้ลงทะเบียน',
                 'Enter the last 4 characters of the ID or passport you registered with'),
        code: 'ID_REQUIRED',
      }, { status: 403 })
    }
  }

  // 1) One charge for the whole group's unpaid balance.
  // 'paid_online' means the guest already paid an OTA — the cash reaches us on
  // that platform's payout cycle, not from the guest. Treating it as unpaid
  // here charged an Airbnb/Booking.com guest a second time at check-in.
  // The balance, not the price — a deposit already paid is not owed again.
  const unpaid = unpaidRows(bookings)
  const dueTotal = amountDue(bookings)
  if (dueTotal > 0) {
    const charge = await createCharge({ amount: dueTotal, bookingRef: primary.booking_ref, method: 'promptpay' })
    if (charge.status === 'pending') {
      return NextResponse.json({ status: 'pending', qrImage: charge.qrImage ?? null, chargeId: charge.chargeId })
    }
    if (charge.status !== 'paid') return NextResponse.json({ error: m('ชำระเงินไม่สำเร็จ', 'Payment failed') }, { status: 402 })
    for (const b of unpaid) {
      // paid_amount becomes the full price because the balance is what was just
      // charged: deposit + balance = total. Writing the charge alone would erase
      // the deposit from the record.
      await supabase.from('bookings').update({ payment_status: 'paid', paid_amount: Number(b.total_amount) || 0 }).eq('id', b.id)
    }
  }

  // 2) Door code for the stay (via lib/ttlock-booking.issueDoorCode — the single
  //    TTLock path shared with the admin button + /checkin-form). One code per stay,
  //    copied to every booking in a group. Idempotent (reuse an existing code).
  //    Rule: the check-in window opens the DAY BEFORE arrival — a guest travelling
  //    in tomorrow can finish the paperwork tonight and go to bed holding their
  //    code. Anything further out skips the code and gets a confirmation email
  //    instead (the code is issued when the window opens).
  //
  //    Issuing a day early is safe: the passcode's validity window is built from
  //    the arrival date and the property's check-in time, never from when the code
  //    was minted, so an early code opens nothing early.
  const { data: propTimes } = await supabase.from('properties')
    .select('slug, check_in_time, check_out_time').eq('id', primary.property_id).maybeSingle()
  const bkk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d)
  const todayTH = bkk(new Date())
  const tomorrowTH = bkk(new Date(Date.now() + 86_400_000))
  const checkinWindowOpen = primary.check_in_date <= tomorrowTH
  // A door_code alone proves nothing. Three kinds end up in that column:
  //   ttlock_passcode_id set          → programmed on the lock, the real thing
  //   expiry set, no lock id          → issued by us but not on the lock yet
  //                                     (provisional after a lock failure)
  //   neither                         → typed by a human in Admin, or carried in
  //                                     by an import. A wish, not a code.
  // Only the first two are ours to hand back; the third has to be re-issued, and
  // treating it as done was giving guests digits that opened nothing.
  const ours = bookings.find(b => b.door_code && (b.ttlock_passcode_id || b.door_pin_expires_at))
  let pinValue = ours?.door_code ?? null
  let pinExpiry = ours?.door_pin_expires_at ?? null
  // Reusing a code that never reached the lock — still pending, still say so.
  // Guarded on TTLock being configured at all: where there is no lock, a code
  // without a lock id is simply the code, not something awaiting a human.
  let pinPending = !!ours && !ours.ttlock_passcode_id && ttlockEnabled()
  // What staff already wrote in the box: a preference for the digits, not a code.
  const presetCode = bookings.find(b => b.door_code && !b.ttlock_passcode_id && !b.door_pin_expires_at)?.door_code ?? null
  const isFirstCompletion = pinValue == null
  // Was this guest already checked in before this call? Read from the status,
  // not the code: a code can exist before the guest arrives (staff pressed 🔑,
  // or it was issued the day before), and keying "first time" on the code
  // meant a guest checking in over a ready code changed status silently — no
  // hotel email, no push, no note, no ซาซานิ mark (bed 108, Nov 2026).
  const wasCheckedIn = bookings.every(b => b.status === 'checked_in' || b.status === 'checked_out')
  let emailed = false

  if (!pinValue && checkinWindowOpen) {
    // Staff pre-filled a code and nothing ever programmed it — put THAT code on
    // the lock rather than overriding their choice. Silently ignored if the lock
    // won't take it; the normal chain below then runs as usual.
    if (presetCode) {
      const pre = await issueCustomDoorCode(supabase, primary.id, presetCode)
      if (pre.ok) {
        pinValue = pre.door_code; pinExpiry = pre.expires_at; pinPending = false
        console.warn(`[stay/pay] ${primary.booking_ref}: programmed the pre-set code onto the lock`)
      } else {
        console.warn(`[stay/pay] ${primary.booking_ref}: pre-set code rejected (${pre.reason}) — issuing a lock code instead`)
      }
    }
  }

  if (!pinValue && checkinWindowOpen) {
    // Payment is already recorded, so a lock-API hiccup must NOT lose the charge:
    // return a retryable error (this endpoint is idempotent).
    const r = await issueDoorCode(supabase, primary.id)
    if (r.ok) {
      pinValue = r.door_code; pinExpiry = r.expires_at; pinPending = false
    } else if (r.skip) {
      // TTLock not configured for this property (e.g. dev) → offline random
      // 4-digit PIN so the flow still works. Nothing is pending: there is no
      // lock waiting for it.
      pinPending = false
      pinValue = String(Math.floor(1000 + Math.random() * 9000))
      const co = (propTimes?.check_out_time ?? '12:00').slice(0, 5)
      pinExpiry = new Date(Date.parse(`${primary.check_out_date}T${co}:00+07:00`)).toISOString()
      await supabase.from('bookings').update({ door_code: pinValue, door_pin_expires_at: pinExpiry }).eq('id', primary.id)
    } else {
      // The lock refused to mint one itself. Two more things to try before
      // sending the guest away empty-handed, in order of how good the outcome
      // is: push a code WE choose to the lock over the air, and failing that
      // hand over that same code as provisional while a human programs it.
      // Either way the code is the last 4 digits of the guest's phone — the
      // convention staff already use — so what the guest is told never changes,
      // only whether the lock already knows it.
      console.error('[stay/pay] door code issuance failed:', r.reason)
      const { data: gRow } = primary.guest_id
        ? await supabase.from('guests').select('full_name, phone').eq('id', primary.guest_id).maybeSingle()
        : { data: null }
      const digits = String(gRow?.phone ?? '').replace(/\D/g, '')
      const fallbackCode = digits.length >= 4 ? digits.slice(-4) : String(Math.floor(1000 + Math.random() * 9000))

      // Second chance: push a code we choose straight to the lock. A custom code
      // is not derived from the validity window, so -1026 cannot happen — this
      // path only needs the lock to be reachable over the air, which a lock with
      // WiFi built in (or a gateway) is.
      const custom = await issueCustomDoorCode(supabase, primary.id, fallbackCode)
      if (custom.ok) {
        pinValue = custom.door_code; pinExpiry = custom.expires_at; pinPending = false
        console.warn(`[stay/pay] ${primary.booking_ref}: fell back to a custom passcode on the lock`)
      } else {
        console.error('[stay/pay] custom passcode also failed:', custom.reason)
        pinPending = true
        pinValue = fallbackCode
        const co = (propTimes?.check_out_time ?? '12:00').slice(0, 5)
        pinExpiry = new Date(Date.parse(`${primary.check_out_date}T${co}:00+07:00`)).toISOString()
        // Saved WITHOUT ttlock ids on purpose: a null ttlock_passcode_id is how
        // Admin (and a later re-issue) knows this code is not on the lock yet.
        await supabase.from('bookings')
          .update({ door_code: pinValue, door_pin_expires_at: pinExpiry })
          .eq('id', primary.id)
        await sendHotelNotification(`🚨 ต้องตั้งรหัสประตูด่วน · ${primary.booking_ref}`, {
          'สถานะ': 'ลูกค้าเช็คอินเรียบร้อยแล้ว แต่ระบบออกรหัสอัตโนมัติไม่สำเร็จ',
          'รหัสที่ต้องตั้งบน TTLock': `${pinValue}   (แจ้งลูกค้าไปแล้วว่ากด ${pinValue} ตามด้วย #)`,
          'ผู้เข้าพัก': gRow?.full_name ?? '—',
          'เบอร์โทร': gRow?.phone ?? '—',
          'การจอง': primary.booking_ref,
          'ใช้ได้ถึง': `${primary.check_out_date} ${co} น.`,
          'วิธีทำ': 'เปิดแอป TTLock → ล็อกประตูหลัก → Custom Passcode → ใส่รหัสข้างบน → ตั้งช่วงเวลาถึงวันเช็คเอาต์',
          'หรือ': 'ลองกด 🔑 TTLock ในหน้า Booking อีกครั้ง — ถ้าสำเร็จ ระบบจะออกรหัสใหม่ให้ กรุณาแจ้งลูกค้าด้วย',
          'สาเหตุ': `อัตโนมัติ: ${r.reason} · รหัสกำหนดเอง: ${custom.reason}`,
        }, {
          push: {
            topic: 'urgent', title: `ต้องตั้งรหัสประตูด่วน · ${primary.booking_ref}`,
            body: `ลูกค้าเช็คอินแล้ว แต่ออกรหัสอัตโนมัติไม่สำเร็จ · ตั้ง ${pinValue} บน TTLock`,
            url: `/admin/bookings/${primary.id}`, propertyId: primary.property_id,
          },
        }).catch(() => null)
      }
    }
  }

  // Future booking → no code yet; email the guest a confirmation (once).
  if (!pinValue && !checkinWindowOpen && isFirstCompletion) {
    const { data: gc } = primary.guest_id
      ? await supabase.from('guests').select('full_name, email').eq('id', primary.guest_id).maybeSingle()
      : { data: null }
    if (gc?.email) {
      try {
        const r = await sendBookingConfirmed({
          to: gc.email,
          guestName: gc.full_name || 'Guest',
          bookingRef: primary.booking_ref,
          checkIn: primary.check_in_date,
          checkOut: primary.check_out_date,
          guests: bookings.length > 1 ? bookings.length : (Number(primary.num_guests) || 1),
          totalAmount: bookings.reduce((s, b) => s + (Number(b.total_amount) || 0), 0),
          checkInTime: propTimes?.check_in_time ?? null,
          checkOutTime: propTimes?.check_out_time ?? null,
          lang: (primary as { lang?: 'th' | 'en' | null }).lang ?? (lang as 'th' | 'en'),
          checkInUrl: await guestCheckinUrl(supabase, primary, propTimes?.slug),
        })
        await recordGuestEmail(supabase, bookings.map(b => b.id), 'booking_confirmed', gc.email, r)
        emailed = true
      } catch (e) { console.error('[stay/pay] confirmation email failed', e) }
    }
  }

  // Copy the code to every booking in the group (no-op for the future case).
  // Handing over a working door code IS the check-in, so the booking says so —
  // otherwise the guest is inside while Admin still lists them as merely
  // confirmed, and every "in house" count is wrong.
  if (pinValue || pinPending) {
    for (const b of bookings) {
      const patch: Record<string, unknown> = {}
      // Never write a null over an existing code — pinPending means we have
      // nothing to write, not that the old code should be wiped.
      if (pinValue && b.door_code !== pinValue) {
        patch.door_code = pinValue; patch.door_pin_expires_at = pinExpiry
      }
      if (b.status === 'confirmed' || b.status === 'pending') {
        patch.status = 'checked_in'
        // Paperwork finished the day before arrival is not an arrival.
        //
        // The window opens a day early on purpose, but the code it hands over
        // opens nothing until the property's check-in time on the arrival date
        // — so that hour, not the moment the form was submitted, is the first
        // instant the guest can be inside. Stamping `now` recorded an arrival
        // that had not happened: SANN00411 was filed as arriving at 07:56 on
        // 15 Sept for a stay beginning on the 16th.
        patch.actual_check_in_at = b.check_in_date > todayTH
          ? stayOpensAt(b.check_in_date, propTimes?.check_in_time)
          : new Date().toISOString()
      }
      if (Object.keys(patch).length) await supabase.from('bookings').update(patch).eq('id', b.id)
      if (pinValue) { b.door_code = pinValue; b.door_pin_expires_at = pinExpiry }
    }
  }

  // A durable link to this stay, minted once and reused. The guest keeps a URL
  // rather than a screenshot: re-issue the door code or move them to another bed
  // and the page they already have is right the next time they open it.
  let passToken: string | null = null
  if (pinValue) {
    const { data: withToken } = await supabase.from('bookings')
      .select('id, checkin_form_token').in('id', ids)
    passToken = (withToken ?? []).find(x => x.checkin_form_token)?.checkin_form_token ?? null
    if (!passToken) {
      passToken = `${primary.booking_ref}-${randomBytes(12).toString('hex')}`
      await supabase.from('bookings').update({ checkin_form_token: passToken }).eq('id', primary.id)
    }
  }

  // 3) Stay info — single booking as-is; dorm group merged (all key boxes listed).
  const infos: StayInfo[] = []
  for (const b of bookings) infos.push(await buildStayInfo(supabase, b, lang))
  let info: StayInfo & { keyBoxes?: { number: string; code: string | null }[] }
  if (infos.length === 1) {
    info = infos[0]
  } else {
    // A group can be dorm beds, several private rooms, or a mix — one guest can
    // book a Family Room and a Double Room in the same reservation. Labelling
    // every group as "เตียง Dorm หมายเลข …" printed the room NAMES as if they
    // were bed numbers, and handed a private-room guest the dorm locker steps.
    // Each bed in a group is registered to a person; the guest finds their own
    // box by looking for their name, so the name travels with the box.
    const { data: bgRows } = await supabase.from('booking_guests')
      .select('booking_id, full_name').in('booking_id', bookings.map(b => b.id)).eq('guest_index', 1)
    const { data: leadGuest } = primary.guest_id
      ? await supabase.from('guests').select('full_name').eq('id', primary.guest_id).maybeSingle()
      : { data: null }
    const guestFor = (bookingId: string) =>
      (bgRows ?? []).find(g => g.booking_id === bookingId)?.full_name ?? leadGuest?.full_name ?? null

    const boxes = bookings
      .map((b, i) => ({
        box: infos[i].keyBox,
        isBed: !!b.bed_id,
        guest: guestFor(b.id),
        unit: infos[i].unitLabel,
      }))
      .filter((x): x is { box: { number: string; code: string | null }; isBed: boolean; guest: string | null; unit: string } => !!x.box)
    // Sorted by guest name — that is what a guest scans for. Ties fall back to
    // the box number, numerically so 101 comes before 110.
    boxes.sort((a, b) => {
      const byName = (a.guest ?? '').localeCompare(b.guest ?? '', 'th')
      if (byName !== 0) return byName
      const na = Number(a.box.number), nb = Number(b.box.number)
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
      return a.box.number.localeCompare(b.box.number)
    })
    const beds = boxes.filter(x => x.isBed).map(x => x.box.number)
    const rooms = boxes.filter(x => !x.isBed).map(x => x.box.number)

    const parts: string[] = []
    if (beds.length) parts.push(m(`เตียง Dorm หมายเลข ${beds.join(', ')}`, `Dorm beds ${beds.join(', ')}`))
    if (rooms.length) parts.push(rooms.join(' + '))

    const refill = drinkingWaterLine(lang)
    const items: string[] = []
    // Kept word for word in step with the single-bed list in lib/stay-info —
    // one guest and a party of four are told the same thing about the same
    // locker, and two wordings for one shelf is how the party's version goes
    // stale.
    if (beds.length) items.push(...(lang === 'en' ? [
      'Each guest opens the key box matching their own bed number to collect a locker key and Dormitory keycard (2F)',
      'Tap the keycard on the Dormitory door to enter, and please lock the door every time you go in or out',
      'Each locker (inside the Dormitory) contains: coat hangers · 1 blanket · 1 bath towel',
      '🛏 When you check out, please hang your bath towel on your own bed',
    ] : [
      'แต่ละท่านเปิดกล่องกุญแจตามหมายเลขเตียงของตนเอง เพื่อรับกุญแจล็อกเกอร์และคีย์การ์ดห้อง Dormitory (ชั้น 2)',
      'ใช้คีย์การ์ดแตะที่ประตูห้อง Dormitory เพื่อเข้าห้อง และกรุณาล็อกประตูทุกครั้งที่เข้าหรือออกจากห้อง',
      'ภายในล็อกเกอร์ (ในห้อง Dorm) ของแต่ละท่านมี: ไม้แขวนเสื้อ · ผ้าห่ม 1 ผืน · ผ้าเช็ดตัว 1 ผืน',
      '🛏 เมื่อเช็คเอาต์ กรุณาแขวนผ้าเช็ดตัวไว้ที่เตียงนอนของท่าน',
    ]))
    const roomStep = rooms.length ? m(
      `เปิดกล่องกุญแจของแต่ละห้อง (${rooms.join(', ')}) เพื่อรับกุญแจห้องของท่าน (ชั้น 3)`,
      `Open the key box for each of your rooms (${rooms.join(', ')}) to collect the room keys (3F)`,
    ) : null
    if (roomStep) items.push(roomStep)
    items.push(refill)

    info = {
      unitLabel: `${parts.join(' · ')} (${m(`${infos.length} ท่าน`, `${infos.length} guests`)})`,
      floor: infos[0].floor,
      doorPin: pinValue, doorPinExpiresAt: pinExpiry,
      keyBox: null,
      // Unit label only — see the note in /api/stay/pass. The bed number
      // identifies the box; a name on it can only ever be someone else's
      // problem waiting to happen.
      keyBoxes: boxes.map(x => ({ ...x.box, unit: x.unit })),
      items,
      // The bed line above names no number, so only the rooms' line goes when
      // the email sends the guest to their pass for the unit.
      boxStep: roomStep ?? undefined,
    }
  }

  // ── Email the guest their codes ──
  // The screen can be closed, the phone can die; the codes need to exist
  // somewhere the guest can find them. Only when there is actually a code to
  // send (a future booking gets its confirmation instead) and only once.
  // The codes email: on the first completion, and also when the code existed
  // already but this is the guest's actual check-in and nobody sent it yet.
  let codesMailNeeded = isFirstCompletion
  if (!codesMailNeeded && !wasCheckedIn && pinValue) {
    const { data: sent } = await supabase.from('booking_emails').select('id')
      .in('booking_id', bookings.map(b => b.id)).eq('kind', 'checkin_complete').eq('status', 'sent').limit(1)
    codesMailNeeded = !(sent ?? []).length
  }
  if (codesMailNeeded && pinValue) {
    try {
      const { data: gc } = primary.guest_id
        ? await supabase.from('guests').select('full_name, email').eq('id', primary.guest_id).maybeSingle()
        : { data: null }
      if (gc?.email) {
        const { data: propInfo } = await supabase.from('properties')
          .select('*').eq('id', primary.property_id).maybeSingle()
        const boxes = ('keyBoxes' in info && info.keyBoxes) ? info.keyBoxes : (info.keyBox ? [info.keyBox] : [])
        const r = await sendCheckinCompleteEmail({
          to: gc.email,
          lang: (primary as { lang?: 'th' | 'en' | null }).lang ?? (lang as 'th' | 'en'),
          guestName: gc.full_name || 'Guest',
          bookingRef: primary.booking_ref,
          propertyName: propInfo?.name ?? null,
          roomType: await roomTypeLabel(supabase, bookings.map(x => x.id), (primary as { lang?: string | null }).lang ?? lang).catch(() => null),
          unitLabel: info.unitLabel,
          doorCode: pinValue,
          keyBoxes: boxes,
          checkOut: primary.check_out_date,
          checkOutTime: propTimes?.check_out_time ?? null,
          checkInTime: propTimes?.check_in_time ?? null,
          pinProvisional: pinPending,
          passUrl: passToken ? `${APP_URL}/stay/pass/${passToken}` : null,
          wifiName: propInfo?.wifi_name ?? null,
          wifiPassword: propInfo?.wifi_password ?? null,
          items: info.items,
          // /stay is Thungsao's — the bed comes from the pass, see the email.
          unitInPass: true,
          boxStep: info.boxStep,
        })
        // One email covers the whole party, so it is recorded against every
        // booking in it — staff opening any bed should see that it went out.
        await recordGuestEmail(supabase, bookings.map(b => b.id), 'checkin_complete', gc.email, r)
        emailed = true
      }
    } catch (e) { console.error('[stay/pay] check-in email failed', e) }
  }

  // ── Notify admin (email) + leave an internal note with the codes ──
  // Only once per arrival — the first completion, or the moment a guest whose
  // code was already issued actually checks in — and always best-effort: a
  // mail/DB hiccup here must never fail the guest's already-finished,
  // already-paid check-in.
  if (isFirstCompletion || (!wasCheckedIn && !!(pinValue || pinPending))) {
    try {
      const boxes = ('keyBoxes' in info && info.keyBoxes) ? info.keyBoxes : (info.keyBox ? [info.keyBox] : [])
      const boxText = boxes.map(b => `#${b.number} = ${b.code ?? '—'}`).join(' · ')
      const refs = [...new Set(bookings.map(b => b.booking_ref))].join(', ')
      const amount = bookings.reduce((s, b) => s + (Number(b.total_amount) || 0), 0)
      const source = primary.booking_source === 'walk_in' ? 'Walk-in (หน้างาน)' : 'Self check-in'
      // Done in the guided chat rather than the form (lib/sasani-mark).
      const viaSasani = body.via === 'sasani'
      const guestCount = bookings.length > 1 ? bookings.length : (Number(primary.num_guests) || 1)

      const { data: guestRow } = primary.guest_id
        ? await supabase.from('guests').select('full_name, phone, email, nationality').eq('id', primary.guest_id).maybeSingle()
        : { data: null }

      // A walk-in reaches this point as a NEW booking that has just been paid
      // for — the only moment it is worth announcing. Announcing it at creation
      // would mean an email for every hold a guest abandons at the payment
      // screen, and announcing it again here would mean two emails at once.
      //
      // But a walk-in booked for a later date comes back on arrival day to
      // collect its code, and that second visit is a CHECK-IN, not a second
      // sale. It is told apart by the day the booking was made: same day means
      // one visit did both, so one email covers it; an earlier day means the
      // guest is arriving now.
      const isWalkin = primary.booking_source === 'walk_in'
      const bookedOn = (primary as { booked_at?: string | null }).booked_at ?? null
      const arrivingLater = !!bookedOn && bookedOn < todayTH
      await sendHotelNotification(
        isWalkin && !arrivingLater
          ? `🚶 Walk-in ใหม่ (ชำระเงินแล้ว) · ${info.unitLabel}${viaSasani ? ' · ผ่านซาซานิ' : ''}`
          : `เช็คอิน Thungsao · ${info.unitLabel}${viaSasani ? ' · ผ่านซาซานิ' : ''}`, {
        'ช่องทาง': source,
        'ทำรายการโดย': viaSasani ? 'ซาซานิ — แชทเช็คอิน/จองบน /stay' : undefined,
        'รายการนี้คือ': isWalkin && !arrivingLater
          ? 'จองและเช็คอินในครั้งเดียว'
          : arrivingLater ? `ผู้เข้าพักมาถึงแล้ว (จองไว้เมื่อ ${bookedOn})` : undefined,
        'เลขจอง': refs,
        'ผู้จองหลัก': guestRow?.full_name ?? '—',
        'เบอร์โทร': guestRow?.phone ?? '—',
        'อีเมล': guestRow?.email ?? '—',
        'จำนวนผู้เข้าพัก': `${guestCount} ท่าน`,
        'ยูนิต': info.unitLabel,
        'รหัสประตูหลัก (PIN)': pinValue ?? (pinPending ? '⚠️ ออกรหัสไม่สำเร็จ — ต้องออกให้ด้วยมือ' : checkinWindowOpen ? '—' : '⏳ จองล่วงหน้า — รหัสจะออกก่อนวันเข้าพัก 1 วัน'),
        'รหัสกล่องกุญแจ': boxText || '—',
        'เข้าพัก': primary.check_in_date,
        'เช็คเอาต์': primary.check_out_date,
        'อีเมลยืนยัน': emailed ? '📧 ส่งแล้ว' : undefined,
        'ยอดชำระ': '฿' + amount.toLocaleString(),
        'สถานะการชำระเงิน': '✅ ชำระเรียบร้อย',
      }, {
        push: {
          topic: isWalkin && !arrivingLater ? 'booking' : 'checkin',
          title: `${isWalkin && !arrivingLater ? 'Walk-in ใหม่' : 'เช็คอินแล้ว'} · ${info.unitLabel}${viaSasani ? ' · ซาซานิ' : ''}`,
          body: `${guestRow?.full_name ?? 'ผู้เข้าพัก'} · ${refs} · ${primary.check_in_date} → ${primary.check_out_date} · ฿${amount.toLocaleString()}`,
          url: `/admin/bookings/${primary.id}`, propertyId: primary.property_id, tag: `checkin-${primary.id}`,
        },
      }).catch(() => null)

      if (viaSasani) {
        await supabase.from('staff_activity_log').insert({
          action: 'sasani.checkin', target_type: 'booking', target_id: primary.id,
          meta: { booking_ref: refs, walk_in: isWalkin && !arrivingLater, guest_name: guestRow?.full_name ?? null },
        }).then(() => null, () => null)
      }
      // Sasani's funnel (lib/sasani-stats): one finished arrival, chat or form.
      await countSasani(supabase, primary.property_id,
        `${isWalkin && !arrivingLater ? 'walkin' : 'checkin'}_done_${viaSasani ? 'chat' : 'form'}` as const)

      // Stamp the codes onto each booking's internal notes (visible in admin).
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
      const note = `[${source}${viaSasani ? ` · ${SASANI_MARK}` : ''} · ${stamp}] PIN ${pinValue ?? '—'} · กล่องกุญแจ ${boxText || '—'}`
      for (const b of bookings) {
        const { data: cur } = await supabase.from('bookings').select('internal_notes').eq('id', b.id).maybeSingle()
        const prev = cur?.internal_notes ? String(cur.internal_notes).trim() + '\n' : ''
        await supabase.from('bookings').update({ internal_notes: prev + note }).eq('id', b.id)
      }
    } catch (e) {
      console.error('[stay/pay] admin notify / note failed (non-fatal)', e)
    }
  }

  return NextResponse.json({
    status: 'paid', ref: primary.booking_ref,
    info: { ...info, pinPending, checkInTime: (propTimes?.check_in_time ?? '15:00').slice(0, 5) },
    emailed, checkinWindowOpen,
    passToken,
  })
}
