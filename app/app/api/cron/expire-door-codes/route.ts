// Delete door passcodes for stays that finished days ago.
//
// GET  — Vercel Cron (02:00 Asia/Bangkok = 19:00 UTC) when it carries
//        CRON_SECRET. A staff GET without that header is ALWAYS a preview, so
//        the URL can be opened in a browser to see what would go without
//        anything going. Deleting is POST, or the cron.
// POST — staff-authenticated. ?dry=1 to preview, ?days= and ?limit= to override.
//
// WHY IT EXISTS
//
// Every stay mints a passcode on the lock, and nothing ever took one off. The
// codes expire on their own — the validity window ends at check-out — but an
// expired passcode is not a deleted one: it stays in the TTLock app's list,
// marked invalid, and the list is what a human scrolls when they need to find
// the code for the guest standing in front of them. Six weeks of hostel turnover
// buried it.
//
// The delete is best-effort and idempotent. revokeBookingPasscode clears the
// stored ids only after the lock confirms, so anything that fails — gateway
// offline, lock out of range — simply comes back on tomorrow's run. Nothing has
// to remember a queue.
//
// The window is deliberately generous. A code is dead at check-out; waiting
// days before removing the record costs nothing and means a stay that gets
// extended, or a guest who comes back for a bag, is never cut off by tidying.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireStaff } from '@/lib/require-staff'
import { revokeBookingPasscode } from '@/lib/ttlock-booking'
import { ttlockEnabled } from '@/lib/ttlock'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Days after the stay ends before its passcode is removed. */
const DEFAULT_DAYS = 3
/** Most passcodes to delete in one run. */
const DEFAULT_LIMIT = 25
/**
 * Stop and report rather than be killed mid-delete.
 *
 * Each delete goes out through the gateway to the lock and can take seconds, so
 * a fixed count is not a safe budget — the clock is. Whatever is left is simply
 * picked up by the next run, which is why nothing needs a queue.
 */
const TIME_BUDGET_MS = 45_000
/**
 * Wait between deletes.
 *
 * The first real run managed one delete and then failed eighty-nine times in a
 * row — the shape of a burst hitting a limit, not of ninety unreachable locks,
 * since the same job had already removed thirteen codes across earlier runs.
 * Each call also travels to a battery-powered lock that is not obliged to be
 * listening. Spacing them costs a slower drain and nothing else; the clock
 * budget already decides when to stop.
 */
const PACE_MS = 600

const bangkokDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' })
    .format(new Date(Date.now() + offsetDays * 86_400_000))

// `ok` is absent on a preview. A dry run that stamps every row "ok: true" reads
// as a list of successful deletions, which is the opposite of what happened.
interface Outcome {
  ref: string; check_out: string; status: string; ok?: boolean; error?: string
  /** Left on the lock because these live stays still hold the same passcode. */
  shared?: string[]
}

async function run({ dry, days, limit }: { dry: boolean; days: number; limit: number }) {
  const startedAt = Date.now()
  const cutoff = bangkokDate(-days)
  const supabase = await createClient()

  // Every status, not just checked_out. A cancelled booking whose revoke failed
  // at the time, or a no-show nobody closed, holds a passcode just as dead as a
  // completed stay's — and those are exactly the ones no one goes back for.
  // Ended-days-ago is the whole test; a stay that was extended has a later
  // check_out_date and is not eligible.
  const { data: rows, error } = await supabase.from('bookings')
    .select('id, booking_ref, status, check_out_date, ttlock_passcode_id, ttlock_lock_id')
    .not('ttlock_passcode_id', 'is', null)
    .lte('check_out_date', cutoff)
    .order('check_out_date')          // oldest first — the most buried in the app's list
    .limit(Math.max(1, Math.min(limit, 200)))
  if (error) return { error: error.message }

  const pending = rows ?? []
  const { count: total } = await supabase.from('bookings')
    .select('id', { count: 'exact', head: true })
    .not('ttlock_passcode_id', 'is', null)
    .lte('check_out_date', cutoff)

  const done: Outcome[] = []
  let stoppedEarly = false
  let first = true
  for (const b of pending) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) { stoppedEarly = true; break }
    const base = { ref: b.booking_ref, check_out: b.check_out_date, status: b.status }
    if (dry) { done.push(base); continue }
    if (!first) await new Promise(res => setTimeout(res, PACE_MS))
    first = false
    const r = await revokeBookingPasscode(supabase, b.id)
    // A passcode another live stay still holds is left on the lock on purpose,
    // and this booking's reference to it has been cleared — there is nothing
    // left for a later run to do, so it counts as handled rather than failed.
    // The cluster drains on its own: the last holder's run deletes it.
    done.push({ ...base, ok: r.revoked || !!r.shared, shared: r.shared ? r.heldBy : undefined, error: r.error })
  }

  const deleted = dry ? 0 : done.filter(d => d.ok).length
  const failed = dry ? [] : done.filter(d => !d.ok)
  // Whether this job can actually run, reported by the job itself.
  //
  // Both switches live in environment variables, which are invisible from every
  // screen the desk uses — so "is it on?" had no answer short of opening the
  // hosting dashboard. The preview is the natural place to answer it: it is
  // already the page someone opens before turning this loose on real locks.
  // Presence only, never the value.
  const hasSecret = !!process.env.CRON_SECRET
  const lockReady = ttlockEnabled()
  return {
    ok: true,
    dry,
    ready: lockReady && hasSecret,
    ttlock: lockReady ? 'on' : 'off — TTLOCK_* env not set, nothing would be deleted',
    cron_secret: hasSecret
      ? 'set — the nightly job can run'
      : 'NOT SET — the nightly job will refuse to run. Add CRON_SECRET in the hosting project and redeploy.',
    days, cutoff,
    eligible_total: total ?? 0,
    // A preview deletes nothing, so it must not report a count that reads like
    // it did — `deleted: 25` on a dry run is a sentence that says the opposite
    // of the truth, and `remaining` dropping by 25 agrees with it.
    ...(dry
      ? { would_delete: done.length, deleted: 0, remaining: total ?? 0 }
      : { deleted, failed: failed.length, remaining: Math.max(0, (total ?? 0) - deleted) }),
    examined: done.length,
    stopped_early: stoppedEarly,
    results: done,
  }
}

function params(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  const n = (k: string, d: number) => {
    const v = Number(sp.get(k))
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : d
  }
  return { days: n('days', DEFAULT_DAYS), limit: n('limit', DEFAULT_LIMIT) }
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const { days, limit } = params(req)

  if (secret && req.headers.get('authorization') === `Bearer ${secret}`) {
    return NextResponse.json(await run({ dry: false, days, limit }))
  }

  // Not the cron. Let staff look, but never let a plain URL delete anything:
  // opening this to see what it would do must not be the thing that does it.
  const guard = await requireStaff()
  if (!guard) return NextResponse.json(await run({ dry: true, days, limit }))

  // Neither. The other cron routes run unauthenticated when CRON_SECRET is
  // unset; this one removes passcodes from real doors, so it refuses instead —
  // and says why, because a job that quietly 401s every night looks exactly
  // like a job that has nothing to do.
  if (!secret) {
    return NextResponse.json({
      error: 'CRON_SECRET is not set. This job deletes passcodes from the locks, '
        + 'so it will not run unauthenticated. Set CRON_SECRET in the Vercel project and redeploy.',
    }, { status: 500 })
  }
  return guard
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const { days, limit } = params(req)
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  return NextResponse.json(await run({ dry, days, limit }))
}
