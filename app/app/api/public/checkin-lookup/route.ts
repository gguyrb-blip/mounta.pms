// PUBLIC online check-in lookup — sannstay.com/checkin sends a guest here with
// their reservation number, and gets back the right check-in link for the
// property they booked:
//
//   hatyai   → /checkin-form/<token>, the per-booking form staff otherwise send
//              by hand. The token is created here on first use and REUSED after
//              that, so a link already in the guest's inbox keeps working.
//   thungsao → /stay?ref=…, the normal on-site self check-in flow.
//
// The reservation number is not always usable: Trip.com and Agoda show the
// guest a different number from the one we receive, so an arrival date is
// accepted in its place. The property is worked out from the booking when the
// caller does not name one — /checkin inside this app does not ask the guest
// which building they booked.
//
// SECURITY — reservation numbers are sequential (SANN00098), so the ref alone is
// guessable and cannot be the only thing standing between a stranger and another
// guest's check-in form. A name must match too, and a wrong name is reported
// exactly like a wrong ref so this endpoint never confirms that a reservation
// exists. Attempts are rate-limited per IP.
//
// A booking that has already checked in skips all of this and goes straight to
// its stay pass — there is no check-in left to do, and the codes are what the
// guest came back for. That is also why a name is no longer enough on its own
// there: reservation numbers run in sequence and an OTA listing shows the name,
// so those two together must not open a door. The phone number on the booking
// is asked for as well.
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { corsJson, preflight } from '@/lib/cors'
import { APP_URL } from '@/lib/app-url'
import { audit } from '@/lib/audit'
import { randomBytes } from 'crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function OPTIONS(req: NextRequest) { return preflight(req) }

const SLUGS = new Set(['hatyai', 'thungsao'])

// Best-effort throttle. Serverless instances don't share memory, so this slows a
// scripted sweep rather than stopping one — the name check is the real guard.
const ATTEMPTS = new Map<string, number[]>()
const WINDOW_MS = 10 * 60_000
const MAX_ATTEMPTS = 12

function tooManyAttempts(ip: string) {
  const now = Date.now()
  const recent = (ATTEMPTS.get(ip) ?? []).filter(t => now - t < WINDOW_MS)
  recent.push(now)
  ATTEMPTS.set(ip, recent)
  if (ATTEMPTS.size > 5000) ATTEMPTS.clear()   // crude ceiling on memory
  return recent.length > MAX_ATTEMPTS
}

/** Phone numbers are written every which way — +66, 0, spaces, dashes, and the
 *  same number with or without its country code. Comparing the last nine digits
 *  is what makes "+60 16-746 0720" and "016 746 0720" the same person. */
const phoneKey = (s: string) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(-9)

