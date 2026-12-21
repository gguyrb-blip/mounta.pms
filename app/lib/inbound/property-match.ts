// lib/inbound/property-match — work out WHICH of our properties an OTA
// reservation belongs to, from the listing name the channel prints on it.
//
// The Trip.com route used to answer this with a constant: every reservation was
// assumed to be Thungsao. That held for exactly as long as Thungsao was the only
// listing. The first Hat Yai reservation to arrive (1359047251225942, "Sann
// Four-Bedroom House") was checked against Thungsao's three room types, matched
// none of them, and was handed to staff as "cannot match room type" — a message
// that describes the wrong problem, because the room was never the difficulty.
//
// Scoring is deliberately stricter than matchRoom's. A word shared by two
// properties is not weighted down here, it is DISCARDED: "sann" appears in both
// names and must never be allowed to accumulate into a decision. Only a word
// that belongs to one property alone may point at it, and the winner has to beat
// the runner-up outright. Everything else is handed to a human — booking a stay
// against the wrong building is not a mistake that shows up until someone
// arrives at a door that was never held for them.

export interface PropertyLike { id: string; slug: string; name: string }

export interface PropertyMatch {
  property: PropertyLike | null
  score: number
  runnerUp: number
  scores: { slug: string; score: number }[]
}

/**
 * Wording the channels use for a listing that its stored name does not contain.
 * Keyed by slug: a property whose slug is absent is matched on its name alone,
 * which is the correct behaviour for a property nobody has taught this yet.
 */
const ALIASES: Record<string, string[]> = {
  hatyai: ['hatyai', 'four bedroom', 'fourbedroom', '4 bedroom', '4br',
           'bedroom house', 'lee garden', 'whole house', 'entire house'],
  thungsao: ['thungsao', 'thung sao', 'hostel', 'dormitory', 'dorm', 'bunk'],
}

/**
 * Words that name the business or the town rather than the building.
 *
 * "SANN" and "Stay" are in both listings' wording; letting either score would
 * mean the first property in the list wins every ambiguous email.
 *
 * "Hat Yai" as two words is the CITY, and both properties are in it —
 * Thungsao's own listing line reads "SANN Thungsao Hostel · Hat Yai", which
 * scored a 2-2 tie against Hat Yai's property until the town stopped counting.
 * The closed-up "Hatyai" is left in play: that spelling is the Hat Yai
 * listing's name, not an address.
 */
const GENERIC = new Set([
  'sann', 'stay', 'stays', 'hotel', 'hotels', 'resort', 'guesthouse', 'the',
  'and', 'of', 'at', 'in', 'a', 'by', 'co', 'ltd', 'thailand', 'th',
  'hat', 'yai', 'songkhla', 'หาดใหญ่', 'สงขลา',
])

const tokens = (s: string): string[] =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9฀-๿]+/g, ' ')
    .split(' ')
    .filter(w => w.length > 1 && !GENERIC.has(w))

/**
 * Which property is this text about? `null` when nothing distinctive appears, or
 * when two properties tie — the caller asks a human rather than picking one.
 */
export function matchProperty(text: string | null, properties: PropertyLike[]): PropertyMatch {
  const want = new Set(tokens(text ?? ''))

  const sets = properties.map(p => ({
    property: p,
    toks: new Set([...tokens(p.name), ...tokens((ALIASES[p.slug] ?? []).join(' '))]),
  }))

  // A word two properties share cannot separate them, so it is dropped outright
  // rather than discounted.
  const spread = new Map<string, number>()
  for (const s of sets) for (const t of s.toks) spread.set(t, (spread.get(t) ?? 0) + 1)

  const scores = sets.map(s => {
    let score = 0
    for (const t of s.toks) {
      if (!want.has(t)) continue
      if ((spread.get(t) ?? 1) > 1) continue
      score += 1
    }
    return { property: s.property, score }
  }).sort((a, b) => b.score - a.score)

  const top = scores[0]
  const second = scores[1]
  const clear = !!top && top.score > 0 && (!second || top.score > second.score)

  return {
    property: clear ? top.property : null,
    score: top?.score ?? 0,
    runnerUp: second?.score ?? 0,
    scores: scores.map(s => ({ slug: s.property.slug, score: s.score })),
  }
}
