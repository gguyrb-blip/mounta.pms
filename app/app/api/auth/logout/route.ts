import { NextResponse } from 'next/server'
import { createAuthClient, getCurrentStaff, logActivity } from '@/lib/auth'

export async function POST() {
  const staff = await getCurrentStaff()
  const supa = await createAuthClient()
  await supa.auth.signOut()
  if (staff) await logActivity({ id: staff.id, email: staff.email }, 'logout')
  return NextResponse.json({ ok: true })
}
