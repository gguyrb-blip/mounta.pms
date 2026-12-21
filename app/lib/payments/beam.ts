// lib/payments/beam — Beam Checkout (https://docs.beamcheckout.com).
//
// We use Payment Links rather than raw charges: Beam hosts the checkout page, so
// card, PromptPay QR, mobile banking and e-wallets all work without any card
// data touching our servers. We create a link, send the guest to it, and wait
// for the webhook — never for the browser redirect, which a guest can lose by
// closing the tab mid-payment.
//
// Auth is HTTP Basic over merchantId:apiKey. Neither value is ever logged.

const BASE = (process.env.BEAM_API_BASE || 'https://api.beamcheckout.com').replace(/\/+$/, '')

export function beamEnabled(): boolean {
  return !!(process.env.BEAM_MERCHANT_ID && process.env.BEAM_API_KEY)
}

function authHeader(): string {
  const id = process.env.BEAM_MERCHANT_ID ?? ''
  const key = process.env.BEAM_API_KEY ?? ''
  return 'Basic ' + Buffer.from(`${id}:${key}`).toString('base64')
}

/**
 * Beam states its charge `amount` is "in the smallest currency unit" — satang.
 * The payment-link docs show a bare `netAmount: 100` without saying which, and
 * one platform using two conventions would be surprising, so satang is the
 * default and BEAM_AMOUNT_UNIT=baht flips it without a deploy if the first live
 * link ever renders 100× off.
 */
export function toBeamAmount(baht: number): number {
  const unit = (process.env.BEAM_AMOUNT_UNIT || 'satang').toLowerCase()
  return unit === 'baht' ? Math.round(baht * 100) / 100 : Math.round(baht * 100)
}
export function fromBeamAmount(amount: number): number {
  const unit = (process.env.BEAM_AMOUNT_UNIT || 'satang').toLowerCase()
  return unit === 'baht' ? Number(amount) : Number(amount) / 100
}

export type BeamLinkStatus = 'ACTIVE' | 'PAID' | 'EXPIRED' | 'DISABLED' | 'VOIDED' | 'REFUNDED'

export interface BeamPaymentLink {
  paymentLinkId: string
  url: string
  status: BeamLinkStatus
  order?: { netAmount?: number; currency?: string; referenceId?: string }
  /**
   * The methods this link was created with. A link's payment methods are FIXED
   * at creation — enabling card at Beam afterwards does nothing for links
   * already minted — so this has to be recorded per link, not inferred later.
   */
  methods?: MethodKey[]
  /**
   * What Beam refused, in its own words, and whether we even asked.
   *
   * Without this, a link that came out without a card is ambiguous in exactly
   * the way that wastes a support thread: either the account is not approved,
   * or BEAM_METHODS is pinned and we never requested it. The negotiation knows
   * which — it just used to throw the answer away into a log line nobody reads.
   */
  refusals?: { method: MethodKey; error: string }[]
  /** True when BEAM_METHODS pinned the request rather than asking for all. */
  pinned?: boolean
  /** What we asked for before Beam refused anything. */
  requested?: MethodKey[]
}

/**
 * Beam returns the link's id as `id` on create and `paymentLinkId` on read.
 * Reading only `paymentLinkId` left provider_ref null on every intent we ever
 * created, which silently killed the return-page poll (it needs the id to ask
 * Beam whether the money landed) and made every retry mint a fresh link.
 */
function normalizeLink(d: Partial<BeamPaymentLink> & { id?: string }): BeamPaymentLink {
  return { ...d, paymentLinkId: d.paymentLinkId ?? d.id ?? '' } as BeamPaymentLink
}

/** The link id sitting at the end of a Beam checkout URL — our backfill for
 *  intents created before the id was stored. */
export function linkIdFromUrl(url: string | null | undefined): string | null {
  const m = /\/([A-Za-z0-9]+)\/?$/.exec(String(url ?? ''))
  return m ? m[1] : null
}

