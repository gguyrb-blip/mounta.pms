// lib/checkin-email.ts — the email that carries a guest's door code, key boxes
// and Stay Pass link, for one booking (and the party booked with it).
//
// Two ways out: the admin's "ส่งอีเมลเช็คอิน" button (any time, on demand) and
// the online check-in form, the moment it finishes and the door code is issued.
// The form used to tell only the hotel inbox, so a guest who checked in online
// had their code on one screen and nowhere else (SANN00786, 28 Oct 2026).
//
// Deliberately NOT a check-in: it sends what is already true. It will not mint
// a door code, will not move the booking to checked_in, and refuses when there
// is nothing to send — a check-in email with no code and no key box is a worse
// answer than being told to issue the code first.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { roomTypeLabel } from '@/lib/room-type'
import { buildStayInfo } from '@/lib/stay-info'
import { sendCheckinCompleteEmail } from '@/lib/email-guest'
import { recordGuestEmail } from '@/lib/email-log'
import { ensureStayToken } from '@/lib/stay-pass-token'
import { APP_URL } from '@/lib/app-url'

const SELECT = 'id, booking_ref, property_id, room_id, bed_id, door_code, door_pin_expires_at, ' +
  'ttlock_passcode_id, check_in_date, check_out_date, status, guest_id, num_guests, lang'

// Selecting through a string constant loses the generated row type, so the
// shape is stated here rather than scattered as casts at every use.
interface Row {
  id: string; booking_ref: string; property_id: string
  room_id: string | null; bed_id: string | null
  door_code: string | null; door_pin_expires_at: string | null
  ttlock_passcode_id: string | null
  check_in_date: string; check_out_date: string
  status: string; guest_id: string | null; num_guests: number | null
  lang: 'th' | 'en' | null
}

export type CheckinEmailResult =
  | { ok: true; to: string; lang: 'th' | 'en'; bookings: number; boxes: number; doorCode: boolean; bookingRef: string }
  | { ok: false; status: number; error: string }

