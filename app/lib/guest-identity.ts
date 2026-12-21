// lib/guest-identity — the name on the ID card wins, wherever the card arrives.
//
// Guest information reads the `guests` row. The ID card is captured into
// `booking_guests`. Copying one onto the other lived inside /api/stay/sign, so
// it only ever ran when a guest signed the house rules through /stay — and a
// stay begun any other way kept whatever the OTA sent. That is how Admin came
// to show "BOSE/KONGKAIT" beside a photo of a card reading "Kongkait Bo-se",
// and 47 bookings drifted before anyone went looking.
//
// So it lives here instead, and every path that records a card calls it.
//
// WHAT IT REFUSES TO DO
//
// A blanket copy is worse than the drift. Three things stop it:
//
//   · A name that is not a name. OCR returns email addresses, digits and its
//     own debris ("Sopon Piweleungsopon piwleaung"); writing those over a
//     readable name loses information.
//   · A DIFFERENT person. "Mr. Sakda Homchuen" against "Nattapat
//     Keratisakpokin" is not a spelling variant — it is the wrong photo on the
//     booking, or the booker and the sleeper being two people, and both need a
//     human, not an overwrite.
//   · A shared record. One `guests` row can serve a repeat visitor's several
//     stays; each visit's OCR reads their card slightly differently, so writing
//     per-booking would flip the name back and forth forever.
//
// What passes is only the same name in another shape: the words reordered
// (Booking.com sends LASTNAME/FIRSTNAME), one name contained in the other, a
// small misspelling, or the same person written in Thai rather than Latin with
// the ID number to prove it.
/* eslint-disable @typescript-eslint/no-explicit-any */

const TITLES = /^(MR|MRS|MS|MISS|MASTER|MSTR|DR|KHUN)\.?\s*/i
const norm = (s?: string | null) =>
  String(s ?? '').replace(TITLES, '').toUpperCase().replace(/[^A-Z0-9฀-๿]/g, '')
const toks = (s?: string | null) =>
  String(s ?? '').replace(TITLES, '').toUpperCase().split(/[^A-Z0-9฀-๿]+/).filter(Boolean)
const idn = (s?: string | null) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const hasThai = (s?: string | null) => /[฀-๿]/.test(String(s ?? ''))
const hasLatin = (s?: string | null) => /[A-Za-z]/.test(String(s ?? ''))

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length
  if (!m || !n) return Math.max(m, n)
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 1; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return d[m][n]
}
const similarity = (a: string, b: string) => 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1)

/** Why a scanned name cannot be trusted as a name at all, or null if it can. */
export function unusableName(name?: string | null): string | null {
  const s = String(name ?? '').trim()
  if (!s) return 'empty'
  if (/@|https?:/i.test(s)) return 'looks like an email or URL'
  if (/\d/.test(s)) return 'contains digits'
  if (toks(s).length < 2) return 'only one word'
  const t = toks(s)
  // A fragment the OCR repeated — "Piweleung" appearing twice in one name.
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    if (t[i].length >= 5 && t[j].length >= 5 &&
        (t[i].includes(t[j].slice(0, 5)) || t[j].includes(t[i].slice(0, 5)))) return 'repeated fragment (OCR)'
  }
  return null
}

/**
 * Is `card` the same person as `record`, written differently?
 *
 * Returns the reason when it is, null when it cannot be shown — and "cannot be
 * shown" is the answer for two genuinely different names, which is the case
 * that must reach a human instead of the database.
 */
export function sameNameDifferentShape(
  card: string, record: string, cardId?: string | null, recordId?: string | null,
): string | null {
  if (unusableName(card)) return null
  const a = toks(card), b = toks(record)
  if (!a.length || !b.length) return null
  if (norm(card) === norm(record)) return 'identical'
  if (a.every(x => b.includes(x)) && b.every(x => a.includes(x))) return 'same words, reordered'
  if (a.every(x => b.includes(x)) || b.every(x => a.includes(x))) return 'one name contains the other'
  const s = similarity(norm(card), norm(record))
  if (s >= 0.85) return `minor spelling difference (${s.toFixed(2)})`
  // Thai and Latin share no characters, so similarity is always ~0 between
  // them. The ID number is what proves it is one person.
  const scriptSwap = (hasThai(card) && !hasThai(record) && hasLatin(record))
    || (hasThai(record) && !hasThai(card) && hasLatin(card))
  const ids = idn(cardId), idr = idn(recordId)
  if (scriptSwap && ids && idr && ids === idr) return 'Thai/Latin of one name, ID numbers agree'
  return null
}

