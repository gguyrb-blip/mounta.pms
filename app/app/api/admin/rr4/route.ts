// GET /api/admin/rr4?property_id=…&from=YYYY-MM-DD&to=YYYY-MM-DD
// The ร.ร.4 guest register as a PDF: every guest who arrived in the range,
// Thai and foreign, one row each, to print, sign and send to the registrar.
//
// Address, occupation, where from and where next come from the lead guest's
// page of the online check-in form. Left blank there, they print empty for
// staff to fill in by hand rather than being left off the form.
import { NextRequest, NextResponse } from 'next/server'
import { requireStaff } from '@/lib/require-staff'
import { createClient } from '@/lib/supabase/server'
import { NOT_A_STAY } from '@/lib/booking-status'
import { renderRr4Pdf, type Rr4Row } from '@/lib/rr4-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* eslint-disable @typescript-eslint/no-explicit-any */
const ISO = /^\d{4}-\d{2}-\d{2}$/

function bkkTime(ts: string | null): string {
  if (!ts) return ''
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' })
}

export async function GET(req: NextRequest) {
  const guard = await requireStaff(); if (guard) return guard
  const sp = req.nextUrl.searchParams
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '', propertyId = sp.get('property_id')
  if (!ISO.test(from) || !ISO.test(to) || from > to) return NextResponse.json({ error: 'from and to (YYYY-MM-DD) required' }, { status: 400 })
  if (!propertyId) return NextResponse.json({ error: 'property_id required' }, { status: 400 })

  const supabase = await createClient()
  const { data: prop } = await supabase.from('properties').select('name, address').eq('id', propertyId).maybeSingle()
  if (!prop) return NextResponse.json({ error: 'Property not found' }, { status: 404 })

  const { data: bookings, error } = await supabase.from('bookings')
    .select('id, booking_ref, check_in_date, check_out_date, actual_check_in_at, ota_guest_name, bed_id, guest_address, guest_occupation, arriving_from, going_to, guests(full_name, nationality, passport_number), rooms(room_number, key_box_number), beds(bed_code)')
    .eq('property_id', propertyId)
    .gte('check_in_date', from).lte('check_in_date', to)
    .not('status', 'in', NOT_A_STAY)
    .order('check_in_date').order('actual_check_in_at', { nullsFirst: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ids = (bookings ?? []).map((b: any) => b.id)
  const { data: regs } = ids.length
    ? await supabase.from('booking_guests').select('booking_id, guest_index, full_name, nationality, passport_number').in('booking_id', ids).order('guest_index')
    : { data: [] as any[] }
  const byBooking = new Map<string, any[]>()
  for (const g of regs ?? []) { const l = byBooking.get(g.booking_id) ?? []; l.push(g); byBooking.set(g.booking_id, l) }

  const rows: Rr4Row[] = []
  for (const b of (bookings ?? []) as any[]) {
    const room = b.beds?.bed_code ? `เตียง ${b.beds.bed_code}` : (b.rooms?.key_box_number?.trim() || b.rooms?.room_number || '')
    const people = byBooking.get(b.id)?.length ? byBooking.get(b.id)! : [{ full_name: b.guests?.full_name ?? b.ota_guest_name ?? '', nationality: b.guests?.nationality ?? '', passport_number: b.guests?.passport_number ?? '' }]
    people.forEach((g: any, k: number) => {
      rows.push({
        arrived: b.actual_check_in_at ? new Date(b.actual_check_in_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' }) : b.check_in_date,
        time: bkkTime(b.actual_check_in_at),
        room,
        name: g.full_name ?? '',
        nationality: g.nationality ?? '',
        document: g.passport_number ?? '',
        // Address and occupation are the lead guest's own; the party travels together.
        address: k === 0 ? b.guest_address ?? '' : '', occupation: k === 0 ? b.guest_occupation ?? '' : '',
        from: b.arriving_from ?? '', to: b.going_to ?? '',
        departs: b.check_out_date,
        remark: b.booking_ref ?? '',
      })
    })
  }

  const pdf = await renderRr4Pdf({ hotel: prop.name, address: prop.address ?? '', from, to, rows })
  const name = `RR4-${from}_${to}.pdf`
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${sp.get('download') ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  })
}
