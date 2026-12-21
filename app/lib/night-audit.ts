// lib/night-audit — helpers for the daily close ("ปิดรอบวัน"). Posts one room-rate
// charge per in-house booking per night to its folio; OTA bookings are auto-settled
// to City Ledger so the folio balance stays 0 (collected from the channel later).
/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (v: any) => Number(v) || 0

// OTA channels whose room charge is settled to City Ledger (money comes via payout).
export const OTA_SOURCES = new Set(['airbnb', 'booking_com', 'agoda', 'trip_com'])
export const isOTA = (source: string | null | undefined) => OTA_SOURCES.has(String(source ?? ''))

const feeSum = (fees: any) => Array.isArray(fees) ? fees.reduce((s: number, f: any) => s + num(f?.amount), 0) : 0

// Room rate for a specific night: prefer the per-night rate_lines entry, else the
// room portion (total − extra fees) spread evenly across nights.
export function roomRateForNight(b: any, date: string): number {
  const lines = Array.isArray(b.rate_lines) ? b.rate_lines : []
  const hit = lines.find((l: any) => l?.date === date)
  if (hit != null) return Math.round(num(hit.rate) * 100) / 100
  const nights = num(b.nights) || 1
  const room = num(b.total_amount) - feeSum(b.extra_fees)
  return Math.round((room / Math.max(1, nights)) * 100) / 100
}

// Map a booking's extra_fees into folio charge lines (type + Thai label + amount).
const FEE_FOLIO_TYPES = new Set(['early_checkin', 'late_checkout', 'extra_bed', 'extra_person', 'minibar', 'laundry', 'damage', 'cleaning', 'reserved_parking', 'misc'])
const FEE_TH: Record<string, string> = { cleaning: 'ค่าทำความสะอาด', early_checkin: 'เช็คอินก่อนเวลา', late_checkout: 'เช็คเอาต์สาย', extra_bed: 'เตียงเสริม', extra_person: 'คนเพิ่ม', damage: 'ค่าเสียหาย', minibar: 'มินิบาร์', laundry: 'ซักรีด', reserved_parking: 'ค่าที่จอดรถ', misc: 'ค่าบริการอื่นๆ' }
export function feeInfo(f: any): { type: string; label: string; amount: number } {
  const o = f || {}
  let t = String(o.type ?? '').toLowerCase()
  if (!FEE_FOLIO_TYPES.has(t)) {
    const l = String(o.label ?? '').toLowerCase()
    t = l.includes('clean') ? 'cleaning' : l.includes('bed') ? 'extra_bed'
      : (l.includes('person') || l.includes('pax') || l.includes('guest')) ? 'extra_person'
      : l.includes('park') ? 'reserved_parking'
      : l.includes('early') ? 'early_checkin' : l.includes('late') ? 'late_checkout'
      : l.includes('damage') ? 'damage' : l.includes('minibar') ? 'minibar' : l.includes('laundr') ? 'laundry' : 'misc'
  }
  return { type: t, label: o.label || FEE_TH[t] || 'ค่าบริการ', amount: Math.round(num(o.amount) * 100) / 100 }
}
export function bookingFees(b: any): { type: string; label: string; amount: number }[] {
  return (Array.isArray(b.extra_fees) ? b.extra_fees : []).map(feeInfo).filter((f: { amount: number }) => f.amount > 0)
}

// In-house bookings that occupy the given night (arrived, not yet checked out).
export async function inHouseForNight(supabase: any, propertyId: string | null, date: string) {
  let q = supabase.from('bookings')
    .select('id, booking_ref, property_id, booking_source, check_in_date, check_out_date, nights, total_amount, extra_fees, rate_lines, status, ota_guest_name, guests(full_name)')
    .lte('check_in_date', date).gt('check_out_date', date)
    .in('status', ['confirmed', 'checked_in'])
    .order('booking_ref')
  if (propertyId) q = q.eq('property_id', propertyId)
  const { data } = await q
  return (data ?? []) as any[]
}