/**
 * Copy the primary guest's card details onto the booking's guest record.
 *
 * Best-effort by contract: this tidies a name, and must never fail the check-in,
 * upload or import that called it.
 */
export async function syncGuestFromIdCard(supabase: any, bookingId: string): Promise<
  { changed: boolean; reason: string }
> {
  try {
    const { data: b } = await supabase.from('bookings')
      .select('id, guest_id').eq('id', bookingId).maybeSingle()
    if (!b?.guest_id) return { changed: false, reason: 'no guest record' }

    const { data: card } = await supabase.from('booking_guests')
      .select('full_name, nationality, passport_number, date_of_birth, gender, phone, email')
      .eq('booking_id', bookingId).eq('guest_index', 1).maybeSingle()
    if (!card?.full_name?.trim()) return { changed: false, reason: 'no card on file' }

    const bad = unusableName(card.full_name)
    if (bad) return { changed: false, reason: `card name unusable: ${bad}` }

    const { data: rec } = await supabase.from('guests')
      .select('full_name, nationality, passport_number, date_of_birth, gender, phone, email')
      .eq('id', b.guest_id).maybeSingle()
    if (!rec) return { changed: false, reason: 'guest record missing' }

    // A record shared with another booking whose own card disagrees belongs to
    // a repeat visitor; writing either NAME would flip it on the next stay.
    // Only the name is at risk from that — a blank date of birth gaining the
    // one on the card is right whoever else shares the record — so the check
    // bars the rename and lets the blank-filling below run.
    let renameOk = true
    const { data: siblings } = await supabase.from('bookings')
      .select('id').eq('guest_id', b.guest_id).neq('id', bookingId)
    const sibIds = (siblings ?? []).map((s: { id: string }) => s.id)
    if (sibIds.length) {
      const { data: sibCards } = await supabase.from('booking_guests')
        .select('full_name').in('booking_id', sibIds).eq('guest_index', 1)
      renameOk = !(sibCards ?? []).some((s: { full_name?: string | null }) =>
        s.full_name && norm(s.full_name) !== norm(card.full_name))
    }

    const patch: Record<string, string> = {}
    const why = sameNameDifferentShape(card.full_name, rec.full_name ?? '', card.passport_number, rec.passport_number)
    if (why && why !== 'identical' && renameOk) patch.full_name = card.full_name.trim()

    // The rest carry no such risk: a blank field gains a value, and a value
    // already there is left alone — staff who corrected something by hand keep
    // their correction.
    //
    // WHY ALL OF THEM. booking_guests and `guests` hold the same person twice:
    // the first is the registration TM.30 and the ร.ร.3 card are filed from,
    // the second is what the Guest Information panel, the guest list and the
    // repeat-stay search all read. Filling three of the seven fields left the
    // two describing the same guest differently — a card showing a date of
    // birth beside a Guest Information block that showed none. They are one
    // dataset, so every field the card establishes flows to the record.
    for (const k of ['nationality', 'passport_number', 'date_of_birth', 'gender', 'phone', 'email'] as const) {
      const v = card[k]
      if (v && String(v).trim() && !rec[k]) patch[k] = String(v).trim()
    }

    if (!Object.keys(patch).length) {
      return { changed: false, reason: why ? 'already in step' : 'names differ — needs a human' }
    }
    await supabase.from('guests').update(patch).eq('id', b.guest_id)
    return { changed: true, reason: why ?? 'filled blank fields' }
  } catch (e) {
    console.error('[guest-identity] sync failed (non-fatal)', e)
    return { changed: false, reason: 'error' }
  }
}
