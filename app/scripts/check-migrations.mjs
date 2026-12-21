// Check which migrations have been applied
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envText = readFileSync(resolve(__dirname, '..', '.env.local'), 'utf8')
const env = Object.fromEntries(envText.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
const supa = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

console.log('Checking migrations applied to DB:\n')

// Migration 005: staff table
const m5 = await supa.from('staff').select('id').limit(1)
console.log('  005 (staff)            :', m5.error ? '❌ NOT RUN  → ' + m5.error.message : '✅ RUN')

// Migration 007: agents table
const m7 = await supa.from('agents').select('id').limit(1)
console.log('  007 (agents/TA)        :', m7.error ? '❌ NOT RUN  → ' + m7.error.message : '✅ RUN')

// Migration 008: booked_at column
const m8 = await supa.from('bookings').select('booked_at').limit(1)
console.log('  008 (booked_at)        :', m8.error ? '❌ NOT RUN  → ' + m8.error.message : '✅ RUN')

// Migration 009: channel_prices column
const m9 = await supa.from('properties').select('channel_prices').limit(1)
console.log('  009 (channel_prices)   :', m9.error ? '❌ NOT RUN  → ' + m9.error.message : '✅ RUN')

console.log('\nFetching one booking with current API join:')
const { data: anyBooking } = await supa.from('bookings').select('id, booking_ref').limit(1).maybeSingle()
if (anyBooking) {
  console.log(`  Testing with: ${anyBooking.booking_ref} (${anyBooking.id})\n`)

  // Try the same query as /api/admin/bookings/[id]
  const { data, error } = await supa
    .from('bookings')
    .select(`*, guests(*), rooms(*, beds(*)), properties(*), agents(id, name)`)
    .eq('id', anyBooking.id)
    .single()

  if (error) {
    console.log('  ❌ API query FAILS with:', error.message)
    console.log('  → This is why /admin/bookings/[id] shows "Booking not found"\n')
  } else {
    console.log('  ✅ API query works:', data.booking_ref)
  }
} else {
  console.log('  No bookings found in DB')
}
