// /api/public/voucher/[code] — look a voucher up, and spend it.
//
// GET  → the voucher, plus free beds per night for the months it may be used in
// POST → { date } turns it into a real booking and marks it redeemed
//
// Unauthenticated by design: the code IS the credential. It is ten characters
// from a 31-letter alphabet with the ambiguous ones removed, which is not a
// secret worth guarding with a login — and what it can do is bounded to
// claiming a bed that has already been paid for.
//
// THE MONEY BECOMES REVENUE HERE. A voucher sale is deliberately invisible to
// every revenue report, because none of them read this table. The booking this
// endpoint creates is what those reports see, dated to the night of the stay —
// which is the owner's decision about when a pre-paid night is earned. See the
// long note at the top of migration 085.
import { NextRequest } from 'next/server'
import { corsJson, preflight } from '@/lib/cors'
import { createClient } from '@/lib/supabase/server'
import { createBookingPaymentLink } from '@/lib/payments/booking-link'
import { getHostelAvailability } from '@/lib/hostel-availability'
import { nextBookingRef } from '@/lib/booking-ref'
import {
  voucherByCode, canStayOn, redeemBlocker, bkkDate, nextDay, isoDow, thDate,
  type Voucher,
} from '@/lib/vouchers'
import { audit } from '@/lib/audit'
import { sendHotelNotification } from '@/lib/email'
import { guestCheckinUrl } from '@/lib/checkin-link'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** What the page needs to render the voucher without exposing the buyer's
 *  details to anyone who guesses a code. */
function publicShape(v: Voucher, propName: string | null) {
  return {
    code: v.code,
    campaign: v.campaign,
    status: v.status,
    nights: v.nights,
    beds: v.beds,
    expiresOn: v.expires_on,
    expiresLabel: thDate(v.expires_on),
    stayDows: v.stay_dows,
    surchargeDows: v.surcharge_dows ?? [],
    surcharge: Number(v.surcharge_amount) || 0,
    propertyName: propName,
    // First name only. A code is weak enough that the page it opens should not
    // hand over a full name, an email and a phone number.
    buyerFirstName: String(v.buyer_name ?? '').split(' ')[0] ?? '',
    redeemedAt: v.redeemed_at,
  }
}

/**
 * Free beds for every night the voucher could be used on, month by month.
 *
 * One availability call per night would be dozens of round trips, so this asks
 * for the whole span once and counts the dorm's free beds per night from it.
 * Nights the voucher can never be used on are not asked about at all: they
 * cannot be chosen, and the calendar greys them out from the day rules alone.
 *
 * Surcharged nights, if the voucher carries any, ARE asked about: they can be
 * chosen, at a price. This campaign has none since 9 Nov 2026 — the rule is
 * read off the voucher rather than hardcoded, so turning the weekend off was
 * two numbers and no change here.
 */
async function bedsByNight(
  supabase: any, v: Voucher, from: string, to: string,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  const dates: string[] = []
  for (let d = from; d <= to && d <= v.expires_on; d = nextDay(d)) {
    const dow = isoDow(d)
    if (v.stay_dows.includes(dow) || (v.surcharge_dows ?? []).includes(dow)) dates.push(d)
  }
  // Each night is its own one-night query. A single span query would answer
  // "free for the whole span", which is a different and much smaller number.
  const results = await Promise.all(dates.map(async d => {
    try {
      const a = await getHostelAvailability(supabase, v.property_id, d, nextDay(d))
      if (a.closed) return [d, 0] as const
      const unit = a.units.find((u: any) => u.roomId === v.room_id)
        ?? a.units.find((u: any) => u.kind === 'dorm')
      return [d, unit ? unit.availableCount : 0] as const
    } catch {
      // An availability failure must not render as "sold out" — that silently
      // loses redemptions. Reported as unknown; the page shows it as open and
      // the POST re-checks before committing anything.
      return [d, -1] as const
    }
  }))
  for (const [d, n] of results) out[d] = n
  return out
}

/* The marketing site is on sannstay.com and this API on app.sannstay.com, so
 * every call here is cross-origin and the browser asks permission first.
 * Without this the buy button fails silently in the console. */
