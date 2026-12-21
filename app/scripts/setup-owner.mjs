// scripts/setup-owner.mjs — bootstrap the first owner account
// Usage:  node scripts/setup-owner.mjs
//
// Requires: .env.local with NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
// Requires: Migration 005 has been run in Supabase SQL Editor

import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

// ─── 1. Read .env.local manually (no dotenv dep needed) ───────────────
const __dirname = dirname(fileURLToPath(import.meta.url))
const envPath = resolve(__dirname, '..', '.env.local')
let envText
try { envText = readFileSync(envPath, 'utf8') }
catch { console.error(`✗ Cannot read ${envPath}`); process.exit(1) }

const env = Object.fromEntries(
  envText.split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] })
)

const SUPABASE_URL  = env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE_KEY   = env.SUPABASE_SERVICE_ROLE_KEY
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('✗ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}

// ─── 2. Owner config — edit here if you want different values ─────────
const OWNER = {
  email:     'gguy.rb@gmail.com',
  password:  'Sann@9098',
  full_name: 'Naphatphon',
  role:      'owner',
}

// ─── 3. Run ───────────────────────────────────────────────────────────
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
})

console.log('━'.repeat(60))
console.log('SANN Hostel OS — Owner Setup')
console.log('━'.repeat(60))
console.log(`Supabase: ${SUPABASE_URL}`)
console.log(`Email:    ${OWNER.email}`)
console.log(`Name:     ${OWNER.full_name}`)
console.log(`Role:     ${OWNER.role}`)
console.log()

// 3a. Check staff table exists (migration 005 run?)
const { error: tableCheck } = await admin.from('staff').select('id').limit(1)
if (tableCheck) {
  console.error('✗ Cannot access "staff" table:', tableCheck.message)
  console.error('  → Run supabase/migrations/005_staff_auth_and_rbac.sql in SQL Editor first.')
  process.exit(1)
}
console.log('✓ Migration 005 detected')

// 3b. Check if email already exists in auth
const { data: existing } = await admin.auth.admin.listUsers()
const existingUser = existing?.users?.find(u => u.email?.toLowerCase() === OWNER.email.toLowerCase())

let userId
if (existingUser) {
  console.log(`! User ${OWNER.email} already exists in Auth (uid: ${existingUser.id})`)
  userId = existingUser.id
  // Update password to the new one
  const { error: updErr } = await admin.auth.admin.updateUserById(userId, { password: OWNER.password })
  if (updErr) { console.error('✗ Failed to update password:', updErr.message); process.exit(1) }
  console.log('✓ Password updated')
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: OWNER.email,
    password: OWNER.password,
    email_confirm: true,
    user_metadata: { full_name: OWNER.full_name },
  })
  if (error) { console.error('✗ Failed to create auth user:', error.message); process.exit(1) }
  userId = data.user.id
  console.log(`✓ Auth user created (uid: ${userId})`)
}

// 3c. Upsert staff profile
const { error: staffErr } = await admin.from('staff').upsert({
  id:        userId,
  full_name: OWNER.full_name,
  email:     OWNER.email,
  role:      OWNER.role,
  active:    true,
}, { onConflict: 'id' })

if (staffErr) {
  console.error('✗ Failed to upsert staff profile:', staffErr.message)
  process.exit(1)
}
console.log('✓ Staff profile saved (role: owner)')

console.log()
console.log('━'.repeat(60))
console.log('✅ DONE — you can now log in:')
console.log()
console.log(`   URL:      http://localhost:3000/login`)
console.log(`   Email:    ${OWNER.email}`)
console.log(`   Password: ${OWNER.password}`)
console.log('━'.repeat(60))
