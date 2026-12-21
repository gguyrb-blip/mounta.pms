// /api/admin/expenses — expense ledger (staff-auth)
// GET    ?property_id=&from=YYYY-MM-DD&to=YYYY-MM-DD  → list
// POST   { property_id, date, category, amount, vendor?, note? }
// DELETE ?id=...
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { getCurrentStaff, logActivity } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { EXPENSE_KEYS, EXPENSE_PER_BOOKING } from '@/lib/expense-categories'

const CATEGORIES = EXPENSE_KEYS

/**
 * Can an expense at this property belong to ONE booking?
 *
 * Only where the property IS the booking. Hat Yai sells the whole house to one
 * party, so a laundry bill is that party's laundry. A hostel sells beds: on any
 * given night twelve stays share the same wash, and pinning the cost to
 * whichever booking staff happened to pick makes that one stay look unprofitable
 * and the other eleven look better than they were.
 *
 * Enforced here rather than only in the form, so the edit row cannot set what
 * the add row refuses.
 */
async function bookingLinkAllowed(
  supabase: any, propertyId: unknown, category: unknown,
): Promise<boolean> {
  if (!propertyId) return false
  // A category billed in one lump — monthly laundry, the electricity — covers
  // whoever happened to stay that period, at either property.
  if (!EXPENSE_PER_BOOKING[String(category ?? '')]) return false
  const { data } = await supabase.from('properties')
    .select('property_type').eq('id', String(propertyId)).maybeSingle()
  return data?.property_type === 'house'
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const url = req.nextUrl
  const propertyId = url.searchParams.get('property_id')
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')

  const supabase = await createClient()
  // Embed the linked booking's ref directly — a lookup keyed on booking_id alone
  // (independent of which month is on screen) so the badge is always correct even
  // when the expense date and the booking's stay fall in different months.
  let q = supabase.from('expenses').select('*, bookings(booking_ref)').order('date', { ascending: false }).order('created_at', { ascending: false })
  if (propertyId) q = q.eq('property_id', propertyId)
  if (from) q = q.gte('date', from)
  if (to) q = q.lte('date', to)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // How many documents each expense has, so the 📎 badge carries a number
  // before anyone opens the panel. Counted from document_attachments — the one
  // table that holds them — with a separate query rather than an embed, so a
  // failure there costs a badge and not the page.
  const rows = data ?? []
  const counts = new Map<string, number>()
  if (rows.length) {
    const { data: files } = await supabase.from('document_attachments')
      .select('entity_id').eq('entity_type', 'expense').in('entity_id', rows.map(r => r.id))
    for (const f of files ?? []) counts.set(f.entity_id, (counts.get(f.entity_id) ?? 0) + 1)
  }
  return NextResponse.json({
    expenses: rows.map(r => ({ ...r, file_count: counts.get(r.id) ?? 0 })),
  })
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const date = String(body.date ?? '')
  const category = String(body.category ?? '')
  const amount = Number(body.amount)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'date ไม่ถูกต้อง' }, { status: 400 })
  if (!CATEGORIES.includes(category)) return NextResponse.json({ error: 'หมวดหมู่ไม่ถูกต้อง' }, { status: 400 })
  if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })

  const supabase = await createClient()
  if (body.booking_id && !await bookingLinkAllowed(supabase, body.property_id, category)) {
    return NextResponse.json({
      error: 'หมวดนี้ผูกกับการจองเดียวไม่ได้ — เป็นบิลรวมที่หลายการจองใช้ร่วมกัน กรุณาลงเป็นค่าใช้จ่ายกลาง',
      code: 'BOOKING_LINK_NOT_ALLOWED',
    }, { status: 400 })
  }
  const { data, error } = await supabase.from('expenses').insert({
    property_id: body.property_id || null,
    date, category, amount,
    booking_id: body.booking_id || null,
    paid_by: body.paid_by ? String(body.paid_by) : 'bank',
    receipt_url: body.receipt_url ? String(body.receipt_url) : null,
    vendor: body.vendor ? String(body.vendor).trim() : null,
    note: body.note ? String(body.note).trim() : null,
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ expense: data })
}

export async function PATCH(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const body = await req.json().catch(() => ({}))
  const id = body.id
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const supabase = await createClient()
  const patch: Record<string, unknown> = {}
  if (body.date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date))) return NextResponse.json({ error: 'date ไม่ถูกต้อง' }, { status: 400 })
    patch.date = body.date
  }
  if (body.category !== undefined) {
    if (!CATEGORIES.includes(String(body.category))) return NextResponse.json({ error: 'หมวดหมู่ไม่ถูกต้อง' }, { status: 400 })
    patch.category = body.category
  }
  if (body.amount !== undefined) {
    const amount = Number(body.amount)
    if (!(amount > 0)) return NextResponse.json({ error: 'จำนวนเงินต้องมากกว่า 0' }, { status: 400 })
    patch.amount = amount
  }
  if (body.booking_id !== undefined) {
    // The property this expense will belong to AFTER the patch — moving an
    // expense to a hostel has to drop its booking link, not keep a stale one.
    // Both read AFTER the patch: moving an expense to a hostel, or switching it
    // to a lump-billed category, has to drop the link rather than keep a stale
    // one that the add form would have refused.
    const { data: cur } = await supabase.from('expenses')
      .select('property_id, category').eq('id', id).maybeSingle()
    const propId = body.property_id !== undefined ? body.property_id : cur?.property_id
    const cat = body.category !== undefined ? body.category : cur?.category
    if (body.booking_id && !await bookingLinkAllowed(supabase, propId, cat)) {
      return NextResponse.json({
        error: 'หมวดนี้/สาขานี้ ผูกกับการจองเดียวไม่ได้ — กรุณาลงเป็นค่าใช้จ่ายกลาง',
        code: 'BOOKING_LINK_NOT_ALLOWED',
      }, { status: 400 })
    }
    patch.booking_id = body.booking_id || null
  }
  if (body.paid_by !== undefined) patch.paid_by = body.paid_by ? String(body.paid_by) : 'bank'
  if (body.note !== undefined) patch.note = body.note ? String(body.note).trim() : null
  if (body.property_id !== undefined) patch.property_id = body.property_id || null
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'no changes' }, { status: 400 })

  const { data, error } = await supabase.from('expenses').update(patch).eq('id', id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'expense.update', { type: 'expense', id }, { changed: Object.keys(patch), note: patch.note })
  return NextResponse.json({ expense: data })
}

export async function DELETE(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  // A delete reason (หมายเหตุ) is captured for the audit log.
  const reason = await req.json().then(b => (b?.reason ? String(b.reason).trim() : null)).catch(() => null)
  const supabase = await createClient()
  // Snapshot the row (for the audit log) + remove the attached receipt first.
  const { data: row } = await supabase.from('expenses')
    .select('receipt_url, category, amount, date, note, booking_id').eq('id', id).maybeSingle()
  if (row?.receipt_url) await supabase.storage.from('receipts').remove([row.receipt_url])
  const { error } = await supabase.from('expenses').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const me = await getCurrentStaff().catch(() => null)
  await logActivity(me, 'expense.delete', { type: 'expense', id }, {
    reason, category: row?.category, amount: row?.amount, date: row?.date, note: row?.note, booking_id: row?.booking_id,
  })
  return NextResponse.json({ ok: true })
}
