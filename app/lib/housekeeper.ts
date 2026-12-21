// lib/housekeeper — who is holding the phone in /clean.
//
// Housekeepers sign in with a 4-digit PIN and get a cookie, not a Supabase
// session: they share a handset, they are not staff users, and the pages they
// reach are the cleaning ones only. Kept here because three routes need the
// same check and a fourth copy of it would eventually disagree with the others.
import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export interface Housekeeper {
  id: string
  name: string
  active: boolean
  /** Empty means every property. A named list means only those. */
  property_ids: string[]
}

export async function getCurrentHousekeeper(req: NextRequest): Promise<Housekeeper | null> {
  const hkId = req.cookies.get('hk_session')?.value
  if (!hkId) return null
  const supabase = await createClient()
  const { data } = await supabase.from('housekeepers')
    .select('id, name, active, property_ids').eq('id', hkId).maybeSingle()
  if (!data || !data.active) return null
  return { ...data, property_ids: data.property_ids ?? [] }
}

/** Can this housekeeper work on that property? */
export const canAccess = (hk: Housekeeper, propertyId: string) =>
  hk.property_ids.length === 0 || hk.property_ids.includes(propertyId)

/**
 * Today, on the Bangkok calendar.
 *
 * Not `new Date().toISOString().slice(0, 10)`, which is UTC: between midnight
 * and 07:00 Bangkok that is still yesterday's date, and 07:00 is when a
 * housekeeper opens this. The list would have shown yesterday's departures as
 * today's, every morning, for the first hours of the shift.
 */
export const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
