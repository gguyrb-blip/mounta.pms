// lib/agent-auth.ts — resolve the logged-in travel agent from the ag_session cookie
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

import type { PeakPeriod } from '@/lib/agent-rate'

export interface Agent {
  id: string
  name: string
  company_name: string | null
  net_rate: number | null
  net_rate_weekend: number | null
  net_rate_peaks: PeakPeriod[] | null
  portal_enabled: boolean
  active: boolean
  commission_rate: number | null
}

export async function getAgent(req: NextRequest): Promise<Agent | null> {
  const id = req.cookies.get('ag_session')?.value
  if (!id) return null
  const supabase = await createClient()
  const { data } = await supabase
    .from('agents')
    .select('id, name, company_name, net_rate, net_rate_weekend, net_rate_peaks, portal_enabled, active, commission_rate')
    .eq('id', id)
    .maybeSingle()
  if (!data || !data.active || !data.portal_enabled) return null
  return data as Agent
}
