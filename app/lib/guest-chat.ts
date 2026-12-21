// lib/guest-chat.ts — the guest ↔ desk chat, server side.
//
// One thread per booking. The guest writes from the stay pass, the desk from
// /admin/chat. Messages live in chat_messages (migration 082).
//
// WHEN IT IS OPEN
// From the check-in day to the check-out day, Bangkok calendar, and only while
// the stay has not ended. The owner's rule: the chat is for the stay, not for
// pre-arrival questions and not for after the guest has gone. Staff can read a
// closed thread but not write into it, so nothing lands on a pass that is no
// longer being looked at.
//
// LIVE UPDATES WITHOUT POLLING
// Neither side asks the server "anything new?" on a timer — that is what made
// the admin bell the largest CPU bill on the hosting plan. After a message is
// saved, the server sends a one-word ping over Supabase Realtime (broadcast),
// and the open screens re-read the thread. The ping carries no text, only
// "something changed", so a channel name that leaked would reveal nothing but
// timing. Names are HMACs of the booking id under the service key, so they
// cannot be worked out from a booking reference.
import { createHmac } from 'crypto'
import { CHAT_HOURS, chatHoursText } from '@/lib/chat-hours'
import { HOTEL_PHONE } from '@/lib/brand'

export { CHAT_HOURS }

/* eslint-disable @typescript-eslint/no-explicit-any */

export const CHAT_MAX_LEN = 1000

const ENDED = ['checked_out', 'cancelled', 'no_show']

export const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

const bangkokHour = () =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))

/** Outside desk hours the guest gets one automatic reply. */
export function isDeskHours(): boolean {
  const h = bangkokHour()
  return h >= CHAT_HOURS.from && h < CHAT_HOURS.to
}

export type ChatClosed = 'ended' | null

/**
 * Why the thread is closed, or null when it is open.
 *
 * The chat used to open on the check-in day and not a day sooner. That shut
 * out the guest with the most to ask: the one who has just filled in the
 * check-in form, days before arriving, wanting to know about parking, a late
 * arrival, or where to leave luggage. What they were given instead was a
 * WhatsApp number — an inbox no admin screen watches, so those questions left
 * no trace in the system and whoever answered was whoever happened to look.
 *
 * It closed the desk's own side too: staff could not write to a guest before
 * their arrival day either (app/api/admin/chat/[id]).
 *
 * So the only thing that closes a thread now is the stay being over —
 * checked out, cancelled, a no-show, or the check-out date behind us.
 */
export function chatClosedReason(b: { status: string; check_in_date: string; check_out_date: string }): ChatClosed {
  if (ENDED.includes(b.status)) return 'ended'
  if (bangkokToday() > b.check_out_date) return 'ended'
  return null
}

const secret = () => process.env.SUPABASE_SERVICE_ROLE_KEY || 'mt-chat'
const mac = (s: string) => createHmac('sha256', secret()).update(s).digest('hex').slice(0, 32)

/** The Realtime channel a guest's pass listens on. */
export const guestChannel = (bookingId: string) => `chat-g-${mac(`guest:${bookingId}`)}`
/** The one channel every open admin screen listens on. */
export const staffChannel = () => `chat-s-${mac('staff')}`

/**
 * Tell the open screens on `topic` that a thread changed. Never throws and
 * never blocks the message being saved: a missed ping only means the other
 * side sees the message when they next open or return to the screen.
 */
export async function ping(topic: string, payload: Record<string, unknown> = {}, event = 'chat') {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ messages: [{ topic, event, payload }] }),
      signal: AbortSignal.timeout(4000),
    })
  } catch (e) {
    console.error(`[${event}] ping failed`, e)
  }
}

/** The out-of-hours reply, in the language the guest is reading the pass in. */
export function autoReplyText(lang: string): string {
  const hours = chatHoursText()
  if (lang === 'th') return `ขอบคุณที่ติดต่อมาครับ ขณะนี้อยู่นอกเวลาทำการของเจ้าหน้าที่ (${hours} น.) เราจะตอบกลับโดยเร็วที่สุด หากเป็นเรื่องฉุกเฉิน กรุณาโทรหรือ WhatsApp ${HOTEL_PHONE}`
  if (lang === 'zh') return `感谢您的留言。现在是工作时间以外（${hours}），我们会尽快回复您。如有紧急情况，请致电或 WhatsApp ${HOTEL_PHONE}。`
  return `Thanks for your message. Our team is offline right now (desk hours ${hours}) and will reply as soon as possible. For an emergency, call or WhatsApp ${HOTEL_PHONE}.`
}

/** The booking a pass token opens, with what the chat needs to know about it. */
export async function bookingForToken(supabase: any, token: string) {
  if (!token || token.length > 80) return null
  const { data } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, status, check_in_date, check_out_date, checkin_form_token, room_id, bed_id, ota_guest_name, guests(full_name)')
    .eq('checkin_form_token', token).maybeSingle()
  return data as any
}

export const guestNameOf = (b: any) =>
  (Array.isArray(b?.guests) ? b.guests[0]?.full_name : b?.guests?.full_name) || b?.ota_guest_name || null

/** The bed or room, as the desk calls it, for the admin inbox. */
export const unitOf = (b: any) => {
  const bed = Array.isArray(b?.beds) ? b.beds[0] : b?.beds
  const room = Array.isArray(b?.rooms) ? b.rooms[0] : b?.rooms
  if (bed?.bed_code) return `เตียง ${bed.bed_code}`
  if (room) return room.key_box_number ? `ห้อง ${room.key_box_number}` : String(room.room_number ?? '')
  return null
}

/** What the admin chat reads about a booking. */
export const BOOKING_COLS = 'id, booking_ref, property_id, guest_id, status, check_in_date, check_out_date, checkin_form_token, ota_guest_name, guests(full_name), rooms(room_number, key_box_number), beds(bed_code)'

/**
 * Which properties' chats a staff member sees: all of them, unless they are
 * limited to some (staff.property_ids) and are not the owner. Deliberately
 * NOT the property picked in the admin top bar — a guest writing from one
 * house must reach the desk whichever house the phone was last looking at.
 * Null means no limit.
 */
export function chatScope(me: { role?: string; property_ids?: string[] } | null): string[] | null {
  if (!me || me.role === 'owner' || !me.property_ids?.length) return null
  return me.property_ids
}

const THAI_NATIONALITY = /^(th|tha|thai|thailand|ไทย)$/i

/**
 * The language to answer this guest in: the language of their latest line in
 * the chat, or — before they have written — Thai for a Thai national and
 * English for everyone else. Used for the desk's translations and to open the
 * quick replies in the right language.
 */
export async function guestLangOf(supabase: any, booking: { id: string; guest_id?: string | null }): Promise<string> {
  const { data: last } = await supabase.from('chat_messages').select('lang')
    .eq('booking_id', booking.id).eq('sender', 'guest').not('lang', 'is', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (last?.lang && last.lang !== 'und') return last.lang
  if (booking.guest_id) {
    const { data: g } = await supabase.from('guests').select('nationality').eq('id', booking.guest_id).maybeSingle()
    if (g?.nationality && THAI_NATIONALITY.test(String(g.nationality).trim())) return 'th'
  }
  return 'en'
}