export async function OPTIONS(req: NextRequest) { return preflight(req) }

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const supabase = await createClient()
  const v = await voucherByCode(supabase, code)
  if (!v) return corsJson(req, { error: 'ไม่พบรหัส Voucher นี้' }, 404)

  const { data: prop } = await supabase.from('properties')
    .select('name, check_in_time, check_out_time').eq('id', v.property_id).maybeSingle()

  const blocker = redeemBlocker(v)
  const base = {
    voucher: publicShape(v, prop?.name ?? null), blocker,
    // The property's own times, not a literal on the page: the page used to
    // say 14:00 while Thung Sao checks in at 15:00.
    checkInTime: (prop?.check_in_time ?? '15:00').slice(0, 5),
    checkOutTime: (prop?.check_out_time ?? '11:00').slice(0, 5),
  }
  if (blocker) return corsJson(req, base)

  // The window the calendar may show: today through expiry (see canStayOn
  // for why tonight is in it).
  const today = bkkDate()
  const from = today
  const url = new URL(req.url)
  // ?month=YYYY-MM to page through; defaults to the month the window opens in.
  const month = url.searchParams.get('month') || from.slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const monthStart = `${month}-01`
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)

  const beds = await bedsByNight(
    supabase, v,
    monthStart > from ? monthStart : from,
    monthEnd,
  )

  return corsJson(req, {
    ...base,
    today,
    windowFrom: from,
    windowTo: v.expires_on,
    month,
    beds,
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const date = String(body.date ?? '')
  const guestName = String(body.guest_name ?? '').trim().replace(/\s+/g, ' ')
  const guestTel = String(body.guest_phone ?? '').replace(/\D/g, '')

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return corsJson(req, { error: 'กรุณาเลือกวันเข้าพัก' }, 400)
  }
  if (guestName.split(' ').filter(Boolean).length < 2) {
    return corsJson(req, { error: 'กรุณากรอกทั้งชื่อและนามสกุลผู้เข้าพัก' }, 400)
  }

  const supabase = await createClient()
  const v = await voucherByCode(supabase, code)
  if (!v) return corsJson(req, { error: 'ไม่พบรหัส Voucher นี้' }, 404)

  const blocker = redeemBlocker(v)
  if (blocker) return corsJson(req, { error: blocker }, 409)

  // The rule, applied by the same function the calendar greys days out with.
  const rule = canStayOn(date, v)
  if (!rule.ok) return corsJson(req, { error: rule.th }, 400)
  const surcharge = rule.surcharge

  const checkOut = nextDay(date)
  // A stay starting tonight: the desk is told so in words, and the guest gets
  // their check-in link on the done screen (see the end of this handler).
  const tonight = date === bkkDate()

  // ── claim the voucher BEFORE taking the bed ────────────────────────
  //
  // Two tabs, or a double tap, must not spend one voucher on two nights.
  //
  // The claim is `redeemed_at`, NOT the status. Moving the status to
  // 'redeemed' here is what the first version did, and it could not work: the
  // table's own voucher_redeemed_complete constraint requires a redeemed row
  // to carry its booking_id, and the booking does not exist yet. Every
  // redemption failed with 409 "เพิ่งถูกใช้ไป" because the UPDATE was refused,
  // not because anyone had used it.
  //
  // So the status stays 'active' until there is a booking to point at, and the
  // two move together in one UPDATE below. Setting redeemed_at while it is
  // still null is the lock, and only one caller can do that.
  //
  // A claim older than five minutes is stale — a crash between claiming and
  // booking — and may be retaken, rather than stranding a paid voucher until
  // someone notices.
  const now = new Date()
  const stale = new Date(now.getTime() - 5 * 60_000).toISOString()
  const { data: claimed } = await supabase.from('vouchers')
    .update({ redeemed_at: now.toISOString() })
    .eq('id', v.id).eq('status', 'active')
    .or(`redeemed_at.is.null,redeemed_at.lt.${stale}`)
    .select('id').maybeSingle()
  if (!claimed) {
    return corsJson(req, { error: 'Voucher ใบนี้กำลังถูกใช้อยู่ กรุณารอสักครู่' }, 409)
  }
  const unclaim = async () => {
    await supabase.from('vouchers')
      .update({ redeemed_at: null })
      .eq('id', v.id).then(() => null, () => null)
  }

  try {
    // ── a real bed on a real night ───────────────────────────────────
    const avail = await getHostelAvailability(supabase, v.property_id, date, checkOut)
    if (avail.closed) {
      await unclaim()
      return corsJson(req, { error: 'คืนนี้ปิดรับเข้าพัก กรุณาเลือกวันอื่น', code: 'UNAVAILABLE' }, 409)
    }
    const unit = avail.units.find((u: any) => u.roomId === v.room_id)
      ?? avail.units.find((u: any) => u.kind === 'dorm')
    const bed = unit?.freeBeds?.[0]
    if (!unit || !bed) {
      await unclaim()
      return corsJson(req, 
        { error: 'คืนนี้เตียงเต็มแล้ว กรุณาเลือกวันอื่น', code: 'UNAVAILABLE' }, 409)
    }

    // ── the guest ───────────────────────────────────────────────────
    const { data: g } = await supabase.from('guests').insert({
      full_name: guestName,
      email: v.buyer_email,
      phone: guestTel || v.buyer_phone || null,
    }).select('id').single()

    // ── the booking: this is the revenue ────────────────────────────
    // total_amount is what the voucher was SOLD for, not the rack rate. The
    // ฿51 difference is the discount, and recording ฿350 here would invent
    // revenue that nobody paid and make the promotion look free.
    const price = Number(v.price_paid) || 0
    // Friday and Saturday cost ฿30 more, and it is collected here rather than
    // at purchase: in November a buyer does not know which night in March
    // they will want.
    //
    // The bed is taken FIRST and the ฿30 recorded as a balance on the
    // booking, rather than holding the redemption behind a payment. Paying
    // first would mean either freezing the bed for a stranger who may never
    // pay, or taking ฿30 for a bed that was gone by the time the webhook
    // arrived — and refunding ฿30 costs more than ฿30. As a balance it is
    // the ordinary unpaid-booking case the folio, the stay pass and the desk
    // already handle, and the guest gets the QR on the next screen.
    const total = price + surcharge
    const bookingRef = await nextBookingRef(supabase)
    const { data: booking, error } = await supabase.from('bookings').insert({
      booking_ref: bookingRef,
      property_id: v.property_id,
      room_id: unit.roomId,
      bed_id: bed.id,
      room_type: unit.type,
      guest_id: g?.id ?? null,
      booked_at: bkkDate(),
      check_in_date: date,
      check_out_date: checkOut,
      nights: v.nights,
      num_guests: v.beds,
      total_amount: total,
      // The voucher was paid in November, at the point of sale. Only a
      // weekend surcharge can still be owed.
      paid_amount: price,
      payment_status: surcharge > 0 ? 'partial' : 'paid',
      booking_source: 'direct',
      lang: 'th',
      ota_guest_name: guestName,
      internal_notes: `${v.campaign} voucher ${v.code} · ซื้อโดย ${v.buyer_name} (${v.buyer_email}) · order ${v.order_ref}`,
      rate_lines: [{ date, rate: price }],
      // type is given rather than left to feeInfo's label-sniffing in
      // lib/night-audit, which would land on 'misc' by accident rather than on
      // purpose. The English note is what the desk reads on the folio line.
      extra_fees: surcharge > 0
        ? [{
            type: 'misc',
            label: `ค่าเข้าพักวัน${isoDow(date) === 5 ? 'ศุกร์' : 'เสาร์'} (Voucher ${v.campaign})`,
            note: 'extra charge Fri-Sat',
            amount: surcharge,
          }]
        : [],
    }).select('id, booking_ref').single()

    if (error || !booking) {
      await unclaim()
      if (g?.id) await supabase.from('guests').delete().eq('id', g.id)
      const clash = /DOUBLE_BOOK/i.test(error?.message ?? '')
      console.error('[voucher redeem] booking insert failed', error)
      return corsJson(req, {
        error: clash ? 'เตียงนี้เพิ่งถูกจองไป กรุณาเลือกวันอื่น' : 'สร้างการจองไม่สำเร็จ กรุณาลองใหม่',
        code: clash ? 'UNAVAILABLE' : undefined,
      }, clash ? 409 : 500)
    }

    // Now, and only now, is the voucher spent: status and booking_id move
    // together, which is exactly what voucher_redeemed_complete demands.
    const { error: finErr } = await supabase.from('vouchers')
      .update({ status: 'redeemed', booking_id: booking.id }).eq('id', v.id)
    if (finErr) {
      // The booking exists and the guest has a bed; the voucher row is what is
      // wrong. Say so rather than cancelling a real reservation over it — the
      // audit line below and the admin screen both show a booking whose
      // voucher is still 'active', which a human can put right.
      console.error('[voucher redeem] booking made but voucher not marked', v.code, booking.booking_ref, finErr)
    }

    // ── the folio ───────────────────────────────────────────────────
    //
    // A redeemed voucher is a stay that is ALREADY PAID FOR, and until now the
    // Cashier could not see that. The booking carried paid_amount, but the
    // folio — the thing the desk reads at check-out, the thing the check-out
    // gate counts, the thing the PDF prints — was empty. A guest arriving on a
    // voucher looked exactly like a guest who had paid nothing.
    //
    // Three lines, which between them say what happened:
    //
    //   charge  room  299   the night, at what the voucher was sold for
    //   charge  misc   30   the weekend surcharge, when the date carries one
    //   settle  voucher 299 the money, collected back in November
    //
    // The balance that falls out is the ฿30, which is exactly what is owed.
    //
    // The refs are the night audit's own keys ('room:<date>', 'fee:0'), chosen
    // so the audit's existing "already posted?" checks find these and skip the
    // booking rather than billing the night twice.
    //
    // The settlement is typed `voucher`, NOT `beam`, and that matters twice
    // over. postGatewaySettlement in lib/payments/settle refuses to post if a
    // `beam` settlement already exists, so a voucher line typed `beam` would
    // silently swallow the ฿30 payment when its webhook arrived and leave the
    // folio owing ฿30 forever. And `beam` means "guest paid, gateway still
    // holds it" — untrue here: this money was banked months ago, when the
    // voucher was sold, which is why `voucher` stays out of
    // DEFERRED_SETTLEMENT and counts as cash in hand.
    const folioBase = { booking_id: booking.id, property_id: v.property_id, posted_date: date }
    const folioRows: Record<string, unknown>[] = [
      {
        ...folioBase, kind: 'charge', type: 'room', amount: price,
        description: `ค่าห้อง คืน ${date}`, ref: `room:${date}`,
        note: `Voucher ${v.code} · ${v.campaign}`,
      },
    ]
    if (surcharge > 0) {
      folioRows.push({
        ...folioBase, kind: 'charge', type: 'misc', amount: surcharge,
        description: `ค่าเข้าพักวัน${isoDow(date) === 5 ? 'ศุกร์' : 'เสาร์'} (Voucher ${v.campaign})`,
        note: 'extra charge Fri-Sat',
        ref: 'fee:0',
      })
    }
    folioRows.push({
      ...folioBase, kind: 'settlement', type: 'voucher', amount: price,
      // The charges are dated for the night, as the night audit dates them.
      // This one is dated for the day the money actually arrived, which for a
      // voucher is months earlier — a settlement dated for the stay would
      // claim we were paid on a day we were not.
      posted_date: v.paid_at ? String(v.paid_at).slice(0, 10) : date,
      description: `Voucher ${v.code}`,
      note: `${v.campaign} · ซื้อโดย ${v.buyer_name} · order ${v.order_ref}`
        + (v.paid_at ? ` · ชำระเมื่อ ${String(v.paid_at).slice(0, 10)}` : ''),
      ref: `voucher:${v.code}`,
    })
    // Best effort on purpose. The stay is real and the money is real whatever
    // happens here; a folio that has to be posted by hand is a nuisance, and
    // cancelling a confirmed bed over one is not.
    const { error: folioErr } = await supabase.from('folio_transactions').insert(folioRows)
    if (folioErr) {
      console.error('[voucher redeem] folio post failed', v.code, booking.booking_ref, folioErr)
    }

    // The QR for the ฿30, made the same way every other booking balance is,
    // so the existing Beam webhook settles it onto this booking with no new
    // machinery. A failure here loses the convenience, not the money: the
    // balance is on the booking and the desk can take it at check-in.
    let payUrl: string | null = null
    if (surcharge > 0) {
      const link = await createBookingPaymentLink(supabase, [booking.id], { purpose: 'booking' })
        .catch(e => { console.error('[voucher redeem] surcharge link failed', e); return null })
      payUrl = link?.ok ? link.url ?? null : null
    }

    await audit('voucher.redeemed', { type: 'voucher', id: v.id }, {
      code: v.code, campaign: v.campaign,
      booking_ref: booking.booking_ref, booking_id: booking.id,
      check_in: date, bed: bed.bedCode,
      recognised_revenue: price,
      surcharge, surcharge_paid: false,
      buyer: v.buyer_email, guest: guestName,
    }).catch(() => null)

    // Staff see it as a new arrival, because that is what it is.
    await sendHotelNotification(`ใช้ Voucher ${v.campaign} · ${booking.booking_ref}`, {
      'Voucher': v.code,
      'ผู้เข้าพัก': guestName,
      'เบอร์โทร': guestTel || v.buyer_phone || '—',
      'เข้าพัก': `${date} (${thDate(date)})`,
      'เช็กเอาต์': checkOut,
      'เตียง': bed.bedCode,
      'มูลค่า': `฿${price}`,
      ...(surcharge > 0 ? { 'ค่าวันหยุดที่ต้องเก็บ': `⚠️ ฿${surcharge}` } : {}),
      'เลขจอง': booking.booking_ref,
    }, {
      banner: surcharge > 0
        ? {
            text: `ใช้ Voucher · ${tonight ? 'เข้าพักคืนนี้ · ' : ''}${thDate(date)}`,
            sub: `ค่า Voucher ชำระแล้ว เหลือค่าวันหยุด ฿${surcharge} — ส่ง QR ให้ลูกค้าแล้ว ถ้ายังไม่จ่ายให้เก็บตอนเช็คอิน`,
            tone: 'warn',
          }
        : { text: `ใช้ Voucher · ${tonight ? 'เข้าพักคืนนี้ · ' : ''}${thDate(date)}`, sub: 'ชำระเงินมาแล้วตอนซื้อ Voucher', tone: 'good' },
      // On the phone as well as in the inbox. This was email-only, and an
      // email is read when someone next opens it — which for a redemption
      // that books a bed for tonight can be after the guest has arrived.
      //
      // 'booking' rather than 'checkin': a redemption creates a future stay,
      // it is not someone walking through the door. An unpaid surcharge is the
      // one thing the desk must not miss, so it leads the body when there is
      // one.
      push: {
        topic: 'booking',
        title: `ใช้ Voucher · ${bed.bedCode} · ${tonight ? 'คืนนี้ ' : ''}${thDate(date)}`,
        body: [
          surcharge > 0 ? `⚠️ เก็บค่าวันหยุด ฿${surcharge}` : null,
          guestName,
          booking.booking_ref,
          v.code,
        ].filter(Boolean).join(' · '),
        url: `/admin/bookings/${booking.id}`,
        propertyId: v.property_id,
        tag: `voucher-redeem-${v.id}`,
      },
    }).catch(() => null)

    // Tonight's stay gets its online check-in link here and now. Every other
    // stay is invited by the pre-arrival email the day before; that email
    // looks for TOMORROW's arrivals, so a booking made for today is never in
    // it, and redemption itself mails the guest nothing. Without this the
    // guest would leave the done screen with a booking number and no way in.
    // Their own booking, opened by the code that just paid for it — the same
    // link the email would have carried.
    let checkinUrl: string | null = null
    if (tonight) {
      const { data: p } = await supabase.from('properties')
        .select('slug').eq('id', v.property_id).maybeSingle()
      checkinUrl = await guestCheckinUrl(supabase, booking, p?.slug)
        .catch(e => { console.error('[voucher redeem] check-in link failed', e); return null })
    }

    return corsJson(req, {
      ok: true,
      bookingRef: booking.booking_ref,
      checkIn: date,
      checkOut,
      bed: bed.bedCode,
      balanceDue: surcharge,
      payUrl,
      checkinUrl,
    })
  } catch (e) {
    await unclaim()
    console.error('[voucher redeem] failed', e)
    return corsJson(req, { error: 'ระบบขัดข้อง กรุณาลองใหม่' }, 500)
  }
}
