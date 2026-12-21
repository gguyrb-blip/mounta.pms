// /api/admin/laundry/bills — the laundry's invoices, and whether we have paid.
//
// GET    → bills for a property, newest first, with their batches
// POST   → make one bill out of the batches somebody ticked
// PATCH  → mark paid / unpaid, or correct the shop's figure
// DELETE → unmake a bill, releasing its batches
//
// A bill is NOT a date range. The shop's cycle is not the calendar month —
// measured against the real October invoices, ลีการ์เดนท์ ran 28 Sep → 22 Oct
// and ทุ่งเสา 27 Sep → 29 Oct, from the same shop in the same month — so the
// batches on a bill are the ones a person matched against the paper. See the
// note at the top of migration 086.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { costOf, totalsOf } from '@/lib/laundry-items'
import { audit } from '@/lib/audit'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

/** What we say a set of batches costs: each priced on the tariff of the day it
 *  came back, which is the day the shop works out what to charge. */
function ourTotal(batches: any[]) {
  let total = 0, unpriced = 0
  for (const b of batches) {
    const c = costOf(b.items, 'sent', b.returned_date ?? b.sent_date)
    total += c.total
    unpriced += c.unpricedPieces
  }
  return { total: Math.round(total * 100) / 100, unpriced }
}

