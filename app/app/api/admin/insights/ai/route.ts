// GET /api/admin/insights/ai — the AI Insights page's findings.
//
// Reads the same derived figures as /api/admin/insights (so the model and the
// Business Review cannot disagree), then hands a PII-free digest to Claude.
// See lib/ai-insights for what is and is not in that digest.
//
// Cached for an hour per instance: the numbers move a few times a day, the
// analysis costs money, and three staff opening the page should not buy three
// of them. `?refresh=1` forces a new one.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { buildInsights } from '@/lib/insights'
import { analyseInsights, aiInsightsEnabled, type AiInsightsResult } from '@/lib/ai-insights'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 90

const TTL_MS = 60 * 60 * 1000
let cached: { at: number; day: string; result: AiInsightsResult } | null = null

export async function GET(req: NextRequest) {
  const guard = await requirePermission('ai_insights'); if (guard) return guard

  if (!aiInsightsEnabled()) {
    return NextResponse.json({
      ok: false, disabled: true,
      error: 'ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY — เพิ่มใน Vercel แล้ว redeploy เพื่อเปิดใช้งาน',
    })
  }

  const supabase = await createClient()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
  const refresh = req.nextUrl.searchParams.get('refresh') === '1'

  // Only a SUCCESSFUL analysis is worth keeping — caching an error would hold
  // the page broken for an hour after a transient failure.
  if (!refresh && cached && cached.day === today && Date.now() - cached.at < TTL_MS && cached.result.ok) {
    return NextResponse.json({ ...cached.result, cached: true })
  }

  try {
    const data = await buildInsights(supabase, today)
    const result = await analyseInsights(data)
    if (result.ok) cached = { at: Date.now(), day: today, result }
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'วิเคราะห์ไม่สำเร็จ' }, { status: 500 })
  }
}
