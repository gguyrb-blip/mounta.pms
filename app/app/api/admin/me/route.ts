import { NextResponse } from 'next/server'
import { getCurrentStaff } from '@/lib/auth'

// GET /api/admin/me — current logged-in staff (for client-side permission gating)
export async function GET() {
  const me = await getCurrentStaff()
  if (!me) return NextResponse.json({ staff: null }, { status: 401 })
  return NextResponse.json({ staff: me })
}