/** Loose match: "amira" finds "NUR AMIRA BINTI", and spacing/case never matter. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0e00-\u0e7f]/g, '')
function nameMatches(typed: string, ...candidates: (string | null | undefined)[]) {
  const t = norm(typed)
  if (t.length < 2) return false
  return candidates.some(c => {
    const n = norm(c ?? '')
    return n.length > 0 && (n.includes(t) || t.includes(n))
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const slug = String(body.property_slug ?? '').trim()
  const ref = String(body.ref ?? '').trim()
  const name = String(body.name ?? '').trim()
  const arrival = String(body.arrival_date ?? '').trim()
  const phone = String(body.phone ?? '')
  const lang = body.lang === 'en' ? 'en' : 'th'
  const m = (th: string, en: string) => (lang === 'en' ? en : th)

  // An empty slug now means "either property" rather than a bad request, so
  // callers that already send one are unaffected.
  if (slug && !SLUGS.has(slug)) return corsJson(req, { error: m('กรุณาเลือกที่พัก', 'Choose a property') }, 400)
  if (!name || (!ref && !arrival)) {
    return corsJson(req, {
      error: m('กรอกชื่อผู้จอง พร้อมหมายเลขการจองหรือวันที่เข้าพัก',
               'Enter the name it was booked under, plus your reservation number or arrival date'),
    }, 400)
  }
  if (arrival && !/^\d{4}-\d{2}-\d{2}$/.test(arrival)) {
    return corsJson(req, { error: m('รูปแบบวันที่ไม่ถูกต้อง', 'Invalid date') }, 400)
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (tooManyAttempts(ip)) {
    return corsJson(req, {
      error: m('ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่', 'Too many attempts — please wait a few minutes and try again'),
    }, 429)
  }

  const supabase = await createClient()
  const { data: props } = await supabase.from('properties')
    .select('id, slug, name').eq('active', true)
  const scope = (props ?? []).filter(p => (slug ? p.slug === slug : SLUGS.has(p.slug)))
  if (!scope.length) return corsJson(req, { error: m('ไม่พบที่พัก', 'Property not found') }, 404)

  // Today in Bangkok — a stay that already ended has no check-in left to do.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  let q = supabase.from('bookings')
    .select('id, property_id, booking_ref, ota_guest_name, check_in_date, check_out_date, checkin_form_token, status, door_code, guests(full_name, phone)')
    .in('property_id', scope.map(p => p.id))
    .not('status', 'in', '(cancelled,no_show)')
    .gte('check_out_date', today)
    .order('check_in_date', { ascending: true })
  if (ref) {
    const safe = ref.replace(/["\\]/g, '')
    q = q.or(`booking_ref.ilike."${safe}",ota_reservation_number.ilike."${safe}"`)
  } else {
    // A date matches many bookings; the name below is what narrows it, so this
    // path reads more rows than the ref path before filtering.
    q = q.eq('check_in_date', arrival).limit(40)
  }
  const { data: rows } = await (ref ? q.limit(1) : q)

  type Row = {
    id: string; property_id: string; booking_ref: string; ota_guest_name: string | null
    check_in_date: string; check_out_date: string; checkin_form_token: string | null
    status: string; door_code: string | null
    guests?: { full_name?: string; phone?: string | null } | null
  }

  // One message for "no such booking" and for "name doesn't match", on purpose.
  const notFound = () => corsJson(req, {
    error: m(
      'ไม่พบการจองที่ตรงกับข้อมูลนี้ — ตรวจสอบหมายเลขการจองและชื่อผู้จองอีกครั้ง',
      "We couldn't find a reservation matching those details — check the number and the name it was booked under",
    ),
  }, 404)

  const b = ((rows ?? []) as Row[])
    .find(r => nameMatches(name, r.guests?.full_name, r.ota_guest_name))
  if (!b) return notFound()

  const prop = scope.find(p => p.id === b.property_id)!

  /** The booking's own token, minted the first time anyone needs one. */
  async function issueToken(): Promise<string | null> {
    if (b!.checkin_form_token) return b!.checkin_form_token
    // Ref prefix keeps the link identifiable at a glance; the random tail is what
    // makes it unguessable.
    const t = `${b!.booking_ref}-${randomBytes(12).toString('hex')}`
    const { error } = await supabase.from('bookings').update({
      checkin_form_token: t,
      checkin_form_sent_at: new Date().toISOString(),
    }).eq('id', b!.id)
    return error ? null : t
  }
  const broke = () => corsJson(req, { error: m('ระบบขัดข้อง กรุณาลองใหม่', 'Something went wrong — please try again') }, 500)

  // ── Already checked in ────────────────────────────────────────────────
  //
  // There is no check-in left to do, so this goes straight to the stay pass —
  // the page holding the door code, the key box and the house rules, which is
  // the only reason a guest at this stage is here at all.
  //
  // And the pass is exactly why the name is no longer enough. Reservation
  // numbers run in sequence and an OTA listing shows the name, so the two
  // together are not what should stand between a stranger and a door code. The
  // phone number on the booking is something the guest gave us and a passer-by
  // has no way to guess.
  if ((b.status === 'checked_in' || b.status === 'checked_out') && b.door_code) {
    const { data: regs } = await supabase.from('booking_guests')
      .select('phone').eq('booking_id', b.id)
    const known = [
      b.guests?.phone,
      ...(regs ?? []).map(g => g.phone),
    ].map(p => phoneKey(String(p ?? ''))).filter(k => k.length >= 8)

    // No phone on record — an OTA that sent none, or a walk-in taken by hand —
    // so there is nothing to check against and nothing this gate could do.
    if (known.length > 0 && !known.includes(phoneKey(phone))) {
      // needs_phone tells a caller that knows about this to show the field. One
      // that does not gets a message the guest can still act on rather than a
      // dead end: they already have the link, or we can send it again.
      return corsJson(req, {
        needs_phone: true,
        error: phone
          ? m('เบอร์โทรไม่ตรงกับที่ให้ไว้ตอนจอง',
              'That phone number does not match the one on this booking')
          : m('ท่านเช็คอินแล้ว — กรุณายืนยันเบอร์โทรที่ใช้จอง เพื่อเปิดบัตรเข้าพัก หรือเปิดลิงก์เดิมที่เราส่งให้ หากหาไม่เจอทักหาเราได้เลย',
              'You have already checked in — confirm the phone number on the booking to open your stay pass, or use the link we sent you. Message us if you cannot find it.'),
      }, phone ? 403 : 401)
    }

    const token = await issueToken()
    if (!token) return broke()
    // Each property's pass is its own page: Hat Yai's is the check-in form's
    // completed screen (codes + house guide), Thungsao's is /stay/pass (bed,
    // key box, hostel rules).
    const url = prop.slug === 'thungsao'
      ? `${APP_URL}/stay/pass/${token}`
      : `${APP_URL}/checkin-form/${token}`
    await audit('checkin.link.issue', { type: 'booking', id: b.id }, {
      booking_ref: b.booking_ref, property: prop.name, destination: 'stay-pass',
      verified: known.length > 0 ? 'phone' : 'none-on-record',
    })
    return corsJson(req, {
      property: prop.name,
      booking_ref: b.booking_ref,
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      checked_in: true,
      url,
    })
  }

  // ── Still to check in ─────────────────────────────────────────────────
  if (prop.slug === 'thungsao') {
    await audit('checkin.link.issue', { type: 'booking', id: b.id }, {
      booking_ref: b.booking_ref, property: prop.name, destination: 'stay',
    })
    return corsJson(req, {
      property: prop.name,
      booking_ref: b.booking_ref,
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      url: `${APP_URL}/stay?ref=${encodeURIComponent(b.booking_ref)}`,
    })
  }

  // Hatyai: reuse the existing form token if staff already issued one, so any
  // link already sent to the guest stays valid.
  const reused = !!b.checkin_form_token
  const token = await issueToken()
  if (!token) return broke()

  await audit('checkin.link.issue', { type: 'booking', id: b.id }, {
    booking_ref: b.booking_ref, property: prop.name,
    destination: 'checkin-form', reused,
  })

  return corsJson(req, {
    property: prop.name,
    booking_ref: b.booking_ref,
    check_in_date: b.check_in_date,
    check_out_date: b.check_out_date,
    url: `${APP_URL}/checkin-form/${token}`,
  })
}
