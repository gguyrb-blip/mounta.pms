// lib/key-box-codes — new combinations for the key boxes, once a month.
//
// WHAT WAS WRONG WITH THE OLD ONES
//
// The twelve boxes at Thungsao were set by hand and followed a pattern anyone
// could finish from a single example:
//
//   box 101 → 1401   box 105 → 1805   box 109 → 2209
//   box 102 → 1502   box 106 → 1906   box 110 → 2310
//   box 103 → 1603   box 107 → 2007   box 111 → 2411
//   box 104 → 1704   box 108 → 2108   box 112 → 2512
//
// The last two digits are the box number and the first two count up by one. A
// guest who has been given their own code has been given everyone's. The Stay
// Pass tells dorm guests to lock their valuables in these boxes, so the pattern
// is the difference between that instruction being true and being decoration.
//
// WHAT A GOOD CODE IS HERE
//
// Not "hard to brute force" — these are mechanical dials in a hostel corridor,
// and anyone willing to stand there trying 9,000 combinations has already won.
// It is "not derivable from another box's code, and not the first thing a
// person would try". So: drawn at random, and rejected when it repeats a
// digit pattern, spells the box number, looks like a year, or has been used on
// that box before.
//
// ROTATION IS NOT AUTOMATIC, AND MUST NOT BE
//
// Twelve mechanical locks do not change themselves. If a cron rewrote the
// codes at midnight on the 1st, every guest would read a code from their Stay
// Pass that the lock in front of them did not accept. So this module only
// PROPOSES a set; someone applies it at the moment they walk the corridor with
// the new numbers. See /api/admin/key-boxes.

/** A box that needs a combination: a dorm bed or a private room. */
export interface KeyBox {
  /** `bed` or `room` — which table the code is written back to. */
  kind: 'bed' | 'room'
  id: string
  /** The number painted on the box: 101…110, 111, 112. */
  label: string
  /** What it opens, for the printable list. */
  name: string
  current: string | null
}

export interface ProposedCode extends KeyBox {
  next: string
}

const MIN = 1000
const MAX = 9999

/** Four of the same digit — 1111, 7777. */
const repeated = (c: string) => /^(\d)\1{3}$/.test(c)

/** Four in a row either way — 1234, 6789, 4321. Wraps are not sequences. */
function sequential(c: string): boolean {
  const d = [...c].map(Number)
  const up = d.every((n, i) => i === 0 || n === d[i - 1] + 1)
  const down = d.every((n, i) => i === 0 || n === d[i - 1] - 1)
  return up || down
}

/** Two digits repeated — 1212, 4545. A dial pattern, not a number. */
const alternating = (c: string) => c[0] === c[2] && c[1] === c[3]

/** Reads as a year somebody might pick: a birth year or the current one. */
const yearLike = (c: string) => /^(19|20)\d\d$/.test(c)

/**
 * Spells the box it opens.
 *
 * The old scheme's real failure: box 105's code ended in 05. Any code
 * containing the box number, or its last two digits, is rejected — including
 * reversed, because "501" on box 105 is the same tell.
 */
function namesItsBox(code: string, label: string): boolean {
  const tail = label.slice(-2)
  const rev = [...label].reverse().join('')
  return code.includes(label) || code.includes(tail) || code.includes(rev)
}

/** Everything a single code must clear before it is offered. */
export function isAcceptable(code: string, label: string, forbidden: Set<string>): boolean {
  if (!/^\d{4}$/.test(code)) return false
  const n = Number(code)
  if (n < MIN || n > MAX) return false
  if (repeated(code) || sequential(code) || alternating(code) || yearLike(code)) return false
  if (namesItsBox(code, label)) return false
  return !forbidden.has(code)
}

/** Cryptographic randomness where it is available; Math.random is a fallback
 *  for a context without webcrypto, not a choice. */
function randomInt(span: number): number {
  const g = globalThis.crypto
  if (g?.getRandomValues) {
    const a = new Uint32Array(1)
    // Rejection sampling, so the modulo does not favour the low end.
    const limit = Math.floor(0xffffffff / span) * span
    for (;;) {
      g.getRandomValues(a)
      if (a[0] < limit) return a[0] % span
    }
  }
  return Math.floor(Math.random() * span)
}

/**
 * A new combination for every box.
 *
 * `history` is every code each box has carried before, keyed by label, so a
 * guest who stayed in March is not handed back March's number in October.
 * Every code in the set is distinct from every other: two boxes sharing a
 * combination is the one failure a guest would actually notice.
 */
export function proposeCodes(
  boxes: KeyBox[],
  history: Record<string, string[]> = {},
): ProposedCode[] {
  const taken = new Set<string>()
  // A box's current code counts as taken for every box, not just its own —
  // reusing bed 103's old code on bed 107 would leave 103's previous guest
  // able to open 107.
  for (const b of boxes) if (b.current) taken.add(b.current)

  return boxes.map(box => {
    const forbidden = new Set(taken)
    for (const old of history[box.label] ?? []) forbidden.add(old)

    let next: string | null = null
    // The acceptable pool is thousands wide for twelve boxes, so this lands
    // almost immediately; the bound only stops a pathological history from
    // spinning forever.
    for (let i = 0; i < 2000 && !next; i++) {
      const c = String(MIN + randomInt(MAX - MIN + 1))
      if (isAcceptable(c, box.label, forbidden)) next = c
    }
    if (!next) {
      // Exhaustive sweep from a random start, so a failure here is a genuine
      // "no code is left", not a run of bad luck.
      const start = randomInt(MAX - MIN + 1)
      for (let i = 0; i <= MAX - MIN && !next; i++) {
        const c = String(MIN + (start + i) % (MAX - MIN + 1))
        if (isAcceptable(c, box.label, forbidden)) next = c
      }
    }
    if (!next) throw new Error(`no acceptable code left for box ${box.label}`)
    taken.add(next)
    return { ...box, next }
  })
}

/** The month a rotation is for, as YYYY-MM in Bangkok time. */
export const monthKey = (d: Date = new Date()) =>
  d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }).slice(0, 7)

/** The month after the given one. */
export function nextMonth(m: string): string {
  const [y, o] = m.split('-').map(Number)
  return o === 12 ? `${y + 1}-01` : `${y}-${String(o + 1).padStart(2, '0')}`
}
