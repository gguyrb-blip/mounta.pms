// GET /api/admin/tax-invoices/[id]/pdf[?download=1]
// The tax invoice or credit note as a PDF: original and copy (lib/tax-invoice-pdf).
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { r2, toDoc } from '@/lib/tax-invoice'
import { renderTaxDocPdf, taxDocFilename } from '@/lib/tax-invoice-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission('tax_invoices'); if (guard) return guard
  const { id } = await params
  const supabase = await createClient()
  const { data: row } = await supabase.from('tax_documents').select('*').eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'ไม่พบเอกสาร' }, { status: 404 })
  const d = toDoc(row)
  let credit
  if (d.kind === 'credit_note' && d.ref_doc_id) {
    const [{ data: inv }, { data: earlier }] = await Promise.all([
      supabase.from('tax_documents').select('*').eq('id', d.ref_doc_id).maybeSingle(),
      supabase.from('tax_documents').select('total, seq, series_year').eq('ref_doc_id', d.ref_doc_id),
    ])
    // Credit notes issued before this one, so the "value on the invoice" line
    // shows what this note corrected, not the invoice's first figure.
    const before = (earlier ?? []).filter((c: any) => c.series_year < row.series_year || (c.series_year === row.series_year && c.seq < row.seq))
    if (inv) credit = { invoice: toDoc(inv), creditedBefore: r2(before.reduce((s: number, c: any) => s + Number(c.total), 0)) }
  }
  const pdf = await renderTaxDocPdf(d, credit)
  const download = req.nextUrl.searchParams.get('download') === '1'
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${taxDocFilename(d)}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
