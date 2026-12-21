// /api/admin/push — this staff member's phone notifications. See lib/push-route.
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentStaff } from '@/lib/auth'
import { pushGet, pushPost, pushDelete } from '@/lib/push-route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function owner() {
  const me = await getCurrentStaff().catch(() => null)
  return me ? { staffId: me.id } : null
}
const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

export async function GET(req: NextRequest) { const o = await owner(); return o ? pushGet(req, o) : denied() }
export async function POST(req: NextRequest) { const o = await owner(); return o ? pushPost(req, o) : denied() }
export async function DELETE(req: NextRequest) { const o = await owner(); return o ? pushDelete(req, o) : denied() }
