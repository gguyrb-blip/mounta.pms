import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { parseICal, detectSource, isReservation, nightsBetween } from '@/lib/ical'
import { nextBookingRef } from '@/lib/booking-ref'
import { audit } from '@/lib/audit'
import { sendHotelNotification, autoCreatedNote } from '@/lib/email'

interface SyncResult {
  source_url: string
  source: string
  room?: string          // room name — set only for per-room-type feeds
  fetched: number
  inserted: number
  updated: number
  skipped: number
  errors: string[]
  note?: string          // why events were deliberately not imported
}

/**
 * Above this, a calendar event is treated as the host closing the room rather
 * than a guest staying. Trip.com gives a manual close and a real reservation the
 * identical summary, and a six-week stay in a hostel double room is not a thing.
 */
const LONG_STAY_NIGHTS = 14

/**
 * Bookings an earlier sync made out of Trip.com's "RoomStatus Fully booked"
 * closes, still exactly as it made them: the placeholder name, never checked
 * in, not over yet. Deleted (their folio lines go with them), each one logged.
 * Anything staff have touched — renamed, checked in — is left for a person.
 */
async function removeTripPhantoms(supabase: Awaited<ReturnType<typeof createClient>>, roomId: string, today: string): Promise<string[]> {
  const { data } = await supabase.from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, ical_uid')
    .eq('room_id', roomId).eq('booking_source', 'trip_com')
    .not('ical_uid', 'is', null)
    .ilike('ota_guest_name', 'RoomStatus%')
    .in('status', ['confirmed', 'pending'])
    .gte('check_out_date', today)
  const refs: string[] = []
  for (const b of (data ?? []) as { id: string; booking_ref: string; check_in_date: string; check_out_date: string; ical_uid: string }[]) {
    const { error } = await supabase.from('bookings').delete().eq('id', b.id)
    if (error) continue
    refs.push(b.booking_ref)
    await audit('booking.ical_phantom_removed', { type: 'booking', id: b.id }, {
      booking_ref: b.booking_ref, source: 'trip_com', room_id: roomId,
      check_in: b.check_in_date, check_out: b.check_out_date, ical_uid: b.ical_uid,
    }).catch(() => null)
  }
  return refs
}

/** Every night an event covers, from today onwards. DTEND is exclusive. */
function eventNights(events: { start: string; end: string }[], today: string): Set<string> {
  const want = new Set<string>()
  for (const ev of events) {
    if (!ev.start || !ev.end) continue
    let t = Date.parse(ev.start + 'T00:00:00Z')
    const end = Date.parse(ev.end + 'T00:00:00Z')
    if (Number.isNaN(t) || Number.isNaN(end)) continue
    while (t < end) {
      const d = new Date(t).toISOString().slice(0, 10)
      if (d >= today) want.add(d)
      t += 86_400_000
    }
  }
  return want
}


/**
 * Turn ONE calendar event into a booking, or refresh the booking it already
 * created. Shared by the property-level feeds and the per-room-type feeds so
 * both channels behave identically — an Airbnb or Trip.com reservation should
 * become a real reservation in the PMS wherever the feed happens to be attached.
 *
 * `scopeRoomId` narrows the duplicate search to one room: a whole-house property
 * has a single unit so dates alone identify a stay, but a hostel sells three
 * room types on the same nights and matching on dates alone would merge them.
 */
/** property + room + exact dates — the same identity the cancelled-row marker
 *  uses, so a deleted stay is recognised however its UID changes. */
function suppressionKey(propertyId: string, roomId: string | null, start: string, end: string) {
  return [propertyId, roomId ?? '*', start, end].join('|')
}

/**
 * Every stay staff hard-deleted, read from the activity log. Built once per sync
 * run rather than per event: a feed carries dozens of events and this is one
 * query for all of them.
 */