export type BeamResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number }

async function call<T>(path: string, init?: RequestInit): Promise<BeamResult<T>> {
  if (!beamEnabled()) return { ok: false, error: 'beam not configured' }
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader(),
        ...(init?.headers ?? {}),
      },
    })
    const text = await res.text()
    if (!res.ok) {
      // Beam's message can quote our request; never echo the key back out.
      return { ok: false, status: res.status, error: `beam ${res.status}: ${text.slice(0, 300)}` }
    }
    return { ok: true, data: (text ? JSON.parse(text) : {}) as T }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'beam request failed' }
  }
}

export interface CreateLinkInput {
  amountBaht: number
  referenceId: string        // ours — the webhook comes back carrying it
  description: string
  redirectUrl: string
  expiresAt?: Date
  internalNote?: string
  /** One line per thing being paid for. A payment covering several bookings
   *  shows each of them in Beam rather than only the one the link is named
   *  after. Must add up to amountBaht; the last line absorbs any rounding. */
  items?: { name: string; amountBaht: number }[]
  /**
   * Offer only these methods on THIS link, instead of everything the account
   * is approved for.
   *
   * The 11.11 voucher is sold at a discount thin enough that a card fee would
   * eat a fifth of it, and PromptPay costs nothing — so that campaign asks for
   * `['qrPromptPay']` and a buyer is never shown a card button we would rather
   * they did not press. Ordinary bookings leave this unset and keep every
   * method, because there the convenience is worth the fee.
   *
   * Still negotiated: if Beam refuses one of these, it drops out the same way,
   * and a link with nothing left fails rather than quietly offering a method
   * the caller ruled out.
   */
  methods?: MethodKey[]
}

/**
 * Payment methods we ask Beam to offer. A merchant is approved per method — a
 * new account typically has QR PromptPay long before credit card — and Beam
 * rejects the WHOLE request with "cannot enable CREDIT_CARD" rather than just
 * ignoring the one it can't do. So the list is negotiated: ask for everything,
 * drop whatever comes back rejected, and try again. The day card acquiring is
 * approved it starts being offered with no code change and no redeploy.
 *
 * BEAM_METHODS pins the list explicitly if that is ever wanted
 * (e.g. BEAM_METHODS=qrPromptPay,mobileBanking).
 */
const ALL_METHODS = ['card', 'qrPromptPay', 'mobileBanking', 'eWallets'] as const
type MethodKey = typeof ALL_METHODS[number]

/** Beam names the method it refused in the error; map it back to our key. */
const METHOD_BY_ERROR_TOKEN: Record<string, MethodKey> = {
  CREDIT_CARD: 'card',
  CARD: 'card',
  QR_PROMPT_PAY: 'qrPromptPay',
  PROMPT_PAY: 'qrPromptPay',
  MOBILE_BANKING: 'mobileBanking',
  E_WALLET: 'eWallets',
  EWALLET: 'eWallets',
}

function rejectedMethod(error: string): MethodKey | null {
  const m = /cannot enable ([A-Z_]+)/i.exec(error)
  return m ? METHOD_BY_ERROR_TOKEN[m[1].toUpperCase()] ?? null : null
}

/**
 * What the payment screen should advertise.
 *
 * Beam decides, not us: we ask for everything and it refuses what the account
 * is not approved for. Until a link has been created in this process we can
 * only state what we intend to ask for — which is why the last accepted set is
 * remembered. Promising a card and then not offering one on the checkout page
 * is worse than staying quiet, and card acquiring switching on is exactly the
 * kind of change nobody redeploys for.
 */
let lastAccepted: MethodKey[] | null = null

export function offeredMethods(): MethodKey[] {
  return lastAccepted ?? initialMethods()
}

/** What Beam actually accepted the last time a link was created. */
export function acceptedMethods(): MethodKey[] | null {
  return lastAccepted
}

