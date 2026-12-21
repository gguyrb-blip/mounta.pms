// POST /api/agent/booking — travel agent self-booking at their net rate
// Body: { check_in_date, check_out_date, num_guests?, guest:{full_name,phone?,email?,nationality?},
//         voucher_number?, note? }
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { computeQuote } from '@/lib/pricing'
import { nextBookingRef } from '@/lib/booking-ref'
import { getAgent } from '@/lib/agent-auth'
import { agentRateFor } from '@/lib/agent-rate'
import { sendHotelNotification } from '@/lib/email'

export async function POST(req: NextRequest) {
  const agent = await getAgent(req)
  if (!agent) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (agent.net_rate == null) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งราคา Net rate กรุณาติดต่อโรงแรม' }, { status: 400 })
  }

  const body = await req.json().catch(() => ({}))
  const checkIn = String(body.check_in_date ?? '')
  const checkOut = String(body.check_out_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)) {
    return NextResponse.json({ error: 'วันที่ไม่ถูกต้อง' }, { status: 400 })
  }
  const todayStr = new Date().toISOString().slice(0, 10)
  if (checkIn < todayStr) return NextResponse.json({ error: 'จองย้อนหลังไม่ได้' }, { status: 400 })

  const guest = (body.guest ?? {}) as Record<string, string>
  const fullName = (guest.full_name ?? '').toString().trim()
  if (!fullName) return NextResponse.json({ error: 'กรุณากรอกชื่อแขก' }, { status: 400 })

  const supabase = await createClient()
  const { data: prop } = await supabase
    .from('properties').select('id').eq('slug', 'hatyai').maybeSingle()
  const propertyId = body.property_id ?? prop?.id
  if (!propertyId) return NextResponse.json({ error: 'ไม่พบที่พัก' }, { status: 404 })

  // Net-rate quote (weekday/weekend/peak tiers; also checks overlap / closed / min-nights)
  const quote = await computeQuote(supabase, propertyId, checkIn, checkOut, agentRateFor(agent))
  if (!quote.available) {
    return NextResponse.json({ error: quote.reason ?? 'ช่วงวันที่นี้จองไม่ได้', code: 'UNAVAILABLE' }, { status: 409 })
  }
  const rateLines = quote.lines.map(l => ({ date: l.date, rate: l.price }))
  const extraFees = quote.cleaning_fee > 0 ? [{ label: 'Cleaning fee', amount: quote.cleaning_fee }] : []
  const total = quote.total

  // Resolve room
  let roomId: string | null = null, roomType: string | null = null
  const { data: rooms } = await supabase
    .from('rooms').select('id, type').eq('property_id', propertyId).eq('active', true).order('created_at').limit(1)
  if (rooms?.[0]) { roomId = rooms[0].id; roomType = rooms[0].type }

  // Guest
  const { data: g, error: gErr } = await supabase.from('guests').insert({
    full_name: fullName,
    phone: guest.phone ? String(guest.phone).trim() : null,
    email: guest.email ? String(guest.email).trim() : null,
    nationality: guest.nationality ? String(guest.nationality).trim() : null,
  }).select('id').single()
  if (gErr) return NextResponse.json({ error: 'บันทึกข้อมูลแขกไม่สำเร็จ' }, { status: 500 })

  // Ref — global SANN#####
  const ref = await nextBookingRef(supabase)

  const noteText = body.note ? `[TA: ${agent.name}] ${String(body.note)}` : `[จองผ่าน TA Portal · ${agent.name}]`
  const { data: booking, error } = await supabase.from('bookings').insert({
    booking_ref: ref,
    property_id: propertyId,
    room_id: roomId,
    room_type: roomType,
    guest_id: g.id,
    booked_at: todayStr,
    check_in_date: checkIn,
    check_out_date: checkOut,
    nights: quote.nights,
    num_guests: body.num_guests ? Number(body.num_guests) : 1,
    total_amount: total,
    // Guest pays the agent; the agent settles the net to us later. Paid online,
    // awaiting our collection on the City Ledger.
    paid_amount: total, // amount paid via agent (not yet received)
    payment_status: 'paid_online',
    booking_source: 'travel_agent',
    status: 'confirmed',
    ota_guest_name: fullName,
    internal_notes: noteText,
    rate_lines: rateLines,
    extra_fees: extraFees,
    agent_id: agent.id,
    agent_voucher_number: body.voucher_number ? String(body.voucher_number) : null,
    agent_commission_amount: null,
  }).select('id, booking_ref').single()

  if (error) {
    await supabase.from('guests').delete().eq('id', g.id)
    return NextResponse.json({ error: 'สร้างการจองไม่สำเร็จ' }, { status: 500 })
  }

  await supabase.from('staff_activity_log').insert({
    action: 'booking.create',
    target_type: 'booking',
    target_id: booking.id,
    meta: { booking_ref: booking.booking_ref, guest_name: fullName, source: 'agent_portal', agent: agent.name },
  }).then(() => null, () => null)

  // Notify the hotel inbox
  await sendHotelNotification(`การจองใหม่จาก Travel Agent · ${booking.booking_ref}`, {
    'Agent': agent.name,
    'แขก': fullName,
    'เช็กอิน': checkIn,
    'เช็กเอาต์': checkOut,
    'จำนวนคืน': quote.nights,
    'ผู้เข้าพัก': body.num_guests ? Number(body.num_guests) : 1,
    'ยอด Net': '฿' + total.toLocaleString(),
    'Voucher': body.voucher_number || '—',
    'เบอร์แขก': guest.phone || '—',
    'อีเมลแขก': guest.email || '—',
  }, {
    push: {
      topic: 'booking', title: `การจองใหม่ · ${agent.name} · ${booking.booking_ref}`,
      body: `${fullName} · ${checkIn} → ${checkOut} · ${quote.nights} คืน · ฿${total.toLocaleString()}`,
      url: `/admin/bookings/${booking.id}`, propertyId, tag: `booking-${booking.id}`,
    },
  }).catch(() => null)

  return NextResponse.json({
    ok: true,
    booking_ref: booking.booking_ref,
    nights: quote.nights,
    net_rate: Number(agent.net_rate),
    total,
  })
}