async function buildSuppressions(
  supabase: Awaited<ReturnType<typeof createClient>>, propertyId: string,
): Promise<Set<string>> {
  const out = new Set<string>()
  const { data } = await supabase.from('staff_activity_log')
    .select('meta').eq('action', 'booking.hard_delete').order('created_at', { ascending: false }).limit(500)
  for (const row of data ?? []) {
    const m = (row.meta ?? {}) as Record<string, unknown>
    const ci = String(m.check_in_date ?? ''), co = String(m.check_out_date ?? '')
    if (!ci || !co) continue
    // Older log rows predate property_id being recorded; those still suppress by
    // dates alone, which is what the delete meant at the time.
    const pid = m.property_id ? String(m.property_id) : propertyId
    if (pid !== propertyId) continue
    out.add(suppressionKey(pid, m.room_id ? String(m.room_id) : null, ci, co))
    out.add(suppressionKey(pid, null, ci, co))
    if (m.ical_uid) out.add(`uid:${String(m.ical_uid)}`)
  }
  return out
}

async function upsertReservationFromEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ev: { uid: string; start: string; end: string; summary: string; description: string },
  opts: {
    property_id: string
    room: { id: string; type: string | null; price_per_night?: number | null } | null
    source: string
    fallbackPrice: number
    scopeRoomId?: string | null
    /** Stays staff have hard-deleted — see buildSuppressions. */
    suppressed?: Set<string>
    /** Refs of bookings this run created, for the one summary email. */
    createdRefs?: string[]
  },
): Promise<'inserted' | 'updated' | 'skipped' | { error: string }> {
  const nights = nightsBetween(ev.start, ev.end)

  // Match by ical_uid first; if not found, fall back to source + exact dates.
  // Some OTAs (notably Trip.com) change the UID on every export, which would
  // otherwise create a duplicate booking every single sync.
  let existing: { id: string; status: string } | null = null
  const byUid = await supabase.from('bookings').select('id, status').eq('ical_uid', ev.uid).maybeSingle()
  existing = byUid.data ?? null

  const sameDates = () => {
    let q = supabase.from('bookings').select('id, status')
      .eq('property_id', opts.property_id)
      .eq('check_in_date', ev.start)
      .eq('check_out_date', ev.end)
    if (opts.scopeRoomId) q = q.eq('room_id', opts.scopeRoomId)
    return q
  }
  if (!existing) {
    const byActive = await sameDates().not('status', 'in', '(cancelled,no_show)').limit(1).maybeSingle()
    existing = byActive.data ?? null
    if (!existing) {
      // A previously CANCELLED booking on the same dates is a suppression
      // marker: staff removed an imported phantom, so don't recreate it.
      const byCancelled = await sameDates().in('status', ['cancelled', 'no_show']).limit(1).maybeSingle()
      existing = byCancelled.data ?? null
    }
  }

  if (existing && (existing.status === 'cancelled' || existing.status === 'no_show')) return 'skipped'

  // Deleted by staff before → do not put it back. Cancelling leaves a row that
  // acts as a marker; deleting leaves nothing, so the marker lives in the
  // activity log instead. Without this the same phantom returned on every sync
  // and was deleted seven times.
  if (!existing && opts.suppressed?.size) {
    const keys = [
      suppressionKey(opts.property_id, opts.scopeRoomId ?? null, ev.start, ev.end),
      suppressionKey(opts.property_id, null, ev.start, ev.end),
      `uid:${ev.uid}`,
    ]
    if (keys.some(k => opts.suppressed!.has(k))) return 'skipped'
  }
  if (existing) {
    // Refresh the UID + dates, but PRESERVE manual edits (guest name, price).
    await supabase.from('bookings').update({
      ical_uid: ev.uid, check_in_date: ev.start, check_out_date: ev.end, nights,
    }).eq('id', existing.id)
    return 'updated'
  }

  const price = Number(opts.room?.price_per_night ?? 0) || opts.fallbackPrice
  const ref = await nextBookingRef(supabase)
  const { error } = await supabase.from('bookings').insert({
    booking_ref: ref,
    property_id: opts.property_id,
    room_id: opts.room?.id ?? null,
    ical_uid: ev.uid,
    check_in_date: ev.start,
    check_out_date: ev.end,
    nights,
    room_type: opts.room?.type ?? null,
    num_guests: 1,
    total_amount: price * nights,
    // Guest paid the OTA online up-front, but the money is NOT in our bank yet —
    // it arrives on the OTA's payout cycle. "paid_online" = guest paid, awaiting
    // our collection on the City Ledger.
    paid_amount: price * nights,
    payment_status: 'paid_online',
    booking_source: opts.source,
    status: 'confirmed',
    ota_guest_name: ev.summary?.slice(0, 80) ?? null,
    internal_notes: ev.description ? `iCal import: ${ev.description.slice(0, 500)}` : null,
  })
  if (!error) opts.createdRefs?.push(`${ref} · ${ev.start} → ${ev.end} · ${opts.source}`)
  return error ? { error: error.message } : 'inserted'
}

