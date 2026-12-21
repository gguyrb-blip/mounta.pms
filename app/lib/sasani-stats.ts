// lib/sasani-stats — Sasani's daily funnel (migration 099).
//
// Counted per property, per Bangkok day, per event: how many guests opened the
// chat, started a check-in or walk-in in it or in the form, and finished. No
// guest, booking or IP is stored — only the count.
//
// Best effort everywhere: a counter that fails (or a database where 099 has
// not been run yet) must never fail the check-in or the message it counts.

/** Reported by the /stay page (POST /api/stay/sasani/event). */
export const PAGE_EVENTS = [
  'chat_open',
  'checkin_start_chat', 'checkin_start_form',
  'walkin_start_chat', 'walkin_start_form',
] as const

/** Counted on the server, where the thing actually happened. */
export const SERVER_EVENTS = [
  'checkin_done_chat', 'checkin_done_form',
  'walkin_done_chat', 'walkin_done_form',
  'message_stay', 'message_site',
] as const

export type SasaniEvent = typeof PAGE_EVENTS[number] | typeof SERVER_EVENTS[number]

export const isPageEvent = (e: unknown): e is typeof PAGE_EVENTS[number] =>
  typeof e === 'string' && (PAGE_EVENTS as readonly string[]).includes(e)

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function countSasani(supabase: any, propertyId: string | null | undefined, event: SasaniEvent): Promise<void> {
  if (!propertyId) return
  try {
    const { error } = await supabase.rpc('sasani_count', { p_property: propertyId, p_event: event })
    if (error && !/sasani_count|sasani_daily/.test(error.message)) console.error('[sasani-stats]', event, error.message)
  } catch (e) {
    console.error('[sasani-stats]', event, e)
  }
}

/** Last `days` days (Bangkok), totals per event — for the Settings card. */
export async function sasaniFunnel(supabase: any, propertyId: string, days = 7): Promise<{
  migrated: boolean; from: string; totals: Record<string, number>
}> {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const [y, m, d] = today.split('-').map(Number)
  const from = new Date(Date.UTC(y, m - 1, d - (days - 1))).toISOString().slice(0, 10)
  const { data, error } = await supabase.from('sasani_daily')
    .select('event, count').eq('property_id', propertyId).gte('day', from)
  if (error) return { migrated: false, from, totals: {} }
  const totals: Record<string, number> = {}
  for (const r of (data ?? []) as { event: string; count: number }[]) totals[r.event] = (totals[r.event] ?? 0) + (Number(r.count) || 0)
  return { migrated: true, from, totals }
}