function initialMethods(): MethodKey[] {
  const pinned = process.env.BEAM_METHODS
  if (!pinned) return [...ALL_METHODS]
  const wanted = pinned.split(',').map(x => x.trim().toLowerCase())
  const picked = ALL_METHODS.filter(k => wanted.includes(k.toLowerCase()))
  return picked.length ? picked : [...ALL_METHODS]
}

/** The lines Beam shows on the link and the receipt. */
function orderItems(input: CreateLinkInput, amount: number) {
  const one = (name: string, sku: string, price: number) => ({
    itemName: name,
    description: input.internalNote ?? input.description,
    productId: sku, sku, quantity: 1, price,
  })
  const items = input.items ?? []
  if (items.length < 2) return [one(input.description, input.referenceId, amount)]

  const prices = items.map(i => toBeamAmount(i.amountBaht))
  // Convert each line on its own and the sum can drift a satang from the total
  // Beam is charging; Beam rejects a link whose items do not add up.
  prices[prices.length - 1] = amount - prices.slice(0, -1).reduce((s, n) => s + n, 0)
  return items.map((i, n) => one(i.name, `${input.referenceId}-${n + 1}`, prices[n]))
}

function linkBody(input: CreateLinkInput, methods: MethodKey[], amount: number) {
  const on = (k: MethodKey) => ({ isEnabled: methods.includes(k) })
  return {
    collectDeliveryAddress: false,
    expiresAt: (input.expiresAt ?? new Date(Date.now() + 24 * 3600_000)).toISOString(),
    linkSettings: {
      card: on('card'),
      qrPromptPay: on('qrPromptPay'),
      mobileBanking: on('mobileBanking'),
      eWallets: on('eWallets'),
      // A hostel bed on instalments makes no sense and the fees differ.
      buyNowPayLater: { isEnabled: false },
      cardInstallments: {
        isEnabled: false,
        installments3m: { isEnabled: false },
        installments4m: { isEnabled: false },
        installments6m: { isEnabled: false },
        installments10m: { isEnabled: false },
      },
    },
    order: {
      currency: 'THB',
      description: input.description,
      internalNote: input.internalNote ?? input.description,
      netAmount: amount,
      // One line per booking, priced to match netAmount exactly — the last one
      // carries any rounding so the items always add up to what is charged.
      orderItems: orderItems(input, amount),
      referenceId: input.referenceId,
    },
    redirectUrl: input.redirectUrl,
  }
}

export async function createPaymentLink(input: CreateLinkInput): Promise<BeamResult<BeamPaymentLink>> {
  const amount = toBeamAmount(input.amountBaht)
  // A caller that named its methods gets those and no others — intersected
  // with what the account is configured for, so BEAM_METHODS still has the
  // final say and a pin cannot be widened from a call site.
  const allowed = initialMethods()
  const requested = input.methods?.length
    ? allowed.filter(m => input.methods!.includes(m))
    : allowed
  if (!requested.length) {
    return { ok: false, error: `beam: none of ${input.methods?.join(', ')} is enabled on this account` }
  }
  let methods = requested
  const refusals: { method: MethodKey; error: string }[] = []

  for (let attempt = 0; attempt < ALL_METHODS.length; attempt++) {
    const res = await call<BeamPaymentLink>('/api/v1/payment-links', {
      method: 'POST',
      body: JSON.stringify(linkBody(input, methods, amount)),
    })
    if (res.ok) {
      res.data = normalizeLink(res.data)
      res.data.methods = methods
      res.data.requested = requested
      res.data.pinned = !!process.env.BEAM_METHODS
      if (refusals.length) res.data.refusals = refusals
      // Beam agreed to this set, so it is the truth until it refuses again —
      // but ONLY when we asked for everything. A voucher link deliberately
      // asks for PromptPay alone; remembering that would make the booking
      // payment screen start announcing "PromptPay only" to everyone, which
      // is a lie about the account rather than a fact about one link.
      if (!input.methods?.length) lastAccepted = methods
      if (methods.length < ALL_METHODS.length) {
        console.warn('[beam] link created with', methods.join(', '),
          '— not approved for:', ALL_METHODS.filter(m => !methods.includes(m)).join(', '),
          refusals.length ? `· Beam said: ${refusals.map(r => r.error).join(' | ')}` : '· never requested')
      }
      return res
    }

    const refused = rejectedMethod(res.error)
    if (!refused || !methods.includes(refused)) return res
    // Beam's exact wording, kept so the account question can be settled with
    // evidence instead of another round of "please check your settings".
    refusals.push({ method: refused, error: res.error.slice(0, 300) })
    methods = methods.filter(m => m !== refused)
    if (!methods.length) {
      return { ok: false, status: res.status, error: `${res.error} — no payment method is enabled on this Beam account` }
    }
  }
  return { ok: false, error: 'beam: could not agree on a payment method' }
}

