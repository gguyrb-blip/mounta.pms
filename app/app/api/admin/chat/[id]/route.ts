// GET  /api/admin/chat/<bookingId>          — one thread; marks the guest's lines read
// POST /api/admin/chat/<bookingId> { body } — the desk replies
//
// A reply is refused once the chat is closed (before the check-in day, after
// the check-out day, or the stay ended): the guest would never see it.
import { NextRequest, NextResponse, after } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { BOOKING_COLS, CHAT_MAX_LEN, chatClosedReason, chatScope, guestChannel, guestLangOf, guestNameOf, ping, staffChannel, unitOf } from '@/lib/guest-chat'
import { sendGuestPush, pushText } from '@/lib/push'
import { checkAttachment, mediaLabel, mediaOf, signedLinks } from '@/lib/chat-media'
import { translate } from '@/lib/chat-translate'
import { BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings').select(BOOKING_COLS).eq('id', id).maybeSingle()
  const scope = chatScope(await getCurrentStaff().catch(() => null))
  if (!b || (scope && !scope.includes((b as any).property_id))) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const { data: msgs, error } = await supabase.from('chat_messages')
    .select('*')
    .eq('booking_id', id).order('created_at', { ascending: true }).limit(500)
  if (error) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลสำหรับแชท (migration 082)' }, { status: 503 })

  await supabase.from('chat_messages').update({ read_by_staff_at: new Date().toISOString() })
    .eq('booking_id', id).eq('sender', 'guest').is('read_by_staff_at', null)

  const staffIds = [...new Set((msgs ?? []).map((m: any) => m.staff_id).filter(Boolean))]
  const { data: staff } = staffIds.length
    ? await supabase.from('staff').select('id, full_name').in('id', staffIds)
    : { data: [] as any[] }
  const nameOf = new Map((staff ?? []).map((s: any) => [s.id, s.full_name]))
  const links = await signedLinks(supabase, msgs ?? [])

  const bk = b as any
  return NextResponse.json({
    booking: {
      id: bk.id, ref: bk.booking_ref, guest: guestNameOf(bk), unit: unitOf(bk), status: bk.status,
      checkIn: bk.check_in_date, checkOut: bk.check_out_date, closed: chatClosedReason(bk),
    },
    messages: (msgs ?? []).map((m: any) => ({
      id: m.id, sender: m.sender, body: m.body, at: m.created_at,
      staff: m.staff_id ? nameOf.get(m.staff_id) ?? null : null,
      seen: !!m.read_by_guest_at,
      media: mediaOf(m, links),
      lang: m.lang ?? null,
      translation: m.translation ?? null,
      translationLang: m.translation_lang ?? null,
    })),
    guestLang: await guestLangOf(supabase, bk).catch(() => 'en'),
    info: await quickInfo(supabase, bk),
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const text = String(body?.body ?? '').replace(/\r\n/g, '\n').trim()
  if (!text && !body?.attachment) return NextResponse.json({ error: 'กรุณาพิมพ์ข้อความ' }, { status: 400 })
  if (text.length > CHAT_MAX_LEN) return NextResponse.json({ error: `ข้อความยาวเกิน ${CHAT_MAX_LEN} ตัวอักษร` }, { status: 400 })

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings').select(BOOKING_COLS).eq('id', id).maybeSingle()
  const me = await getCurrentStaff().catch(() => null)
  const scope = chatScope(me)
  if (!b || (scope && !scope.includes((b as any).property_id))) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  const bk = b as any
  if (chatClosedReason(bk)) {
    return NextResponse.json({ error: 'การเข้าพักนี้สิ้นสุดแล้ว แชทปิดแล้ว' }, { status: 410 })
  }

  let att = null
  try { att = await checkAttachment(supabase, bk.id, body?.attachment) } catch {
    return NextResponse.json({ error: 'แนบไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง' }, { status: 400 })
  }
  const { data: saved, error } = await supabase.from('chat_messages').insert({
    booking_id: bk.id, property_id: bk.property_id, sender: 'staff', staff_id: me?.id ?? null, body: text,
    ...(att ? { attachment_path: att.path, attachment_type: att.type, attachment_size: att.size } : {}),
  }).select('id').single()
  if (error || !saved) return NextResponse.json({ error: `ส่งไม่สำเร็จ: ${error?.message ?? 'no row'}` }, { status: 500 })

  // The desk has now answered, so whatever the guest wrote counts as read.
  await supabase.from('chat_messages').update({ read_by_staff_at: new Date().toISOString() })
    .eq('booking_id', bk.id).eq('sender', 'guest').is('read_by_staff_at', null)

  const pushGuest = (body: string) => bk.checkin_form_token
    ? sendGuestPush(bk.id, { title: `${BRAND_NAME}`, body: pushText(body), url: `/stay/pass/${bk.checkin_form_token}?chat=1`, tag: 'mt-chat' })
    : Promise.resolve(0)

  await Promise.all([ping(guestChannel(bk.id)), ping(staffChannel(), { booking_id: bk.id })])

  if (text) {
    // Into the guest's language, then the lock-screen notification in it too.
    // After the response, so the desk is not kept waiting on the translation.
    after(async () => {
      // The desk may pick the language on the thread ("none" = send Thai as
      // is); otherwise it is the guest's own (lib/guest-chat.ts guestLangOf).
      const asked = String(body?.target ?? 'auto')
      const target = asked === 'none' ? 'th'
        : /^[a-z]{2}$/.test(asked) ? asked
        : await guestLangOf(supabase, bk).catch(() => 'en')
      const tr = target === 'th' ? null : await translate(text, target)
      if (tr) {
        await supabase.from('chat_messages')
          .update({ lang: tr.lang, translation: tr.translation, translation_lang: tr.translation ? target : null })
          .eq('id', saved.id)
        if (tr.translation) await Promise.all([ping(guestChannel(bk.id)), ping(staffChannel(), { booking_id: bk.id })])
      }
      await pushGuest(tr?.translation || text)
    })
  } else {
    await pushGuest(mediaLabel(att?.type, 'en'))
  }

  return NextResponse.json({ ok: true, guest: guestNameOf(bk) })
}

/** What the quick replies fill in: Wi-Fi, times, the door code, the house. */
async function quickInfo(supabase: any, bk: any) {
  const [{ data: prop }, { data: code }] = await Promise.all([
    supabase.from('properties').select('name, check_in_time, check_out_time, wifi_name, wifi_password').eq('id', bk.property_id).maybeSingle(),
    supabase.from('bookings').select('door_code').eq('id', bk.id).maybeSingle(),
  ])
  return {
    property: String(prop?.name ?? `${BRAND_NAME}`).split(' - ')[0],
    checkIn: String(prop?.check_in_time ?? '15:00').slice(0, 5),
    checkOut: String(prop?.check_out_time ?? '11:00').slice(0, 5),
    checkOutDate: bk.check_out_date,
    wifiName: prop?.wifi_name ?? null,
    wifiPassword: prop?.wifi_password ?? null,
    doorCode: code?.door_code ?? null,
  }
}
