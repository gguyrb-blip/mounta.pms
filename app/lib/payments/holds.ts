// lib/payments/holds — an unpaid booking holds its unit, but not forever.
//
// A guest picking a bed must hold it while they pay, or two people can buy the
// last one. A guest who then closes the tab must not hold it all week. So the
// row is created as `pending` with an expiry, and released here.
//
// The sweep runs on the availability path: the moment it matters whether a bed
// is free is the moment we are about to tell someone it isn't.
import type { createClient } from '@/lib/supabase/server'
import { syncBedStatus } from '@/lib/bed-status'
import { beamEnabled } from '@/lib/payments/beam'

type Supa = Awaited<ReturnType<typeof createClient>>

/** Long enough to finish a PromptPay transfer, short enough to free a bed. */
export const HOLD_MINUTES = 30

export const holdExpiry = () => new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString()

const SETTLED = ['paid', 'paid_online', 'refunded']

/**
 * Whether this database can express a hold at all (migration 053). Probed once
 * per process: deploying the code before running the migration must not stop
 * guests booking, it should just behave as it did before holds existed.
 */
let holdsSupported: boolean | null = null

export async function holdFields(
  supabase: Supa,
): Promise<{ status: 'pending' | 'confirmed'; hold_expires_at?: string }> {
  // Nothing to wait for without a gateway — the booking is real immediately.
  if (!beamEnabled()) return { status: 'confirmed' }

  if (holdsSupported === null) {
    const { error } = await supabase.from('bookings').select('hold_expires_at').limit(1)
    holdsSupported = !error
    if (error) {
      console.error('[holds] migration 053 not applied — bookings confirm on creation:', error.message)
    }
  }
  return holdsSupported
    ? { status: 'pending', hold_expires_at: holdExpiry() }
    : { status: 'confirmed' }
}

/**
 * Cancel holds whose time is up. Only ever touches rows that are still
 * `pending` AND still unpaid, so a payment that landed while the clock ran out
 * keeps its booking.
 */
export async function releaseExpiredHolds(supabase: Supa, propertyId?: string) {
  if (holdsSupported === false) return []
  let q = supabase.from('bookings')
    .update({
      status: 'cancelled',
      cancellation_reason: 'CXU',
      cancellation_notes: 'Hold expired — payment not completed',
      cancelled_at: new Date().toISOString(),
      hold_expires_at: null,
    })
    .eq('status', 'pending')
    .not('payment_status', 'in', `(${SETTLED.join(',')})`)
    .lt('hold_expires_at', new Date().toISOString())
  if (propertyId) q = q.eq('property_id', propertyId)

  const { data } = await q.select('id, booking_ref, bed_id')
  // A released hold frees the bed, and housekeeping reads that flag: without
  // this the bed sat at "occupied" with nothing but a cancelled booking behind
  // it, and staff were sent to a room nobody had slept in.
  for (const b of (data ?? []) as { bed_id?: string | null }[]) {
    await syncBedStatus(supabase, b.bed_id)
  }
  return data ?? []
}
