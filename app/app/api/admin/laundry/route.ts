// /api/admin/laundry — the HK Manager's half of the laundry book.
//
// GET   → every batch, newest first, with the shortfall already worked out
// PATCH → verify one batch, optionally correcting the count
//
// This is the stage the public /api/laundry cannot reach. The first two
// signatures are drawn by whoever was working that day, on a page with no
// login, which is the only way the count gets recorded at all — and it is also
// why they cannot be the control. Someone with a staff account and the
// housekeeping permission checks the shortfall against what left. Same reason
// a cashier does not count their own till.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { getCurrentStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { audit } from '@/lib/audit'
import { LAUNDRY_ITEM_KEYS, LAUNDRY_VENDOR_KEYS, totalsOf } from '@/lib/laundry-items'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const dynamic = 'force-dynamic'

const bkkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

export async function GET(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const supabase = await createClient()

  // ?bill=<path> — a short-lived link to the laundry's own slip. The bucket is
  // private, so this is the only way to see one, and the prefix check means
  // this endpoint can only ever sign a laundry bill: the same bucket holds the
  // accounting receipts, and housekeeping is not accounting.
  const bill = req.nextUrl.searchParams.get('bill')
  if (bill) {
    if (!bill.startsWith('laundry/')) {
      return NextResponse.json({ error: 'path not allowed' }, { status: 400 })
    }
    const { data, error } = await supabase.storage.from('receipts').createSignedUrl(bill, 600)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ url: data?.signedUrl ?? null })
  }

  const propertyId = req.nextUrl.searchParams.get('property_id')
  let q = supabase.from('laundry_batches')
    .select('*')
    .order('sent_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: props } = await supabase.from('properties').select('id, name, slug')
  const name = new Map((props ?? []).map((p: any) => [p.id, p.name]))

  return NextResponse.json({
    today: bkkToday(),
    batches: (data ?? []).map((b: any) => ({
      ...b, property_name: name.get(b.property_id) ?? '—', totals: totalsOf(b.items),
    })),
  })
}

