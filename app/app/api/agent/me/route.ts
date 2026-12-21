// GET /api/agent/me — current logged-in agent
import { NextRequest, NextResponse } from 'next/server'
import { getAgent } from '@/lib/agent-auth'

export async function GET(req: NextRequest) {
  const agent = await getAgent(req)
  if (!agent) return NextResponse.json({ agent: null }, { status: 401 })
  return NextResponse.json({
    agent: {
      id: agent.id, name: agent.name, company_name: agent.company_name,
      net_rate: agent.net_rate,
    },
  })
}
