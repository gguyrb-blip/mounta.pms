// GET /api/admin/notifications?property_id=… — what the bell knows.
// POST /api/admin/notifications { ids } — clear alerts from it (bottom of file).
//
// Two lists, because they are answered differently.
//
// ALERTS are conditions, computed now: a guest arriving today with no door
// code, an OTA email nobody could read, linen that has been at the laundry too
// long. They stay until the thing is fixed, and a number on the bell counts
// them. A feed cannot do this — the event that would announce "no door code"
// never happens, which is exactly the problem.
//
// ACTIVITY is the log: bookings made, rooms cleaned, linen sent. Already
// recorded by forty-odd routes through lib/audit, so this only reads it back.
// It carries no badge: it is for glancing at, not for working through.
//
// Both are scoped to the property chosen in the top bar. staff_activity_log
// has no property column — it records what was touched, not where — so booking
// events are placed by looking their bookings up.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { pendingMoveNotices } from '@/lib/move-notice'
import { BELL_LOG_ACTIONS } from '@/lib/bell-actions'
import { staffChannel } from '@/lib/guest-chat'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const shift = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The log action that records an alert cleared from the bell. */
const DISMISS = 'notification.dismiss'

type Severity = 'urgent' | 'warn'

interface Alert {
  id: string
  severity: Severity
  title: string
  detail: string
  href: string | null
  at: string | null
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  const supabase = await createClient()
  const propertyId = req.nextUrl.searchParams.get('property_id') || null
  const today = bangkokToday()

  const bookingHref = (id: string) => `/admin/bookings/${id}`
  const alerts: Alert[] = []

  // ── Arrivals today ────────────────────────────────────────────────────
  // One read answers two alerts: no door code to open the door with, and no
  // check-in form behind them, which is the TM.30 record.
  let arrivalsQ = supabase.from('bookings')
    .select('id, booking_ref, property_id, status, door_code, checkin_form_completed_at, ota_guest_name, guests(full_name)')
    .eq('check_in_date', today)
    .in('status', ['confirmed', 'checked_in'])
  if (propertyId) arrivalsQ = arrivalsQ.eq('property_id', propertyId)
  const { data: arrivals } = await arrivalsQ

  const nameOf = (b: any) =>
    (Array.isArray(b.guests) ? b.guests[0]?.full_name : b.guests?.full_name) || b.ota_guest_name || '—'

  for (const b of (arrivals ?? []) as any[]) {
    if (!b.door_code) {
      alerts.push({
        id: `no_code:${b.id}`, severity: 'urgent',
        title: `ยังไม่มีรหัสประตู · ${b.booking_ref}`,
        detail: `${nameOf(b)} เข้าพักวันนี้ — แขกจะเปิดประตูไม่ได้`,
        href: bookingHref(b.id), at: null,
      })
    }
    if (!b.checkin_form_completed_at && b.status === 'confirmed') {
      alerts.push({
        id: `no_form:${b.id}`, severity: 'warn',
        title: `ยังไม่ได้กรอกฟอร์มเช็คอิน · ${b.booking_ref}`,
        detail: `${nameOf(b)} เข้าพักวันนี้ — ยังไม่มีข้อมูลสำหรับ ตม.30`,
        href: bookingHref(b.id), at: null,
      })
    }
  }

