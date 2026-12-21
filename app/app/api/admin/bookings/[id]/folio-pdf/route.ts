// GET /api/admin/bookings/[id]/folio-pdf?lang=th|en[&download=1]
// The guest folio as a PDF (lib/folio-pdf): every charge and payment on the
// booking with its running balance. Opened in the browser's viewer from the
// booking page or the Cashier, or saved with download=1.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { loadFolio, renderFolioPdf, folioFilename } from '@/lib/folio-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const lang = req.nextUrl.searchParams.get('lang') === 'th' ? 'th' : 'en'
  const download = req.nextUrl.searchParams.get('download') === '1'

  const supabase = await createClient()
  const f = await loadFolio(supabase, id)
  if (!f) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const pdf = await renderFolioPdf(f, lang)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${folioFilename(f.ref, lang)}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