export async function PATCH(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()
  const body = await req.json().catch(() => null) as any
  const supabase = await createClient()

  const id = String(body?.id ?? '')
  const { data: batch } = await supabase.from('laundry_batches')
    .select('id, status, items, property_id, vendor, sent_date, returned_date').eq('id', id).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })

  const b = batch as any

  // ── Correcting the paperwork, not the count ──────────────────────────
  //
  // Which laundry, and the two dates. These are the fields a housekeeper gets
  // wrong by tapping rather than by miscounting, and they were unreachable
  // once a batch was saved — the only way to fix a wrong vendor was to leave
  // it wrong or delete a signed record.
  //
  // Deliberately NOT the counts. Those have their own route below, which keeps
  // the housekeeper's original figure beside the corrected one and demands a
  // note; letting them be quietly overwritten here would go around the check
  // this whole table exists to provide. Allowed at any stage, verified batches
  // included: a vendor typed wrong in August is still wrong in September.
  if (body?.action === 'edit') {
    const patch: Record<string, unknown> = {}
    const vendor = String(body?.vendor ?? '')
    if (vendor && vendor !== b.vendor) {
      if (!LAUNDRY_VENDOR_KEYS.includes(vendor)) {
        return NextResponse.json({ error: 'ไม่รู้จักโรงซักนี้' }, { status: 400 })
      }
      patch.vendor = vendor
    }
    const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    if (isDate(body?.sent_date) && body.sent_date !== b.sent_date) patch.sent_date = body.sent_date
    if (isDate(body?.returned_date) && body.returned_date !== b.returned_date) {
      // A return date on a batch still out would describe a return that has
      // not happened — the status is what says whether one has.
      if (b.status === 'sent') {
        return NextResponse.json({ error: 'รอบนี้ยังไม่ได้นับผ้ากลับ' }, { status: 400 })
      }
      patch.returned_date = body.returned_date
    }
    // ── The outbound count ────────────────────────────────────────────
    //
    // A batch is measured against what left it, so a dispatch keyed wrong
    // makes every shortfall computed from it wrong — and nobody finds out
    // until the bundle comes back and the arithmetic refuses to fit. There
    // was no way to correct it: the verify stage only touches `returned`,
    // and it is not reachable until the batch has come back at all.
    //
    // The first figure is kept in sent_reported, for the same reason the
    // return correction keeps its own: "linen went missing" and "somebody
    // typed 22 for 25" are different problems, and a corrected number that
    // erased what it replaced would make them look identical.
    let sentChanged = 0
    if (body?.sent_items && typeof body.sent_items === 'object') {
      const items: Record<string, any> = { ...(b.items ?? {}) }
      for (const k of LAUNDRY_ITEM_KEYS) {
        if (!(k in body.sent_items)) continue
        const prev = items[k] ?? { sent: 0, returned: 0 }
        const n = Math.max(0, Math.min(9999, Math.floor(Number(body.sent_items[k]) || 0)))
        if (n === (Number(prev.sent) || 0)) continue
        items[k] = { ...prev, sent: n, sent_reported: prev.sent_reported ?? (Number(prev.sent) || 0) }
        sentChanged++
      }
      // A line that is now zero on both sides is not a line. Left in, it would
      // print as an empty row on every screen that lists the batch.
      for (const k of Object.keys(items)) {
        if (!(Number(items[k]?.sent) || 0) && !(Number(items[k]?.returned) || 0)) delete items[k]
      }
      if (sentChanged) {
        if (!Object.keys(items).length) {
          return NextResponse.json({ error: 'ต้องมีผ้าอย่างน้อย 1 รายการ' }, { status: 400 })
        }
        patch.items = items
      }
    }

    // ── The inbound count, after the fact ─────────────────────────────
    //
    // Until now `returned` could only be set once, in the verify step, and a
    // verified batch was closed forever. That is the right instinct and the
    // wrong rule: the manager who finds a miscount a week later — the shop
    // rang, the bundle was re-counted, a line was keyed on the wrong row —
    // had no way to fix it, and the month's figures stayed wrong because the
    // record was easier to leave than to correct.
    //
    // What the old rule was protecting is kept: the housekeeper's original
    // survives in returned_reported, a reason is required, and the audit log
    // carries the lines that moved. What changes is only that the door is
    // still open afterwards.
    let backChanged = 0
    if (body?.returned_items && typeof body.returned_items === 'object') {
      if (b.status === 'sent') {
        return NextResponse.json({ error: 'รอบนี้ยังไม่ได้นับผ้ากลับ' }, { status: 400 })
      }
      const items: Record<string, any> = (patch.items as Record<string, any>) ?? { ...(b.items ?? {}) }
      for (const k of LAUNDRY_ITEM_KEYS) {
        if (!(k in body.returned_items)) continue
        const prev = items[k] ?? { sent: 0, returned: 0 }
        const n = Math.max(0, Math.min(9999, Math.floor(Number(body.returned_items[k]) || 0)))
        if (n === (Number(prev.returned) || 0)) continue
        items[k] = {
          ...prev, returned: n,
          returned_reported: prev.returned_reported ?? (Number(prev.returned) || 0),
        }
        backChanged++
      }
      for (const k of Object.keys(items)) {
        if (!(Number(items[k]?.sent) || 0) && !(Number(items[k]?.returned) || 0)) delete items[k]
      }
      if (backChanged) {
        if (!Object.keys(items).length) {
          return NextResponse.json({ error: 'ต้องมีผ้าอย่างน้อย 1 รายการ' }, { status: 400 })
        }
        patch.items = items
      }
    }

    // A count changed on a batch that has already been counted back is a
    // correction to a finished record, and the one question anyone will ask
    // of it afterwards is why. The verify step has demanded this since it was
    // written; so does this.
    const editNote = String(body?.note ?? '').trim().slice(0, 500)
    if ((backChanged || (sentChanged && b.status !== 'sent')) && !editNote) {
      return NextResponse.json(
        { error: 'แก้จำนวนของรอบที่นับกลับแล้ว ต้องใส่หมายเหตุว่าแก้เพราะอะไร' }, { status: 400 })
    }
    // Kept on the row, not only in the log: the card shows it, so the next
    // person reading the batch sees the correction without going digging.
    if (backChanged || sentChanged) {
      patch.verify_note = [b.verify_note, editNote].filter(Boolean).join(' · ').slice(0, 500) || null
    }

    if (!Object.keys(patch).length) {
      return NextResponse.json({ ok: true, action: 'unchanged' })
    }

    const { error } = await supabase.from('laundry_batches').update(patch).eq('id', id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    // Logged with what it replaced. A correction nobody can see the shape of
    // is indistinguishable from the record having always said this.
    await audit('laundry.edit', { type: 'laundry_batch', id }, {
      property_id: b.property_id,
      by: staff?.full_name ?? null,
      // The item map is long and mostly unchanged; the log carries the lines
      // that moved, not a copy of the whole document.
      from: Object.fromEntries(Object.keys(patch).filter(k => k !== 'items').map(k => [k, b[k]])),
      to: Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'items')),
      ...(sentChanged ? {
        sent_lines: LAUNDRY_ITEM_KEYS
          .filter(k => (patch.items as any)?.[k]?.sent !== (b.items?.[k]?.sent ?? undefined))
          .map(k => ({
            item: k,
            from: b.items?.[k]?.sent ?? 0,
            to: (patch.items as any)?.[k]?.sent ?? 0,
          })),
      } : {}),
      ...(backChanged ? {
        returned_lines: LAUNDRY_ITEM_KEYS
          .filter(k => (patch.items as any)?.[k]?.returned !== (b.items?.[k]?.returned ?? undefined))
          .map(k => ({
            item: k,
            from: b.items?.[k]?.returned ?? 0,
            to: (patch.items as any)?.[k]?.returned ?? 0,
          })),
        // Worth naming on its own: this is a change to a record that had
        // already been signed off, which is a different act from fixing a
        // batch still in flight.
        after_verify: b.status === 'verified',
      } : {}),
      note: editNote || null,
    }).catch(() => null)

    return NextResponse.json({
      ok: true, action: 'edited',
      sent_changed: sentChanged, returned_changed: backChanged,
    })
  }

  if (b.status === 'sent') {
    return NextResponse.json({ error: 'ยังไม่ได้นับผ้ากลับ — ตรวจสอบไม่ได้' }, { status: 400 })
  }
  if (b.status === 'verified') {
    return NextResponse.json({ error: 'รายการนี้ตรวจสอบไปแล้ว' }, { status: 409 })
  }

  // A recount is optional. When one is supplied, the housekeeper's figure is
  // preserved next to the corrected one — a correction that erases what it
  // corrected tells you the final number and nothing about who is miscounting.
  const items: Record<string, any> = { ...(b.items ?? {}) }
  let corrected = 0
  if (body?.items && typeof body.items === 'object') {
    for (const k of LAUNDRY_ITEM_KEYS) {
      if (!(k in body.items)) continue
      const prev = items[k] ?? { sent: 0, returned: 0 }
      const n = Math.max(0, Math.min(9999, Math.floor(Number(body.items[k]) || 0)))
      if (n === (Number(prev.returned) || 0)) continue
      items[k] = {
        ...prev,
        returned: n,
        returned_reported: prev.returned_reported ?? (Number(prev.returned) || 0),
      }
      corrected++
    }
  }

  const verify_note = String(body?.note ?? '').trim().slice(0, 500) || null
  // A recount that changes the numbers without saying why is the thing an
  // audit is supposed to prevent.
  if (corrected && !verify_note) {
    return NextResponse.json({
      error: 'แก้จำนวนแล้วต้องใส่หมายเหตุด้วยว่าแก้เพราะอะไร',
    }, { status: 400 })
  }

  const verified_by = staff?.full_name ?? 'HK Manager'
  const { error } = await supabase.from('laundry_batches').update({
    status: 'verified', verified_at: new Date().toISOString(), verified_by, verify_note, items,
  }).eq('id', id).eq('status', 'returned')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const totals = totalsOf(items)
  await audit('laundry.verify', { type: 'laundry_batch', id }, {
    property_id: b.property_id, corrected_lines: corrected,
    sent: totals.sent, returned: totals.returned, short: totals.short,
    note: verify_note,
  })

  return NextResponse.json({ ok: true, totals, corrected })
}

