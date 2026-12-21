// lib/ttlock-booking.ts — booking-aware TTLock helpers (need Supabase access).
// Kept separate from lib/ttlock.ts (pure API client) so the client stays free of
// DB deps.
import type { createClient } from '@/lib/supabase/server'
import { DEFAULT_CHECK_IN_TIME } from './stay-times'
import { generatePeriodPasscode, addCustomPasscode, deletePasscode, ttlockEnabled, ERR_PERIOD_SPENT } from '@/lib/ttlock'

type SB = Awaited<ReturnType<typeof createClient>>

// Epoch-ms for a Bangkok (UTC+7, no DST) date + "HH:MM" time.
function bangkokMs(dateStr: string, timeStr: string | null | undefined, fallback: string): number {
  return Date.parse(`${dateStr}T${(timeStr || fallback).slice(0, 5)}:00+07:00`)
}

// TTLock's offline algorithm passcodes require the validity window to start and
// end ON THE HOUR. Property check-in/out times are staff-editable in Settings, so
// snap outward (never shortening the guest's window) rather than trusting them.
const HOUR = 3_600_000
const floorHour = (ms: number) => ms - (ms % HOUR)
const ceilHour = (ms: number) => (ms % HOUR === 0 ? ms : floorHour(ms) + HOUR)

/**
 * Other live bookings still holding this exact passcode on this exact lock.
 *
 * ONE PASSCODE CAN BELONG TO SEVERAL GUESTS, and nothing in our code made that
 * happen. Ask TTLock for a random passcode over a given window on a given lock
 * and it answers with the SAME code and the same keyboardPwdId it already
 * issued for that window — which at a hostel is the common case, because every
 * guest arriving Sunday and leaving Monday gets the identical window.
 *
 * On the night of 8 Nov 2026 three unrelated guests at Thung Sao — SANN00849,
 * SANN00862 and SANN00820 — all held #131823434. Eleven such clusters exist in
 * the history, one of them five guests wide.
 *
 * That is harmless until something deletes one. deletePasscode takes the
 * passcode id, not the booking, so revoking a single no-show would have taken
 * the front-door code away from everyone else sharing it, silently, while they
 * were out. The first anyone would know is a guest standing at the door at
 * midnight with a code the lock no longer recognises.
 *
 * So a passcode is only removed from the lock when the LAST holder lets go of
 * it. Everyone before that just drops their own reference. This is refcounting,
 * and the count lives in the bookings table because that is the only place that
 * knows who is still expecting the door to open.
 *
 * "Live" is confirmed or checked_in. A cancelled or checked-out stay has no
 * claim on a door, and counting it would strand the code on the lock for good.
 */
async function otherHoldersOf(
  supabase: SB, bookingId: string, lockId: number, pwdId: number,
): Promise<string[]> {
  if (!pwdId || !lockId) return []
  const { data, error } = await supabase.from('bookings')
    .select('booking_ref')
    .eq('ttlock_passcode_id', pwdId)
    .eq('ttlock_lock_id', lockId)
    .neq('id', bookingId)
    .in('status', ['confirmed', 'checked_in'])
  // A failed lookup must not become a licence to delete: if we cannot prove
  // nobody else holds it, behave as though somebody does. A code left on the
  // lock an extra night costs nothing; one removed from under a guest costs
  // them their room.
  if (error) return ['(unknown)']
  return (data ?? []).map(r => r.booking_ref as string)
}

export type IssueResult =
  | { ok: true; door_code: string; expires_at: string; starts_at: string }
  | { ok: false; reason: string; skip?: boolean; code?: 'OLD_PASSCODE_STUCK' }

// Optional manual validity window, e.g. an early arrival. Local Bangkok wall-clock
// "YYYY-MM-DDTHH:mm" (what an <input type="datetime-local"> produces). Omitted →
// the property's check-in/check-out times are used.
export interface IssueOptions {
  startLocal?: string | null
  endLocal?: string | null
  /** Re-issue even though the previous passcode could not be removed. See below. */
  force?: boolean
}

