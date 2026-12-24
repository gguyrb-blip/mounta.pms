// lib/auth-types.ts — shared types & constants (safe for client + server)
// No server-only imports here.

export const PERMISSION_KEYS = [
  'dashboard',
  'rooms',
  'guests',
  'bookings',
  'walkins',
  'housekeeping',
  'revenue',
  'channels',
  'agents',
  'ai_insights',
  'experience',
  'reports',
  'properties',
  'settings',
  'staff',
  'help',
  // Split out of the keys above, because each of these is a different question
  // than the one its old key answers. "Can they take a booking" is not "can
  // they see the P&L"; "can they manage staff" is not "can they read everyone's
  // audit trail".
  'accounting',
  'night_audit',
  'rates',
  'tm30',
  'activity_log',
  // Issuing tax invoices is front-desk work at check-out; correcting them with
  // a credit note stays with Accounting.
  'tax_invoices',
] as const

export type PermissionKey = typeof PERMISSION_KEYS[number]

/**
 * Where a newly-split key inherits from when a staff row predates it.
 *
 * Every existing staff row was written before these keys existed, so their
 * permissions object simply has no entry — and an absent permission is denied.
 * Deploying without this would sign a manager in on Monday to find Accounting,
 * Night audit and the rate calendar gone, with nothing in the UI explaining
 * why. Falling back to the key each was carved out of keeps everyone exactly
 * where they were until someone deliberately changes it.
 */
export const PERMISSION_FALLBACK: Partial<Record<PermissionKey, PermissionKey>> = {
  accounting:   'revenue',
  night_audit:  'bookings',
  rates:        'bookings',
  tm30:         'bookings',
  activity_log: 'staff',
  tax_invoices: 'accounting',
}
export type StaffRole = 'owner' | 'manager' | 'staff' | 'housekeeper'

export interface StaffSession {
  id: string
  email: string
  full_name: string
  role: StaffRole
  permissions: Partial<Record<PermissionKey, boolean>>
  property_ids: string[]
  active: boolean
}

export const ROLE_DEFAULT_PERMISSIONS: Record<StaffRole, Partial<Record<PermissionKey, boolean>>> = {
  owner: Object.fromEntries(PERMISSION_KEYS.map(k => [k, true])) as Record<PermissionKey, boolean>,
  manager: {
    dashboard: true, rooms: true, guests: true, bookings: true,
    walkins: true, housekeeping: true, revenue: true, channels: true,
    agents: true, ai_insights: true, experience: true, reports: true,
    properties: false, settings: false, staff: false, help: true,
    accounting: true, night_audit: true, rates: true, tm30: true,
    // Runs the floor, but the audit trail is what the owner reads to check
    // the floor — including them.
    activity_log: false,
    tax_invoices: true,
  },
  staff: {
    dashboard: true, bookings: true, walkins: true, guests: true,
    agents: true, experience: true, help: true,
    rooms: false, housekeeping: false, revenue: false, channels: false,
    ai_insights: false, reports: false, properties: false, settings: false, staff: false,
    // Takes bookings and checks guests in, so TM30 and the rate calendar are
    // part of the job; the books and the night audit are not.
    tm30: true, rates: true,
    accounting: false, night_audit: false, activity_log: false,
    tax_invoices: true,
  },
  housekeeper: {
    dashboard: true, housekeeping: true, help: true,
    rooms: false, guests: false, bookings: false, walkins: false,
    revenue: false, channels: false, agents: false, ai_insights: false, experience: false,
    reports: false, properties: false, settings: false, staff: false,
    accounting: false, night_audit: false, rates: false, tm30: false, activity_log: false,
    tax_invoices: false,
  },
}
