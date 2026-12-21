// scripts/debug-sync.mjs — Diagnose iCal sync issues
// Usage: node scripts/debug-sync.mjs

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

const line = () => console.log('━'.repeat(70))

// 1. List properties + iCal URLs
line()
console.log('PROPERTIES + iCal URLs')
line()
const { data: props } = await supa.from('properties').select('id, name, slug, airbnb_ical_url, booking_com_ical_url, agoda_ical_url, ical_last_sync_at')
for (const p of props ?? []) {
  console.log(`\n● ${p.name}  [${p.slug}]`)
  console.log(`  id: ${p.id}`)
  console.log(`  Airbnb:      ${p.airbnb_ical_url ?? '(none)'}`)
  console.log(`  Booking.com: ${p.booking_com_ical_url ?? '(none)'}`)
  console.log(`  Agoda:       ${p.agoda_ical_url ?? '(none)'}`)
  console.log(`  Last sync:   ${p.ical_last_sync_at ?? '(never)'}`)
}

// 2. List all bookings
line()
console.log('\nALL BOOKINGS')
line()
const { data: bookings } = await supa
  .from('bookings')
  .select('id, booking_ref, property_id, check_in_date, check_out_date, booking_source, status, ota_guest_name, ical_uid, created_at')
  .order('created_at', { ascending: false })
  .limit(30)

console.log(`\nTotal recent bookings: ${bookings?.length ?? 0}\n`)
for (const b of bookings ?? []) {
  console.log(`  ${b.booking_ref.padEnd(22)} | ${b.booking_source.padEnd(11)} | ${b.check_in_date} → ${b.check_out_date} | ${b.status.padEnd(11)} | ${b.ota_guest_name?.slice(0, 30) ?? '(no name)'}`)
}

// 3. Test fetch each iCal URL + parse
line()
console.log('\niCal FETCH TEST')
line()

const hatyai = props?.find(p => p.slug === 'hatyai')
if (!hatyai) {
  console.log('No Hatyai property found.')
  process.exit(0)
}

for (const { url, source } of [
  { url: hatyai.airbnb_ical_url, source: 'Airbnb' },
  { url: hatyai.booking_com_ical_url, source: 'Booking.com' },
].filter(x => x.url)) {
  console.log(`\n● ${source}`)
  console.log(`  URL: ${url}`)
  try {
    const res = await fetch(url, { cache: 'no-store' })
    console.log(`  HTTP: ${res.status} ${res.statusText}`)
    if (!res.ok) { console.log('  ✗ Cannot fetch'); continue }
    const text = await res.text()
    console.log(`  Body size: ${text.length} bytes`)

    // Parse VEVENT blocks
    const events = text.split('BEGIN:VEVENT').slice(1)
    console.log(`  VEVENT count: ${events.length}`)

    let reservations = 0
    for (const ev of events) {
      const body = ev.split('END:VEVENT')[0]
      const summary = body.match(/SUMMARY[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? '(no summary)'
      const start = body.match(/DTSTART[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? ''
      const end   = body.match(/DTEND[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? ''
      const uid   = body.match(/UID[^:]*:([^\r\n]+)/)?.[1]?.trim() ?? ''
      // detect non-reservation events
      const isBlocked = /not available|closed|blocked|reserved \(/i.test(summary)
      const isReserved = !isBlocked && summary !== '(no summary)' && uid
      if (isReserved) reservations++
      console.log(`    - ${start} → ${end}  |  ${isReserved ? '✓' : '✗'}  ${summary}`)
    }
    console.log(`  Reservations (should-import): ${reservations}`)
  } catch (e) {
    console.log(`  ✗ Error: ${e.message}`)
  }
}

line()
console.log('\n✓ Diagnostic complete\n')