export async function GET(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const supabase = await createClient()
  const propertyId = req.nextUrl.searchParams.get('property_id')

  let q = supabase.from('laundry_bills').select('*')
    .order('bill_date', { ascending: false }).limit(200)
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data: bills, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ids = (bills ?? []).map((b: any) => b.id)
  const { data: onBills } = ids.length
    ? await supabase.from('laundry_batches').select('*').in('bill_id', ids)
    : { data: [] as any[] }

  // Unbilled batches that have come back — the picker's whole list. A bundle
  // still at the shop is not on anybody's invoice yet, so it is not offered.
  let uq = supabase.from('laundry_batches').select('*')
    .is('bill_id', null).neq('status', 'sent')
    .order('sent_date', { ascending: false }).limit(300)
  if (propertyId) uq = uq.eq('property_id', propertyId)
  const { data: unbilled } = await uq

  const shape = (b: any) => ({
    ...b, totals: totalsOf(b.items),
    cost: costOf(b.items, 'sent', b.returned_date ?? b.sent_date).total,
  })

  return NextResponse.json({
    bills: (bills ?? []).map((bill: any) => {
      const mine = (onBills ?? []).filter((x: any) => x.bill_id === bill.id)
      return { ...bill, batches: mine.map(shape), batch_count: mine.length }
    }),
    unbilled: (unbilled ?? []).map(shape),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const batchIds: string[] = Array.isArray(body?.batch_ids) ? body.batch_ids.map(String) : []
  if (!batchIds.length) {
    return NextResponse.json({ error: 'เลือกรอบที่จะรวมบิลอย่างน้อย 1 รอบ' }, { status: 400 })
  }
  const billDate = String(body?.bill_date ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
    return NextResponse.json({ error: 'ใส่วันที่บนใบวางบิลด้วย' }, { status: 400 })
  }

  const { data: batches } = await supabase.from('laundry_batches')
    .select('*').in('id', batchIds)
  if (!batches?.length || batches.length !== batchIds.length) {
    return NextResponse.json({ error: 'ไม่พบบางรอบที่เลือก — ลองโหลดหน้าใหม่' }, { status: 404 })
  }

  // One bill belongs to one property and one laundry. Mixing them would make
  // a total nobody can check against any single piece of paper.
  const already = batches.filter((b: any) => b.bill_id)
  if (already.length) {
    return NextResponse.json(
      { error: `มี ${already.length} รอบที่อยู่ในบิลอื่นแล้ว — เอาออกจากบิลนั้นก่อน` }, { status: 409 })
  }
  const props = new Set(batches.map((b: any) => b.property_id))
  const vendors = new Set(batches.map((b: any) => b.vendor))
  if (props.size > 1) return NextResponse.json({ error: 'รวมบิลข้ามที่พักไม่ได้' }, { status: 400 })
  if (vendors.size > 1) return NextResponse.json({ error: 'รวมบิลข้ามโรงซักไม่ได้' }, { status: 400 })
  const stillOut = batches.filter((b: any) => b.status === 'sent')
  if (stillOut.length) {
    return NextResponse.json(
      { error: `มี ${stillOut.length} รอบที่ยังไม่ได้ผ้ากลับ — ร้านยังไม่ได้ส่งคืน จึงยังไม่อยู่ในบิล` }, { status: 400 })
  }

  const { total, unpriced } = ourTotal(batches)
  const billedRaw = body?.amount_billed
  const amountBilled = billedRaw === '' || billedRaw == null ? null : Number(billedRaw)
  if (amountBilled != null && !(amountBilled >= 0)) {
    return NextResponse.json({ error: 'ยอดในใบวางบิลไม่ถูกต้อง' }, { status: 400 })
  }

  const { data: bill, error } = await supabase.from('laundry_bills').insert({
    property_id: [...props][0],
    vendor: [...vendors][0],
    ref: String(body?.ref ?? '').trim() || null,
    bill_date: billDate,
    amount_ours: total,
    amount_billed: amountBilled,
    note: String(body?.note ?? '').trim().slice(0, 500) || null,
    created_by: staff?.full_name ?? null,
  }).select('*').single()
  if (error || !bill) {
    return NextResponse.json({ error: error?.message ?? 'สร้างบิลไม่สำเร็จ' }, { status: 500 })
  }

  // Claim the batches. Conditional on bill_id still being null so two people
  // ticking the same batch into two bills cannot both win.
  const { data: claimed, error: linkErr } = await supabase.from('laundry_batches')
    .update({ bill_id: bill.id }).in('id', batchIds).is('bill_id', null).select('id')
  if (linkErr || (claimed ?? []).length !== batchIds.length) {
    // Put everything back rather than leave a bill holding a part of what it
    // was supposed to hold — a total that silently covers fewer collections
    // than it says is worse than no bill.
    await supabase.from('laundry_batches').update({ bill_id: null }).eq('bill_id', bill.id)
    await supabase.from('laundry_bills').delete().eq('id', bill.id)
    return NextResponse.json({ error: 'บางรอบเพิ่งถูกใส่บิลอื่นไปพอดี — ลองใหม่' }, { status: 409 })
  }

  await audit('laundry.bill_create', { type: 'laundry_bill', id: bill.id }, {
    property_id: bill.property_id, vendor: bill.vendor,
    ref: bill.ref, bill_date: bill.bill_date,
    batches: batches.length, amount_ours: total, amount_billed: amountBilled,
    unpriced_pieces: unpriced,
    by: staff?.full_name ?? null,
  })

  return NextResponse.json({ ok: true, bill, batches: batches.length, unpriced })
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const id = String(body?.id ?? '')
  const { data: bill } = await supabase.from('laundry_bills').select('*').eq('id', id).maybeSingle()
  if (!bill) return NextResponse.json({ error: 'ไม่พบบิลนี้' }, { status: 404 })

  if (body?.action === 'pay') {
    if (bill.status === 'paid') return NextResponse.json({ error: 'บิลนี้ชำระแล้ว' }, { status: 409 })
    const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.paid_on ?? ''))
      ? `${body.paid_on}T00:00:00+07:00` : new Date().toISOString()
    const { error } = await supabase.from('laundry_bills').update({
      status: 'paid', paid_at: paidAt,
      paid_by: staff?.full_name ?? null,
      paid_method: String(body?.method ?? '').trim().slice(0, 40) || null,
    }).eq('id', id).eq('status', 'open')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('laundry.bill_paid', { type: 'laundry_bill', id }, {
      ref: bill.ref, bill_date: bill.bill_date,
      amount: bill.amount_billed ?? bill.amount_ours,
      method: body?.method ?? null, by: staff?.full_name ?? null,
    })
    return NextResponse.json({ ok: true, status: 'paid' })
  }

  // Marking it unpaid again, for the time somebody ticks the wrong row.
  if (body?.action === 'unpay') {
    const { error } = await supabase.from('laundry_bills')
      .update({ status: 'open', paid_at: null, paid_by: null, paid_method: null }).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('laundry.bill_unpaid', { type: 'laundry_bill', id }, {
      ref: bill.ref, was_paid_at: bill.paid_at, by: staff?.full_name ?? null,
    })
    return NextResponse.json({ ok: true, status: 'open' })
  }

  // The shop's own figure, and the paperwork around it. Kept editable after
  // the fact because the invoice often turns up after the batches are ticked.
  if (body?.action === 'edit') {
    const patch: Record<string, unknown> = {}
    if ('ref' in body) patch.ref = String(body.ref ?? '').trim() || null
    if ('note' in body) patch.note = String(body.note ?? '').trim().slice(0, 500) || null
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(body?.bill_date ?? ''))) patch.bill_date = body.bill_date
    if ('amount_billed' in body) {
      const v = body.amount_billed
      patch.amount_billed = v === '' || v == null ? null : Number(v)
      if (patch.amount_billed != null && !((patch.amount_billed as number) >= 0)) {
        return NextResponse.json({ error: 'ยอดในใบวางบิลไม่ถูกต้อง' }, { status: 400 })
      }
    }
    if (!Object.keys(patch).length) return NextResponse.json({ ok: true, action: 'unchanged' })
    const { error } = await supabase.from('laundry_bills').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await audit('laundry.bill_edit', { type: 'laundry_bill', id }, {
      from: Object.fromEntries(Object.keys(patch).map(k => [k, (bill as any)[k]])),
      to: patch, by: staff?.full_name ?? null,
    })
    return NextResponse.json({ ok: true, action: 'edited' })
  }

  return NextResponse.json({ error: 'ไม่รู้จักคำสั่งนี้' }, { status: 400 })
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()
  const supabase = await createClient()
  const id = String(req.nextUrl.searchParams.get('id') ?? '')

  const { data: bill } = await supabase.from('laundry_bills').select('*').eq('id', id).maybeSingle()
  if (!bill) return NextResponse.json({ error: 'ไม่พบบิลนี้' }, { status: 404 })
  // A paid bill is a record of money leaving. Unpay it first, deliberately,
  // rather than have one click remove both the payment and the evidence.
  if (bill.status === 'paid') {
    return NextResponse.json({ error: 'บิลนี้ชำระแล้ว — กดยกเลิกการชำระก่อนจึงจะลบได้' }, { status: 409 })
  }

  const { data: freed } = await supabase.from('laundry_batches')
    .update({ bill_id: null }).eq('bill_id', id).select('id')
  const { error } = await supabase.from('laundry_bills').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The batches survive; only the grouping is undone. Logged with what it
  // held, so "where did that bill go" has an answer.
  await audit('laundry.bill_delete', { type: 'laundry_bill', id }, {
    ref: bill.ref, bill_date: bill.bill_date,
    amount_ours: bill.amount_ours, amount_billed: bill.amount_billed,
    released_batches: (freed ?? []).length, by: staff?.full_name ?? null,
  })
  return NextResponse.json({ ok: true, released: (freed ?? []).length })
}