/** Sync one property's calendars. Shared by the admin button and the cron. */
export async function runSync(property_id: string) {
  const supabase = await createClient()
  const { data: property, error: pErr } = await supabase
    .from('properties').select('*').eq('id', property_id).single()
  if (pErr || !property) return { error: 'property not found', status: 404 as const, results: [] as SyncResult[] }

  // Get the bookable "room" for this property (for house = whole unit)
  const { data: rooms } = await supabase
    .from('rooms').select('*').eq('property_id', property_id).order('created_at')
  const defaultRoom = rooms?.[0] ?? null

  const urls: Array<{ url: string; source: string }> = []
  if (property.airbnb_ical_url) urls.push({ url: property.airbnb_ical_url, source: 'airbnb' })
  if (property.booking_com_ical_url) urls.push({ url: property.booking_com_ical_url, source: 'booking_com' })
  if (property.agoda_ical_url) urls.push({ url: property.agoda_ical_url, source: 'agoda' })
  if (property.trip_com_ical_url) urls.push({ url: property.trip_com_ical_url, source: 'trip_com' })

  // Per-room-type feeds (migration 047). A hostel may have ONLY these — its
  // OTA calendars hang off the room types, not the property — so they count
  // towards "is anything configured?".
  const roomIds = (rooms ?? []).map(r => r.id)
  const { data: feeds } = roomIds.length
    ? await supabase.from('room_ical_feeds').select('id, room_id, source, url').in('room_id', roomIds)
    : { data: [] as { id: string; room_id: string; source: string; url: string }[] }

  if (urls.length === 0 && (feeds ?? []).length === 0) {
    return { error: 'No iCal URLs configured for this property', status: 400 as const, results: [] as SyncResult[] }
  }

  const suppressed = await buildSuppressions(supabase, property_id)

  const results: SyncResult[] = []
  // A sync can create several bookings across several feeds; the hotel wants
  // one email about the run, not one per calendar entry.
  const createdRefs: string[] = []

  for (const { url, source } of urls) {
    const result: SyncResult = { source_url: url, source, fetched: 0, inserted: 0, updated: 0, skipped: 0, errors: [] }
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) {
        result.errors.push(`HTTP ${res.status}`)
        results.push(result)
        continue
      }
      const ics = await res.text()
      const events = parseICal(ics)
      result.fetched = events.length

      if (source === 'booking_com') {
        // Booking.com's iCal mixes real reservations with owner-closed dates and
        // labels both "CLOSED - Not available" — so we DON'T create bookings from
        // it (see isReservation). Instead we mirror every dated event onto
        // daily_rates.closed (tagged closed_source='booking_com') so direct + other
        // OTAs are blocked, with no phantom financial booking. Dates that drop out
        // of the feed are reopened automatically; owner-set closes are never touched.
        const today = new Date().toISOString().slice(0, 10)
        const want = eventNights(events, today)
        const wantArr = [...want]

        // Existing rows on the wanted dates — so we never clobber a manual close.
        let existRows: { date: string; closed: boolean; closed_source: string | null }[] = []
        if (wantArr.length) {
          const r = await supabase.from('daily_rates')
            .select('date, closed, closed_source')
            .eq('property_id', property_id).in('date', wantArr)
          existRows = (r.data ?? []) as typeof existRows
        }
        const existMap = new Map(existRows.map((r) => [r.date, r]))

        const toInsert: { property_id: string; date: string; closed: boolean; closed_source: string }[] = []
        const toClose: string[] = []
        for (const d of wantArr) {
          const row = existMap.get(d)
          if (!row) { toInsert.push({ property_id, date: d, closed: true, closed_source: 'booking_com' }); continue }
          if (row.closed && row.closed_source !== 'booking_com') continue // owner close — leave it
          toClose.push(d)
        }

        // Reopen dates we previously auto-closed that vanished from the feed.
        const prev = await supabase.from('daily_rates').select('date')
          .eq('property_id', property_id).eq('closed_source', 'booking_com')
        const toOpen = ((prev.data ?? []) as { date: string }[]).map((r) => r.date).filter((d) => !want.has(d))

        if (toInsert.length) {
          const { error } = await supabase.from('daily_rates').insert(toInsert)
          if (error) result.errors.push(`block insert: ${error.message}`)
        }
        if (toClose.length) {
          const { error } = await supabase.from('daily_rates')
            .update({ closed: true, closed_source: 'booking_com' })
            .eq('property_id', property_id).in('date', toClose)
          if (error) result.errors.push(`block update: ${error.message}`)
        }
        if (toOpen.length) {
          const { error } = await supabase.from('daily_rates')
            .update({ closed: false, closed_source: null })
            .eq('property_id', property_id).eq('closed_source', 'booking_com').in('date', toOpen)
          if (error) result.errors.push(`block reopen: ${error.message}`)
        }
        result.inserted = toInsert.length
        result.updated = toClose.length + toOpen.length
        result.skipped = events.length
      } else {
      for (const ev of events) {
        if (!isReservation(ev, source)) { result.skipped++; continue }
        const detectedSource = detectSource(url, ev) === 'direct' ? source : detectSource(url, ev)
        const outcome = await upsertReservationFromEvent(supabase, ev, {
          createdRefs,
          property_id,
          room: defaultRoom,
          source: detectedSource,
          fallbackPrice: Number(property.base_price_per_night ?? 0),
          // A whole-house property has one unit, so identical dates are the same
          // reservation whichever feed reported them.
          scopeRoomId: null,
          suppressed,
        })
        if (typeof outcome === 'object') result.errors.push(`Insert ${ev.uid}: ${outcome.error}`)
        else result[outcome]++
      }
      }
    } catch (err) {
      result.errors.push(err instanceof Error ? err.message : String(err))
    }
    results.push(result)
  }

  // ── Per-ROOM-TYPE feeds (migration 047) ────────────────────────────────
  // Thungsao lists three room types on Booking.com, each with its own calendar
  // connection. Those feeds must close only THAT room type's units, never the
  // whole property — a sold-out dorm mustn't shut the Family Room.
  if ((feeds ?? []).length) {
    const roomById = new Map((rooms ?? []).map(r => [r.id, r]))
    const { data: allBeds } = await supabase.from('beds').select('id, room_id').in('room_id', roomIds)
    const bedsByRoom = new Map<string, string[]>()
    for (const b of (allBeds ?? []) as { id: string; room_id: string }[]) {
      if (!bedsByRoom.has(b.room_id)) bedsByRoom.set(b.room_id, [])
      bedsByRoom.get(b.room_id)!.push(b.id)
    }
    const today = new Date().toISOString().slice(0, 10)

    for (const feed of feeds ?? []) {
      const room = roomById.get(feed.room_id)
      const result: SyncResult = {
        source_url: feed.url, source: feed.source, room: room?.room_number ?? feed.room_id,
        fetched: 0, inserted: 0, updated: 0, skipped: 0, errors: [],
      }
      try {
        const res = await fetch(feed.url, { cache: 'no-store' })
        if (!res.ok) { result.errors.push(`HTTP ${res.status}`); results.push(result); continue }
        const events = parseICal(await res.text())
        result.fetched = events.length

        const beds = bedsByRoom.get(feed.room_id)
        const isDorm = !!beds?.length
        // Airbnb / Agoda / Trip.com publish one event per RESERVATION, so on a
        // private room the event names a real stay and belongs in the PMS as a
        // booking — with a guest, a rate and a revenue line — exactly as the
        // property-level feeds already do. Importing it as a bare "closed" date
        // was why Thungsao's Trip.com stays had to be typed in by hand.
        const reservationFeed = !isDorm && feed.source !== 'booking_com'
        if (reservationFeed) {
          // Trip.com exports a host's own closed dates with the same
          // "RoomStatus Fully booked" text it uses for a real reservation, so a
          // long run of nights is far more likely to be the room being taken off
          // sale than a guest booking six weeks in a hostel. Those are mirrored
          // as closures — the room is still blocked, but no revenue is invented.
          //
          // Trip.com, in full: every event in its feed reads "RoomStatus Fully
          // booked", whether a guest booked or the room was simply taken off
          // sale — so no length rule can tell them apart, and one-night closes
          // came in as bookings (SANN00834/00835, "guest" RoomStatus Fully
          // booked). Real Trip.com stays arrive by email (/api/inbound/trip)
          // with the guest, price and reservation number; the feed only ever
          // closes the room.
          const tripCom = feed.source === 'trip_com'
          const blocks: { start: string; end: string }[] = []
          const reservations = events.filter(ev => {
            if (tripCom) { blocks.push(ev); return false }
            if (!isReservation(ev, feed.source)) return false
            if (nightsBetween(ev.start, ev.end) > LONG_STAY_NIGHTS) { blocks.push(ev); return false }
            return true
          })
          if (tripCom) {
            const removed = await removeTripPhantoms(supabase, feed.room_id, today)
            if (removed.length) result.updated += removed.length
          }
          result.skipped += events.length - reservations.length - blocks.length

          // Drop any closure an earlier sync wrote for this feed: a booking now
          // holds those nights, and both together would block the room twice.
          // The long blocks are re-inserted immediately below.
          const { data: replaced } = await supabase.from('unit_closures').delete()
            .eq('unit_id', feed.room_id).eq('source', `ical:${feed.source}`).gte('date', today).select('id')

          if (blocks.length) {
            const want = eventNights(blocks, today)
            const rows = [...want].map(date => ({ unit_id: feed.room_id, date, source: `ical:${feed.source}` }))
            const { error } = await supabase.from('unit_closures')
              .upsert(rows, { onConflict: 'unit_id,date', ignoreDuplicates: true })
            if (error) result.errors.push(`block: ${error.message}`)
            result.note = `ปิดขาย ${rows.length} คืนจากช่วงยาว ${blocks.length} รายการ (ยาวเกิน ${LONG_STAY_NIGHTS} คืน — ถือเป็นการปิดขาย ไม่ใช่การจอง)`
          }

          for (const ev of reservations) {
            const outcome = await upsertReservationFromEvent(supabase, ev, {
              createdRefs,
              property_id,
              room: room ?? null,
              source: feed.source,
              fallbackPrice: Number(property.base_price_per_night ?? 0),
              // Three room types sell the same nights here, so a match has to be
              // room-specific or a Double booking would swallow a Family one.
              scopeRoomId: feed.room_id,
              suppressed,
            })
            if (typeof outcome === 'object') result.errors.push(`Insert ${ev.uid}: ${outcome.error}`)
            else result[outcome]++
          }
          if (!result.note && (replaced ?? []).length) {
            result.note = `แทนที่วันปิดเดิม ${(replaced ?? []).length} คืนด้วยการจองจริง`
          }
          await supabase.from('room_ical_feeds')
            .update({ last_sync_at: new Date().toISOString() }).eq('id', feed.id)
          results.push(result)
          continue
        }

        // Everything else is block-only, and even the block is not safe to
        // import:
        //
        // Booking.com marks every night the room type isn't open for sale with
        // the same "CLOSED - Not available" as a real reservation. Trusting it
        // closed the Thungsao dorm for 307 nights nobody had booked. The
        // export-side allotment reserve is what protects OTA inventory.
        //
        // A dorm feed is all-or-nothing for the whole room type, so one bed sold
        // on an OTA would read as "close all ten".
        //
        // So: remove anything a previous, more trusting sync closed, and leave
        // these reservations to be entered by hand.
        const units = beds?.length ? beds : [feed.room_id]
        const { data: gone } = await supabase.from('unit_closures').delete()
          .in('unit_id', units).eq('source', `ical:${feed.source}`).gte('date', today).select('id')
        result.updated = (gone ?? []).length
        result.skipped = events.length
        result.note = isDorm
          ? 'ห้องดอร์ม — ปฏิทินบอกได้แค่ "เต็ม/ไม่เต็ม" ไม่ได้บอกจำนวนเตียง จึงไม่สร้างการจองอัตโนมัติ (กรุณาบันทึกเอง)'
          : 'Booking.com — ปฏิทินแยกวันที่ปิดขายกับการจองจริงไม่ได้ จึงไม่นำเข้าอัตโนมัติ (กรุณาบันทึกเอง)'
        await supabase.from('room_ical_feeds')
          .update({ last_sync_at: new Date().toISOString() }).eq('id', feed.id)
      } catch (err) {
        result.errors.push(err instanceof Error ? err.message : String(err))
      }
      results.push(result)
    }
  }

  // Mark last sync
  await supabase.from('properties').update({ ical_last_sync_at: new Date().toISOString() }).eq('id', property_id)

  // Only when the run actually produced something. A sync that found nothing
  // new is the normal case and must stay silent, or the alert stops being read.
  if (createdRefs.length) {
    await sendHotelNotification(`🔄 Sync ปฏิทิน: การจองใหม่ ${createdRefs.length} รายการ · ${property.name}`, {
      'ที่พัก': property.name,
      'จำนวน': `${createdRefs.length} รายการ`,
      'รายการ': createdRefs.join('<br/>'),
    }, {
      property: property.name,
      footnote: {
        text: autoCreatedNote('ปฏิทิน OTA (iCal)', 'ชื่อผู้เข้าพัก · ราคาขาย')
          + ' — ปฏิทินให้มาแค่วันที่และชื่อย่อ ไม่มีราคา',
      },
      push: {
        topic: 'booking', title: `การจองใหม่จากปฏิทิน OTA · ${createdRefs.length} รายการ`,
        body: `${property.name} · ${createdRefs.slice(0, 3).join(', ').replace(/<[^>]+>/g, '')}`,
        url: '/admin/bookings', propertyId: property_id,
      },
    }).catch(() => null)
  }

  return { results, status: 200 as const, error: null }
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { property_id } = await req.json()
  if (!property_id) return NextResponse.json({ error: 'property_id required' }, { status: 400 })
  const out = await runSync(property_id)
  if (out.error) return NextResponse.json({ error: out.error }, { status: out.status })
  await audit('ical.sync', { type: 'property', id: property_id }, { results: out.results })
  return NextResponse.json({ results: out.results })
}
