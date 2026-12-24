// lib/permissions — one answer to "may this person see this page", used by the
// sidebar, the page shell and the API guards alike.
//
// Before this, permissions only decided which links to draw. Unticking Reports
// removed the menu item and nothing else: /admin/reports still rendered for
// anyone signed in, and /api/admin/reports answered without so much as a staff
// check. A permission that hides a door but does not lock it is worse than
// none, because it is believed.
//
// Safe for client and server: no server-only imports.
import {
  PERMISSION_FALLBACK,
  type PermissionKey,
  type StaffSession,
} from './auth-types'

/**
 * Owners always pass. Otherwise the stored value decides — and where a key was
 * split out of an older one, an unset value inherits from the key it came
 * from, so nobody loses access the day the split ships.
 */
export function can(staff: StaffSession | null, key: PermissionKey): boolean {
  if (!staff) return false
  if (staff.role === 'owner') return true
  const own = staff.permissions?.[key]
  if (typeof own === 'boolean') return own
  const from = PERMISSION_FALLBACK[key]
  return from ? staff.permissions?.[from] === true : false
}

/**
 * Which permission a path needs.
 *
 * Longest match wins, so /admin/housekeeping/calendar is answered by its own
 * entry rather than by /admin/housekeeping. Anything not listed needs
 * `dashboard`, which every role has — a new page is visible by default and
 * gets its own key when it earns one, rather than being silently unreachable.
 */
const PATH_PERMISSION: [string, PermissionKey][] = [
  ['/admin/housekeeping/calendar', 'housekeeping'],
  ['/admin/housekeeping/laundry',  'housekeeping'],
  ['/admin/housekeeping/sop',      'housekeeping'],
  ['/admin/housekeeping',          'housekeeping'],
  ['/admin/housekeepers',          'housekeeping'],
  // Mapped explicitly, unlike Vouchers, because the Marketing screen can put
  // 300 emails in strangers' inboxes and the fallback permission is
  // 'dashboard' — which nearly everyone has.
  ['/admin/marketing',             'bookings'],
  ['/admin/activity-log',          'activity_log'],
  ['/admin/accounting',            'accounting'],
  ['/admin/tax-invoices',          'tax_invoices'],
  ['/admin/night-audit',           'night_audit'],
  ['/admin/properties',            'properties'],
  ['/admin/ai-insights',           'ai_insights'],
  ['/admin/room-board',            'bookings'],
  ['/admin/bookings',              'bookings'],
  ['/admin/chat',                  'bookings'],
  ['/admin/channels',              'channels'],
  ['/admin/settings',              'settings'],
  ['/admin/insights/manager-report', 'reports'],
  ['/admin/insights/business-review', 'reports'],
  ['/admin/insights',              'reports'],
  ['/admin/rooms/key-boxes',       'rooms'],
  ['/admin/reports',               'reports'],
  ['/admin/revenue',               'revenue'],
  ['/admin/walkins',               'walkins'],
  ['/admin/calendar',              'rates'],
  ['/admin/agents',                'agents'],
  ['/admin/guests',                'guests'],
  ['/admin/staff',                 'staff'],
  ['/admin/rates',                 'rates'],
  ['/admin/rooms',                 'rooms'],
  ['/admin/guide',                 'help'],
  ['/admin/tm30',                  'tm30'],
  ['/admin/help',                  'help'],
]

export function permissionForPath(pathname: string): PermissionKey {
  let best: PermissionKey = 'dashboard'
  let bestLen = 0
  for (const [prefix, key] of PATH_PERMISSION) {
    if (pathname.startsWith(prefix) && prefix.length > bestLen) {
      best = key; bestLen = prefix.length
    }
  }
  return best
}
