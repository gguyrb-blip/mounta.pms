// lib/locks/ttlock.ts — TTLock Open Platform adapter (ISON locks run on TTLock).
// Called via lib/locks createStayPin() once the env vars below are set.
//
// ENV (all server-side):
//   TTLOCK_CLIENT_ID      — from open.ttlock.com developer console
//   TTLOCK_CLIENT_SECRET
//   TTLOCK_USERNAME       — the TTLock app account that owns/admins the lock
//   TTLOCK_PASSWORD       — that account's password (we MD5 it as the API requires)
//                           or set TTLOCK_PASSWORD_MD5 directly instead
//   TTLOCK_LOCK_ID        — numeric lockId (run listLocks() below to find it)
//   TTLOCK_API_BASE       — optional; default https://euopen.ttlock.com
//                           (if the lock/account isn't found, try https://open.ttlock.com)
//   TTLOCK_USE_GATEWAY=1  — optional; push a CUSTOM code via the WiFi gateway
//                           (exact validity, remotely deletable). Without it we use
//                           the lock's OFFLINE algorithm code (no gateway needed).
//
// Passcode rules (per TTLock docs):
//   /v3/keyboardPwd/get  (offline)  — start/end must be on the HOUR; the code must be
//                                     used at least once within 24h of its start time.
//   /v3/keyboardPwd/add  (gateway)  — custom code, exact start/end, addType=2.
// Our stay window (check-in 15:00 → check-out 12:00, TH time) satisfies both.
import { createHash } from 'node:crypto'
import type { StayPinInput, StayPin } from './index'

const BASE = () => process.env.TTLOCK_API_BASE || 'https://euopen.ttlock.com'
const TZ = '+07:00' // Thailand

const md5 = (s: string) => createHash('md5').update(s).digest('hex').toLowerCase()

// ── OAuth token (cached per warm serverless instance) ──────────────────
let tokenCache: { token: string; expiresAt: number } | null = null

async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 60_000) return tokenCache.token

  const clientId = process.env.TTLOCK_CLIENT_ID
  const clientSecret = process.env.TTLOCK_CLIENT_SECRET
  const username = process.env.TTLOCK_USERNAME
  const passwordMd5 = process.env.TTLOCK_PASSWORD_MD5 || (process.env.TTLOCK_PASSWORD ? md5(process.env.TTLOCK_PASSWORD) : '')
  if (!clientId || !clientSecret || !username || !passwordMd5) {
    throw new Error('TTLock env not configured (TTLOCK_CLIENT_ID / SECRET / USERNAME / PASSWORD)')
  }

  const res = await fetch(`${BASE()}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ clientId, clientSecret, username, password: passwordMd5 }),
  })
  const data = await res.json()
  if (!res.ok || !data.access_token) {
    throw new Error(`TTLock auth failed: ${data.errmsg || data.error_description || JSON.stringify(data)}`)
  }
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 7200) * 1000 }
  return tokenCache.token
}

async function api(path: string, params: Record<string, string | number>): Promise<Record<string, unknown>> {
  const accessToken = await getAccessToken()
  const body = new URLSearchParams({
    clientId: process.env.TTLOCK_CLIENT_ID!,
    accessToken,
    date: String(Date.now()),
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  })
  const res = await fetch(`${BASE()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = await res.json()
  // TTLock signals errors with a non-zero errcode even on HTTP 200
  if (data.errcode && Number(data.errcode) !== 0) {
    throw new Error(`TTLock ${path} error ${data.errcode}: ${data.errmsg || 'unknown'}`)
  }
  return data
}

// ── Stay-window helpers ─────────────────────────────────────────────────
const floorToHour = (ms: number) => ms - (ms % 3_600_000)

function stayWindow(input: StayPinInput): { startMs: number; endMs: number } {
  const idealStart = Date.parse(`${input.checkIn}T15:00:00${TZ}`)
  const endMs = Date.parse(`${input.checkOut}T12:00:00${TZ}`)
  // Late-night / early walk-ins: if the guest pays BEFORE 15:00 on the check-in
  // date, start the code now (floored to the hour) so they aren't locked out.
  const startMs = Math.min(idealStart, floorToHour(Date.now()))
  return { startMs, endMs }
}

// ── Provider entry (called from lib/locks/index.ts) ─────────────────────
export async function ttlockCreateStayPin(input: StayPinInput): Promise<StayPin> {
  const lockId = process.env.TTLOCK_LOCK_ID
  if (!lockId) throw new Error('TTLOCK_LOCK_ID not configured')
  const { startMs, endMs } = stayWindow(input)
  const expiresAt = new Date(endMs).toISOString()

  // Mode B — custom code via WiFi gateway (exact validity, remotely deletable)
  if (process.env.TTLOCK_USE_GATEWAY === '1') {
    const pin = String(Math.floor(100000 + Math.random() * 900000))
    try {
      await api('/v3/keyboardPwd/add', {
        lockId,
        keyboardPwd: pin,
        keyboardPwdName: input.bookingRef,
        startDate: startMs,
        endDate: endMs,
        addType: 2, // via gateway
      })
      return { pin, provider: 'ttlock-gateway', expiresAt }
    } catch (e) {
      // Gateway offline? Fall through to the offline algorithm code below.
      console.error('[ttlock] gateway add failed, falling back to offline code:', (e as Error).message)
    }
  }

  // Mode A — offline algorithm code (no gateway required)
  const data = await api('/v3/keyboardPwd/get', {
    lockId,
    keyboardPwdVersion: Number(process.env.TTLOCK_PWD_VERSION) || 4,
    keyboardPwdType: 3, // period (valid from startDate to endDate)
    startDate: startMs,
    endDate: endMs,
  })
  const pin = String(data.keyboardPwd ?? '')
  if (!pin) throw new Error('TTLock returned no passcode')
  return { pin, provider: 'ttlock', expiresAt }
}

// ── One-off helper: find your lockId (call from a script, not the app) ──
// Example:  npx tsx -e "import('./lib/locks/ttlock').then(m => m.listLocks().then(console.log))"
export async function listLocks(): Promise<{ lockId: number; lockAlias: string }[]> {
  const data = await api('/v3/lock/list', { pageNo: 1, pageSize: 100 })
  const list = (data.list ?? []) as { lockId: number; lockAlias: string }[]
  return list.map(l => ({ lockId: l.lockId, lockAlias: l.lockAlias }))
}
