// Check what /api/admin/properties returns (ordering matters)
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envText = readFileSync(resolve(__dirname, '..', '.env.local'), 'utf8')
const env = Object.fromEntries(envText.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
const supa = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Match the API route (order ascending by created_at)
const { data } = await supa
  .from('properties')
  .select('id, name, slug, property_type, created_at, active')
  .order('created_at', { ascending: true })

console.log('Properties in order:')
for (const [i, p] of data.entries()) {
  console.log(`  [${i}] ${p.slug.padEnd(10)} | type=${p.property_type} | active=${p.active} | id=${p.id}`)
}

console.log('\nBookings count per property:')
for (const p of data) {
  const { count } = await supa.from('bookings').select('*', { count: 'exact', head: true }).eq('property_id', p.id)
  console.log(`  ${p.slug.padEnd(10)} → ${count} bookings`)
}
