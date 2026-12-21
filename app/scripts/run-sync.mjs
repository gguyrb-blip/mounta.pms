// scripts/run-sync.mjs — Run sync directly via service role + show all errors
// Usage: node scripts/run-sync.mjs

import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envText = readFileSync(resolve(__dirname, '..', '.env.local'), 'utf8')
const env = Object.fromEntries(
  envText.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] })
)

const supa = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
})

// ─── Mini iCal parser (matches lib/ical.ts behavior) ──────────────────
function unfold(s) { return s.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '') }
function parseDate(v) {
  v = v.trim()
  if (/^\d{8}$/.test(v))      return `${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`
  if (/^\d{8}T\d{6}Z?$/.test(v)) return `${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`
  return v
}
function parseICal(text) {
  const unfolded = unfold(text)
  const events = []
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1)
  for (const b of blocks) {
    const body = b.split('END:VEVENT')[0]
    const get = re => body.match(re)?.[1]?.trim()
    const summary = get(/SUMMARY[^:]*:([^\r\n]+)/) ?? ''
    const start   = get(/DTSTART[^:]*:([^\r\n]+)/) ?? ''
    const end     = get(/DTEND[^:]*:([^\r\n]+)/) ?? ''
    const uid     = get(/UID[^:]*:([^\r\n]+)/) ?? ''
    const description = get(/DESCRIPTION[^:]*:([^\r\n]+)/) ?? ''
    if (start && end && uid)
      events.push({ summary, start: parseDate(start), end: parseDate(end), uid, description })
  }
  return events
}
function isReservation(ev) {
  return !/not available|closed|blocked|reserved \(/i.test(ev.summary)
}
function nightsBetween(a, b) {
  const A = new Date(a + 'T00:00:00Z').getTime()
  const B = new Date(b + 'T00:00:00Z').getTime()
  return Math.max(1, Math.round((B - A) / 86_400_000))
}

// ─── Main ─────────────────────────────────────────────────────────────
console.log('━'.repeat(70))
console.log('RUN SYNC (service role · all errors visible)')
console.log('━'.repeat(70))

const { data: property } = await supa
  .from('properties')
  .select('*')
  .eq('slug', 'hatyai')
  .single()

const { data: rooms } = await supa
  .from('rooms')
  .select('*')
  .eq('property_id', property.id)
const defaultRoom = rooms?.[0] ?? null

console.log(`Property: ${property.name}`)
console.log(`Default room: ${defaultRoom?.room_number} (${defaultRoom?.type})`)

const urls = [
  property.airbnb_ical_url      && { url: property.airbnb_ical_url,      source: 'airbnb' },
  property.booking_com_ical_url && { url: property.booking_com_ical_url, source: 'booking_com' },
].filter(Boolean)

for (const { url, source } of urls) {
  console.log('\n' + '─'.repeat(70))
  console.log(`● ${source.toUpperCase()}`)
  console.log('─'.repeat(70))

  const res = await fetch(url)
  const ics = await res.text()
  const events = parseICal(ics)
  console.log(`Fetched ${events.length} VEVENTs`)

  for (const ev of events) {
    if (!isReservation(ev)) {
      console.log(`  ⏭️  SKIP (closed): ${ev.summary} ${ev.start}→${ev.end}`)
      continue
    }

    const { data: existing } = await supa
      .from('bookings').select('id, booking_ref, status').eq('ical_uid', ev.uid).maybeSingle()

    const nights = nightsBetween(ev.start, ev.end)
    const basePrice = Number(property.base_price_per_night ?? 0)

    if (existing) {
      const { error } = await supa.from('bookings').update({
        check_in_date: ev.start,
        check_out_date: ev.end,
        nights,
        ota_guest_name: ev.summary?.slice(0, 80) ?? null,
      }).eq('id', existing.id)
      if (error) console.log(`  ❌ UPDATE failed for ${existing.booking_ref}: ${error.message}`)
      else       console.log(`  ✓ UPDATE ${existing.booking_ref} (${ev.start}→${ev.end})`)
    } else {
      const m = ev.uid.match(/[-:_]([A-Za-z0-9]{6,})(?:@|$)/)
      const hash = (m ? m[1] : ev.uid.replace(/[^A-Za-z0-9]/g, '')).slice(-10).toUpperCase()
      const ref = `BK-${source.toUpperCase().slice(0,3)}-${hash}`

      const payload = {
        booking_ref: ref,
        property_id: property.id,
        room_id: defaultRoom?.id ?? null,
        ical_uid: ev.uid,
        check_in_date: ev.start,
        check_out_date: ev.end,
        nights,
        room_type: defaultRoom?.type ?? null,
        num_guests: 1,
        total_amount: basePrice * nights,
        paid_amount: basePrice * nights,
        payment_status: 'paid',
        booking_source: source,
        status: 'confirmed',
        ota_guest_name: ev.summary?.slice(0, 80) ?? null,
      }

      const { error } = await supa.from('bookings').insert(payload)
      if (error) {
        console.log(`  ❌ INSERT failed for ${ref} (uid=${ev.uid}): ${error.message}`)
        console.log(`     Payload:`, JSON.stringify(payload, null, 2))
      } else {
        console.log(`  ✓ INSERTED ${ref}`)
      }
    }
  }
}

console.log('\n' + '━'.repeat(70))
console.log('Done.')