/**
 * Remove the passcode this booking already holds, before minting its successor.
 *
 * The stored id is the ONLY handle anyone has on a passcode. Overwriting it
 * while the old code is still on the lock strands that code for good: it keeps
 * working until its window closes, then sits in the TTLock app's list marked
 * invalid — and nothing can ever find it again, because the cancel path and the
 * nightly cleanup both look it up by the id that was just thrown away.
 *
 * So a failed delete now stops the re-issue instead of quietly creating one of
 * those. The old code stays on the lock AND in the database, which means the
 * guest still holds a code that works and a human can see what happened.
 *
 * `force` is that human deciding the orphan is acceptable — it is never the
 * default, and it is recorded.
 */
async function clearPreviousPasscode(
  supabase: SB, bookingId: string,
  oldLockId: number, oldPwd: number, force: boolean, bookingRef: string,
): Promise<{ ok: true } | { ok: false; reason: string; code: 'OLD_PASSCODE_STUCK' }> {
  if (!oldPwd) return { ok: true }

  // Shared with another live stay — see otherHoldersOf. Re-issuing for THIS
  // booking must not take the code off the lock while they still need it, so
  // the old reference is simply dropped. There is nothing to get stuck on and
  // nothing to force.
  const others = await otherHoldersOf(supabase, bookingId, oldLockId, oldPwd)
  if (others.length) {
    console.warn(`[ttlock] ${bookingRef}: passcode ${oldPwd} on lock ${oldLockId} left in place — `
      + `still held by ${others.join(', ')}`)
    return { ok: true }
  }

  let last = ''
  // Twice: these calls travel through a gateway to a battery-powered lock, and
  // the common failure is a moment of silence rather than a real refusal.
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await deletePasscode(oldLockId, oldPwd)
    if (res.ok) return { ok: true }
    last = res.error
  }
  if (force) {
    console.warn(`[ttlock] ${bookingRef}: forced re-issue over undeleted passcode ${oldPwd} on lock ${oldLockId} — ${last}`)
    return { ok: true }
  }
  return {
    ok: false,
    code: 'OLD_PASSCODE_STUCK',
    reason: `ลบรหัสเดิมออกจากล็อกไม่สำเร็จ (${last}) — รหัสเดิมยังใช้งานได้อยู่ `
      + 'ลองใหม่อีกครั้ง หรือลบรหัสเดิมในแอป TTLock เองก่อน แล้วค่อยออกรหัสใหม่',
  }
}

// Seconds are optional — <input type="datetime-local"> normally emits HH:mm, but
// some browsers include :ss.
const LOCAL_DT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/
// Parse a Bangkok wall-clock string to epoch ms (NaN when malformed/invalid).
const bangkokLocalMs = (s: string) => {
  const m = LOCAL_DT.exec(s)
  return m ? Date.parse(`${m[1]}:00+07:00`) : NaN
}
/**
 * How long a door code lasts past the property's own check-out time.
 * Shown to nobody: the guest's pass and every email still say 11:00.
 */
const DOOR_GRACE_UNTIL = '12:00'

const MAX_WINDOW_MS = 180 * 24 * 3_600_000

// Which physical lock a booking's door code is programmed on. One TTLock app
// account owns every lock, so the API credentials are account-level and only the
// lockId differs: a room's own lock if it has one, otherwise the property's
// front-door lock (rooms.ttlock_lock_id, properties.ttlock_lock_id — set in Rooms
// and Settings). The booking row carries room_id, or bed_id for a dorm bed.
const LOCK_SELECT = 'rooms(ttlock_lock_id), beds(rooms(ttlock_lock_id)), properties(ttlock_lock_id)'

const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null

function lockIdFor(b: { rooms?: unknown; beds?: unknown; properties?: unknown } | null | undefined): number {
  if (!b) return 0
  const room = one<{ ttlock_lock_id?: number | string | null }>(b.rooms)
  const bedRoom = one<{ ttlock_lock_id?: number | string | null }>(one<{ rooms?: unknown }>(b.beds)?.rooms)
  const prop = one<{ ttlock_lock_id?: number | string | null }>(b.properties)
  return Number(room?.ttlock_lock_id || bedRoom?.ttlock_lock_id || prop?.ttlock_lock_id || 0) || 0
}

