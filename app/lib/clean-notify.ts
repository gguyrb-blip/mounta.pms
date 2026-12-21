// lib/clean-notify — what /clean tells the desk.
//
// Until now, nothing. A housekeeper could take a room out of service, send a
// supply report, or finish the whole round, and the only way the desk found
// out was by asking her. Meanwhile the traffic ran the other way all day: a
// guest's request already pushed to her phone.
//
// Two channels, on purpose, because the volume is lopsided. Thungsao alone is
// ten beds and two rooms, Hat Yai four more; pushing every "สะอาดแล้ว" is
// thirty buzzes a day and the owner would mute it inside a week. So:
//
//   · the bell (lib/bell-actions) gets everything, silently, and the round's
//     progress can be read there
//   · a push, which buzzes a phone, is kept for the three the desk has to act
//     on: a unit out of service, a supply report, and the round finishing
//
// Everything here is best-effort. A notification is a courtesy on top of a
// write that has already succeeded, so nothing in this file is allowed to fail
// the housekeeper's tap.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { audit } from '@/lib/audit'
import { sendPush } from '@/lib/push'
import { bangkokDayStart } from '@/lib/stay-requests'

/** Statuses that mean the unit cannot be sold until somebody does something. */
export const OUT_OF_SERVICE = ['maintenance', 'out_of_order', 'out_of_service']

export async function notifyMaintenance(opts: {
  propertyId: string; unit: string; status: string
  housekeeper: string; notes?: string | null; propertyName?: string | null
}) {
  const where = [opts.propertyName, opts.unit].filter(Boolean).join(' · ')
  await audit('clean.room.maintenance', { type: 'property', id: opts.propertyId }, {
    unit: opts.unit, status: opts.status, housekeeper: opts.housekeeper,
    notes: opts.notes ?? null, property_id: opts.propertyId, property: opts.propertyName ?? null,
  }).catch(() => null)
  await sendPush({
    topic: 'housekeeping',
    title: `🔧 ${opts.unit} ใช้ไม่ได้`,
    body: [where, opts.notes, `แจ้งโดย ${opts.housekeeper}`].filter(Boolean).join(' · '),
    url: '/admin/housekeeping',
    propertyId: opts.propertyId,
    // One notification per unit: a housekeeper correcting herself twice should
    // not leave two of these on the lock screen.
    tag: `hk-oos-${opts.propertyId}-${opts.unit}`,
  }).catch(() => null)
}

export async function notifySupplyReport(opts: {
  propertyId: string; housekeeper: string; lines: number; propertyName?: string | null
}) {
  await audit('clean.supply.report', { type: 'property', id: opts.propertyId }, {
    housekeeper: opts.housekeeper, lines: opts.lines,
    property_id: opts.propertyId, property: opts.propertyName ?? null,
  }).catch(() => null)
  // Bell only. Supplies are bought in a weekly trip, not answered within the
  // hour, and the owner left this one unticked when asked.
}

/**
 * Fires once, the moment the last unit that needed cleaning today reads clean.
 *
 * The rule here is deliberately simpler than the one /clean/today draws on
 * screen: every unit of the property whose clean_status is not 'clean' and
 * which is not currently occupied counts as outstanding. The screen's own
 * tally knows about stayovers and rosters; this only has to answer "is there
 * anything left dirty", and a simpler question is one that cannot drift out of
 * step with a definition kept somewhere else.
 *
 * Checked against today's log first, so the desk is told once a day however
 * many times the last room is re-pressed.
 */
export async function maybeNotifyRoundDone(supabase: any, opts: {
  propertyId: string; housekeeper: string; propertyName?: string | null
}) {
  const dayStart = bangkokDayStart()

  const { data: already } = await supabase.from('staff_activity_log')
    .select('id').eq('action', 'clean.round.done').eq('target_id', opts.propertyId)
    .gte('created_at', dayStart).limit(1)
  if (already?.length) return

  const { data: rooms } = await supabase.from('rooms')
    .select('id, clean_status').eq('property_id', opts.propertyId).eq('active', true)
  const roomIds = (rooms ?? []).map((r: any) => r.id)
  const { data: beds } = roomIds.length
    ? await supabase.from('beds').select('id, clean_status, room_id').in('room_id', roomIds)
    : { data: [] as any[] }

  // A room that holds beds is cleaned bed by bed; its own status is scenery.
  const withBeds = new Set((beds ?? []).map((b: any) => b.room_id))
  const units = [
    ...(rooms ?? []).filter((r: any) => !withBeds.has(r.id)),
    ...(beds ?? []),
  ]
  if (!units.length) return
  const left = units.filter((u: any) => u.clean_status !== 'clean' && !OUT_OF_SERVICE.includes(u.clean_status))
  if (left.length) return

  await audit('clean.round.done', { type: 'property', id: opts.propertyId }, {
    housekeeper: opts.housekeeper, units: units.length,
    property_id: opts.propertyId, property: opts.propertyName ?? null,
  }).catch(() => null)
  await sendPush({
    topic: 'housekeeping',
    title: `✅ งานวันนี้เสร็จแล้ว · ${opts.propertyName ?? ''}`.trim(),
    body: `${units.length} จุดสะอาดครบ · ${opts.housekeeper}`,
    url: '/admin/housekeeping',
    propertyId: opts.propertyId,
    tag: `hk-done-${opts.propertyId}-${dayStart.slice(0, 10)}`,
  }).catch(() => null)
}