export async function getPaymentLink(paymentLinkId: string): Promise<BeamResult<BeamPaymentLink>> {
  const res = await call<BeamPaymentLink>(`/api/v1/payment-links/${encodeURIComponent(paymentLinkId)}`)
  if (res.ok) res.data = normalizeLink(res.data)
  return res
}

/**
 * Stop a link being paid.
 *
 * Beam's only mutation on a live link — there is no edit and no delete — so a
 * link raised for the wrong amount cannot be corrected, only killed and
 * replaced. Superseding one without this leaves it payable until it expires,
 * which is how a guest who had already paid a deposit kept a live link for the
 * full price sitting in their inbox.
 *
 * Idempotent enough to call blind: a link already disabled, paid or expired
 * comes back as an error we can ignore.
 */
export async function disablePaymentLink(paymentLinkId: string): Promise<BeamResult<BeamPaymentLink>> {
  const res = await call<BeamPaymentLink>(
    `/api/v1/payment-links/${encodeURIComponent(paymentLinkId)}/disable`, { method: 'PATCH' },
  )
  if (res.ok) res.data = normalizeLink(res.data)
  return res
}

/**
 * Are the credentials working? Looks up a payment link that cannot exist, which
 * creates nothing and charges nobody:
 *   404 → merchantId + apiKey are accepted, the integration is live
 *   401/403 → the credentials are wrong or from the other environment
 * Returns only the status and Beam's message — never the key.
 */
export async function checkCredentials(): Promise<{
  configured: boolean; auth: 'ok' | 'failed' | 'unknown'; status?: number; message?: string
}> {
  if (!beamEnabled()) return { configured: false, auth: 'unknown' }
  const probe = await call(`/api/v1/payment-links/beam-credential-probe`)
  if (probe.ok) return { configured: true, auth: 'ok', status: 200 }
  const status = probe.status
  if (status === 404) return { configured: true, auth: 'ok', status }
  return {
    configured: true,
    auth: status === 401 || status === 403 ? 'failed' : 'unknown',
    status,
    message: probe.error.slice(0, 200),
  }
}

/**
 * HMAC-SHA256 of the EXACT raw body with the key from Beam Lighthouse, compared
 * against X-Beam-Signature. The raw string matters — re-serialising the parsed
 * JSON changes the bytes and the signature will never match.
 */
export async function verifyWebhookSignature(rawBody: string, signature: string | null): Promise<boolean> {
  const secret = process.env.BEAM_WEBHOOK_SECRET
  if (!secret || !signature) return false
  const { createHmac, timingSafeEqual } = await import('crypto')
  const expected = createHmac('sha256', Buffer.from(secret, 'base64')).update(rawBody, 'utf8').digest()
  let given: Buffer
  try { given = Buffer.from(signature, 'base64') } catch { return false }
  return expected.length === given.length && timingSafeEqual(expected, given)
}
