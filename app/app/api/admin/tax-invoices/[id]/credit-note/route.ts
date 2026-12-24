// POST /api/admin/tax-invoices/[id]/credit-note  { reason, amount? }
// Correct or cancel a tax invoice with a credit note (ใบลดหนี้). Without an
// amount it credits whatever is left on the invoice, which cancels it. The
// database refuses credit notes that would take an invoice below zero.
// Needs Accounting, not just Tax invoices: the desk issues, the books correct.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { loadSeller, r2, taxInvoiceBlocker, toDoc, vatTotals } from '@/lib/tax-invoice'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const supabase = await createClient()
  const seller = await loadSeller(supabase)
  const blocker = taxInvoiceBlocker(seller)
  if (blocker) return NextResponse.json({ error: blocker }, { status: 400 })
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const reason = String(body.reason ?? '').trim()
  if (!reason) return NextResponse.json({ error: 'กรอกเหตุผลที่ลดหนี้' }, { status: 400 })

  const { data: row } = await supabase.from('tax_documents').select('*').eq('id', id).maybeSingle()
  if (!row || row.kind !== 'invoice') return NextResponse.json({ error: 'ไม่พบใบกำกับภาษี' }, { status: 404 })
  const inv = toDoc(row)
  const { data: cns } = await supabase.from('tax_documents').select('total').eq('ref_doc_id', id)
  const left = r2(inv.total - (cns ?? []).reduce((s: number, c: any) => s + Number(c.total), 0))
  if (left <= 0.004) return NextResponse.json({ error: 'ใบกำกับภาษีนี้ลดหนี้ครบแล้ว' }, { status: 400 })
  const amount = body.amount == null || body.amount === '' ? left : r2(Number(body.amount))
  if (!(amount > 0) || amount > left + 0.005) return NextResponse.json({ error: `ยอดลดหนี้ต้องมากกว่า 0 และไม่เกิน ${left.toFixed(2)} บาท` }, { status: 400 })

  // Same VAT basis as the invoice it corrects. The credit is the amount
  // including VAT; with exclusive prices the line value is worked back from it.
  const lineAmount = inv.prices_include_vat ? amount : r2(amount * 100 / (100 + inv.vat_rate))
  const lines = [{ description: `ลดหนี้ตามใบกำกับภาษีเลขที่ ${inv.doc_no}: ${reason}`.slice(0, 300), qty: 1, unit_price: lineAmount, amount: lineAmount }]
  const t = vatTotals(lines, inv.vat_rate, inv.prices_include_vat)
  const totals = { subtotal: r2(amount - t.vat_amount), vat_amount: t.vat_amount, total: amount }

  const me = await getCurrentStaff()
  const { data, error } = await supabase.rpc('issue_tax_document', {
    p_doc: {
      kind: 'credit_note', ref_doc_id: inv.id, reason,
      property_id: inv.property_id, booking_id: inv.booking_id, booking_ref: inv.booking_ref,
      seller,
      buyer_name: inv.buyer_name, buyer_address: inv.buyer_address ?? '', buyer_tax_id: inv.buyer_tax_id ?? '', buyer_branch: inv.buyer_branch ?? '',
      lines, prices_include_vat: inv.prices_include_vat, vat_rate: inv.vat_rate, ...totals,
      issued_by: me?.full_name ?? me?.email ?? null,
    },
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  const doc = toDoc(Array.isArray(data) ? data[0] : data)
  await audit('tax_invoice.credit_note', { type: 'tax_document', id: doc.id }, { doc_no: doc.doc_no, invoice: inv.doc_no, total: doc.total, reason })
  return NextResponse.json({ doc })
}
