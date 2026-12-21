// GET /api/stay/pass?token=… — the live stay pass behind the durable link a
// Thungsao guest gets after check-in.
//
// Read fresh on every visit, never a snapshot: if staff re-issue the door code,
// move the guest to another bed, or change the Wi-Fi password, the link the
// guest already has shows the new value. That is the whole point of handing
// them a URL instead of a screenshot.
//
// The token is the booking's own (booking_ref + 24 random hex), so it is not
// guessable from a reservation number.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buildStayInfo, type Lang as StayLang } from '@/lib/stay-info'
import { requestsToday } from '@/lib/stay-requests'
import { chatClosedReason, guestChannel } from '@/lib/guest-chat'
import { mediaLabel } from '@/lib/chat-media'
import { REVIEW_URL, postStayText, propertyLabel } from '@/lib/post-stay'
import { groupsOf } from '@/lib/booking-group'
import { noticesFor } from '@/lib/guest-notices'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const token = (req.nextUrl.searchParams.get('token') ?? '').trim()
  // Three languages reach buildStayInfo, not two. Collapsing 'zh' to 'en' here
  // would have thrown away a translation that exists one layer down — the key
  // box and locker lines are the instructions a guest carries out standing in
  // the hallway, so they are the last thing to render in a borrowed language.
  const qLang = req.nextUrl.searchParams.get('lang')
  const lang: StayLang = qLang === 'th' || qLang == null ? 'th' : qLang === 'zh' ? 'zh' : 'en'
  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 })

  const supabase = await createClient()
  const { data: b } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, check_in_date, check_out_date, status, num_guests, room_id, bed_id, door_code, door_pin_expires_at, ttlock_passcode_id, guest_id, checkin_form_token')
    .eq('checkin_form_token', token).maybeSingle()
  // A deleted booking takes its token with it, so an unknown token is simply
  // not found — nothing further to check.
  if (!b) return NextResponse.json({ error: 'ไม่พบข้อมูลการเข้าพัก' }, { status: 404 })

  // The pass is a live credential, not a receipt.
  //
  // It carries the main door code and every key box code of the party, and the
  // link is handed out freely — messaged, forwarded, left in a chat thread. A
  // stay that has ended must take its codes with it, or the page becomes a
  // standing key to a building the guest no longer has any right to enter.
  //
  // Ended is ended for every reason: checked out, cancelled, or never arrived.
  const ENDED: Record<string, string> = {
    checked_out: 'การเข้าพักนี้สิ้นสุดแล้ว ขอบคุณที่มาพักกับเรา',
    cancelled:   'การจองนี้ถูกยกเลิกแล้ว',
    no_show:     'การจองนี้ถูกปิดแล้ว',
  }
  if (ENDED[b.status]) {
    // A finished stay gets its thank-you here, with the Google review link — the
    // same words the post-stay message sent (lib/post-stay). No codes, no names
    // beyond the guest's own.
    let thanks: Record<string, string | null> | null = null
    if (b.status === 'checked_out') {
      const [{ data: prop }, { data: g }] = await Promise.all([
        supabase.from('properties').select('slug, name').eq('id', b.property_id).maybeSingle(),
        b.guest_id ? supabase.from('guests').select('full_name').eq('id', b.guest_id).maybeSingle() : Promise.resolve({ data: null }),
      ])
      const tl = lang === 'th' ? 'th' : 'en'
      const reviewUrl = REVIEW_URL[String(prop?.slug ?? '')] ?? null
      const name = (g as { full_name?: string } | null)?.full_name || (tl === 'th' ? 'ผู้เข้าพัก' : 'Guest')
      const t = postStayText(tl, name, propertyLabel(prop?.slug, prop?.name, tl), reviewUrl)
      thanks = { title: t.title, thanks: t.thanks, ask: t.ask || null, button: t.button, close: t.close, reviewUrl }
    }
    return NextResponse.json({
      error: ENDED[b.status],
      // The desk can still help; the page just cannot hand out codes any more.
      hint: 'หากต้องการความช่วยเหลือ กรุณาติดต่อทีมงานทาง WhatsApp',
      ended: true,
      thanks,
    }, { status: 410 })
  }

  const { data: prop } = await supabase.from('properties')
    .select('slug, name, check_in_time, check_out_time, wifi_name, wifi_password').eq('id', b.property_id).maybeSingle()

  // The guest's OWN party, and nothing else. At a hostel almost everybody shares
  // the same arrival and departure dates, so grouping on dates alone would show
  // this guest every other guest's name and key-box code. A party is a shared
  // reservation number, or failing that a shared guest record.
  type PassRow = {
    id: string; booking_ref: string; property_id: string; room_id: string | null; bed_id: string | null
    door_code: string | null; door_pin_expires_at: string | null
    guest_id: string | null; ota_reservation_number: string | null
    ota_guest_name: string | null; booking_source: string | null; status: string
    check_in_date: string; check_out_date: string; party_id?: string | null
  }
  // Everyone checked in at this property for exactly these nights, then
  // lib/booking-group decides which of them are actually this guest's party.
  //
  // The rule used to live here, as "shared reservation number, or failing that
  // a shared guest record", and it could not see a party Trip.com had split.
  // It sold a Malaysian family rooms 111 and 112 for 8 Nov 2026 in one
  // transaction under TWO reservation numbers, on two guest records; the pass
  // matched neither and showed them the key box for 111 only, while 112's code
  // sat in the database reachable by nobody. The shared rule adds the key that
  // catches it — same OTA name, same property, same nights, same channel —
  // and honours party_id where staff have ruled on it themselves.
  // select('*') rather than naming the columns, for the same reason the
  // housekeeping board does it: party_id arrives with migration 089, and code
  // reaches production before a migration is run by hand. Naming it would
  // fail the query outright on a database that has not had 089 yet — and the
  // failure would be every guest's door code, not a missing marker. One
  // night at one property is a handful of rows either way.
  const PASS_COLS = '*'
  const { data: sel } = await supabase.from('bookings')
    .select(PASS_COLS).eq('id', b.id).maybeSingle<PassRow>()
  const { data: sameNight } = await supabase.from('bookings')
    .select(PASS_COLS)
    .eq('property_id', b.property_id)
    .eq('check_in_date', b.check_in_date).eq('check_out_date', b.check_out_date)
    .eq('status', 'checked_in')
  const candidates = (sameNight ?? []) as unknown as PassRow[]
  // party_id can reach beyond tonight's list, so anyone staff tied to this
  // booking is pulled in even if their dates were edited apart.
  const myParty = (sel?.party_id ?? '').trim()
  if (myParty) {
    const { data: tied } = await supabase.from('bookings')
      .select(PASS_COLS).eq('party_id', myParty).eq('status', 'checked_in')
    for (const r of ((tied ?? []) as unknown as PassRow[])) {
      if (!candidates.some(c => c.id === r.id)) candidates.push(r)
    }
  }
  if (sel && !candidates.some(c => c.id === sel.id)) candidates.push(sel)

  const parties = groupsOf(candidates, r => r.booking_ref)
  const mineGroup = parties.get(b.id)
  const rows: PassRow[] = mineGroup
    ? candidates.filter(r => parties.get(r.id)?.key === mineGroup.key)
    : [sel ?? (b as unknown as PassRow)]

  const units = await Promise.all(rows.map(async row => {
    const info = await buildStayInfo(supabase, row, lang)
    return {
      ref: row.booking_ref,
      // No guest NAME on a key box, ever.
      //
      // A pass is a link, and a link outlives the stay: the person holding it
      // is not always the person it was issued to, and the party grouping below
      // is only as good as the booking data behind it — two walk-ins keyed
      // against the same guest record share a party they were never part of.
      // The bed number already says which box is yours, so the name did no work
      // that the label was not already doing, and printing someone else's is a
      // PDPA breach on a page we hand out freely.
      unitLabel: info.unitLabel,
      keyBox: info.keyBox,
      items: info.items,
      isMine: row.id === b.id,
      isDorm: !!info.isDorm,
    }
  }))

  // The chat button and its unread badge. Null when migration 082 has not been
  // run, so the pass simply shows no chat rather than a broken one.
  let chat: { closed: string | null; unread: number; channel: string; latest: { id: string; body: string; at: string } | null } | null = null
  {
    const { data: unread, error } = await supabase.from('chat_messages').select('*')
      .eq('booking_id', b.id).neq('sender', 'guest').is('read_by_guest_at', null)
      .order('created_at', { ascending: false }).limit(50)
    if (!error) {
      const top = (unread ?? [])[0] as { id: string; body: string; created_at: string; attachment_type?: string } | undefined
      chat = {
        closed: chatClosedReason(b), unread: unread?.length ?? 0, channel: guestChannel(b.id),
        latest: top ? { id: top.id, body: (top as { translation?: string }).translation || top.body || mediaLabel(top.attachment_type, 'th'), at: top.created_at } : null,
      }
    }
  }

  const mine = units.find(u => u.isMine) ?? units[0]
  const doorCode = rows.find(x => x.door_code)?.door_code ?? null

  // The pop-ups the owner wrote for this guest's rooms / beds / room types
  // (Admin → Settings, migration 100). Null before the migration: the page
  // then keeps its built-in valuables pop-up for dorm guests.
  const roomIds = [...new Set(rows.map(r => r.room_id).filter(Boolean) as string[])]
  const { data: roomRows } = roomIds.length
    ? await supabase.from('rooms').select('type').in('id', roomIds)
    : { data: [] as { type: string }[] }
  const notices = await noticesFor(supabase, b.property_id,
    rows.map(r => ({ roomId: r.room_id, bedId: r.bed_id })),
    (roomRows ?? []).map(r => String(r.type)), lang)

  return NextResponse.json({
    ref: b.booking_ref,
    property: prop?.name ?? null,
    // Which building this is. The stay page prints the Thungsao house rules,
    // and those are signage for a shared hostel — quiet hours in the dorm, the
    // shared kitchen — none of which a party with a whole house to themselves
    // is standing in. The page needs to be able to tell them apart.
    propertySlug: prop?.slug ?? null,
    checkIn: b.check_in_date,
    checkOut: b.check_out_date,
    checkInTime: (prop?.check_in_time ?? '15:00').slice(0, 5),
    checkOutTime: (prop?.check_out_time ?? '11:00').slice(0, 5),
    status: b.status,
    doorCode,
    doorCodeExpiresAt: rows.find(x => x.door_pin_expires_at)?.door_pin_expires_at ?? null,
    // A code with no TTLock id was never programmed on the lock — the guest is
    // told so here rather than standing at a door that ignores it.
    doorCodePending: !!doorCode && !b.ttlock_passcode_id,
    unitLabel: mine?.unitLabel ?? null,
    items: mine?.items ?? [],
    units,
    wifi: { ssid: prop?.wifi_name ?? null, password: prop?.wifi_password ?? null },
    // What has already been asked for today, so the buttons come back disabled
    // after a refresh. Client state alone handed them straight back — and this
    // page re-reads itself every time the guest returns to the tab.
    requests: await requestsToday(supabase, b.id),
    chat,
    notices,
  })
}
