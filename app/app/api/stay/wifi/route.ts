// GET /api/stay/wifi — the guest network for this property.
//
// No secret: the same credentials are printed on the wall for anyone standing
// in the building, and /stay is the on-site page. Served from the property
// record so staff can change the password in Admin → Settings without a deploy.
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface PropRow { wifi_name?: string | null; wifi_password?: string | null }

export async function GET() {
  const supabase = await createClient()
  // select('*') rather than naming wifi_password: until migration 056 is run
  // the named column would fail the whole query and hide the network name too.
  const { data } = await supabase.from('properties')
    .select('*').eq('slug', 'thungsao').maybeSingle<PropRow>()
  return NextResponse.json({
    ssid: data?.wifi_name ?? null,
    password: data?.wifi_password ?? null,
  })
}
