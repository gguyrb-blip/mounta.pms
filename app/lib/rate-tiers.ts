// lib/rate-tiers.ts — generic per-night tiered rate resolver
// Priority: peak period > weekend (Fri/Sat) > weekday/base
// Used by both property (Direct) pricing and agent net rates.

export interface PeakPeriod { from: string; to: string; rate: number; label?: string }

export interface RateTiers {
  base: number                    // weekday / base
  weekend?: number | null         // Fri & Sat nights (falls back to base)
  peaks?: PeakPeriod[] | null
}

export function tieredRateFor(t: RateTiers): (date: string) => number {
  const base = Number(t.base ?? 0)
  const weekend = t.weekend != null ? Number(t.weekend) : base
  const peaks = (t.peaks ?? []).filter(p => p && p.from && p.to && p.rate != null)
  return (date: string) => {
    for (const p of peaks) {
      if (date >= p.from && date <= p.to) return Number(p.rate)
    }
    const dow = new Date(date + 'T00:00:00Z').getUTCDay() // 0 Sun … 6 Sat
    if (dow === 5 || dow === 6) return weekend             // Fri, Sat nights
    return base
  }
}

export function tiersVary(t: RateTiers): boolean {
  const base = Number(t.base ?? 0)
  const weekend = t.weekend != null ? Number(t.weekend) : base
  return weekend !== base || (t.peaks ?? []).length > 0
}
