// lib/email-brand — the one place SANN's email design is defined.
//
// There are two kinds of mail leaving this system: the guest emails
// (lib/email-guest) and the staff notifications (lib/email). They were drawn
// separately, so the notifications ended up as an unstyled label/value table on
// whatever background the inbox chose while the guest mail had the brand — and
// two definitions of the same palette drift the moment either is touched.
//
// So the tokens, the typeface and the card shell live here, and both templates
// import them. Changing the red changes every email.
//
// Kept free of imports from either template on purpose: email-guest already
// imports sendEmail from email, and a shared module that reached back into
// those would close the circle.

export const RED = '#c53112'
export const TEXT = '#2a1f18'
export const MUTED = '#6b4f3a'
export const LINE = '#ecdfcf'
export const CREAM = '#faf6ee'
/** The paper the card sits on. */
export const PAGE = '#f3ebdf'
/** Quieter than MUTED, for captions. */
export const SOFT = '#8a7461'

export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sannstay.com').replace(/\/+$/, '')
export const ADMIN = (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://app.sannstay.com').replace(/\/+$/, '')

/**
 * Each property has its own wordmark, in two colourways. Email headers sit on
 * cream, so the terracotta version is the right one here; the pale version is
 * for dark backgrounds elsewhere. An unknown property falls back to the plain
 * SANN mark rather than showing a broken image.
 */
const LOGO_BY_PROPERTY: Record<string, string> = {
  'sann stay hatyai': 'logo-hatyai.png',
  'sann thungsao hostel': 'logo-thungsao.png',
}
export function logoFor(propertyName?: string | null): string {
  const key = (propertyName ?? '').toLowerCase()
  const match = Object.keys(LOGO_BY_PROPERTY).find(k => key.includes(k.replace('sann ', '')))
  return `${SITE}/images/${match ? LOGO_BY_PROPERTY[match] : 'logo.png'}`
}

/**
 * LINE Seed Sans, self-hosted on the marketing site.
 *
 * Worth saying plainly: most inboxes will not use it. Gmail strips @font-face
 * outright, Outlook never supported it — Apple Mail and iOS Mail do. So every
 * layout here is built to look right in the fallback stack, and the brand face
 * is a bonus where the client allows one, never something the design depends on.
 *
 * Latin face first so English keeps its own drawing; Thai glyphs fall through
 * to the TH face, which is the only one that has them.
 */
export const FONT_STACK = `'LINE Seed Sans','LINE Seed Sans TH',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif`
const fontFace = (family: string, file: string, weight: number) =>
  `@font-face{font-family:'${family}';src:url('${SITE}/fonts/${file}.woff2') format('woff2');font-weight:${weight};font-style:normal;font-display:swap;}`
export const FONT_CSS = [
  fontFace('LINE Seed Sans', 'LINESeedSans_W_Rg', 400),
  fontFace('LINE Seed Sans', 'LINESeedSans_W_Bd', 700),
  fontFace('LINE Seed Sans', 'LINESeedSans_W_XBd', 800),
  fontFace('LINE Seed Sans TH', 'LINESeedSansTH_W_Rg', 400),
  fontFace('LINE Seed Sans TH', 'LINESeedSansTH_W_Bd', 700),
  fontFace('LINE Seed Sans TH', 'LINESeedSansTH_W_XBd', 800),
].join('')

/** Mail clients will render user text as markup unless it is escaped first. */
export const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** How a number reads: good, needs a look, or wrong. */
export type Tone = 'good' | 'warn' | 'bad' | 'plain'
export const TONE: Record<Tone, { fg: string; bg: string; bd: string }> = {
  good:  { fg: '#2f6b3f', bg: '#f0f7ee', bd: '#cbe0c2' },
  warn:  { fg: '#9a5b0d', bg: '#fdf6e9', bd: '#f0dcb4' },
  bad:   { fg: '#a32c17', bg: '#fdf0ec', bd: '#f4cdc2' },
  plain: { fg: TEXT,      bg: CREAM,     bd: LINE },
}

/**
 * The card every SANN email sits in.
 *
 * A table wrapper, not a div: it is the one layout primitive every mail client
 * still renders the same way, and it lets the card sit on its own paper instead
 * of on whatever background the inbox happens to use.
 */
export function shell(opts: {
  heading: string
  body: string
  footer: string
  logoUrl: string
  /** The small tracked line under the wordmark. */
  eyebrow: string
  /**
   * An optional full-bleed row between the header and the text — a photograph
   * for the marketing mail. Every transactional message leaves it out and
   * looks exactly as it did before.
   */
  hero?: string
}): string {
  return `<style>${FONT_CSS}</style>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${PAGE};padding:28px 12px;font-family:${FONT_STACK};">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 2px 8px rgba(42,31,24,0.06);">

        <tr><td style="background:${CREAM};padding:34px 30px 26px;text-align:center;">
          <img src="${opts.logoUrl}" alt="SANN" height="56" style="display:block;margin:0 auto;height:56px;width:auto;" />
          <div style="font-size:10.5px;letter-spacing:4.5px;color:${SOFT};margin-top:10px;font-weight:700;">${esc(opts.eyebrow)}</div>
        </td></tr>
        <tr><td style="height:3px;background:${RED};font-size:0;line-height:0;">&nbsp;</td></tr>
        ${opts.hero ?? ''}

        <tr><td style="padding:32px 30px 30px;color:${TEXT};">
          <h1 style="font-family:${FONT_STACK};font-weight:800;color:${RED};font-size:22px;line-height:1.35;margin:0 0 18px;">${opts.heading}</h1>
          ${opts.body}
        </td></tr>

        <tr><td style="background:${CREAM};padding:22px 30px 26px;text-align:center;border-top:1px solid ${LINE};">
          ${opts.footer}
        </td></tr>

      </table>
    </td></tr>
  </table>`
}