export async function sendCheckinEmail(
  supabase: any,
  bookingId: string,
  opts: { email?: string | null; lang?: string | null; sentBy?: string | null } = {},
): Promise<CheckinEmailResult> {
  const { data: primaryRow } = await supabase.from('bookings').select(SELECT).eq('id', bookingId).maybeSingle()
  if (!primaryRow) return { ok: false, status: 404, error: 'ไม่พบการจอง' }
  const primary = primaryRow as unknown as Row
  if (primary.status === 'cancelled') {
    return { ok: false, status: 400, error: 'การจองนี้ถูกยกเลิกแล้ว' }
  }

  // A party booked together shares one email, exactly as the self check-in
  // sends it: same guest, same dates, so every key box in the group is listed
  // once and the guest is not made to open four letters for four beds.
  const { data: groupRows } = await supabase.from('bookings').select(SELECT)
    .eq('property_id', primary.property_id)
    .eq('guest_id', primary.guest_id)
    .eq('check_in_date', primary.check_in_date)
    .eq('check_out_date', primary.check_out_date)
    .not('status', 'eq', 'cancelled')
  const group = ((groupRows?.length ? groupRows : [primary]) as unknown as Row[])
    .sort((a, b) => (a.id === bookingId ? -1 : b.id === bookingId ? 1 : 0))

  const { data: g } = primary.guest_id
    ? await supabase.from('guests').select('full_name, email').eq('id', primary.guest_id).maybeSingle()
    : { data: null }
  // Staff may type an address for a guest whose record has none yet.
  const to = String(opts.email ?? '').trim() || g?.email || ''
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return { ok: false, status: 400, error: 'ไม่มีอีเมลผู้เข้าพัก — กรอกอีเมลในข้อมูลผู้เข้าพักก่อน' }
  }
  if (to !== g?.email && primary.guest_id) {
    await supabase.from('guests').update({ email: to }).eq('id', primary.guest_id)
  }

  const lang: 'th' | 'en' = opts.lang === 'en' ? 'en' : opts.lang === 'th' ? 'th' : (primary.lang ?? 'th')

  const { data: prop } = await supabase.from('properties')
    .select('*').eq('id', primary.property_id).maybeSingle()

  // Key boxes for the whole party, each tagged with who sleeps there — the
  // guest finds their own by looking for their name, so the name travels with
  // the box, the same rule the self check-in uses.
  const infos: Awaited<ReturnType<typeof buildStayInfo>>[] = []
  for (const b of group) infos.push(await buildStayInfo(supabase, b, lang))
  const { data: bgRows } = await supabase.from('booking_guests')
    .select('booking_id, full_name').in('booking_id', group.map(b => b.id)).eq('guest_index', 1)
  const nameFor = (id: string): string | null =>
    (bgRows ?? []).find((r: any) => r.booking_id === id)?.full_name ?? null

  const boxes = group
    .map((b, i) => ({ box: infos[i].keyBox, guest: nameFor(b.id) }))
    .filter((x): x is { box: { number: string; code: string | null }; guest: string | null } => !!x.box)
    .sort((a, b) => {
      const byName = (a.guest ?? '').localeCompare(b.guest ?? '', 'th')
      if (byName !== 0) return byName
      const na = Number(a.box.number), nb = Number(b.box.number)
      return !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : a.box.number.localeCompare(b.box.number)
    })
    .map(x => x.box)

  const doorCode = group.find(b => b.door_code)?.door_code ?? null
  if (!doorCode && !boxes.length) {
    return { ok: false, status: 400, error: 'ยังไม่มีรหัสประตูและไม่มีกล่องกุญแจ — กดออกรหัสประตู (🔑) ก่อน แล้วค่อยส่งอีเมลนี้' }
  }

  const passToken = await ensureStayToken(supabase, primary.id)

  const r = await sendCheckinCompleteEmail({
    to, lang,
    guestName: g?.full_name || 'Guest',
    bookingRef: primary.booking_ref,
    propertyName: prop?.name ?? null,
    roomType: await roomTypeLabel(supabase, group.map(b => b.id), lang).catch(() => null),
    unitLabel: infos[0].unitLabel,
    doorCode,
    keyBoxes: boxes,
    checkOut: primary.check_out_date,
    checkOutTime: prop?.check_out_time ?? null,
    checkInTime: prop?.check_in_time ?? null,
    // A code with no TTLock id behind it is one a human still has to program.
    pinProvisional: !!doorCode && !group.some(b => b.ttlock_passcode_id),
    // Hat Yai keeps ONE page for the guest — the check-in form's own
    // completed screen, which carries the codes AND the house guide. The
    // /stay/pass page stays the Thungsao pass: a dorm guest has a bed, a
    // locker and house rules to read, and no house guide to speak of.
    passUrl: passToken
      ? `${APP_URL}${prop?.property_type === 'house' ? '/checkin-form' : '/stay/pass'}/${passToken}`
      : null,
    wifiName: prop?.wifi_name ?? null,
    wifiPassword: prop?.wifi_password ?? null,
    items: infos[0].items,
    // Thungsao beds and rooms can be moved after this goes out; the pass is
    // what always names the right one. Hat Yai is one house, nothing moves.
    unitInPass: prop?.slug === 'thungsao',
    boxStep: infos[0].boxStep,
  })

  // Recorded before the early returns, so a refused send leaves a row saying so
  // rather than leaving staff to guess whether it went.
  await recordGuestEmail(supabase, group.map(b => b.id), 'checkin_complete', to, r, opts.sentBy ?? null)

  const res = r as { skipped?: boolean; ok?: boolean }
  if (res.skipped) return { ok: false, status: 503, error: 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' }
  if (res.ok === false) return { ok: false, status: 502, error: 'ส่งอีเมลไม่สำเร็จ' }

  return { ok: true, to, lang, bookings: group.length, boxes: boxes.length, doorCode: !!doorCode, bookingRef: primary.booking_ref }
}
