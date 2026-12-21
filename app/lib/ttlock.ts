// lib/ttlock.ts — TTLock (Sciener) Cloud API client for the SANN door locks.
// One TTLock app account owns every lock, so these credentials are account-level:
// the per-property lock is selected by lockId (see lib/ttlock-booking.ts).
//
// Env-gated: stays dormant unless all four TTLOCK_* env vars are set, so the rest
// of the app is unaffected until the integration is switched on. All times in the
// TTLock API are epoch MILLISECONDS. The account password is sent as md5(password).
//
// Required env (server-only — never exposed to the browser):
//   TTLOCK_CLIENT_ID       from the TTLock Open Platform app
//   TTLOCK_CLIENT_SECRET   from the TTLock Open Platform app (secret!)
//   TTLOCK_USERNAME        the TTLock *app* account that owns the locks
//   TTLOCK_PASSWORD        that account's password (md5'd before sending)
//   TTLOCK_API_BASE        optional, defaults to https://api.ttlock.com
import crypto from 'crypto'

const BASE = (process.env.TTLOCK_API_BASE || 'https://api.ttlock.com').replace(/\/+$/, '')

export function ttlockEnabled(): boolean {
  return !!(process.env.TTLOCK_CLIENT_ID && process.env.TTLOCK_CLIENT_SECRET
    && process.env.TTLOCK_USERNAME && process.env.TTLOCK_PASSWORD)
}

// TTLock wants the password field as the lowercase-hex md5 of the plaintext password.
function md5(s: string): string {
  return crypto.createHash('md5').update(s, 'utf8').digest('hex')
}

type TTResp = Record<string, unknown> & { errcode?: number; errmsg?: string; list?: unknown[]; __error?: string }

// Best-effort module-scope token cache. Serverless may reset it between invocations;
// we simply re-fetch on a miss, so this is an optimisation, not a correctness need.
let cached: { token: string; exp: number } | null = null

