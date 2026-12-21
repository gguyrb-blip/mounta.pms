// lib/room-type.ts — what the guest booked, in the words of the booking page.
//
// Guest emails used to say the dates and the price but not WHAT was bought: a
// guest holding two confirmations, or one checking that the right thing went
// through, could not tell a dorm bed from a private room. This names it the
// way /book and /stay do — the room's own name ("Male Dormitory Room",
// "Double Room"), with the male-only note in the guest's language and, for a
// party, how many of each.
//
// Deliberately NOT the bed or room number: those can still change before
// arrival, which is why the check-in email sends guests to their stay pass for
// them. The type does not change.
/* eslint-disable @typescript-eslint/no-explicit-any */

type Lang = 'th' | 'en' | 'zh'

const isMaleOnly = (name: string) => /\bmale\b/i.test(name) && !/female/i.test(name)
const MALE_ONLY: Record<Lang, string> = { th: 'ห้องรวมผู้ชายเท่านั้น', en: 'Male only', zh: '仅限男性' }
const BED: Record<Lang, (n: number) => string> = {
  th: n => `${n} เตียง`, en: n => `${n} bed${n === 1 ? '' : 's'}`, zh: n => `${n} 个床位`,
}
const ROOM: Record<Lang, (n: number) => string> = {
  th: n => `${n} ห้อง`, en: n => `${n} rooms`, zh: n => `${n} 间`,
}

/**
 * "Male Dormitory Room (ห้องรวมผู้ชายเท่านั้น) · 2 เตียง" for the bookings given
 * (one reference can cover several beds). Null when none of them has a room yet.
 */
export async function roomTypeLabel(supabase: any, bookingIds: string[], lang: Lang | string | null | undefined = 'th'): Promise<string | null> {
  const L: Lang = lang === 'en' || lang === 'zh' ? lang : 'th'
  if (!bookingIds.length) return null
  const { data } = await supabase.from('bookings').select('id, bed_id, rooms(room_number)').in('id', bookingIds)
  const groups = new Map<string, { beds: number; rooms: number }>()
  for (const b of (data ?? []) as any[]) {
    const name = String(b.rooms?.room_number ?? '').trim()
    if (!name) continue
    const g = groups.get(name) ?? { beds: 0, rooms: 0 }
    if (b.bed_id) g.beds++; else g.rooms++
    groups.set(name, g)
  }
  if (!groups.size) return null
  return [...groups.entries()].map(([name, g]) => {
    const label = isMaleOnly(name) ? `${name} (${MALE_ONLY[L]})` : name
    const count = g.beds > 1 ? BED[L](g.beds) : g.rooms > 1 ? ROOM[L](g.rooms) : ''
    return count ? `${label} · ${count}` : label
  }).join(' + ')
}
