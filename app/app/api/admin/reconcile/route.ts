// POST /api/admin/reconcile — check a bank statement against Cash Flow.
//
// The statement is the only account of what actually happened; everything in
// Cash Flow is our claim about it. This endpoint puts the two side by side and
// reports the claims with no transaction behind them and the transactions
// nobody claimed.
//
// Nothing is written. Reconciling is a question, and the answer changes as soon
// as somebody keys the missing line — so the file is read, compared and thrown
// away rather than stored and left to go stale.
//
// Both properties always, whatever the page's property filter says: there is
// one company bank account and it does not know which building a payment was
// for. Filtering here would report half the ledger as missing.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { EXPENSE_LABEL } from '@/lib/expense-categories'
import {
  parseBankStatement, parseBankStatementPdf, verifyStatement, reconcile, type SystemMove,
} from '@/lib/bank-statement'
import { pdfToText } from '@/lib/inbound/pdf-text'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

const MAX_BYTES = 4 * 1024 * 1024

const SRC: Record<string, string> = {
  direct: 'Direct', airbnb: 'Airbnb', booking_com: 'Booking.com', agoda: 'Agoda',
  trip_com: 'Trip.com', line_oa: 'LINE OA', walk_in: 'Walk-in',
  travel_agent: 'Travel agent', other: 'อื่นๆ',
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'กรุณาแนบไฟล์ statement (PDF หรือ CSV)' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'ไฟล์ใหญ่เกิน 4MB' }, { status: 400 })

  const raw = Buffer.from(await file.arrayBuffer())

  // The PDF is the file people actually have — it arrives by email every month
  // and sits in a folder. The CSV needs somebody to go and export it. Both are
  // read into the same shape and everything downstream is unchanged.
  const isPdf = raw.subarray(0, 5).toString('latin1') === '%PDF-'
  let statement
  if (isPdf) {
    const text = pdfToText(raw)
    if (!text.trim()) {
      return NextResponse.json({
        error: 'อ่านข้อความใน PDF ไม่ได้ — ไฟล์อาจเป็นรูปสแกน กรุณาใช้ไฟล์ที่ดาวน์โหลดจากธนาคารโดยตรง',
      }, { status: 422 })
    }
    statement = parseBankStatementPdf(text)
  } else {
    // KBank exports UTF-8 with a BOM; left in place it becomes part of the
    // first header cell and every label lookup misses.
    statement = parseBankStatement(raw.toString('utf8').replace(/^\ufeff/, ''))
  }

  if (!statement.rows.length) {
    return NextResponse.json({
      error: 'อ่านรายการในไฟล์ไม่ได้ — รองรับ statement ของ KBank ทั้งแบบ PDF และ CSV (K-DEPOSIT รายการเดินบัญชี) '
        + 'กรุณาใช้ไฟล์ที่ได้จากธนาคารโดยตรงโดยไม่แก้ไข',
    }, { status: 422 })
  }
  const check = verifyStatement(statement)

  const from = statement.periodFrom ?? statement.rows[0].date
  const to = statement.periodTo ?? statement.rows[statement.rows.length - 1].date

  const supabase = await createClient()
  const [{ data: payouts }, { data: expenses }, { data: manual }, { data: paidFor }] = await Promise.all([
    supabase.from('payouts').select('id, payout_date, amount, source, reference')
      .gte('payout_date', from).lte('payout_date', to),
    supabase.from('expenses').select('id, date, amount, category, note, paid_by')
      .gte('date', from).lte('date', to),
    supabase.from('cash_entries').select('id, date, direction, amount, label')
      .gte('date', from).lte('date', to),
    supabase.from('bookings').select('booking_ref, payout_id').not('payout_id', 'is', null),
  ])

  const refs = new Map<string, string[]>()
  for (const b of (paidFor ?? []) as any[]) {
    const list = refs.get(b.payout_id) ?? []
    list.push(b.booking_ref)
    refs.set(b.payout_id, list)
  }

  const system: SystemMove[] = [
    ...((payouts ?? []) as any[]).map(p => ({
      id: `po:${p.id}`, date: p.payout_date, amount: Number(p.amount),
      kind: 'payout' as const,
      label: `รับชำระ · ${SRC[p.source || 'other'] ?? p.source ?? '—'}`,
      bookingRefs: refs.get(p.id),
    })),
    // Director-paid expenses never touched the bank, so they are not the
    // statement's business — the same rule Cash Flow itself applies.
    ...((expenses ?? []) as any[]).filter(e => !e.paid_by || e.paid_by === 'bank').map(e => ({
      id: `ex:${e.id}`, date: e.date, amount: -Number(e.amount), kind: 'expense' as const,
      label: `${EXPENSE_LABEL[e.category] ?? e.category}${e.note ? ` · ${e.note}` : ''}`,
    })),
    ...((manual ?? []) as any[]).map(m => ({
      id: `ce:${m.id}`, date: m.date,
      amount: m.direction === 'in' ? Number(m.amount) : -Number(m.amount),
      kind: 'manual' as const, label: m.label || (m.direction === 'in' ? 'เงินเข้า' : 'เงินออก'),
    })),
  ]

  const result = reconcile(statement.rows, system)

  return NextResponse.json({
    statement: {
      account: statement.account, accountNo: statement.accountNo,
      periodFrom: from, periodTo: to,
      opening: statement.opening, closing: statement.closing,
      rowCount: statement.rows.length,
    },
    // Proof the file was read correctly, before any of the findings below are
    // worth believing: the bank prints its own totals and they must agree.
    check,
    ...result,
  })
}
