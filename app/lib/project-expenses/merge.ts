// lib/project-expenses/merge — how a merged duplicate is written in the sheet.
// Client-safe, pure.
//
// A bank slip and the tax invoice for the same purchase were often saved as two
// rows. Merging keeps the row with the invoice and folds the other into it —
// without deleting anything:
//
//   the folded row   Paid Amount      0          ← the journal rebuild skips 0
//                    Notes            "[MERGED→R119 | Paid 6303.06 | Status For Review] <old notes>"
//                    (Document Status is left alone: it is a validated
//                    dropdown in the sheet, and a value outside its list
//                    can be refused.)
//   the kept row     Notes            "<old notes> | บิลซ้ำรวมเข้ามา: R184 (LINE_….jpg)"
//
// So the sheet alone says what happened, every bill stays reachable, the
// totals stop double counting, and undo has everything it needs to put the
// folded row back exactly as it was.

/** The kept row's ID if this row has been folded into another, else null.
 *  Read from the marker at the start of Notes. */
export function mergedInto(notes: string): string | null {
  return notes.match(/^\[MERGED→(R\d+) \|/)?.[1] ?? null
}

export function foldedNotes(keep: string, paid: string, status: string, notes: string): string {
  return `[MERGED→${keep} | Paid ${paid || '0'} | Status ${status || '-'}] ${notes}`.trim()
}

/** What the folded row looked like before, from its Notes. */
export function readFolded(notes: string): { keep: string; paid: string; status: string; rest: string } | null {
  const m = notes.match(/^\[MERGED→(R\d+) \| Paid ([^|]*) \| Status ([^\]]*)\]\s?/)
  if (!m) return null
  return { keep: m[1], paid: m[2].trim(), status: m[3].trim() === '-' ? '' : m[3].trim(), rest: notes.slice(m[0].length) }
}

export const keptTag = (mergeId: string, file: string) => ` | บิลซ้ำรวมเข้ามา: ${mergeId}${file ? ` (${file})` : ''}`

export function withoutKeptTag(notes: string, mergeId: string): string {
  return notes.replace(new RegExp(` ?\\| บิลซ้ำรวมเข้ามา: ${mergeId}(?: \\([^)]*\\))?`), '').trim()
}

/** Which of two rows should be kept: the one that is a tax invoice. */
export function preferKeep(a: { raw: Record<string, string> }, b: { raw: Record<string, string> }): 'a' | 'b' {
  const score = (x: { raw: Record<string, string> }) => {
    const t = `${x.raw['Document Type'] ?? ''} ${x.raw['Evidence Type'] ?? ''}`
    return (/tax invoice|ใบกำกับ/i.test(t) ? 2 : 0) + (/slip|สลิป|transfer|โอน/i.test(t) ? -1 : 0) + (/\.pdf$/i.test(x.raw['Source File'] ?? '') ? 1 : 0)
  }
  return score(b) > score(a) ? 'b' : 'a'
}
