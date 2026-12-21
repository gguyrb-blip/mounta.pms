// lib/post-stay.ts — the thank-you after a stay, with a request for a Google
// review: one message, sent once, when the desk checks the guest out.
//
// It goes two ways, plus the pass:
//   • a push to the guest's phone, if they turned notifications on.
//   • an email, if we have an address.
//   • the stay pass closes at check-out and shows the same words on its
//     thank-you screen (app/api/stay/pass, `thanks`).
// Not into the chat thread: the stay is over and the thread is closed, so it
// only put a copy of every thank-you in the desk's inbox.
//
// Once per stay, not per bed: a party checked out bed by bed would otherwise
// be thanked three times. The booking_emails row (kind 'post_stay') is the
// marker, written even when there was no address to send to.
import { recordGuestEmail } from '@/lib/email-log'
import { sendPostStayEmail } from '@/lib/email-guest'
import { guestLangOf } from '@/lib/guest-chat'
import { sendGuestPush } from '@/lib/push'
import { guestDisplayName } from '@/lib/guest-name'

export type PostStayLang = 'th' | 'en'

/** Each property's Google Business review link, as the owner gave them. */
export const REVIEW_URL: Record<string, string> = {
  thungsao: 'https://maps.app.goo.gl/RyoitdiJ2nBxXVqg8',
  hatyai: 'https://maps.app.goo.gl/kYXXqNAgyhnRnLrs9',
}
const PROPERTY_NAME: Record<string, Record<PostStayLang, string>> = {
  thungsao: { th: 'ซานน์ ทุ่งเสา โฮสเท็ล', en: 'SANN Thungsao Hostel' },
  hatyai: { th: 'ซานน์ สเตย์ หาดใหญ่', en: 'SANN Stay Hatyai' },
}

export function propertyLabel(slug: string | null | undefined, fallback: string | null | undefined, lang: PostStayLang): string {
  return PROPERTY_NAME[String(slug ?? '')]?.[lang] ?? fallback ?? 'SANN'
}

/** The words, shared by the pass's thank-you screen and the email. */
export function postStayText(lang: PostStayLang, name: string, property: string, reviewUrl: string | null) {
  if (lang === 'th') {
    return {
      title: 'ขอบคุณที่เข้าพักกับเรา',
      greeting: `เรียน คุณ${name}`,
      thanks: `ขอบพระคุณที่เลือกเข้าพักกับ ${property} ทีมงานหวังเป็นอย่างยิ่งว่าท่านได้พักผ่อนอย่างเต็มที่ และขอให้เดินทางต่อโดยสวัสดิภาพ`,
      ask: reviewUrl
        ? 'หากท่านประทับใจในการเข้าพักครั้งนี้ รบกวนสละเวลาเพียงหนึ่งนาที รีวิวให้เราบน Google เพื่อเป็นกำลังใจให้ทีมงาน และช่วยให้นักเดินทางท่านอื่นได้รู้จักเรามากขึ้น'
        : '',
      button: 'รีวิวให้เราบน Google',
      close: 'หวังว่าจะได้ต้อนรับท่านอีกครั้งที่หาดใหญ่',
      sign: 'ทีมงาน SANN',
      push: 'ขอบคุณที่เข้าพักกับเรา · รีวิวให้เราบน Google ได้ไหม',
    }
  }
  return {
    title: 'Thank you for staying with us',
    greeting: `Dear ${name},`,
    thanks: `Thank you for choosing ${property}. We hope you had a restful stay, and we wish you a safe journey onward.`,
    ask: reviewUrl
      ? 'If you enjoyed your time with us, would you spare a minute to leave us a review on Google? It means a great deal to our small team and helps other travellers find us.'
      : '',
    button: 'Review us on Google',
    close: 'We hope to welcome you back to Hat Yai soon.',
    sign: 'The SANN team',
    push: 'Thank you for staying with us · Would you leave us a Google review?',
  }
}

const APP = (process.env.NEXT_PUBLIC_ADMIN_URL || 'https://app.sannstay.com').replace(/\/+$/, '')

/**
 * Thank the guest for this booking's stay, once. Never throws: it runs after a
 * check-out has already succeeded, and nothing here may undo that.
 */
export async function sendPostStay(supabase: any, bookingId: string): Promise<{ sent: boolean; reason?: string }> {
  try {
    const { data: b } = await supabase.from('bookings')
      .select('id, booking_ref, property_id, guest_id, status, check_out_date, ota_reservation_number, ota_guest_name, booking_source, checkin_form_token, guests(full_name, email), properties(name, slug)')
      .eq('id', bookingId).maybeSingle()
    if (!b) return { sent: false, reason: 'not_found' }
    if (b.status !== 'checked_out') return { sent: false, reason: 'not_checked_out' }

    // The party: the same OTA number, or the same guest leaving the same day.
    let party: string[] = [b.id]
    if (b.ota_reservation_number || b.guest_id) {
      let q = supabase.from('bookings').select('id').eq('check_out_date', b.check_out_date)
      q = b.ota_reservation_number ? q.eq('ota_reservation_number', b.ota_reservation_number) : q.eq('guest_id', b.guest_id)
      const { data: sib } = await q
      party = [...new Set([b.id, ...((sib ?? []) as { id: string }[]).map(x => x.id)])]
    }
    const { data: seen } = await supabase.from('booking_emails').select('id')
      .in('booking_id', party).eq('kind', 'post_stay').limit(1)
    if ((seen ?? []).length) return { sent: false, reason: 'already_sent' }

    const lang: PostStayLang = (await guestLangOf(supabase, b).catch(() => 'en')) === 'th' ? 'th' : 'en'
    const slug = b.properties?.slug ?? null
    const reviewUrl = REVIEW_URL[String(slug ?? '')] ?? null
    const property = propertyLabel(slug, b.properties?.name, lang)
    const name = guestDisplayName(b, lang === 'th' ? 'ผู้เข้าพัก' : 'Guest')
    const t = postStayText(lang, name, property, reviewUrl)

    // 1 · The phone. Opens the pass, which now shows its thank-you screen.
    if (b.checkin_form_token) {
      await sendGuestPush(b.id, {
        title: property, body: t.push, url: `${APP}/stay/pass/${b.checkin_form_token}`, tag: `post-stay-${b.id}`,
      }).catch(() => 0)
    }

    // 2 · The inbox. The row is written either way: it is also the "sent once" marker.
    const to = b.guests?.email || null
    const r = to
      ? await sendPostStayEmail({ to, lang, guestName: name, propertyName: property, bookingRef: b.booking_ref, reviewUrl })
      : { skipped: true as const }
    await recordGuestEmail(supabase, [b.id], 'post_stay', to, r)
    return { sent: true }
  } catch (e) {
    console.error('[post-stay] failed', e)
    return { sent: false, reason: 'error' }
  }
}
