// Delete guest ID photos once the stay is long over.
//
// GET  — Vercel Cron when it carries CRON_SECRET. A staff GET without that
//        header is ALWAYS a preview, so the URL can be opened in a browser to
//        see what would go without anything going. Deleting is POST, or the cron.
// POST — staff-authenticated. ?dry=1 to preview, ?days= and ?limit= to override.
//
// WHY IT EXISTS
//
// The check-in form tells every guest, in both languages: "Photo will be
// deleted after immigration submission." Nothing ever deleted one. Eight
// hundred and ninety-six of them had built up to 1.5 GB — 95% of the whole
// project — and a promise printed under a photo upload is not a decoration.
//
// WHAT IS AND IS NOT DELETED
//
// The photo only. The guest register — name, document number, nationality,
// date of birth — stays in booking_guests untouched, because that register is
// what the Hotel Act requires a hotel to keep and what TM.30 was filed from.
// A photo is the evidence behind a filing that has long since been made; the
// record of the filing is the row, not the picture.
//
// 180 days is deliberately generous for a document whose purpose ends at
// check-out. It leaves a full half-year for anything that comes back — a
// dispute, an inspection, a booking that reappears — before a file is gone for
// good, because this delete cannot be undone.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireStaff } from '@/lib/require-staff'
import { audit } from '@/lib/audit'
import { purgeChatMedia } from '@/lib/chat-media'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Days after check-out before a guest's ID photo is removed. */
const DEFAULT_DAYS = 180
/** Most photos to remove in one run, so a single call cannot run long. */
const DEFAULT_LIMIT = 200

/* eslint-disable @typescript-eslint/no-explicit-any */

const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const shift = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

async function run(req: NextRequest, dry: boolean) {
  const sp = req.nextUrl.searchParams
  const days = Math.max(1, Number(sp.get('days')) || DEFAULT_DAYS)
  const limit = Math.max(1, Math.min(1000, Number(sp.get('limit')) || DEFAULT_LIMIT))
  const cutoff = shift(bangkokToday(), -days)

  const supabase = await createClient()

  // Registrations still holding a photo, on stays that ended before the cutoff.
  const { data: rows, error } = await supabase.from('booking_guests')
    .select('id, booking_id, passport_photo_url, bookings!inner(booking_ref, check_out_date, status)')
    .not('passport_photo_url', 'is', null)
    .lt('bookings.check_out_date', cutoff)
    .limit(limit)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const due = (rows ?? []) as any[]
  // A cancelled stay that never happened has no filing behind it, but its photo
  // is just as much a person's ID document, so it is treated the same.
  const paths = due.map(r => String(r.passport_photo_url)).filter(Boolean)

  if (dry || !paths.length) {
    return NextResponse.json({
      dry_run: true, cutoff, days,
      would_delete: paths.length,
      deleted: 0,
      remaining_after: paths.length,
      sample: due.slice(0, 10).map(r => ({
        ref: r.bookings?.booking_ref, left: r.bookings?.check_out_date, path: r.passport_photo_url,
      })),
      note: 'ลบเฉพาะรูป — ชื่อ เลขเอกสาร สัญชาติ วันเกิด ยังอยู่ครบในทะเบียนผู้พัก',
    })
  }

  const { data: removed, error: rmErr } = await supabase.storage.from('passports').remove(paths)
  if (rmErr) return NextResponse.json({ error: rmErr.message, deleted: 0 }, { status: 500 })

  // Clear the pointers only after the files are gone. The other order leaves a
  // row saying there is no photo while the file sits in the bucket for ever,
  // which is the one outcome that keeps the storage AND breaks the record.
  const { error: upErr } = await supabase.from('booking_guests')
    .update({ passport_photo_url: null })
    .in('id', due.map(r => r.id))
  if (upErr) return NextResponse.json({ error: upErr.message, deleted: removed?.length ?? 0 }, { status: 500 })

  await audit('passport_photo.expired', undefined, {
    days, cutoff, deleted: paths.length,
    refs: [...new Set(due.map(r => r.bookings?.booking_ref).filter(Boolean))].slice(0, 40),
  }).catch(() => null)

  return NextResponse.json({
    dry_run: false, cutoff, days,
    deleted: paths.length,
    note: 'ลบเฉพาะรูป — ชื่อ เลขเอกสาร สัญชาติ วันเกิด ยังอยู่ครบในทะเบียนผู้พัก',
  })
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const authed = !!secret && req.headers.get('authorization') === `Bearer ${secret}`
  // Staff opening the URL in a browser get a preview and nothing else: this
  // delete cannot be undone, and a GET is something a link preview can make.
  if (!authed) {
    const guard = await requireStaff(); if (guard) return guard
    return run(req, true)
  }
  // Riding the same daily cron: chat photos and videos go 30 days after they
  // were sent (lib/chat-media.ts), for the same reason the ID photos do.
  const chatFiles = await purgeChatMedia(await createClient()).catch(() => 0)
  if (chatFiles) console.log(`[cron] removed ${chatFiles} chat file(s)`)
  return run(req, false)
}

export async function POST(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  return run(req, req.nextUrl.searchParams.get('dry') === '1')
}
