// GET  /api/stay/chat?token=…[&peek=1]   — this stay's thread (or just its unread count)
// POST /api/stay/chat { token, body, lang } — the guest writes to the desk
//
// Authorisation is the pass token, exactly as for /api/stay/pass/action: it is
// the booking's own secret and only ever opens that booking's thread.
//
// Reading marks the desk's lines as read by the guest. Writing pings every
// open admin screen (lib/guest-chat.ts) and buzzes every staff phone that has
// notifications on. Outside desk hours the guest also gets one automatic
// reply, at most every eight hours, so a guest writing three lines at 2am is
// not answered three times by the same robot.
import { NextRequest, NextResponse, after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  CHAT_MAX_LEN, autoReplyText, bookingForToken, chatClosedReason, guestChannel, guestNameOf,
  isDeskHours, ping, staffChannel,
} from '@/lib/guest-chat'
import { sendPush, pushText } from '@/lib/push'
import { checkAttachment, mediaLabel, mediaOf, signedLinks } from '@/lib/chat-media'
import { translate } from '@/lib/chat-translate'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

// '*' rather than a column list, so a database without migration 083 (no
// attachment columns) still reads its text chat instead of failing.
const COLS = '*'

export async function GET(req: NextRequest) {
  const token = (req.nextUrl.searchParams.get('token') ?? '').trim()
  const supabase = await createClient()
  const b = await bookingForToken(supabase, token)
  if (!b) return NextResponse.json({ error: 'not found' }, { status: 404 })

  // ?peek=1 — the unread count and the newest unread line, for the badge and
  // the "new message" bubble on the closed chat button. Marks nothing read.
  //
  // It also answers `closed` and `channel`, which used to come only from
  // /api/stay/pass. That was fine while the stay pass was the only screen with
  // the chat on it, and wrong as soon as another one needed it: the check-in
  // form's own "check-in complete" screen is where a Hat Yai guest actually
  // sits — it carries the door code, the lockbox code and the house guide —
  // and it cannot ask for a whole pass payload (door PIN issuing and all) just
  // to learn the two values the chat button needs. Both are cheap: `closed` is
  // three date comparisons, `channel` is an HMAC of the booking id.
  if (req.nextUrl.searchParams.get('peek')) {
    const { data: unread, error } = await supabase.from('chat_messages').select(COLS)
      .eq('booking_id', b.id).neq('sender', 'guest').is('read_by_guest_at', null)
      .order('created_at', { ascending: false }).limit(50)
    if (error) return NextResponse.json({ error: 'chat unavailable' }, { status: 503 })
    const top = (unread ?? [])[0] as any
    return NextResponse.json({
      closed: chatClosedReason(b),
      channel: guestChannel(b.id),
      unread: unread?.length ?? 0,
      latest: top ? { id: top.id, body: top.translation || top.body || mediaLabel(top.attachment_type, 'th'), at: top.created_at } : null,
    })
  }

  const { data, error } = await supabase.from('chat_messages').select(COLS)
    .eq('booking_id', b.id).order('created_at', { ascending: true }).limit(300)
  if (error) return NextResponse.json({ error: 'chat unavailable' }, { status: 503 })

  const unread = (data ?? []).filter((m: any) => m.sender !== 'guest' && !m.read_by_guest_at).map((m: any) => m.id)
  if (unread.length) {
    await supabase.from('chat_messages').update({ read_by_guest_at: new Date().toISOString() }).in('id', unread)
  }
  const links = await signedLinks(supabase, data ?? [])
  return NextResponse.json({
    closed: chatClosedReason(b),
    channel: guestChannel(b.id),
    messages: (data ?? []).map((m: any) => ({
      id: m.id, sender: m.sender, body: m.body, at: m.created_at, media: mediaOf(m, links),
      // The desk's line in the guest's language, when it was translated.
      translation: m.sender !== 'guest' ? m.translation ?? null : null,
    })),
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { token?: string; body?: string; lang?: string; attachment?: unknown } | null
  const token = String(body?.token ?? '').trim()
  const text = String(body?.body ?? '').replace(/\r\n/g, '\n').trim()
  const lang = body?.lang === 'en' || body?.lang === 'zh' ? body.lang : 'th'
  const m = (th: string, en: string) => (lang === 'th' ? th : en)

  if (!text && !body?.attachment) return NextResponse.json({ error: m('กรุณาพิมพ์ข้อความ', 'Please type a message') }, { status: 400 })
  if (text.length > CHAT_MAX_LEN) return NextResponse.json({ error: m(`ข้อความยาวเกิน ${CHAT_MAX_LEN} ตัวอักษร`, `Message is over ${CHAT_MAX_LEN} characters`) }, { status: 400 })

  const supabase = await createClient()
  const b = await bookingForToken(supabase, token)
  if (!b) return NextResponse.json({ error: m('ไม่พบข้อมูลการเข้าพัก', 'Stay not found') }, { status: 404 })
  if (chatClosedReason(b)) {
    return NextResponse.json({
      error: m('การเข้าพักนี้สิ้นสุดแล้ว แชทปิดแล้ว', 'This stay has ended, so the chat is closed'),
    }, { status: 410 })
  }

  // A pass link can be forwarded; keep one holder from flooding the desk.
  const tenMinAgo = new Date(Date.now() - 10 * 60_000).toISOString()
  const { count } = await supabase.from('chat_messages').select('id', { count: 'exact', head: true })
    .eq('booking_id', b.id).eq('sender', 'guest').gte('created_at', tenMinAgo)
  if ((count ?? 0) >= 20) {
    return NextResponse.json({ error: m('ส่งข้อความถี่เกินไป กรุณารอสักครู่', 'Too many messages — please wait a moment') }, { status: 429 })
  }

  let att = null
  try { att = await checkAttachment(supabase, b.id, body?.attachment) } catch {
    return NextResponse.json({ error: m('แนบไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง', 'Could not attach the file — please try again') }, { status: 400 })
  }

  const { data: saved, error } = await supabase.from('chat_messages')
    .insert({
      booking_id: b.id, property_id: b.property_id, sender: 'guest', body: text,
      ...(att ? { attachment_path: att.path, attachment_type: att.type, attachment_size: att.size } : {}),
    })
    .select('id, sender, body, created_at').single()
  if (error || !saved) return NextResponse.json({ error: m('ส่งไม่สำเร็จ ลองใหม่อีกครั้ง', 'Could not send — please try again') }, { status: 500 })

  if (!isDeskHours()) {
    const since = new Date(Date.now() - 8 * 3600_000).toISOString()
    const { count: autos } = await supabase.from('chat_messages').select('id', { count: 'exact', head: true })
      .eq('booking_id', b.id).eq('sender', 'auto').gte('created_at', since)
    if (!autos) {
      await supabase.from('chat_messages').insert({ booking_id: b.id, property_id: b.property_id, sender: 'auto', body: autoReplyText(lang) })
    }
  }

  const who = guestNameOf(b)
  await Promise.all([
    ping(staffChannel(), { booking_id: b.id }),
    ping(guestChannel(b.id)),
    sendPush({
      topic: 'chat',
      title: `💬 ${b.booking_ref}${who ? ` · ${who}` : ''}`,
      body: pushText(text || mediaLabel(att?.type, 'th')),
      url: `/admin/chat?b=${b.id}`,
      propertyId: b.property_id,
      tag: `chat-${b.id}`,
    }),
  ])

  // The desk reads Thai: translate the line once the guest has their answer.
  if (text) {
    after(async () => {
      const tr = await translate(text, 'th')
      if (!tr) return
      await supabase.from('chat_messages')
        .update({ lang: tr.lang, translation: tr.translation, translation_lang: tr.translation ? 'th' : null })
        .eq('id', saved.id)
      if (tr.translation) await ping(staffChannel(), { booking_id: b.id })
    })
  }

  return NextResponse.json({ ok: true, message: { id: saved.id, sender: saved.sender, body: saved.body, at: saved.created_at } })
}