// Issue (or re-issue) the TTLock door passcode for a booking on its property's lock,
// valid check-in→check-out. `skip:true` = not applicable (TTLock off / property has
// no lock configured) — a soft no-op, not an error.
//
// The code is GENERATED BY THE LOCK (offline algorithm, /v3/keyboardPwd/get) — we do
// not choose the digits. Setting a chosen code (e.g. "333" + last 4 of the guest's
// phone, the scheme staff used to program by hand) needs /v3/keyboardPwd/add with
// addType=2, which pushes the code through a WiFi gateway; on these locks that call
// returns TTLock errcode 1 ("failed or means no"), i.e. the lock isn't reachable that
// way. Verified 2026-07-30 on the Hatyai lock. If a gateway is added later, switch
// back via addCustomPasscode() in lib/ttlock.ts.
//
// NOTE: the trailing "#" guests press is the keypad's CONFIRM key, never part of the
// stored passcode (TTLock passcodes are digits only). The check-in form appends it
// for display.
interface LockContext {
  lockId: number; startMs: number; endMs: number; bookingRef: string
  oldPwd: number; oldLockId: number
}

/** Everything both issue paths need: which lock, which window, what to revoke. */
async function bookingLockContext(
  supabase: SB, bookingId: string, opts?: IssueOptions,
): Promise<LockContext | { ok: false; reason: string; skip?: boolean }> {
  const { data: b, error: bErr } = await supabase.from('bookings')
    .select(`id, booking_ref, check_in_date, check_out_date, ttlock_passcode_id, ttlock_lock_id, properties(name, check_in_time, check_out_time, ttlock_lock_id), rooms(ttlock_lock_id), beds(rooms(ttlock_lock_id))`)
    .eq('id', bookingId).maybeSingle()
  // Surface the real DB error (e.g. a missing column when migration 040 hasn't
  // run) instead of masking it as "booking not found".
  if (bErr) return { ok: false, reason: `DB: ${bErr.message} (รัน migration 040 หรือยัง?)` }
  if (!b) return { ok: false, reason: 'ไม่พบการจอง' }

  const propRaw = b.properties as unknown
  const prop = ((Array.isArray(propRaw) ? propRaw[0] : propRaw) ?? {}) as { name?: string; check_in_time?: string; check_out_time?: string }
  const lockId = lockIdFor(b)
  if (!lockId) return { ok: false, reason: 'ห้องหรือที่พักนี้ยังไม่ได้ผูกกับล็อก TTLock (ตั้งค่าเลข Lock ID ที่หน้า Rooms หรือ Settings)', skip: true }
  if (!b.check_in_date || !b.check_out_date) return { ok: false, reason: 'การจองยังไม่มีวันเช็คอิน/เช็คเอาต์' }

  // A manual window (early arrival / late checkout) wins over the property defaults.
  const rawStart = opts?.startLocal ? bangkokLocalMs(opts.startLocal) : bangkokMs(b.check_in_date, prop.check_in_time, DEFAULT_CHECK_IN_TIME)

  // The door outlives the published check-out time on purpose.
  //
  // Check-out is 11:00 and that is what the guest is told — but a guest who is
  // twenty minutes late is standing outside their own luggage with a dead code,
  // and the only fix is a phone call to someone who has to be awake. The lock
  // is given until noon; nothing the guest sees changes, so the deadline still
  // means what it says and the grace is ours to give, not theirs to plan on.
  //
  // A manual endLocal still wins outright: that is staff deciding deliberately.
  const publishedEnd = bangkokMs(b.check_out_date, prop.check_out_time, '12:00')
  const graceEnd = bangkokMs(b.check_out_date, DOOR_GRACE_UNTIL, DOOR_GRACE_UNTIL)
  const rawEnd = opts?.endLocal
    ? bangkokLocalMs(opts.endLocal)
    : Math.max(publishedEnd, graceEnd)
  if (Number.isNaN(rawStart) || Number.isNaN(rawEnd)) return { ok: false, reason: 'รูปแบบวัน-เวลาไม่ถูกต้อง' }

  const startMs = floorHour(rawStart)
  const endMs = ceilHour(rawEnd)
  if (!(endMs > startMs)) return { ok: false, reason: 'เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม' }
  if (endMs - startMs > MAX_WINDOW_MS) return { ok: false, reason: 'ช่วงเวลายาวเกินไป (เกิน 180 วัน) — ตรวจสอบวันที่อีกครั้ง' }

  const oldPwd = b.ttlock_passcode_id ? Number(b.ttlock_passcode_id) : 0
  return {
    lockId, startMs, endMs, bookingRef: b.booking_ref,
    oldPwd, oldLockId: b.ttlock_lock_id ? Number(b.ttlock_lock_id) : lockId,
  }
}

