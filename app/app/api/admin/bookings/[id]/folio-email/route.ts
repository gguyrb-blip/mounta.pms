// POST /api/admin/bookings/[id]/folio-email  { lang: 'th'|'en', email? }
// Email the guest their folio PDF (lib/folio-pdf) with a short cover note.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff } from '@/lib/auth'
import { audit } from '@/lib/audit'
import { recordGuestEmail } from '@/lib/email-log'
import { sendFolioEmail } from '@/lib/email-guest'
import { guestDisplayName } from '@/lib/guest-name'
import { loadFolio, renderFolioPdf, folioFilename } from '@/lib/folio-pdf'
import { propertyLabel } from '@/lib/post-stay'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireStaff(); if (guard) return guard
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const lang = body.lang === 'th' ? 'th' : 'en'

  const supabase = await createClient()
  const f = await loadFolio(supabase, id)
  if (!f) return NextResponse.json({ error: 'ไม่พบการจอง' }, { status: 404 })
  const { data: g } = f.booking.guest_id
    ? await supabase.from('guests').select('email').eq('id', f.booking.guest_id).maybeSingle()
    : { data: null }

  const to = String(body.email ?? '').trim() || g?.email || ''
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json({ error: 'ไม่มีอีเมลผู้เข้าพัก — กรอกอีเมลในข้อมูลผู้เข้าพักก่อน' }, { status: 400 })
  }
  if (to !== g?.email && f.booking.guest_id) {
    await supabase.from('guests').update({ email: to }).eq('id', f.booking.guest_id)
  }

  const balance = Math.round(f.txns.reduce((s, t) => s + (t.kind === 'charge' ? 1 : -1) * (Number(t.amount) || 0), 0) * 100) / 100
  const pdf = await renderFolioPdf(f, lang)
  const p = f.booking.properties ?? {}
  const r = await sendFolioEmail({
    to, lang,
    guestName: guestDisplayName(f.booking, lang === 'th' ? 'ผู้เข้าพัก' : 'Guest'),
    propertyName: propertyLabel(p.slug, p.name, lang),
    bookingRef: f.ref, balance,
    attachments: [{ filename: folioFilename(f.ref, lang), content: pdf.toString('base64') }],
  })
  await recordGuestEmail(supabase, [id], 'folio', to, r,
    await getCurrentStaff().then(x => x?.email ?? null).catch(() => null))

  const res = r as { skipped?: boolean; ok?: boolean }
  if (res.skipped) return NextResponse.json({ error: 'ระบบอีเมลยังไม่ได้ตั้งค่า (RESEND_API_KEY)' }, { status: 503 })
  if (res.ok === false) return NextResponse.json({ error: 'ส่งอีเมลไม่สำเร็จ' }, { status: 502 })
  await audit('booking.folio_email', { type: 'booking', id }, { booking_ref: f.ref, to, lang, balance })
  return NextResponse.json({ ok: true, to, lang })
}
