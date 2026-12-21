// Mimic the /api/admin/bookings query exactly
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
const supa = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// 1. Get Hatyai property
const { data: hatyai } = await supa.from('properties').select('id, name').eq('slug', 'hatyai').single()
console.log(`Hatyai property_id: ${hatyai.id}\n`)

// 2. Raw bookings with property_id check
console.log('━'.repeat(70))
console.log('RAW bookings filtered by property_id (no joins)')
console.log('━'.repeat(70))
const { data: raw, error: rawErr } = await supa
  .from('bookings')
  .select('id, booking_ref, property_id, check_in_date, status, booking_source, guest_id, room_id')
  .eq('property_id', hatyai.id)
  .order('check_in_date', { ascending: false })

if (rawErr) console.log('ERROR:', rawErr.message)
else {
  console.log(`Total: ${raw.length}\n`)
  for (const b of raw) {
    console.log(`  ${b.booking_ref.padEnd(22)} | ${b.booking_source.padEnd(11)} | ${b.check_in_date} | ${b.status.padEnd(11)} | guest_id=${b.guest_id ?? 'null'} | room_id=${b.room_id ? b.room_id.slice(0,8) : 'null'}`)
  }
}

// 3. With the exact joins the API uses
console.log('\n' + '━'.repeat(70))
console.log('Same query as /api/admin/bookings (with guests + rooms joins)')
console.log('━'.repeat(70))
const { data: joined, error: jErr } = await supa
  .from('bookings')
  .select(`
    id, booking_ref, check_in_date, check_out_date, nights, num_guests,
    room_type, total_amount, paid_amount, payment_status, booking_source,
    status, ota_guest_name, checkin_form_sent_at, checkin_form_completed_at,
    door_code, created_at,
    guests(full_name, phone, nationality, email),
    rooms(room_number, type)
  `)
  .eq('property_id', hatyai.id)
  .order('check_in_date', { ascending: false })
  .limit(100)

if (jErr) console.log('ERROR:', jErr.message)
else {
  console.log(`Total returned: ${joined.length}\n`)
  for (const b of joined) {
    console.log(`  ${b.booking_ref.padEnd(22)} | ${b.booking_source.padEnd(11)} | ${b.check_in_date} | ${b.status}`)
  }
}

// 4. Count by source for the Hatyai property
console.log('\n' + '━'.repeat(70))
console.log('Count by booking_source for Hatyai')
console.log('━'.repeat(70))
const { data: bySource } = await supa
  .from('bookings')
  .select('booking_source')
  .eq('property_id', hatyai.id)
const counts = {}
for (const b of bySource ?? []) counts[b.booking_source] = (counts[b.booking_source] ?? 0) + 1
console.log(counts)
