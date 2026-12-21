// lib/bell-actions — which logged actions the admin bell is built from, and
// therefore which ones are worth waking the open screens for.
//
// The bell used to re-ask the server every three minutes, whether or not
// anything had happened. Twenty requests an hour per open admin tab, nearly
// all of them answering "still nothing", and the owner noticed the machine
// working for it. The chat had already solved this: the server broadcasts on a
// Supabase Realtime channel when something changes and the page listens
// (lib/use-chat-ping). The bell now does the same, on the staff channel with
// its own event name, so a chat message and a bell alert do not wake each
// other.
//
// Keeping the list here rather than inside the route means `audit()` can tell,
// at the moment it writes a row, whether that row will show up in the bell —
// so a new alert type starts pinging by being added to this one array, and
// nobody has to remember to call the ping by hand.
//
// NOT every audited action. Most of what audit() records is history for the
// activity log, and a ping for each would put the three-minute poll back with
// extra steps.

export const BELL_EVENT = 'bell'

/**
 * Rows the bell turns into alerts.
 *
 * The bell's own rule, written at the top of components/admin-bell.tsx and
 * kept here: everything in it is a condition somebody has to clear. So a round
 * finishing is not on this list — it is good news, it wants no hand, and the
 * badge stops being read the moment it counts things nobody has to do.
 */
export const BELL_LOG_ACTIONS = [
  'booking.inbound.skipped',
  'booking.door_code.revoke_failed',
  'stay.request',
  'stay.self_checkout',
  // Housekeeping, Nov 2026: /clean told the desk nothing at all, so a unit
  // taken out of service and a supply report were both invisible until
  // somebody thought to ask the housekeeper.
  'clean.room.maintenance',
  'clean.supply.report',
] as const

/**
 * Actions that should wake an open bell, which is a wider set: a found item
 * and a claimed one both change the lost-property alert, but that alert is
 * read from lost_items rather than from the log, so neither action appears
 * above. Same for a round finishing — no alert, but the admin screens behind
 * the bell are worth refreshing.
 */
const PING_ACTIONS = new Set<string>([
  ...BELL_LOG_ACTIONS,
  'clean.round.done',
  'lost.item.found',
  'lost.item.claimed',
])

export type BellAction = typeof BELL_LOG_ACTIONS[number]

export const isBellAction = (action: string) => PING_ACTIONS.has(action)
