// lib/marketing — who a campaign goes to, and the rules about who it must not.
//
// The segments are not arbitrary. The 11.11 voucher buys a bed in the ten-bed
// room, so the list that matters is people who have slept in that room: they
// know what they would be buying, and the price lands against a memory rather
// than a photograph. Measured on the real data: 301 past guests are reachable,
// 192 of them have taken a dorm bed, and only 40 have stayed more than once.
//
// WHO IS EXCLUDED, ALWAYS
//
//   · OTA relay addresses (xxx@guest.booking.com and friends). Marketing to
//     those breaks the channel's terms, and the relay drops anything that is
//     not about the booking anyway.
//   · Anyone in email_optouts — unsubscribes, hard bounces and spam
//     complaints alike. A bounce is not a refusal, but mailing a dead address
//     again costs sender reputation on the domain that also carries booking
//     confirmations and voucher codes. That is not a trade worth making for
//     one more recipient.
//   · Anybody who never actually stayed. A cancelled booking is not a guest.
/* eslint-disable @typescript-eslint/no-explicit-any */

export const SEGMENTS = {
  dorm: {
    key: 'dorm',
    th: 'เคยนอนเตียงดอร์ม',
    en: 'Stayed in the dormitory',
    why: 'ตรงกับของที่ขาย — เขารู้แล้วว่าเตียงเป็นยังไง',
  },
  thungsao: {
    key: 'thungsao',
    th: 'เคยพักที่ทุ่งเสา',
    en: 'Stayed at Thung Sao',
    why: 'รวมคนที่พักห้องส่วนตัวด้วย',
  },
  repeat: {
    key: 'repeat',
    th: 'ลูกค้าประจำ (2 ครั้งขึ้นไป)',
    en: 'Stayed more than once',
    why: 'กลุ่มที่ชอบเราอยู่แล้ว แต่เล็กมาก',
  },
  all: {
    key: 'all',
    th: 'ทุกคนที่เคยเข้าพัก',
    en: 'Everyone who has stayed',
    why: 'กว้างที่สุด รวมคนที่ไม่เคยนอนดอร์ม',
  },
} as const

export type SegmentKey = keyof typeof SEGMENTS

export interface Candidate {
  guestId: string
  email: string
  name: string | null
}

const OTA_RELAY = /airbnb|booking\.com|guest\.booking|trip\.com|expedia|agoda/i
const mailOk = (v: unknown) =>
  typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())

/** Every row, not just the first thousand. */
async function all(supabase: any, table: string, select: string) {
  const out: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from(table).select(select).range(from, from + 999)
    out.push(...(data ?? []))
    if ((data ?? []).length < 1000) return out
  }
}

/**
 * The people a segment resolves to, right now.
 *
 * De-duplicated by address, because one person can hold several guest rows —
 * `guests` is one row per PERSON per registration, and a repeat visitor has
 * one for each stay. Sending the same promotion twice to the same inbox is
 * the fastest way to be marked as spam by somebody who was interested.
 */
export async function audienceFor(supabase: any, segment: SegmentKey): Promise<Candidate[]> {
  const [guests, bookings, props, beds, optouts] = await Promise.all([
    all(supabase, 'guests', 'id, email, full_name'),
    all(supabase, 'bookings', 'guest_id, bed_id, property_id, status'),
    all(supabase, 'properties', 'id, name, slug'),
    all(supabase, 'beds', 'id'),
    all(supabase, 'email_optouts', 'email'),
  ])

  const blocked = new Set((optouts ?? []).map((o: any) => String(o.email).trim().toLowerCase()))
  const bedIds = new Set((beds ?? []).map((b: any) => b.id))
  const thungsao = (props ?? []).find((p: any) => /thungsao/i.test(p.slug || p.name))?.id

  // Only stays that happened. 'confirmed' is a booking, not a guest.
  const STAYED = new Set(['checked_out', 'checked_in'])
  const byGuest = new Map<string, any[]>()
  for (const b of bookings ?? []) {
    if (!b.guest_id || !STAYED.has(b.status)) continue
    byGuest.set(b.guest_id, [...(byGuest.get(b.guest_id) ?? []), b])
  }

  const seen = new Map<string, Candidate>()
  for (const g of guests ?? []) {
    const stays = byGuest.get(g.id)
    if (!stays?.length) continue
    if (!mailOk(g.email)) continue
    const email = String(g.email).trim().toLowerCase()
    if (OTA_RELAY.test(email) || blocked.has(email) || seen.has(email)) continue

    const dorm = stays.some(b => b.bed_id && bedIds.has(b.bed_id))
    const keep =
      segment === 'dorm'     ? dorm
      : segment === 'thungsao' ? stays.some(b => b.property_id === thungsao)
      : segment === 'repeat'   ? stays.length >= 2
      : true
    if (!keep) continue

    seen.set(email, { guestId: g.id, email, name: g.full_name ?? null })
  }
  return [...seen.values()]
}

/** What each segment would reach today — for the screen, before committing. */
export async function segmentCounts(supabase: any): Promise<Record<SegmentKey, number>> {
  const keys = Object.keys(SEGMENTS) as SegmentKey[]
  const counts = await Promise.all(keys.map(k => audienceFor(supabase, k).then(a => a.length)))
  return Object.fromEntries(keys.map((k, i) => [k, counts[i]])) as Record<SegmentKey, number>
}

/**
 * How many may go out today.
 *
 * Resend's free plan stops at 100 a day, and a send that trips the limit
 * half-way leaves a campaign in a state nobody can read: some delivered, some
 * silently refused, no record of which. So the batch is OUR limit, applied
 * before the provider's, and the screen says how many are left.
 */
export const DAILY_CAP = Number(process.env.MARKETING_DAILY_CAP ?? 100)

/**
 * How long an address is left alone after a marketing email.
 *
 * The segments overlap — `dorm` and `repeat` shared 39 of 193 people — and
 * de-duplicating inside one audience does not stop the same person being
 * mailed by the next campaign an hour later. Eleven people received the 11.11
 * email twice on 10 Nov 2026 before this existed.
 *
 * A window rather than "ever", so that next month's campaign is not silently
 * suppressed for everybody who was mailed this month. Seven days is long
 * enough to cover a send spread over several days and short enough that a
 * genuine new promotion gets through.
 */
export const RECENT_DAYS = Number(process.env.MARKETING_RECENT_DAYS ?? 7)
