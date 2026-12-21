// /api/admin/lost-found — lost property, from the desk. See lib/lost-found-route.
import { NextRequest } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff } from '@/lib/auth'
import { lostGet, lostPost, lostPatch, lostDelete, type LostOwner } from '@/lib/lost-found-route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function owner(): Promise<LostOwner | null> {
  const staff = await getCurrentStaff().catch(() => null)
  if (!staff) return null
  return {
    name: staff.full_name || staff.email || 'เจ้าหน้าที่',
    // An owner sees every property; anyone else sees the ones they are given,
    // and an empty list means no limit — the same rule the rest of admin uses.
    propertyIds: staff.role === 'owner' || !staff.property_ids?.length ? null : staff.property_ids,
    canDelete: true,
  }
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  return lostGet(req, (await owner())!)
}
export async function POST(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  return lostPost(req, (await owner())!)
}
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  return lostPatch(req, (await owner())!)
}
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  return lostDelete(req, (await owner())!)
}
