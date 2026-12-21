// lib/receipt-link.ts — stable, shareable links to expense bills for the
// accounting Google Sheet. The Sheet is long-lived and shared with the
// accountant, so a short-lived Supabase signed URL won't do. Instead we mint a
// permanent URL to our own /api/accounting-receipt endpoint, authenticated by a
// per-path HMAC signature — the signing secret is never placed in the URL, so a
// leaked Sheet can't be used to pull anything but the exact bills it lists.
import { createHmac, timingSafeEqual } from 'crypto'
import { APP_URL } from './app-url'

/**
 * The signing key. `RECEIPT_LINK_SECRET`, and nothing else.
 *
 * It used to fall back to BACKUP_TOKEN "so no extra env var is required", and
 * that convenience quietly tied two unrelated things together: the password
 * for the backup endpoints, and the key that makes every bill link in the
 * accountant's Sheet verify. Rotating the first — an ordinary thing to want to
 * do with a password, and the only thing Vercel offers when a token is marked
 * Sensitive and cannot be read back — silently invalidated every link signed
 * with the second. The links do not error in any obvious way; they just start
 * returning 403 to the accountant, months later, with nothing to connect the
 * two events.
 *
 * So the fallback is gone. Either this key is configured and links work, or it
 * is not and `receiptLink()` returns null — the export writes "มี" in the cell
 * instead of a link, which is visible on the very next pull. A missing link is
 * a nuisance someone notices; a link signed with a key that has since changed
 * is a broken audit trail nobody notices.
 *
 * Separated on 28 Sep 2026, while zero bills had ever been signed, so nothing
 * had to be re-minted. Set it in Vercel alongside BACKUP_TOKEN.
 */
const SECRET = process.env.RECEIPT_LINK_SECRET || ''

function sign(path: string): string {
  return createHmac('sha256', SECRET).update(path).digest('hex').slice(0, 32)
}

// Stable public URL that always resolves the bill (redirects to a fresh signed
// storage URL on each click). Returns null when signing isn't configured.
export function receiptLink(path: string | null | undefined): string | null {
  if (!path || !SECRET) return null
  return `${APP_URL}/api/accounting-receipt?path=${encodeURIComponent(path)}&sig=${sign(path)}`
}

// Same link but streams the raw image bytes (inline=1) so Google Sheets
// =IMAGE("…") can render the bill as an in-cell thumbnail.
export function receiptImageUrl(path: string | null | undefined): string | null {
  const link = receiptLink(path)
  return link ? `${link}&inline=1` : null
}

export function verifyReceiptSig(path: string, sig: string): boolean {
  if (!SECRET || !sig) return false
  const expected = sign(path)
  if (sig.length !== expected.length) return false
  try { return timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) } catch { return false }
}
