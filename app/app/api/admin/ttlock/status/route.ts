// GET /api/admin/ttlock/status — connectivity check for the TTLock integration.
// Confirms the env is set, authenticates, and lists the locks + gateways so you can
// see each lockId (needed to map locks to rooms) and confirm the account is right.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { ttlockEnabled, getAccessToken, listLocks, listGateways, ttlockProbe } from '@/lib/ttlock'

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard

  if (!ttlockEnabled()) {
    return NextResponse.json({
      enabled: false,
      hint: 'Set TTLOCK_CLIENT_ID, TTLOCK_CLIENT_SECRET, TTLOCK_USERNAME, TTLOCK_PASSWORD in the environment.',
    })
  }

  // /status?debug=1 → probe every known data-center to find where the locks live.
  if (req.nextUrl.searchParams.get('debug')) {
    return NextResponse.json({ enabled: true, probe: await ttlockProbe() })
  }

  const tok = await getAccessToken(true)
  if (!tok.ok) return NextResponse.json({ enabled: true, connected: false, error: tok.error })

  const [locks, gws] = await Promise.all([listLocks(), listGateways()])
  return NextResponse.json({
    enabled: true,
    connected: true,
    lock_count: locks.ok ? locks.locks.length : null,
    locks: locks.ok
      ? locks.locks.map(l => ({ lockId: l.lockId, name: l.lockAlias || l.lockName || `Lock ${l.lockId}`, battery: l.electricQuantity }))
      : { error: locks.error },
    gateway_count: gws.ok ? gws.gateways.length : null,
    gateways: gws.ok ? gws.gateways.map(g => ({ name: g.gatewayName, mac: g.gatewayMac, locks: g.lockNum })) : { error: gws.error },
  })
}
