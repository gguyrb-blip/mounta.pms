// lib/guest-match — are these two guest records probably the same person?
//
// Only ever a SUGGESTION. guests/search explains why a name alone merges
// nothing: "Guy" is four people here, and Thai and Malay names collide all the
// time. So a name counts only together with something a stranger would not
// share — a date of birth, a phone number, an email — and the document number
// is the one key that counts on its own. The answer is a badge with a reason
// beside a "merge" button; a human still presses it.
//
// Pure, so the search route and the pages that show its results agree.

export interface MatchableGuest {
  id: string
  full_name: string | null
  passport_number?: string | null
  date_of_birth?: string | null
  phone?: string | null
  email?: string | null
}

const TITLE = /^(MR|MRS|MS|MISS|MASTER|MSTR|DR|KHUN|นาย|นาง|นางสาว|ด\.ช\.|ด\.ญ\.)\.?\s+/i

/** Passport and ID numbers are typed with spaces and dashes, in either case. */
const doc = (v: unknown) => String(v ?? '').toUpperCase().replace(/[\s-]/g, '')

/**
 * The name as a set of words. Sorted, because the same person is "TAN HOONG
 * UI" on a passport and "Hoong Ui Tan" on an OTA booking, and a slash between
 * surname and given names is how airline-style records write it.
 */
const nameKey = (v: unknown) => String(v ?? '')
  .replace(TITLE, '').toUpperCase().replace(/[^A-Z0-9฀-๿\s/]/g, ' ').replace(/\//g, ' ')
  .split(/\s+/).filter(Boolean).sort().join(' ')

/** The last nine digits — enough to survive +66, a leading 0 and dashes. */
const phoneKey = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^0+/, '')
  return d.length >= 8 ? d.slice(-9) : ''
}

const emailKey = (v: unknown) => String(v ?? '').trim().toLowerCase()

/** Why two records look like one person, in the words the desk reads — or null. */
export function likelySameGuest(a: MatchableGuest, b: MatchableGuest): string | null {
  if (a.id === b.id) return null
  const da = doc(a.passport_number), db = doc(b.passport_number)
  if (da.length >= 5 && da === db) return 'เลขพาสปอร์ตตรงกัน'
  // Two different document numbers are two people, or one person on two
  // documents — the second is real (a Thai ID one stay, a passport the next)
  // but it is not something a name can settle, so no badge.
  if (da && db) return null

  const na = nameKey(a.full_name), nb = nameKey(b.full_name)
  if (!na || na !== nb) return null
  if (a.date_of_birth && a.date_of_birth === b.date_of_birth) return 'ชื่อและวันเกิดตรงกัน'
  const pa = phoneKey(a.phone)
  if (pa && pa === phoneKey(b.phone)) return 'ชื่อและเบอร์โทรตรงกัน'
  const ea = emailKey(a.email)
  if (ea && ea === emailKey(b.email)) return 'ชื่อและอีเมลตรงกัน'
  return null
}
