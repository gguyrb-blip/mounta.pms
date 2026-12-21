// GET /api/admin/bookings/[id]/confirmation-pdf?lang=th|en[&download=1]
// The reservation confirmation as a PDF (lib/confirmation-pdf): opened in the
// browser's PDF viewer from the booking page, or saved with download=1. The
// same file is what the confirmation email attaches.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { loadConfirmation, renderConfirmationPdf, confirmationFilename } from '@/lib/confirmation-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const lang = req.nextUrl.searchParams.get('lang') === 'th' ? 'th' : 'en'
  const download = req.nextUrl.searchParams.get('download') === '1'

  const supabase = await createClient()
  const c = await loadConfirmation(supabase, id)
  if (!c) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })

  const pdf = await renderConfirmationPdf(c, lang)
  const name = confirmationFilename(c.ref, lang)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