/**
 * Program a CHOSEN code (e.g. the last 4 digits of the guest's phone) onto the
 * lock, rather than letting the lock pick one. Needs the lock to be reachable
 * over the air — a separate WiFi gateway, or a lock with WiFi built in. Where
 * that works this beats the offline algorithm outright: the code is ours, so no
 * validity window can ever be "already spent" (-1026).
 */
export async function issueCustomDoorCode(
  supabase: SB, bookingId: string, code: string, opts?: IssueOptions,
): Promise<IssueResult> {
  if (!ttlockEnabled()) return { ok: false, reason: 'TTLock ยังไม่ได้ตั้งค่า (env)', skip: true }
  const digits = String(code).replace(/\D/g, '')
  // TTLock keypad passcodes are 4–9 digits. Anything else the lock rejects.
  if (digits.length < 4 || digits.length > 9) return { ok: false, reason: 'รหัสต้องเป็นตัวเลข 4–9 หลัก' }

  const ctx = await bookingLockContext(supabase, bookingId, opts)
  if ('reason' in ctx) return ctx

  const { lockId, startMs, endMs, bookingRef, oldPwd, oldLockId } = ctx
  const cleared = await clearPreviousPasscode(supabase, bookingId, oldLockId, oldPwd, !!opts?.force, bookingRef)
  if (!cleared.ok) return { ok: false, reason: cleared.reason, code: cleared.code }

  const r = await addCustomPasscode(lockId, digits, startMs, endMs, bookingRef)
  if (!r.ok) {
    if (oldPwd) await supabase.from('bookings').update({ ttlock_passcode_id: null, ttlock_lock_id: null }).eq('id', bookingId)
    return { ok: false, reason: r.error }
  }

  const expiresAt = new Date(endMs).toISOString()
  await supabase.from('bookings')
    .update({ door_code: digits, ttlock_passcode_id: r.keyboardPwdId, ttlock_lock_id: lockId, door_pin_expires_at: expiresAt })
    .eq('id', bookingId)
  return { ok: true, door_code: digits, expires_at: expiresAt, starts_at: new Date(startMs).toISOString() }
}

export async function issueDoorCode(supabase: SB, bookingId: string, opts?: IssueOptions): Promise<IssueResult> {
  if (!ttlockEnabled()) return { ok: false, reason: 'TTLock ยังไม่ได้ตั้งค่า (env)', skip: true }

  const ctx = await bookingLockContext(supabase, bookingId, opts)
  if ('reason' in ctx) return ctx
  const { lockId, startMs, endMs, bookingRef, oldPwd, oldLockId } = ctx

  // Revoke the previous code first so a re-issue doesn't leave the old one
  // working on the lock (each issue produces a different code). A delete that
  // fails stops here rather than orphaning it — see clearPreviousPasscode.
  const cleared = await clearPreviousPasscode(supabase, bookingId, oldLockId, oldPwd, !!opts?.force, bookingRef)
  if (!cleared.ok) return { ok: false, reason: cleared.reason, code: cleared.code }

  // A lock can only ever mint ONE offline passcode per exact validity window —
  // ask again for a window it already produced and deleted and it answers -1026.
  // At a hostel that is the normal case, not an edge case: every dorm bed shares
  // the property's check-in/check-out times, so guest #2 on the same dates asks
  // for byte-identical [start, end], and every re-issue deletes the code that
  // owned the window it is about to request again.
  //
  // So walk the window backwards an hour at a time until TTLock accepts one.
  // Starting earlier only ever WIDENS the guest's access (never past check-out),
  // and each attempt is a window no one has spent yet.
  let r: Awaited<ReturnType<typeof generatePeriodPasscode>> | null = null
  let usedStart = startMs
  for (let back = 0; back <= 11; back++) {
    usedStart = startMs - back * HOUR
    r = await generatePeriodPasscode(lockId, usedStart, endMs, bookingRef)
    if (r.ok) {
      if (back > 0) console.warn(`[ttlock] ${bookingRef}: window shifted ${back}h earlier after -1026`)
      break
    }
    if (r.errcode !== ERR_PERIOD_SPENT) break   // a real failure — stop retrying
  }
  if (!r || !r.ok) {
    // The old code is already gone — clear the stale ids so a retry starts clean.
    if (oldPwd) await supabase.from('bookings').update({ ttlock_passcode_id: null, ttlock_lock_id: null }).eq('id', bookingId)
    const reason = r?.errcode === ERR_PERIOD_SPENT
      ? `${r.error} — ทุกช่วงเวลาที่ลองถูกใช้ไปแล้ว กรุณาตั้งช่วงเวลาเองในหน้าการจอง`
      : (r?.error ?? 'ออกรหัสไม่สำเร็จ')
    return { ok: false, reason }
  }

  const expiresAt = new Date(endMs).toISOString()
  await supabase.from('bookings')
    .update({ door_code: r.passcode, ttlock_passcode_id: r.keyboardPwdId, ttlock_lock_id: lockId, door_pin_expires_at: expiresAt })
    .eq('id', bookingId)
  return { ok: true, door_code: r.passcode, expires_at: expiresAt, starts_at: new Date(usedStart).toISOString() }
}

