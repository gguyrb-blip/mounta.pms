// lib/audit — one-line audit logging for admin mutations (server-only).
//
// Every write in the admin panel should leave a trace of WHO changed WHAT, from
// which value to which value. Routes call:
//
//   await audit('room.update', { type: 'room', id }, { name: '11', changes })
//
// The staff member is resolved here, so a route never has to thread the session
// through. Failures are swallowed inside logActivity — an audit write must never
// break the operation it is recording.
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { ping, staffChannel } from '@/lib/guest-chat'
import { BELL_EVENT, isBellAction } from '@/lib/bell-actions'

/** Never write these into the log, whatever their value. */
const SECRET = /password|passcode|secret|token|key_box_code|door_code|pin\b/i

export interface Change { from: unknown; to: unknown }
export type Changes = Record<string, Change>

const numeric = (v: unknown) =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)))

function same(a: unknown, b: unknown) {
  if (a === b) return true
  // Admin forms submit strings ("3", "3200.00") against numeric columns; without
  // this every save would log a change that never happened.
  if (numeric(a) && numeric(b)) return Number(a) === Number(b)
  if ((a ?? null) === null && (b ?? null) === null) return true
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/**
 * Fields that actually changed, as { field: { from, to } }.
 * Only keys present in `after` are considered, so a PATCH of two fields never
 * logs the other forty as "unchanged". Secret-looking fields record that they
 * changed without recording the value.
 */
export function diffFields(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
): Changes {
  const out: Changes = {}
  for (const [k, to] of Object.entries(after)) {
    const from = before?.[k]
    if (same(from, to)) continue
    out[k] = SECRET.test(k) ? { from: '•••', to: '•••' } : { from: from ?? null, to: to ?? null }
  }
  return out
}

export async function audit(
  action: string,
  target?: { type?: string; id?: string },
  meta?: Record<string, unknown>,
) {
  const me = await getCurrentStaff().catch(() => null)
  await logActivity(
    me ? { id: me.id, email: me.email } : null,
    action,
    target,
    meta,
  )
  // If this row will appear in the bell, tell the open admin screens now
  // rather than letting them find out on their next sweep. Only for the
  // handful of actions the bell is actually built from — see lib/bell-actions.
  // Never awaited for its own sake and never allowed to throw: a missed ping
  // costs a few minutes of staleness, a thrown one would undo the write that
  // has already happened.
  if (isBellAction(action)) {
    await ping(staffChannel(), { action }, BELL_EVENT).catch(() => null)
  }
}

/** Log only when something actually changed — avoids a wall of empty entries. */
export async function auditChanges(
  action: string,
  target: { type?: string; id?: string },
  changes: Changes,
  extra?: Record<string, unknown>,
) {
  if (Object.keys(changes).length === 0) return
  await audit(action, target, { ...extra, changes })
}
