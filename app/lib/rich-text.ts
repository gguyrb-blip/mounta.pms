// lib/rich-text — the one bit of emphasis the arrival instructions needed.
//
// The "next steps" list reaches a guest four ways: the stay pass, the check-in
// success screen, and the check-in email in both HTML and plain text. Every one
// of them took a plain string, so there was no way to say "this line matters
// more than the others" — and the air-conditioning rule does: a guest who
// misses it turns the unit on at noon or sets it to 18°, and the next person to
// hear about it is housekeeping.
//
// `**like this**`, because it is the convention everyone already reads, and
// because a marker that leaks is visible rather than silent. Each renderer is
// given the form it needs: segments for React, <b> for the HTML mail, and
// nothing at all for the plain-text mail, which cannot show weight and should
// not show punctuation pretending to.

const MARK = /\*\*([^*]+)\*\*/g

export interface Segment { text: string; bold: boolean }

/** Split on the markers, for a renderer that builds its own elements. */
export function segments(s: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of s.matchAll(MARK)) {
    if (m.index! > last) out.push({ text: s.slice(last, m.index), bold: false })
    out.push({ text: m[1], bold: true })
    last = m.index! + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false })
  return out.length ? out : [{ text: s, bold: false }]
}

/**
 * For the HTML email.
 *
 * These strings are written in this repository, never supplied by a guest, so
 * there is nothing here to escape — and escaping would be wrong anyway, since
 * the surrounding template already builds its own markup around them.
 */
export const toHtml = (s: string) => s.replace(MARK, '<b>$1</b>')

/** For plain text, where the asterisks would be the only thing that changed. */
export const toPlain = (s: string) => s.replace(MARK, '$1')