  // ── Linen still at the laundry ────────────────────────────────────────
  // Two nights is the normal turnaround; the /laundry screen draws the same
  // line, and past it somebody has to ring them rather than wait another day.
  let lq = supabase.from('laundry_batches')
    .select('id, property_id, vendor, sent_date, properties(name)')
    .is('returned_date', null)
    .lte('sent_date', shift(today, -2))
  if (propertyId) lq = lq.eq('property_id', propertyId)
  const { data: lateLinen } = await lq
  for (const b of (lateLinen ?? []) as any[]) {
    const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${b.sent_date}T00:00:00Z`)) / 86_400_000)
    alerts.push({
      id: `laundry:${b.id}`, severity: 'warn',
      title: `ผ้ายังไม่กลับจากโรงซัก ${days} วัน`,
      detail: `ส่งเมื่อ ${b.sent_date}${b.properties?.name ? ` · ${b.properties.name}` : ''}`,
      href: '/admin/housekeeping/laundry', at: null,
    })
  }

  // ── Recent log rows, read once and used by both lists ─────────────────
  const { data: logRows } = await supabase.from('staff_activity_log')
    .select('id, action, target_type, target_id, meta, staff_email, created_at')
    // Only the actions an alert is built from, and no older than the longest
    // window below (seven days).
    .in('action', [...BELL_LOG_ACTIONS])
    .gte('created_at', `${shift(today, -7)}T00:00:00+07:00`)
    .order('created_at', { ascending: false })
    .limit(400)
  const log = (logRows ?? []) as any[]

  // Which property each booking event belongs to. One lookup for the whole
  // batch rather than one per row.
  const bookingIds = [...new Set(log
    .filter(r => r.target_type === 'booking' && r.target_id)
    .map(r => String(r.target_id)))]
  const { data: bRows } = bookingIds.length
    ? await supabase.from('bookings').select('id, booking_ref, property_id').in('id', bookingIds)
    : { data: [] as any[] }
  const byBooking = new Map((bRows ?? []).map((b: any) => [b.id, b]))

  /** A row belongs here when it is this property's, or belongs to no property
   *  at all — an unreadable OTA email has no booking yet, and hiding it behind
   *  a property filter is how it would go unnoticed for a second time. */
  const inScope = (r: any) => {
    if (!propertyId) return true
    if (r.target_type === 'booking' && r.target_id) {
      const b = byBooking.get(String(r.target_id))
      return !b || b.property_id === propertyId
    }
    if (r.target_type === 'property' && r.target_id) return r.target_id === propertyId
    const metaProp = r.meta?.property_id
    if (typeof metaProp === 'string') return metaProp === propertyId
    return true
  }

  const scoped = log.filter(inScope)
  const since = (n: number) => `${shift(today, -n)}T00:00:00+07:00`

  // ── An OTA email nobody could read ────────────────────────────────────
  // The dearest of these: a reservation exists on the platform and not here,
  // so the room stays on sale and is sold twice.
  for (const r of scoped.filter(r => r.action === 'booking.inbound.skipped' && r.created_at >= since(7))) {
    alerts.push({
      id: `inbound:${r.id}`, severity: 'urgent',
      title: 'อีเมล OTA ที่ระบบอ่านไม่ออก',
      detail: `${r.meta?.ota ?? 'OTA'} · ${r.meta?.reason ?? 'ต้องเปิดอีเมลตรวจเอง'}`,
      href: '/admin/activity-log', at: r.created_at,
    })
  }

  // ── Door codes that refused to be written or wiped ────────────────────
  for (const r of scoped.filter(r => r.action === 'booking.door_code.revoke_failed' && r.created_at >= since(7))) {
    const b = byBooking.get(String(r.target_id))
    alerts.push({
      id: `revoke:${r.id}`, severity: 'urgent',
      title: `ลบรหัสประตูไม่สำเร็จ${b ? ` · ${b.booking_ref}` : ''}`,
      detail: 'รหัสเก่ายังเปิดประตูได้ — ต้องลบใน TTLock เอง',
      href: b ? bookingHref(b.id) : '/admin/activity-log', at: r.created_at,
    })
  }

  // ── What guests asked for from their own stay pass ────────────────────
  // Logged since the pass existed and read by nobody: housekeeping was never
  // told, because telling them was this bell's job and the bell did nothing.
  for (const r of scoped.filter(r => r.action === 'stay.request' && r.created_at >= since(1))) {
    // Housekeeping pressed ✓ on /clean — the towels went up, nobody need act.
    if (r.meta?.done_at || r.meta?.dismissed_at) continue
    const kind = String(r.meta?.kind ?? '')
    if (kind === 'checkout') continue    // counted below as a self check-out
    const b = byBooking.get(String(r.target_id))
    alerts.push({
      id: `req:${r.id}`, severity: 'warn',
      title: kind === 'cleaning' ? 'ลูกค้าขอทำความสะอาดห้อง' : 'ลูกค้าขอเปลี่ยนผ้าเช็ดตัว',
      detail: `${r.meta?.unit ?? ''}${b ? ` · ${b.booking_ref}` : ''}`.trim() || 'จาก Stay Pass',
      href: b ? bookingHref(b.id) : '/admin/room-board', at: r.created_at,
    })
  }

  for (const r of scoped.filter(r => r.action === 'stay.self_checkout' && r.created_at >= since(1))) {
    const b = byBooking.get(String(r.target_id))
    alerts.push({
      id: `out:${r.id}`, severity: 'warn',
      title: 'ลูกค้าแจ้งเช็คเอาต์เอง',
      detail: `${r.meta?.unit ?? ''}${b ? ` · ${b.booking_ref}` : ''}`.trim() || 'ห้องว่างแล้ว',
      href: b ? bookingHref(b.id) : '/admin/room-board', at: r.created_at,
    })
  }

  // ── What the housekeeper found on the round ───────────────────────────
  // /clean used to be a one-way street: a guest's request pushed to her
  // phone, and nothing she did came back. A unit she cannot clean is the
  // sharpest of these — it is off sale until someone fixes it, so it is the
  // only housekeeping row rated urgent.
  for (const r of scoped.filter(r => r.action === 'clean.room.maintenance' && r.created_at >= since(7))) {
    alerts.push({
      id: `oos:${r.id}`, severity: 'urgent',
      title: `${r.meta?.unit ?? 'ห้อง'} ใช้ไม่ได้ ต้องซ่อม`,
      detail: [r.meta?.property, r.meta?.notes, r.meta?.housekeeper ? `แจ้งโดย ${r.meta.housekeeper}` : null]
        .filter(Boolean).join(' · ') || 'แม่บ้านกดไว้จากหน้างาน',
      href: '/admin/housekeeping', at: r.created_at,
    })
  }

  for (const r of scoped.filter(r => r.action === 'clean.supply.report' && r.created_at >= since(3))) {
    alerts.push({
      id: `supply:${r.id}`, severity: 'warn',
      title: 'แม่บ้านส่งรายงานของใช้',
      detail: [r.meta?.property, r.meta?.housekeeper, r.meta?.lines ? `${r.meta.lines} รายการ` : null]
        .filter(Boolean).join(' · ') || 'เปิดดูในหน้าแม่บ้าน',
      href: '/admin/housekeeping', at: r.created_at,
    })
  }

  // ── Things guests left behind ─────────────────────────────────────────
  // Read from lost_items rather than from the log, so the alert disappears by
  // itself the moment somebody marks the item collected — a cleared alert
  // that comes back tomorrow is how a badge stops being believed.
  try {
    let lq = supabase.from('lost_items')
      .select('id, item, found_on, found_place, stored_at, found_by, property_id')
      .eq('status', 'stored').order('found_on', { ascending: false }).limit(100)
    if (propertyId) lq = lq.eq('property_id', propertyId)
    const { data: lost } = await lq
    const held = (r: any) => Math.round((Date.parse(today) - Date.parse(r.found_on)) / 86_400_000)

    for (const r of (lost ?? []).filter((r: any) => r.found_on >= shift(today, -3))) {
      alerts.push({
        id: `lost:${r.id}`, severity: 'warn',
        title: `Lost & Found · ${r.item}`,
        detail: [r.found_place, r.stored_at ? `เก็บไว้ที่ ${r.stored_at}` : null, r.found_by]
          .filter(Boolean).join(' · ') || 'ยังไม่มีคนมารับ',
        href: '/admin/lost-found', at: `${r.found_on}T09:00:00+07:00`,
      })
    }

    // One line for the whole backlog, not one per charger: this is a single
    // decision — keep, donate or throw — taken over a drawer, not over an item.
    const stale = (lost ?? []).filter((r: any) => held(r) >= 30)
    if (stale.length) {
      alerts.push({
        id: `lost_stale:${stale.length}`, severity: 'warn',
        title: `Lost & Found ค้างเกิน 30 วัน · ${stale.length} ชิ้น`,
        detail: stale.slice(0, 3).map((r: any) => r.item).join(', ')
          + (stale.length > 3 ? ` และอีก ${stale.length - 3}` : ''),
        href: '/admin/lost-found', at: null,
      })
    }
  } catch { /* migration 087 not run yet — the rest of the bell still works */ }

  // ── Moved after being told their bed ──────────────────────────────────
  // SANN00674 was moved after check-in and slept in the bed the email named.
  // Urgent while the guest is in the building: they are heading for the
  // wrong bed tonight.
  {
    const moves = await pendingMoveNotices(supabase)
    const { data: mb } = moves.length
      ? await supabase.from('bookings').select('id, property_id, status').in('id', moves.map(m => m.bookingId))
      : { data: [] as any[] }
    for (const mv of moves) {
      const b = (mb ?? []).find((x: any) => x.id === mv.bookingId)
      if (!b || (propertyId && b.property_id !== propertyId)) continue
      alerts.push({
        id: `moved:${mv.bookingId}:${mv.at}`,
        severity: b.status === 'checked_in' ? 'urgent' : 'warn',
        title: `ย้ายห้อง/เตียงแล้ว ยังไม่ได้แจ้งลูกค้า${mv.bookingRef ? ` · ${mv.bookingRef}` : ''}`,
        detail: `${mv.from} → ${mv.to} — ลูกค้ายังถือเลขเดิมอยู่ กดส่งอีเมลเช็คอินใหม่ หรือแจ้งทาง LINE`,
        href: bookingHref(mv.bookingId), at: mv.at,
      })
    }
  }

  // ── Nights that were never closed ─────────────────────────────────────
  // The room charge is posted by the night audit. A night nobody closed leaves
  // the folio short, and a stay can check out clean owing for it — which has
  // happened, four times, before the posting gate was added.
  const auditFrom = shift(today, -7)
  let stayQ = supabase.from('bookings')
    .select('id, property_id, check_in_date, check_out_date')
    .not('status', 'in', '(cancelled,no_show,pending)')
    .lt('check_in_date', today)
    .gt('check_out_date', auditFrom)
  if (propertyId) stayQ = stayQ.eq('property_id', propertyId)
  const { data: stays } = await stayQ
  const nights = new Map<string, string[]>()      // night → booking ids in house
  for (const b of (stays ?? []) as any[]) {
    for (let d = b.check_in_date > auditFrom ? b.check_in_date : auditFrom; d < b.check_out_date && d < today; d = shift(d, 1)) {
      if (!nights.has(d)) nights.set(d, [])
      nights.get(d)!.push(b.id)
    }
  }
  if (nights.size) {
    const { data: posted } = await supabase.from('folio_transactions')
      .select('booking_id, ref')
      .in('ref', [...nights.keys()].map(d => `room:${d}`))
    const postedBy = new Map<string, Set<string>>()
    for (const t of (posted ?? []) as any[]) {
      const d = String(t.ref).slice(5)
      if (!postedBy.has(d)) postedBy.set(d, new Set())
      postedBy.get(d)!.add(t.booking_id)
    }
    for (const [night, ids] of [...nights].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
      const done = postedBy.get(night) ?? new Set()
      const missing = ids.filter(id => !done.has(id)).length
      if (!missing) continue
      alerts.push({
        id: `audit:${night}`, severity: 'warn',
        title: `ยังไม่ได้ปิดรอบคืน ${night}`,
        detail: `${missing} การจองยังไม่ถูกลงค่าห้อง`,
        href: `/admin/night-audit?date=${night}`, at: null,
      })
    }
  }

  // ── Pages that broke in a guest's browser ──
  //
  // Grouped by signature, not listed one by one: the same break on the same
  // page is one thing to fix however many guests hit it, and the count is the
  // part worth seeing. Not scoped to a property — a crash belongs to the app,
  // not to a house.
  //
  // Seven days, because the question is whether this is rare or constant, and
  // a single occurrence yesterday answers that differently from forty.
  try {
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const { data: errs } = await supabase
      .from('client_errors')
      .select('signature, message, path, created_at, auto_recovered')
      .is('resolved_at', null)
      .gte('created_at', weekAgo)
      .order('created_at', { ascending: false })
      .limit(500)

    // Split before grouping. A stale chunk the page reloaded through is a fact
    // about how often we deploy; a crash somebody actually read is a fault.
    // Counting them together would turn the first into a false alarm and bury
    // the second underneath it.
    const seen = (errs ?? []).filter(e => !e.auto_recovered)
    const recovered = (errs ?? []).filter(e => e.auto_recovered)

    const groups = new Map<string, { message: string; path: string; n: number; last: string }>()
    for (const e of seen) {
      const g = groups.get(e.signature)
      if (g) g.n++
      else groups.set(e.signature, { message: e.message, path: e.path, n: 1, last: e.created_at })
    }

    for (const [sig, g] of [...groups].sort((a, b) => b[1].n - a[1].n).slice(0, 5)) {
      alerts.push({
        // Stable per problem, so it is one row in the bell rather than a new
        // one every poll.
        id: `clienterr:${sig}`,
        // Something a handful of guests hit is a bug; one person once may be
        // their phone. Both are shown, but only one of them interrupts.
        severity: g.n >= 3 ? 'urgent' : 'warn',
        title: `หน้าเว็บลูกค้าขัดข้อง · ${g.path}`,
        detail: `${g.n} ครั้งใน 7 วัน · ${g.message}`,
        href: null, at: g.last,
      })
    }

    // One line for the whole lot, never urgent: nobody was inconvenienced, and
    // it is here only so a number that is climbing is visible before it turns
    // into something else.
    if (recovered.length) {
      alerts.push({
        id: 'clienterr:recovered',
        severity: 'warn',
        title: 'โหลดไฟล์ไม่ทันหลังอัปเดตระบบ — ระบบรีโหลดให้เอง',
        detail: `${recovered.length} ครั้งใน 7 วัน · ลูกค้าไม่เห็นหน้าขัดข้อง ไม่ต้องทำอะไร`,
        href: null, at: recovered[0].created_at,
      })
    }
  } catch {
    // Migration 079 may not have been run. A bell that cannot read this table
    // should still show everything else.
  }

  // ── What somebody already cleared ─────────────────────────────────────
  // Each ✕ in the bell is a row in staff_activity_log (see POST below), so
  // clearing needs no table of its own and the activity log shows who cleared
  // what. Sixty days is longer than any alert above lives.
  // Only the ids on screen are asked about. Reading every dismissal of the
  // last sixty days on each poll was the heaviest part of this route.
  const askIds = alerts.filter(a => !a.id.startsWith('clienterr:')).map(a => a.id)
  const { data: dismissedRows } = askIds.length
    ? await supabase.from('staff_activity_log')
      .select('target_id')
      .eq('action', DISMISS)
      .in('target_id', askIds)
      .gte('created_at', `${shift(today, -60)}T00:00:00+07:00`)
    : { data: [] as any[] }
  const dismissed = new Set((dismissedRows ?? []).map((r: any) => String(r.target_id)))
  // A guest-page crash is cleared at its source instead (resolved_at), so its
  // log row is only the record of who did it — hiding by id would also hide
  // the same crash coming back.
  const visible = alerts.filter(a => a.id.startsWith('clienterr:') || !dismissed.has(a.id))

  // The bell shows only what needs doing. It used to carry a second section
  // of recent activity below the alerts; that was dropped on the owner's
  // request — it is a log, not a thing to act on, and /admin/activity-log is
  // in the sidebar. staff_activity_log is still read above, because some
  // ALERTS are derived from it.
  // Urgent first, then newest. An alert with no timestamp is a standing
  // condition — today's arrival with no code — and those lead.
  const rank = { urgent: 0, warn: 1 } as const
  visible.sort((a, b) =>
    rank[a.severity] - rank[b.severity]
    || (a.at === b.at ? 0 : a.at === null ? -1 : b.at === null ? 1 : (a.at < b.at ? 1 : -1)))

  return NextResponse.json({
    date: today,
    alerts: visible,
    counts: {
      urgent: visible.filter(a => a.severity === 'urgent').length,
      total: visible.length,
    },
    // The Realtime channel the bell listens on, so an alert appears the moment
    // it is logged instead of on the next sweep. Sent with the feed because
    // the name is an HMAC the browser cannot work out for itself.
    channel: staffChannel(),
  })
}

// POST /api/admin/notifications  { ids: string[] } — clear alerts from the bell.
//
// A guest-page crash is cleared by resolving its client_errors rows, not by
// hiding its id: the id is the error's signature, and if the same break comes
// back after a fix it should ring again. The rest are remembered by id in
// staff_activity_log. Their ids are already per thing — one booking, one email,
// one laundry batch, one night — so clearing one never hides the next.
export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.ids)
    ? [...new Set<string>(body.ids.filter((x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 300))].slice(0, 100)
    : []
  if (!ids.length) return NextResponse.json({ error: 'ids required' }, { status: 400 })

  const supabase = await createClient()
  const me = await getCurrentStaff().catch(() => null)
  const now = new Date().toISOString()
  const logRows: any[] = []

  for (const id of ids) {
    if (id.startsWith('clienterr:')) {
      let q = supabase.from('client_errors').update({ resolved_at: now }).is('resolved_at', null)
      q = id === 'clienterr:recovered'
        ? q.eq('auto_recovered', true)
        : q.eq('signature', id.slice('clienterr:'.length)).eq('auto_recovered', false)
      const { error } = await q
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    logRows.push({
      staff_id: me?.id ?? null, staff_email: me?.email ?? null,
      action: DISMISS, target_type: 'notification', target_id: id,
      meta: { title: typeof body?.titles?.[id] === 'string' ? body.titles[id].slice(0, 200) : null },
    })
  }

  // Written here rather than through lib/audit, which swallows failures: an ✕
  // that silently did not stick would bring the alert straight back.
  const { error } = await supabase.from('staff_activity_log').insert(logRows)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, cleared: ids.length })
}