export async function getAccessToken(force = false): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!ttlockEnabled()) return { ok: false, error: 'ttlock disabled (env not set)' }
  if (!force && cached && cached.exp > Date.now() + 60_000) return { ok: true, token: cached.token }
  const body = new URLSearchParams({
    clientId: process.env.TTLOCK_CLIENT_ID!,
    clientSecret: process.env.TTLOCK_CLIENT_SECRET!,
    username: process.env.TTLOCK_USERNAME!,
    password: md5(process.env.TTLOCK_PASSWORD!),
    grant_type: 'password',
  })
  try {
    const res = await fetch(`${BASE}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const j = (await res.json()) as TTResp & { access_token?: string; expires_in?: number }
    if (!j.access_token) return { ok: false, error: `token failed: ${j.errcode ?? ''} ${j.errmsg ?? JSON.stringify(j).slice(0, 160)}` }
    const ttlMs = (j.expires_in ?? 7776000) * 1000
    // Cache conservatively — never trust it for more than an hour.
    cached = { token: j.access_token, exp: Date.now() + Math.min(ttlMs, 3_600_000) }
    return { ok: true, token: j.access_token }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'token error' }
  }
}

// Shared param builder — every authed call carries clientId + accessToken + date(ms).
async function authedParams(extra: Record<string, string | number>): Promise<URLSearchParams | { __error: string }> {
  const tok = await getAccessToken()
  if (!tok.ok) return { __error: tok.error }
  const p = new URLSearchParams({
    clientId: process.env.TTLOCK_CLIENT_ID!,
    accessToken: tok.token,
    date: String(Date.now()),
  })
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v))
  return p
}

async function apiGet(path: string, extra: Record<string, string | number>): Promise<TTResp> {
  const p = await authedParams(extra)
  if ('__error' in p) return { __error: p.__error }
  const res = await fetch(`${BASE}${path}?${p.toString()}`, { method: 'GET' })
  return (await res.json()) as TTResp
}

async function apiPost(path: string, extra: Record<string, string | number>): Promise<TTResp> {
  const p = await authedParams(extra)
  if ('__error' in p) return { __error: p.__error }
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: p,
  })
  return (await res.json()) as TTResp
}

export interface TTLock { lockId: number; lockName?: string; lockAlias?: string; electricQuantity?: number }
export async function listLocks(): Promise<{ ok: true; locks: TTLock[] } | { ok: false; error: string }> {
  const j = await apiGet('/v3/lock/list', { pageNo: 1, pageSize: 100 })
  if (j.__error) return { ok: false, error: j.__error }
  if (j.errcode) return { ok: false, error: `${j.errcode} ${j.errmsg ?? ''}` }
  return { ok: true, locks: (j.list as TTLock[]) ?? [] }
}

export interface TTGateway { gatewayId?: number; gatewayMac?: string; gatewayName?: string; lockNum?: number }
export async function listGateways(): Promise<{ ok: true; gateways: TTGateway[] } | { ok: false; error: string }> {
  const j = await apiGet('/v3/gateway/list', { pageNo: 1, pageSize: 100 })
  if (j.__error) return { ok: false, error: j.__error }
  if (j.errcode) return { ok: false, error: `${j.errcode} ${j.errmsg ?? ''}` }
  return { ok: true, gateways: (j.list as TTGateway[]) ?? [] }
}

/** TTLock: "Passcode with this validity period has been generated before and
 *  deleted." The offline algorithm derives the code from the lock + the exact
 *  window, so a window can only be spent once. */
export const ERR_PERIOD_SPENT = -1026

// Generate a random keypad passcode valid for [startMs, endMs) on a lock.
// keyboardPwdType 3 = period passcode. With a WiFi gateway in range the code is
// pushed to the lock automatically; the returned string is what the guest types.
export async function generatePeriodPasscode(
  lockId: number, startMs: number, endMs: number, name?: string,
): Promise<{ ok: true; passcode: string; keyboardPwdId: number } | { ok: false; error: string; errcode?: number }> {
  const j = await apiPost('/v3/keyboardPwd/get', {
    lockId, keyboardPwdType: 3, startDate: startMs, endDate: endMs, ...(name ? { keyboardPwdName: name } : {}),
  })
  if (j.__error) return { ok: false, error: j.__error }
  // errcode is surfaced separately: the caller has to react to -1026 ("this
  // validity period was generated before and deleted") by changing the window,
  // which it cannot do from a formatted string.
  if (j.errcode) return { ok: false, error: `${j.errcode} ${j.errmsg ?? ''}`, errcode: Number(j.errcode) }
  const pwd = j.keyboardPwd
  if (!pwd) return { ok: false, error: 'no passcode returned' }
  return { ok: true, passcode: String(pwd), keyboardPwdId: Number(j.keyboardPwdId) }
}

// Diagnostic: try each known TTLock data-center with the configured credentials
// and report where the account + its locks actually live. Useful when auth
// succeeds but 0 locks show — usually a same-email-different-server split, where
// the API must point at the base that holds the locks (set TTLOCK_API_BASE).
const KNOWN_BASES = ['https://api.ttlock.com', 'https://euapi.ttlock.com']

export async function ttlockProbe(): Promise<Record<string, unknown>[]> {
  if (!ttlockEnabled()) return [{ error: 'ttlock disabled (env not set)' }]
  const cid = process.env.TTLOCK_CLIENT_ID!
  const csec = process.env.TTLOCK_CLIENT_SECRET!
  const user = process.env.TTLOCK_USERNAME!
  const pwmd5 = md5(process.env.TTLOCK_PASSWORD!)
  const results: Record<string, unknown>[] = []
  for (const raw of KNOWN_BASES) {
    const b = raw.replace(/\/+$/, '')
    try {
      const tr = await fetch(`${b}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ clientId: cid, clientSecret: csec, username: user, password: pwmd5, grant_type: 'password' }),
      })
      const tj = (await tr.json()) as Record<string, unknown>
      if (!tj.access_token) {
        results.push({ base: b, auth: false, token_error: `${tj.errcode ?? ''} ${tj.errmsg ?? ''}`.trim() })
        continue
      }
      const qs = new URLSearchParams({ clientId: cid, accessToken: String(tj.access_token), date: String(Date.now()), pageNo: '1', pageSize: '100' })
      const lr = await fetch(`${b}/v3/lock/list?${qs.toString()}`)
      const lj = (await lr.json()) as Record<string, unknown>
      const list = Array.isArray(lj.list) ? lj.list : []
      results.push({ base: b, auth: true, uid: tj.uid, lock_count: list.length, list_errcode: lj.errcode ?? 0, list_errmsg: lj.errmsg ?? null })
    } catch (e) {
      results.push({ base: b, auth: false, error: e instanceof Error ? e.message : 'probe failed' })
    }
  }
  return results
}

// Set a CUSTOM keypad passcode (you choose the digits, e.g. last 4 of the phone)
// valid for [startMs, endMs). addType 2 = push via gateway/wifi (needs the lock
// online). TTLock requires 4–9 digits and may reject weak/duplicate codes.
export async function addCustomPasscode(
  lockId: number, passcode: string, startMs: number, endMs: number, name?: string,
): Promise<{ ok: true; keyboardPwdId: number } | { ok: false; error: string }> {
  const j = await apiPost('/v3/keyboardPwd/add', {
    lockId, keyboardPwd: passcode, startDate: startMs, endDate: endMs, addType: 2,
    ...(name ? { keyboardPwdName: name } : {}),
  })
  if (j.__error) return { ok: false, error: j.__error }
  if (j.errcode) return { ok: false, error: `${j.errcode} ${j.errmsg ?? ''}` }
  if (!j.keyboardPwdId) return { ok: false, error: 'no keyboardPwdId returned' }
  return { ok: true, keyboardPwdId: Number(j.keyboardPwdId) }
}

// Delete a previously issued passcode. deleteType 2 = via gateway/wifi (remote).
export async function deletePasscode(lockId: number, keyboardPwdId: number):
  Promise<{ ok: true } | { ok: false; error: string }> {
  const j = await apiPost('/v3/keyboardPwd/delete', { lockId, keyboardPwdId, deleteType: 2 })
  if (j.__error) return { ok: false, error: j.__error }
  if (j.errcode) return { ok: false, error: `${j.errcode} ${j.errmsg ?? ''}` }
  return { ok: true }
}
