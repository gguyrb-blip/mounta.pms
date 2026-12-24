// GET  /api/admin/tax-invoices?month=YYYY-MM[&format=csv]  ·  ?booking=<id>
//   The month's tax invoices and credit notes, newest first, with the VAT
//   totals the monthly VAT return (ภ.พ.30) asks for. format=csv is the
//   sales-tax report (รายงานภาษีขาย) in the Revenue Department's column order.
// POST /api/admin/tax-invoices
//   Issue a tax invoice. Numbered by the database, never editable afterwards.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import {
  cleanLines, draftFromBooking, loadSeller, r2, taxConfig, taxInvoiceBlocker, toDoc, validTaxId, vatTotals,
} from '@/lib/tax-invoice'
import { PRICES_INCLUDE_VAT, VAT_RATE } from '@/lib/brand'

export const dynamic = 'force-dynamic'

const monthRange = (m: string | null) => {
  const ok = m && /^\d{4}-\d{2}$/.test(m) ? m : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)
  const [y, mo] = ok.split('-').map(Number)
  const end = new Date(Date.UTC(mo === 12 ? y + 1 : y, mo === 12 ? 0 : mo, 1)).toISOString().slice(0, 10)
  return { month: ok, from: `${ok}-01`, to: end }
}
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

export async function GET(req: NextRequest) {
  const guard = await requirePermission('tax_invoices'); if (guard) return guard
  const { month, from, to } = monthRange(req.nextUrl.searchParams.get('month'))
  const supabase = await createClient()
  // ?booking=<id>: every document for one booking, whatever the month (booking page).
  const bookingId = req.nextUrl.searchParams.get('booking')
  let q = supabase.from('tax_documents').select('*')
  q = bookingId ? q.eq('booking_id', bookingId) : q.gte('issue_date', from).lt('issue_date', to)
  const { data, error } = await q.order('issue_date', { ascending: false }).order('doc_no', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const docs = (data ?? []).map(toDoc)

  // Which invoices were credited, and by how much — from any month, since a
  // credit note can follow its invoice into the next one.
  const invIds = docs.filter(d => d.kind === 'invoice').map(d => d.id)
  const credited: Record<string, number> = {}
  if (invIds.length) {
    const { data: cns } = await supabase.from('tax_documents').select('ref_doc_id, total').in('ref_doc_id', invIds)
    for (const c of cns ?? []) credited[c.ref_doc_id] = r2((credited[c.ref_doc_id] ?? 0) + Number(c.total))
  }
  const refNo: Record<string, string> = {}
  const cnRefIds = docs.filter(d => d.ref_doc_id).map(d => d.ref_doc_id as string)
  if (cnRefIds.length) {
    const { data: refs } = await supabase.from('tax_documents').select('id, doc_no').in('id', cnRefIds)
    for (const r of refs ?? []) refNo[r.id] = r.doc_no
  }

  const sign = (d: { kind: string }) => (d.kind === 'credit_note' ? -1 : 1)
  const summary = {
    invoices: docs.filter(d => d.kind === 'invoice').length,
    credit_notes: docs.filter(d => d.kind === 'credit_note').length,
    subtotal: r2(docs.reduce((s, d) => s + sign(d) * d.subtotal, 0)),
    vat: r2(docs.reduce((s, d) => s + sign(d) * d.vat_amount, 0)),
    total: r2(docs.reduce((s, d) => s + sign(d) * d.total, 0)),
  }

  if (req.nextUrl.searchParams.get('format') === 'csv') {
    const head = ['ลำดับ', 'วันที่', 'เลขที่เอกสาร', 'ประเภท', 'อ้างถึง', 'ชื่อผู้ซื้อ', 'เลขประจำตัวผู้เสียภาษีผู้ซื้อ', 'สาขา', 'มูลค่าสินค้า/บริการ', 'ภาษีมูลค่าเพิ่ม', 'รวม']
    const rows = [...docs].reverse().map((d, i) => [
      i + 1, d.issue_date, d.doc_no, d.kind === 'invoice' ? 'ใบกำกับภาษี' : 'ใบลดหนี้', d.ref_doc_id ? refNo[d.ref_doc_id] ?? '' : '',
      d.buyer_name, d.buyer_tax_id ?? '', d.buyer_branch ?? '',
      (sign(d) * d.subtotal).toFixed(2), (sign(d) * d.vat_amount).toFixed(2), (sign(d) * d.total).toFixed(2),
    ])
    rows.push(['', '', '', '', '', 'รวม', '', '', summary.subtotal.toFixed(2), summary.vat.toFixed(2), summary.total.toFixed(2)])
    const csv = '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n')
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="sales-tax-report-${month}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }

  return NextResponse.json({
    month, config: taxConfig(await loadSeller(supabase)), summary,
    docs: docs.map(d => ({ ...d, credited: credited[d.id] ?? 0, ref_doc_no: d.ref_doc_id ? refNo[d.ref_doc_id] ?? null : null })),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('tax_invoices'); if (guard) return guard
  const supabase = await createClient()
  const seller = await loadSeller(supabase)
  const blocker = taxInvoiceBlocker(seller)
  if (blocker) return NextResponse.json({ error: blocker }, { status: 400 })
  const body = await req.json().catch(() => ({}))

  const buyer_name = String(body.buyer_name ?? '').trim()
  const buyer_address = String(body.buyer_address ?? '').trim()
  const buyer_tax_id = String(body.buyer_tax_id ?? '').replace(/\D/g, '')
  const buyer_branch = String(body.buyer_branch ?? '').trim()
  if (!buyer_name) return NextResponse.json({ error: 'กรอกชื่อผู้ซื้อ' }, { status: 400 })
  if (buyer_tax_id && !validTaxId(buyer_tax_id)) return NextResponse.json({ error: 'เลขประจำตัวผู้เสียภาษีของผู้ซื้อไม่ถูกต้อง (ต้องเป็น 13 หลักและเลขตรวจสอบถูกต้อง)' }, { status: 400 })
  // A VAT-registered buyer claims this VAT back, which needs their address and branch on the invoice.
  if (buyer_tax_id && !buyer_address) return NextResponse.json({ error: 'ผู้ซื้อที่มีเลขประจำตัวผู้เสียภาษีต้องกรอกที่อยู่ด้วย' }, { status: 400 })
  const lines = cleanLines(body.lines)
  if (!lines.length) return NextResponse.json({ error: 'ต้องมีรายการอย่างน้อย 1 รายการ' }, { status: 400 })
  const totals = vatTotals(lines)

  let booking: { id: string; ref: string; property_id: string | null } | null = null
  if (body.booking_id) {
    const draft = await draftFromBooking(supabase, String(body.booking_id))
    if (!draft) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
    booking = draft.booking
    // Never bill the same stay twice: what is left is the folio's charges less
    // what earlier invoices (net of credit notes) already covered.
    const left = r2(draft.charged - draft.invoiced)
    const gross = r2(lines.reduce((s, l) => s + l.amount, 0))
    if (gross > left + 0.005) {
      return NextResponse.json({ error: `ยอดเกินกว่าที่ยังไม่ได้ออกใบกำกับภาษีของการจองนี้ (เหลือ ${left.toFixed(2)} บาท)` }, { status: 400 })
    }
  }

  const me = await getCurrentStaff()
  const { data, error } = await supabase.rpc('issue_tax_document', {
    p_doc: {
      kind: 'invoice',
      property_id: booking?.property_id ?? body.property_id ?? null,
      booking_id: booking?.id ?? null, booking_ref: booking?.ref ?? null,
      seller,
      buyer_name, buyer_address, buyer_tax_id, buyer_branch: buyer_tax_id ? (buyer_branch || 'สำนักงานใหญ่') : '',
      lines, prices_include_vat: PRICES_INCLUDE_VAT, vat_rate: VAT_RATE, ...totals,
      issued_by: me?.full_name ?? me?.email ?? null,
    },
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  const doc = toDoc(Array.isArray(data) ? data[0] : data)
  await audit('tax_invoice.issue', { type: 'tax_document', id: doc.id }, { doc_no: doc.doc_no, booking_ref: doc.booking_ref, total: doc.total })
  return NextResponse.json({ doc })
}
