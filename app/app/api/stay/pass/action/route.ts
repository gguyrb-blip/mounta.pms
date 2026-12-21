// POST /api/stay/pass/action — what a guest can do from their own stay pass.
//
// Three things, all of which used to need a message to a human who might be
// asleep: say you are leaving, ask for cleaning, ask for towels.
//
// NONE OF THEM CHANGES THE BOOKING
//
// Check-out used to close the stay outright, gated on the folio balance. That
// gate only ever saw what was already ON the folio, so a stay with a minibar
// charge nobody had posted yet, or an OTA payment not yet settled, read as zero
// owed and closed itself. The booking then looked finished and the desk stopped
// looking at it — which is exactly when money goes missing.
//
// So this endpoint now only ever TELLS somebody. Closing a stay stays a
// decision the desk makes, with the charges in front of them.
//
// Authorisation is the token itself. It is the booking's own secret, it is
// already what unlocks the door code on this page, and it cannot be guessed
// from a reservation number — so a request carrying it is a request from
// someone holding that booking's pass. Nothing here reveals anything the pass
// does not already show, and nothing here can touch another booking.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendHotelNotification } from '@/lib/email'
import { folioBalance } from '@/lib/folio'
import { audit } from '@/lib/audit'
import { buildStayInfo } from '@/lib/stay-info'
import { requestsToday } from '@/lib/stay-requests'
import { BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

type Action = 'checkout' | 'cleaning' | 'towels'

const REQUEST_LABEL: Record<string, { th: string; en: string; emoji: string }> = {
  cleaning: { th: 'ขอทำความสะอาดห้อง', en: 'Room cleaning requested', emoji: '🧹' },
  towels:   { th: 'ขอเปลี่ยนผ้าเช็ดตัว', en: 'Fresh towels requested',  emoji: '🛁' },
  checkout: { th: 'แจ้งเช็คเอาต์', en: 'Guest says they are leaving', emoji: '🔔' },
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { token?: string; action?: Action; lang?: string } | null
  const token = String(body?.token ?? '').trim()
  const action = String(body?.action ?? '') as Action
  const en = body?.lang != null && body.lang !== 'th'
  const m = (th: string, e: string) => (en ? e : th)

  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 })
  if (!['checkout', 'cleaning', 'towels'].includes(action)) {
    return NextResponse.json({ error: 'unknown action' }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, room_id, bed_id, status, check_in_date, check_out_date, ota_guest_name, total_amount, paid_amount, payment_status, guests(full_name), properties(name)')
    .eq('checkin_form_token', token).maybeSingle()
  if (!b) return NextResponse.json({ error: m('ไม่พบข้อมูลการเข้าพัก', 'Stay not found') }, { status: 404 })

  const bk = b as any
  // "confirmed" with the stay begun is a guest who checked in online and is
  // inside (lib/auto-checkin.ts moves them along; this covers the gap).
  const todayBkk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const arrived = bk.status === 'checked_in' || (bk.status === 'confirmed' && bk.check_in_date <= todayBkk)
  if (!arrived) {
    return NextResponse.json({
      error: m('การเข้าพักนี้สิ้นสุดแล้ว', 'This stay has already ended'),
    }, { status: 410 })
  }

  // Nobody can leave before they have arrived.
  //
  // The check-in window opens the day BEFORE arrival so a guest travelling in
  // tomorrow can finish the paperwork tonight — and completing it marks the
  // booking checked_in. The pass is minted at the same moment, so its "I am
  // checking out" button became live a day early with nothing to stop it.
  // SANN00411 reported leaving at 10:38 on 15 Sept for a stay beginning on the
  // 16th, and the desk spent the next morning trying to work out which of its
  // timestamps was corrupt. None of them were.
  if (action === 'checkout') {
    const todayTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
    if (bk.check_in_date > todayTH) {
      return NextResponse.json({
        error: m('การเข้าพักยังไม่เริ่ม — แจ้งเช็คเอาต์ได้ตั้งแต่วันเช็คอินเป็นต้นไปครับ',
                 'Your stay has not started yet — you can tell us when you leave from your arrival day onwards.'),
      }, { status: 409 })
    }
  }

  const guest = bk.guests?.full_name || bk.ota_guest_name || '—'
  const property = bk.properties?.name ?? `${BRAND_NAME}`
  const info = await buildStayInfo(supabase, bk, en ? 'en' : 'th').catch(() => null)
  const unit = info?.unitLabel ?? '—'

  // ── All three are the same thing: tell somebody ─────────────────────
  {
    const label = REQUEST_LABEL[action]
    const already = await requestsToday(supabase, bk.id)
    if (already[action]) {
      const at = new Date(already[action]).toLocaleTimeString(en ? 'en-GB' : 'th-TH',
        { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
      return NextResponse.json({
        ok: true, duplicate: true, at: already[action],
        message: action === 'checkout'
          ? m(`แจ้งไว้แล้วเมื่อ ${at} น.`, `Already told us at ${at}`)
          : m(`เราได้รับคำขอของท่านตั้งแต่ ${at} น. แล้ว ทีมงานกำลังดำเนินการให้ครับ`,
              `We already have your request from ${at} — our team is on it.`),
      })
    }
    await audit('stay.request', { type: 'booking', id: bk.id },
      { booking_id: bk.id, kind: action, booking_ref: bk.booking_ref, unit })

    const leaving = action === 'checkout'
    // What the desk needs in front of them before closing the stay. The folio
    // is only half of it — a charge nobody has posted is not on the folio, and
    // an OTA that has not paid yet is not either — so both are stated and
    // neither is treated as an answer.
    const owed = leaving ? await folioBalance(supabase, bk.id).catch(() => 0) : 0
    const total = Number(bk.total_amount) || 0
    const paid = Number(bk.paid_amount) || 0
    const money: Record<string, string> = leaving ? {
      'ยอดค้างในโฟลิโอ': owed > 0.005 ? `⚠️ ฿${owed.toLocaleString()}` : '฿0.00',
      'ยอดจอง / รับแล้ว': `฿${total.toLocaleString()} / ฿${paid.toLocaleString()}`,
      'สถานะการชำระ': String(bk.payment_status ?? '—'),
    } : {}

    await sendHotelNotification(`${label.emoji} ${label.th} · ${unit}`, {
      'ที่พัก': property,
      'ห้อง/เตียง': unit,
      'ผู้เข้าพัก': guest,
      'หมายเลขการจอง': bk.booking_ref,
      'เช็คเอาต์': bk.check_out_date,
      'คำขอ': `${label.th} (${label.en})`,
      'แจ้งเมื่อ': new Date().toLocaleString('en-GB', { timeZone: 'Asia/Bangkok' }),
      ...money,
    }, leaving ? {
      property,
      // The one thing the reader must not assume, in its own block rather than
      // as one more row: a row saying "not checked out yet" sits in the same
      // list as the room number and reads with the same weight as the room
      // number, which is the opposite of the point.
      footnote: {
        tone: owed > 0.005 ? 'bad' : 'warn',
        text: 'ลูกค้าแจ้งว่าออกแล้วและคืนกุญแจเข้ากล่องแล้ว — ระบบยังไม่ได้เช็คเอาต์ให้ '
          + 'กรุณาตรวจกล่องกุญแจ เก็บห้อง โพสต์ค่าใช้จ่ายที่ยังไม่ได้ลง และรับยอดให้ครบ '
          + 'ก่อนกดเช็คเอาต์ในระบบ',
      },
      push: {
        topic: 'checkout', title: `แขกแจ้งเช็คเอาต์ · ${unit}`,
        body: `${guest} · ${bk.booking_ref} · ห้องพร้อมให้เก็บได้ ตรวจกล่องกุญแจแล้วกดเช็คเอาต์ในระบบ`,
        url: `/admin/bookings/${bk.id}`, propertyId: bk.property_id, tag: `checkout-${bk.id}`,
      },
    } : {
      push: {
        topic: 'cleaning', title: `${label.th} · ${unit}`,
        body: `${guest} · ${property} · ${bk.booking_ref}`,
        url: '/admin/housekeeping', propertyId: bk.property_id, tag: `${action}-${bk.id}`,
      },
    }).catch(e => console.error('[stay.request] email failed', e))

    return NextResponse.json({
      ok: true,
      ...(leaving ? { notified: true, guest, unit } : {}),
      message: leaving
        ? m('แจ้งทีมงานแล้ว ขอบคุณที่มาพักกับเราครับ', 'We have told our team — thank you for staying with us.')
        : m('ส่งคำขอให้ทีมงานแล้ว ขอบคุณครับ', 'Sent to our team — thank you.'),
    })
  }
}
