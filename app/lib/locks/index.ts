// lib/locks — pluggable smart-lock adapter. ONE interface, swappable provider so
// the check-in flow never depends on the final hardware choice.
//   createStayPin(check-in → check-out) → a door PIN valid for the stay.
// Provider chosen by env LOCK_PROVIDER (default 'stub'). Stub returns an offline
// random PIN now; igloohome (algoPIN) / TTLock slot in later without touching the
// flow. See memory: thungsao door lock DEFERRED, build lock-agnostic.

export interface StayPinInput {
  checkIn: string   // YYYY-MM-DD
  checkOut: string  // YYYY-MM-DD
  bookingRef: string
  unitLabel?: string
}
export interface StayPin {
  pin: string
  provider: string
  expiresAt: string   // ISO — when the PIN stops working (check-out 12:00 local)
}

const TZ_OFFSET = '+07:00' // Thailand

function randomPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000)) // 6 digits
}

// Stub: offline placeholder PIN. Real providers create a time-bound PIN via API.
async function stubProvider(input: StayPinInput): Promise<StayPin> {
  return {
    pin: randomPin(),
    provider: 'stub',
    expiresAt: new Date(`${input.checkOut}T12:00:00${TZ_OFFSET}`).toISOString(),
  }
}

export async function createStayPin(input: StayPinInput): Promise<StayPin> {
  switch (lockProvider()) {
    case 'ttlock': {
      const { ttlockCreateStayPin } = await import('./ttlock')
      return ttlockCreateStayPin(input)
    }
    // case 'igloohome': return igloohomeProvider(input)  // alternative, if ever needed
    default:
      return stubProvider(input)
  }
}

// Explicit LOCK_PROVIDER wins; otherwise auto-activate TTLock once its keys exist
// (same pattern as lib/payments with Omise).
export function lockProvider(): string {
  if (process.env.LOCK_PROVIDER) return process.env.LOCK_PROVIDER
  return process.env.TTLOCK_CLIENT_ID ? 'ttlock' : 'stub'
}
