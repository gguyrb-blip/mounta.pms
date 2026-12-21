// lib/payments — pluggable payment adapter. ONE interface, swappable provider.
// Provider chosen by env PAYMENT_PROVIDER (default: 'omise' if OMISE_SECRET_KEY is
// set, else 'stub'). Stub marks the charge paid instantly (TEST MODE, no real
// money) so the whole check-in / walk-in flow is testable now; Omise (PromptPay
// QR + cards) slots in later. See memory: kbank-qr-payment-plan (Omise decided).

export interface ChargeInput {
  amount: number          // THB
  bookingRef: string
  description?: string
  method?: 'promptpay' | 'card'
}
export interface ChargeResult {
  status: 'paid' | 'pending' | 'failed'
  provider: string
  chargeId: string
  qrImage?: string | null   // PromptPay QR (data URL / URL) when pending
}

export function paymentProvider(): string {
  if (process.env.PAYMENT_PROVIDER) return process.env.PAYMENT_PROVIDER
  return process.env.OMISE_SECRET_KEY ? 'omise' : 'stub'
}
export function isTestPayment(): boolean {
  return paymentProvider() === 'stub'
}

// Stub: pretend the guest paid — used until Omise keys exist.
async function stubCharge(input: ChargeInput): Promise<ChargeResult> {
  return { status: 'paid', provider: 'stub', chargeId: `test_${Date.now()}`, qrImage: null }
}

export async function createCharge(input: ChargeInput): Promise<ChargeResult> {
  switch (paymentProvider()) {
    // case 'omise': return omiseCharge(input)  // TODO phase 2 — PromptPay source + webhook
    default:
      return stubCharge(input)
  }
}