// Delete the TTLock passcode issued for a booking (if any) from the physical lock
// and clear the stored ids + door_code. Best-effort: never throws, and never
// blocks the caller (cancel must still succeed even if the lock is unreachable).
// On failure the stored ids are kept so a later action can retry the cleanup.
export async function revokeBookingPasscode(
  supabase: SB, bookingId: string,
): Promise<{ revoked: boolean; error?: string; shared?: boolean; heldBy?: string[] }> {
  if (!ttlockEnabled()) return { revoked: false }
  try {
    const { data: b } = await supabase.from('bookings')
      .select(`ttlock_passcode_id, ttlock_lock_id, ${LOCK_SELECT}`).eq('id', bookingId).maybeSingle()
    const pwdId = b?.ttlock_passcode_id ? Number(b.ttlock_passcode_id) : 0
    // Prefer the lock the code was actually issued on. Only fall back to the
    // room's or property's configured lock (never a hardcoded one — that could delete a
    // passcode on the wrong building's door).
    let lockId = b?.ttlock_lock_id ? Number(b.ttlock_lock_id) : 0
    if (!lockId) lockId = lockIdFor(b)
    if (!pwdId || !lockId) return { revoked: false }

    // The dangerous one. This runs on a cancel, a no-show and an undo-check-in,
    // and deletePasscode takes the passcode id — not the booking — so when a
    // passcode is shared (see otherHoldersOf) revoking one stay would have shut
    // the front door on every other guest holding the same code, with nothing
    // said to anyone. Release only this booking's claim; the last holder out
    // takes the code off the lock.
    const others = await otherHoldersOf(supabase, bookingId, lockId, pwdId)
    if (others.length) {
      console.warn(`[ttlock] booking ${bookingId}: passcode ${pwdId} on lock ${lockId} left in place — `
        + `still held by ${others.join(', ')}`)
      await supabase.from('bookings')
        .update({ ttlock_passcode_id: null, ttlock_lock_id: null, door_code: null })
        .eq('id', bookingId)
      // `shared`, not an error: nothing failed and nothing needs retrying.
      // Callers must not tell staff to go and delete it by hand — that is the
      // very action this guard exists to prevent.
      return { revoked: false, shared: true, heldBy: others }
    }

    const res = await deletePasscode(lockId, pwdId)
    if (!res.ok) return { revoked: false, error: res.error }

    await supabase.from('bookings')
      .update({ ttlock_passcode_id: null, ttlock_lock_id: null, door_code: null })
      .eq('id', bookingId)
    return { revoked: true }
  } catch (e) {
    return { revoked: false, error: e instanceof Error ? e.message : 'revoke failed' }
  }
}
