// /api/admin/laundry/resend — send a batch's notice to LINE again.
//
// GET ?batch=<id>      a particular batch; omit for the most recent one
//     &who=vendor      only the group shared with the laundry
//     &who=internal    only our own group
//                      (omit for both, which is what a real batch does)
//
// Staff only. Sends to LINE and NOT to email: this exists for looking at the
// card, and a mailbox full of duplicate laundry notices is its own problem.
//
// Rebuilt from the stored batch through lib/laundry-notice — the same code the
// real dispatch and return use — so what arrives is what would have arrived,
// not a lookalike assembled for testing.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireStaff } from '@/lib/require-staff'
import { noticeFor, type Audience } from '@/lib/laundry-notice'
import {
  vendorGroupId, laundryInternalGroupId, lineTextFromNotice, lineFlexFromNotice, pushNoticeTo,
} from '@/lib/line'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const id = sp.get('batch')
  const who = sp.get('who') as Audience | null

  const supabase = await createClient()
  let q = supabase.from('laundry_batches')
    .select('*, properties(name)')
    .order('created_at', { ascending: false })
    .limit(1)
  if (id) q = q.eq('id', id)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const batch = data?.[0] as any
  if (!batch) return NextResponse.json({ error: 'ไม่พบรายการผ้า' }, { status: 404 })
  const propName = batch.properties?.name ?? '—'

  const pack = (audience: Audience, to: string | null) => {
    const n = noticeFor(batch, propName, audience)
    const shape = {
      property: n.opts.property, banner: n.opts.banner, table: n.opts.table, url: n.opts.cta?.url ?? null,
    }
    const text = lineTextFromNotice(n.subject, n.lines, shape)
    return {
      to, text,
      label: audience === 'vendor' ? `โรงซัก ${batch.vendor}` : 'กลุ่มภายใน',
      required: audience === 'vendor',
      altText: text.split('\n').slice(0, 2).join(' · '),
      bubble: lineFlexFromNotice(n.subject, n.lines, shape),
    }
  }

  const targets = [
    ...(who === 'vendor' ? [] : [pack('internal', laundryInternalGroupId())]),
    ...(who === 'internal' ? [] : [pack('vendor', vendorGroupId(batch.vendor))]),
  ]
  const res = await pushNoticeTo(targets)

  return NextResponse.json({
    resent: res.sent,
    failures: res.failures,
    batch: {
      id: batch.id, property: propName, vendor: batch.vendor, status: batch.status,
      sent_date: batch.sent_date, sent_by: batch.sent_by,
      returned_date: batch.returned_date ?? null, received_by: batch.received_by ?? null,
    },
    // Which version each group would have got, so a surprise in the chat can be
    // traced without reading the code.
    groups: {
      internal: laundryInternalGroupId() ? 'ตั้งค่าแล้ว' : 'ยังไม่ได้ตั้ง LINE_LAUNDRY_INTERNAL_GROUP_ID หรือปิดไว้',
      vendor: vendorGroupId(batch.vendor) ? 'ตั้งค่าแล้ว' : `ยังไม่ได้ตั้งกลุ่มของ ${batch.vendor}`,
    },
    note: 'ส่งเข้า LINE เท่านั้น ไม่ได้ส่งอีเมลซ้ำ · นับตามโควตา LINE ตามจำนวนกลุ่มที่ส่ง',
  }, { status: res.failures.length && !res.sent ? 502 : 200 })
}
