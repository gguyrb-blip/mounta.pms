// PUBLIC quote — website calls this to show real-time price as the guest picks dates
// GET /api/public/quote?property_slug=hatyai&from=YYYY-MM-DD&to=YYYY-MM-DD
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { computeQuote } from '@/lib/pricing'
import { corsJson, preflight } from '@/lib/cors'

export async function OPTIONS(req: NextRequest) { return preflight(req) }

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const from = req.nextUrl.searchParams.get('from') ?? ''
  const to   = req.nextUrl.searchParams.get('to') ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return corsJson(req, { error: 'from และ to ต้องเป็น YYYY-MM-DD' }, 400)
  }

  // Resolve property
  let propertyId = req.nextUrl.searchParams.get('property_id')
  const slug = req.nextUrl.searchParams.get('property_slug')
  if (!propertyId && slug) {
    const { data } = await supabase.from('properties').select('id').eq('slug', slug).maybeSingle()
    propertyId = data?.id ?? null
  }
  if (!propertyId) {
    // Default to the website property (Hatyai) — NOT "first active", so activating
    // another property (e.g. Thungsao) never hijacks the public booking site.
    const { data } = await supabase.from('properties').select('id').eq('slug', 'hatyai').maybeSingle()
    propertyId = data?.id ?? null
  }
  if (!propertyId) return corsJson(req, { error: 'ไม่พบที่พัก' }, 404)

  const q = await computeQuote(supabase, propertyId, from, to)
  return corsJson(req, {
    available: q.available,
    reason: q.reason ?? null,
    nights: q.nights,
    rooms_total: q.rooms_total,
    cleaning_fee: q.cleaning_fee,
    total: q.total,
    min_nights: q.min_nights,
    default_rate: q.default_rate,
    breakdown: q.lines,
  })
}
