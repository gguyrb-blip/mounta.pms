// lib/duplicate-registration — is this person already on this booking?
//
// The same human being registered twice on one booking is a false TM.30
// filing: it tells immigration that two people slept in a bed that held one,
// and it prints two ร.ร.3 cards bearing the same name. It reached production
// three different ways.
//
//   SANN00105 · two photos of one passport during self check-in, eight seconds
//               apart, on a two-person booking — so the SECOND guest reached
//               the register nowhere at all
//   SANN00334 · the same again, with a Thai ID card
//   SANN00296 · a guest who had stayed on both a Thai ID and a passport was
//               offered twice by the returning-guest picker, and both were
//               imported onto one bed
//
// WHAT COUNTS AS THE SAME PERSON HERE. Deliberately looser than anywhere else
// in this codebase. Across the whole guest book a loose rule merges strangers,
// which cannot be undone; inside ONE booking of a handful of people the error
// costs a desk clerk one message and an edit, while letting a duplicate
// through costs a false filing nobody notices. So:
//
//   • the document number matches, ignoring spacing and punctuation, or
//   • the name is the same LETTERS in any order — "RATTANAPOOM/THITIWAT" is
//     the machine-readable line and "THITIWAT RATTANAPOOM" is the printed
//     page, and a guest who presents one document each visit has two numbers
//     that will never match
//
// Placeholder names are exempt: two rows called "Guest" are two people nobody
// had a name for, not one person twice.

const alnum = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

const PLACEHOLDER = /^(GUEST|ผู้เข้าพัก|NA|NONE|UNKNOWN|-+)$/i
const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'MSTR', 'MASTER', 'DR', 'PROF', 'KHUN'])

/**
 * A name reduced to its letters, sorted — so word order, a slash, a hyphen and
 * a title all stop mattering. Empty for anything too short or too generic to
 * be evidence, which is what keeps two unnamed rows from colliding.
 */
export function nameFingerprint(s: unknown): string {
  const raw = String(s ?? '').trim()
  if (!raw || PLACEHOLDER.test(raw)) return ''
  const words = raw.toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ')
    .filter(w => w && !TITLES.has(w))
  const letters = words.join('')
  return letters.length >= 5 ? letters.split('').sort().join('') : ''
}

export interface RegistrationLike {
  guest_index?: number | null
  full_name?: string | null
  passport_number?: string | null
}

/** The row on this booking that `incoming` duplicates, or null. */
export function findDuplicate<T extends RegistrationLike>(
  onBooking: readonly T[],
  incoming: RegistrationLike,
): T | null {
  const doc = alnum(incoming.passport_number)
  const name = nameFingerprint(incoming.full_name)
  return onBooking.find(e =>
    (doc && alnum(e.passport_number) === doc)
    || (name && nameFingerprint(e.full_name) === name),
  ) ?? null
}

/** What the desk is told, naming the row that is already there. */
export function duplicateMessage(existing: RegistrationLike): string {
  const who = String(existing.full_name ?? '').trim() || 'ผู้เข้าพักคนนี้'
  const which = existing.guest_index ? ` (ผู้เข้าพักคนที่ ${existing.guest_index})` : ''
  return `${who} ลงทะเบียนในการจองนี้อยู่แล้ว${which} — ถ้าเอกสารคนละใบกัน ให้แก้ที่บัตรใบเดิมแทนการเพิ่มใบใหม่`
}