// ── DELETE ?id=… — remove a batch the housekeeper should never have written ──
//
// A mis-tap makes a row that is not wrong so much as fictional: a duplicate, a
// blank, a bundle recorded against the wrong property. Editing cannot fix that,
// because there is nothing under it to correct.
//
// But this is the one destructive door into an evidence table, and the evidence
// it holds is what a shortfall claim rests on. Left unwatched it would be the
// single way to make a missing-linen batch disappear without trace — which is
// exactly the thing this whole table was built to make impossible. So:
//
//   • a reason is required, because "why is this gone" is the only question
//     anyone will ever ask about a deleted row, and afterwards there is nothing
//     left to work it out from;
//   • the entire row is written to the audit log FIRST, counts included, so the
//     record survives the record;
//   • the bill photo goes with it, since nothing would ever reference that file
//     again and a private bucket is not a place to leave orphans.
//
// Signatures are not copied into the log. They are hundreds of kilobytes of
// base64 each and the log is read by humans; that one existed is the part that
// matters, and that is what is kept.
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission('housekeeping'); if (guard) return guard
  const staff = await getCurrentStaff()
  const supabase = await createClient()

  const id = String(req.nextUrl.searchParams.get('id') ?? '')
  const reason = String(req.nextUrl.searchParams.get('reason') ?? '').trim().slice(0, 500)
  if (!reason) {
    return NextResponse.json({ error: 'ต้องใส่เหตุผลที่ลบด้วย' }, { status: 400 })
  }

  const { data: batch } = await supabase.from('laundry_batches')
    .select('*').eq('id', id).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการนี้' }, { status: 404 })

  const b = batch as any
  const totals = totalsOf(b.items)

  // Written before the delete, not after: if the audit write fails, the row is
  // still there and the operation can be retried. The other order can destroy a
  // record and lose the note explaining why in the same breath.
  await audit('laundry.delete', { type: 'laundry_batch', id }, {
    property_id: b.property_id,
    by: staff?.full_name ?? null,
    reason,
    deleted: {
      vendor: b.vendor, status: b.status,
      sent_date: b.sent_date, sent_by: b.sent_by,
      returned_date: b.returned_date, received_by: b.received_by,
      verified_at: b.verified_at, verified_by: b.verified_by, verify_note: b.verify_note,
      sent: totals.sent, returned: totals.returned, short: totals.short,
      items: b.items,
      note: b.note,
      had_sent_signature: !!b.sent_signature,
      had_received_signature: !!b.received_signature,
      bill_photo_url: b.bill_photo_url ?? null,
      created_at: b.created_at,
    },
  })

  const { error } = await supabase.from('laundry_batches').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Best effort: the row is already gone, and a stranded image is a smaller
  // problem than reporting a failure for a delete that succeeded.
  if (b.bill_photo_url) {
    await supabase.storage.from('receipts').remove([b.bill_photo_url]).catch(() => null)
  }

  return NextResponse.json({ ok: true, deleted: { sent: totals.sent, returned: totals.returned } })
}
