// /api/admin/accounting/package — ONE monthly ZIP for the accounting firm.
// GET ?property_id=&month=YYYY-MM
//
// Contains every CSV report plus the actual bill/receipt files, so the firm gets
// a self-contained folder instead of CSVs full of links they must click one by
// one (and which need our server to still be up). The expenses CSV gains a
// column naming the file inside bills/, so each row points at its own scan.
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/require-permission'
import { createClient } from '@/lib/supabase/server'
import { buildReport, REPORTS, REPORT_LABEL, monthBounds } from '@/lib/accounting-export'
import { makeZip, ZipEntry } from '@/lib/zip'
import { NOT_A_STAY } from '@/lib/booking-status'
import { BRAND_NAME } from '@/lib/brand'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const cell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
// UTF-8 BOM so Excel reads Thai correctly.
const toCSV = (rows: unknown[][]) => '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')

// Bill filenames stay ASCII: they travel through the firm's Windows machines,
// email gateways and accounting software, and a Thai category name is one more
// thing that can arrive mangled. The CSV carries the readable detail.
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

export async function GET(req: NextRequest) {
  const guard = await requirePermission('accounting'); if (guard) return guard
  const propertyId = req.nextUrl.searchParams.get('property_id')
  const month = req.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'month ต้องเป็น YYYY-MM' }, { status: 400 })
  }

  const supabase = await createClient()
  const { start, end } = monthBounds(month)

  // Documents first: the reports need each file's name inside the archive.
  let q = supabase.from('expenses')
    .select('id, date, category, amount, receipt_url')
    .gte('date', start).lte('date', end).order('date')
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data: expenses } = await q

  let bq = supabase.from('bookings')
    .select('id, booking_ref, check_out_date')
    .gte('check_out_date', start).lte('check_out_date', end)
    .not('status', 'in', NOT_A_STAY)
  if (propertyId) bq = bq.eq('property_id', propertyId)
  const { data: bookings } = await bq

  const expenseById = new Map((expenses ?? []).map((e: { id: string }) => [e.id, e]))
  const bookingById = new Map((bookings ?? []).map((b: { id: string }) => [b.id, b]))
  const ids = [...expenseById.keys(), ...bookingById.keys()]

  // One row can carry several documents (slip + receipt + tax invoice), so the
  // attachments table — not expenses.receipt_url — is the source of truth here.
  const { data: attachments } = ids.length
    ? await supabase.from('document_attachments')
      .select('entity_type, entity_id, path, kind').in('entity_id', ids).order('created_at')
    : { data: [] as { entity_type: string; entity_id: string; path: string; kind: string }[] }

  const billNameByPath = new Map<string, string>()
  const billNamesByEntity = new Map<string, string[]>()
  const entries: ZipEntry[] = []
  const missing: string[] = []

  let i = 0
  for (const a of (attachments ?? []) as { entity_type: string; entity_id: string; path: string; kind: string }[]) {
    const isExpense = a.entity_type === 'expense'
    const row = isExpense ? expenseById.get(a.entity_id) : bookingById.get(a.entity_id)
    if (!row) continue   // outside this month / other property
    i++
    const r = row as { date?: string; category?: string; amount?: number; booking_ref?: string; check_out_date?: string }
    const when = isExpense ? r.date : r.check_out_date
    const what = isExpense ? safe(String(r.category)) : safe(String(r.booking_ref))
    const ext = a.path.split('.').pop()?.toLowerCase() || 'jpg'
    const name = `bills/${String(i).padStart(3, '0')}_${when}_${what}_${safe(a.kind)}.${ext}`

    const { data, error } = await supabase.storage.from('receipts').download(a.path)
    if (error || !data) { missing.push(`${when} ${what} (${a.kind}) — ${error?.message ?? 'ไม่พบไฟล์'}`); continue }
    billNameByPath.set(a.path, name)
    const key = `${a.entity_type}:${a.entity_id}`
    billNamesByEntity.set(key, [...(billNamesByEntity.get(key) ?? []), name])
    entries.push({
      name,
      data: Buffer.from(await data.arrayBuffer()),
      store: true,   // JPEG/PNG/PDF are already compressed
    })
  }

  // Legacy single receipts that were never migrated into the attachments table.
  for (const e of (expenses ?? []) as { id: string; date: string; category: string; receipt_url: string | null }[]) {
    if (!e.receipt_url || billNameByPath.has(e.receipt_url)) continue
    i++
    const ext = e.receipt_url.split('.').pop()?.toLowerCase() || 'jpg'
    const name = `bills/${String(i).padStart(3, '0')}_${e.date}_${safe(e.category)}_receipt.${ext}`
    const { data, error } = await supabase.storage.from('receipts').download(e.receipt_url)
    if (error || !data) { missing.push(`${e.date} ${e.category} — ${error?.message ?? 'ไม่พบไฟล์'}`); continue }
    billNameByPath.set(e.receipt_url, name)
    const key = `expense:${e.id}`
    billNamesByEntity.set(key, [...(billNamesByEntity.get(key) ?? []), name])
    entries.push({ name, data: Buffer.from(await data.arrayBuffer()), store: true })
  }

  const filesFor = (type: 'expense' | 'booking', id: string) =>
    (billNamesByEntity.get(`${type}:${id}`) ?? []).join(' | ')

  for (const report of REPORTS) {
    const rows = await buildReport(supabase, propertyId, month, report, {
      billFileFor: (path: string) => billNameByPath.get(path) ?? null,
      billFilesForExpense: (id: string) => filesFor('expense', id),
      billFilesForBooking: (id: string) => filesFor('booking', id),
    })
    // ASCII filename: the archive marks names UTF-8, but older unzip tools
    // (including the one shipped with macOS) still write Thai names as "?".
    // The Thai title lives in README.txt and inside the file itself.
    entries.push({ name: `${month}_${report}.csv`, data: toCSV(rows) })
  }

  const readme = [
    `${BRAND_NAME} — ข้อมูลบัญชีเดือน ${month}`,
    `สร้างเมื่อ ${new Date().toISOString().slice(0, 10)}`,
    propertyId ? '(เฉพาะสาขาที่เลือก)' : '(รวมทุกสาขา)',
    '',
    'ไฟล์ในโฟลเดอร์นี้',
    `  ${month}_revenue.csv       รายได้ — รายการจอง แยกยอดเต็ม / Net / ค่าคอมฯ OTA + เอกสารแนบ`,
    `  ${month}_expenses.csv      ค่าใช้จ่าย — พร้อมคอลัมน์ชื่อไฟล์เอกสารในโฟลเดอร์ bills/`,
    `  ${month}_cashflow.csv      เดินบัญชี — เงินเข้า-ออก พร้อมยอดยกมา/ยอดปลายเดือน`,
    `  ${month}_receivables.csv   ลูกหนี้ค้างรับ — ยอดค้างรับคงเหลือ`,
    `  ${month}_director.csv      ค้างจ่ายกรรมการ — เงินที่กรรมการสำรองจ่ายไปก่อน`,
    `  ${month}_pnl.csv           สรุป P&L — ทั้งเกณฑ์คงค้างและเงินสด`,
    '  bills/                     เอกสารตัวจริง — สลิปโอนเงิน / ใบเสร็จ / ใบกำกับภาษี',
    '',
    'หมายเหตุ',
    '  - ยังไม่ได้จดทะเบียน VAT จึงไม่มีภาษีซื้อ/ภาษีขาย',
    '  - รายได้ตัดตามวันเช็กเอาต์',
    '  - คอลัมน์ "เอกสารแนบ" = ชื่อไฟล์ในโฟลเดอร์ bills/ · 1 รายการมีได้หลายไฟล์ คั่นด้วย |',
    '  - ชื่อไฟล์ = ลำดับ_วันที่_รายการ_ประเภทเอกสาร',
    '      slip = สลิปโอนเงิน · receipt = ใบเสร็จ · tax_invoice = ใบกำกับภาษี',
    ...(missing.length ? ['', `⚠️ บิล ${missing.length} รายการดึงไม่ได้:`, ...missing.map(m => '  - ' + m)] : []),
  ].join('\r\n')
  entries.push({ name: 'README.txt', data: '﻿' + readme })

  const zip = makeZip(entries)

  // Streamed, not buffered: a month of bill photos runs well past the 4.5 MB
  // cap Vercel puts on a buffered serverless response.
  const CHUNK = 256 * 1024
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let o = 0; o < zip.length; o += CHUNK) {
        controller.enqueue(new Uint8Array(zip.subarray(o, Math.min(o + CHUNK, zip.length))))
      }
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${BRAND_NAME}-accounting-${month}.zip"`,
      'Cache-Control': 'no-store',
    },
  })
}
