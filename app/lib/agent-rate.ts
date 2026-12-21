// lib/agent-rate.ts — per-night net rate resolver for travel agents
// Thin wrapper over the generic tiered-rate logic.
import { tieredRateFor, tiersVary, type PeakPeriod } from '@/lib/rate-tiers'

export type { PeakPeriod }

export interface AgentRateConfig {
  net_rate: number | null            // weekday / base
  net_rate_weekend?: number | null   // Fri & Sat nights
  net_rate_peaks?: PeakPeriod[] | null
}

export function agentRateFor(cfg: AgentRateConfig): (date: string) => number {
  return tieredRateFor({ base: Number(cfg.net_rate ?? 0), weekend: cfg.net_rate_weekend, peaks: cfg.net_rate_peaks })
}

export function ratesVary(cfg: AgentRateConfig): boolean {
  return tiersVary({ base: Number(cfg.net_rate ?? 0), weekend: cfg.net_rate_weekend, peaks: cfg.net_rate_peaks })
}
