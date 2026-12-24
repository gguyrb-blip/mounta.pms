// lib/brand.ts — the one place the product brand and each deployment's own
// identity are defined.
//
// Mounta runs one copy of this app per hotel (its own Vercel project and its own
// Supabase project). Everything that differs between hotels comes from env vars
// set on that Vercel project, so the code stays the same for every customer.
// Hotel-level details that staff edit (address, LINE, phone, logo per property)
// live in the database (Settings), not here.

const env = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback)
const url = (v: string | undefined, fallback: string) => env(v, fallback).replace(/\/+$/, '')

/** The software brand, shown in the admin chrome and on "powered by" lines. */
export const PRODUCT_NAME = 'Mounta'
export const PRODUCT_TAGLINE = 'Cloud PMS & Self Check-in'
export const PRODUCT_URL = 'https://mounta.co'

/** The hotel or group this deployment belongs to, e.g. "NowN Hostel". */
export const BRAND_NAME = env(process.env.NEXT_PUBLIC_BRAND_NAME, PRODUCT_NAME)

/**
 * Prefix of the reservation numbers this deployment issues, e.g. "NOWN" gives
 * NOWN00001. Letters and digits only, upper-cased; anything else falls back to MT.
 */
export const BOOKING_REF_PREFIX = (() => {
  const p = env(process.env.NEXT_PUBLIC_BOOKING_REF_PREFIX, 'MT').toUpperCase()
  return /^[A-Z][A-Z0-9]{1,7}$/.test(p) ? p : 'MT'
})()

/** The hotel's public website (where guests book direct). */
export const SITE_URL = url(process.env.NEXT_PUBLIC_SITE_URL, 'https://mounta.co')
/** This admin app's public URL. Guest links (check-in, stay app) are built on it. */
export const ADMIN_URL = url(process.env.NEXT_PUBLIC_ADMIN_URL || process.env.NEXT_PUBLIC_APP_URL, 'http://localhost:3000')

/** Host names without the scheme, for display. */
export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, '')
export const ADMIN_HOST = ADMIN_URL.replace(/^https?:\/\//, '')

/** Where software support questions go (Mounta, not the hotel). */
export const SUPPORT_EMAIL = env(process.env.NEXT_PUBLIC_SUPPORT_EMAIL, 'goodmountain.co@gmail.com')
export const SUPPORT_PHONE = env(process.env.NEXT_PUBLIC_SUPPORT_PHONE, '062-945-5541')

/** Logo used in emails and reports. Must be an absolute URL so mail clients can load it. */
export const LOGO_URL = env(process.env.LOGO_URL, `${ADMIN_URL}/images/logo.png`)

/**
 * Drops the brand name from the front of a property name for compact labels:
 * "NowN Hostel Hatyai" → "Hostel Hatyai" when BRAND_NAME is "NowN".
 */
export function shortPropertyName(name?: string | null): string {
  const n = (name ?? '').trim()
  const b = BRAND_NAME.trim()
  if (b && n.toLowerCase().startsWith(b.toLowerCase() + ' ')) return n.slice(b.length + 1)
  return n
}

/** "NowN " — the brand plus a space, for stripping it off the front of names. */
export const BRAND_PREFIX = `${BRAND_NAME} `

/** Matches the brand as a whole word, case-insensitive. */
export const BRAND_WORD_RE = new RegExp(`\\b${BRAND_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi')

/** The company that runs the hotel — data controller on the privacy notice, issuer on folios. */
export const COMPANY_NAME_TH = env(process.env.NEXT_PUBLIC_COMPANY_NAME_TH, BRAND_NAME)
export const COMPANY_NAME_EN = env(process.env.NEXT_PUBLIC_COMPANY_NAME_EN, BRAND_NAME)

/**
 * The hotel's own contact channels, for guest-facing pages and AI answers.
 * Empty when not set; callers leave the line out rather than print a blank.
 */
export const HOTEL_LINE = env(process.env.NEXT_PUBLIC_HOTEL_LINE, '')
export const HOTEL_PHONE = env(process.env.NEXT_PUBLIC_HOTEL_PHONE, '')
export const HOTEL_EMAIL = env(process.env.NEXT_PUBLIC_HOTEL_EMAIL, '')
export const HOTEL_INSTAGRAM = env(process.env.NEXT_PUBLIC_HOTEL_INSTAGRAM, '')

/** "LINE @x · +66… · a@b.com · site.com", skipping what is not set. */
export const HOTEL_CONTACT_LINE = [
  HOTEL_LINE && `LINE ${HOTEL_LINE}`, HOTEL_PHONE, HOTEL_EMAIL, SITE_HOST,
].filter(Boolean).join(' · ')
export const COMPANY_ADDRESS_TH = env(process.env.NEXT_PUBLIC_COMPANY_ADDRESS_TH, '')
export const COMPANY_ADDRESS_EN = env(process.env.NEXT_PUBLIC_COMPANY_ADDRESS_EN, COMPANY_ADDRESS_TH)

/**
 * VAT registration of the hotel company, for tax invoices (lib/tax-invoice).
 * Leave COMPANY_TAX_ID empty when the company is not VAT-registered: the tax
 * invoice screen then explains why it is off instead of issuing documents the
 * company has no right to issue.
 */
export const COMPANY_TAX_ID = (process.env.COMPANY_TAX_ID ?? '').replace(/\D/g, '')
/** "สำนักงานใหญ่" or a branch number such as "00001". */
export const COMPANY_BRANCH = env(process.env.COMPANY_BRANCH, 'สำนักงานใหญ่')
/** Room prices are quoted including VAT unless this is set to "false". */
export const PRICES_INCLUDE_VAT = (process.env.PRICES_INCLUDE_VAT ?? 'true').trim().toLowerCase() !== 'false'
export const VAT_RATE = Number(env(process.env.VAT_RATE, '7'))

/** The hotel's PromptPay QR image (absolute URL or /path in public/). Hidden when unset. */
export const PAYMENT_QR_URL = env(process.env.NEXT_PUBLIC_PAYMENT_QR_URL, '')

/** WhatsApp number in international digits (66…), from NEXT_PUBLIC_HOTEL_WHATSAPP or the hotel phone. */
export const HOTEL_WHATSAPP = (() => {
  const d = env(process.env.NEXT_PUBLIC_HOTEL_WHATSAPP, HOTEL_PHONE).replace(/\D/g, '')
  return d.startsWith('0') ? `66${d.slice(1)}` : d
})()
export const HOTEL_WA_LINK = HOTEL_WHATSAPP ? `https://wa.me/${HOTEL_WHATSAPP}` : ''
