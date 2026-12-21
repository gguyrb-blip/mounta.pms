// lib/daily-report.ts — nightly shareholder report: today's snapshot + MTD +
// booking forecast (90d) + 12-month occupancy outlook. Built from live bookings.
import { createAdminClient } from './auth'
import { sendEmail } from './email'
import { guestDisplayName } from './guest-name'
import { EXPENSE_LABEL } from './expense-categories'
import { otaBrand } from '@/lib/ota-brand'
import { ADMIN_HOST, BRAND_NAME, LOGO_URL as BRAND_LOGO_URL } from '@/lib/brand'

const DAY = 86_400_000
const LOGO_URL = BRAND_LOGO_URL

const RECIPIENTS = [
  { email: 'gguy.rb@gmail.com', name: 'Naphatphon' },
  { email: 'chanyada.ch@gmail.com', name: 'Chanyada' },
  { email: 'phuwanate17@gmail.com', name: 'Phuwanate' },
]
const ACTIVE_SOURCES = ['confirmed', 'checked_in', 'pending']

interface BRow {
  booking_ref: string; check_in_date: string; check_out_date: string
  nights: number | null; total_amount: number | string; status: string
  booking_source: string; ota_guest_name: string | null; num_guests: number | null
  booked_at: string | null; created_at: string
  guest_id: string | null
  guests: { full_name: string | null } | { full_name: string | null }[] | null
}

// Guest name with OTA placeholders ("Reserved", etc.) filtered out.
const gname = (b: BRow) => guestDisplayName(b)

// Channel names and colours come from lib/ota-brand, the palette every screen
// shares. 'other' is this page's own bucket for anything unattributed.
const srcMeta = (s: string): { l: string; c: string } => {
  if (s === 'other') return { l: 'Other', c: '#64748B' }
  const b = otaBrand(s)
  return { l: b.label, c: b.color }
}

const CAT_TH = EXPENSE_LABEL
const DIRECTOR_TH: Record<string, string> = { naphatphon: 'ณพัฒน์ภณ', phuwanate: 'ภูวเนตร', chanyada: 'ชัญญฎา' }

const ictToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)
const addDays = (s: string, n: number) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
const monthAdd = (ym: string, n: number) => { const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }
const daysInMonth = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()
const THB = (n: number) => '฿' + Math.round(n).toLocaleString('en-US')
const fmtDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const fmtFull = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
const fmtMonth = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short' })

export interface DailyReportData {
  today: string
  occupiedTonight: boolean
  unitsTotal: number
  unitsOccupied: number
  occupantTonight: string | null
  revenueTonight: number
  arrivalsToday: BRow[]; departuresToday: BRow[]
  arrivalsTomorrow: BRow[]; checkoutsTomorrow: BRow[]
  inHouseTonight: BRow[]
  propertyName: string
  newToday: BRow[]; newTodayValue: number; newTodayBySource: { source: string; revenue: number }[]
  mtd: { revenue: number; nights: number; available: number; occ: number }
  fc: { revenue: number; nights: number; available: number; occ: number; bookings: number }
  fcBySource: { source: string; revenue: number; nights: number }[]
  upcoming: BRow[]
  occ12: { month: string; occ: number }[]
  cashflow: {
    balanceToday: number; opening: number; inMTD: number; outMTD: number
    entries: { date: string; label: string; sub: string | null; inAmt: number; outAmt: number; balance: number }[]
    directorPayable: { director: string; amount: number }[]
  }
}

export async function buildDailyReport(slug = 'hatyai'): Promise<DailyReportData | null> {
  const admin = createAdminClient()
  const { data: prop } = await admin.from('properties').select('id, name').eq('slug', slug).maybeSingle()
  const propertyId = prop?.id
  if (!propertyId) return null
  const propertyName = prop.name

  // Sellable units, not rooms: a dorm is sold per bed, a private room whole.
  // Counting rooms made Thungsao 3 units instead of 12 and inflated occupancy.
  const { data: roomRows } = await admin.from('rooms')
    .select('id').eq('property_id', propertyId).eq('active', true)
  const roomIds = (roomRows ?? []).map(r => r.id as string)
  const { data: bedRows } = roomIds.length
    ? await admin.from('beds').select('room_id').in('room_id', roomIds)
    : { data: [] as { room_id: string }[] }
  const bedsPerRoom = new Map<string, number>()
  for (const b of bedRows ?? []) bedsPerRoom.set(b.room_id, (bedsPerRoom.get(b.room_id) ?? 0) + 1)
  let roomCount = roomIds.reduce((n, id) => n + (bedsPerRoom.get(id) ?? 1), 0)
  if (roomCount < 1) roomCount = 1

  const today = ictToday()
  const tomorrow = addDays(today, 1)
  const monthStart = today.slice(0, 7) + '-01'
  const month12Start = monthAdd(today.slice(0, 7), 12) + '-01'
  const horizon90 = addDays(today, 90)
  const daysElapsed = Number(today.slice(8, 10))

  const { data } = await admin
    .from('bookings')
    .select('booking_ref, check_in_date, check_out_date, nights, total_amount, status, booking_source, ota_guest_name, num_guests, booked_at, created_at, guest_id, guests(full_name)')
    .eq('property_id', propertyId)
    .gte('check_out_date', monthStart)
    .lt('check_in_date', month12Start)
    .not('status', 'in', '(cancelled,no_show)')
  const bookings = (data ?? []) as BRow[]

  const monthNights: Record<string, number> = {}
  const monthRev: Record<string, number> = {}
  let mtdNights = 0, mtdRev = 0, fcNights = 0, fcRev = 0
  const fcSrc: Record<string, { revenue: number; nights: number }> = {}

  for (const b of bookings) {
    const active = ACTIVE_SOURCES.includes(b.status)
    const ci = b.check_in_date, co = b.check_out_date
    const total = Number(b.total_amount) || 0
    const n = b.nights && b.nights > 0 ? b.nights : Math.max(1, Math.round((Date.parse(co + 'T00:00:00Z') - Date.parse(ci + 'T00:00:00Z')) / DAY))
    const per = total / n
    for (let t = Date.parse(ci + 'T00:00:00Z'); t < Date.parse(co + 'T00:00:00Z'); t += DAY) {
      const D = new Date(t).toISOString().slice(0, 10)
      if (D < monthStart || D >= month12Start) continue
      const ym = D.slice(0, 7)
      monthNights[ym] = (monthNights[ym] || 0) + 1
      monthRev[ym] = (monthRev[ym] || 0) + per
      if (D >= monthStart && D <= today) { mtdNights++; mtdRev += per }
      if (active && D >= today && D < horizon90) {
        fcNights++; fcRev += per
        const s = b.booking_source || 'other'
        ;(fcSrc[s] ??= { revenue: 0, nights: 0 }).revenue += per
        fcSrc[s].nights++
      }
    }
  }

  const onDate = (arr: BRow[], field: 'check_in_date' | 'check_out_date', d: string) => arr.filter(b => b[field] === d && ACTIVE_SOURCES.includes(b.status))
  const tonight = bookings.filter(b => b.check_in_date <= today && b.check_out_date > today && (b.status === 'confirmed' || b.status === 'checked_in'))
  const occupant = tonight[0]
  // Sum every booking in house tonight — a hostel can have several at once, and
  // taking only the first one under-reported the night's revenue.
  const nightlyOf = (b: BRow) => {
    const n = b.nights && b.nights > 0
      ? b.nights
      : Math.max(1, Math.round((Date.parse(b.check_out_date + 'T00:00:00Z') - Date.parse(b.check_in_date + 'T00:00:00Z')) / DAY))
    return (Number(b.total_amount) || 0) / n
  }
  const revTonight = tonight.reduce((sum, b) => sum + nightlyOf(b), 0)

  const newToday = bookings.filter(b => (b.booked_at || b.created_at.slice(0, 10)) === today)
  const newBySrc: Record<string, number> = {}
  for (const b of newToday) newBySrc[b.booking_source || 'other'] = (newBySrc[b.booking_source || 'other'] || 0) + (Number(b.total_amount) || 0)

  const occ12 = Array.from({ length: 12 }).map((_, i) => {
    const ym = monthAdd(today.slice(0, 7), i)
    const denom = roomCount * daysInMonth(ym)
    return { month: ym, occ: denom > 0 ? Math.min((monthNights[ym] || 0) / denom, 1) * 100 : 0 }
  })

  // ── Cash flow (bank movements) — payouts in, bank-paid expenses out, manual ±
  // Company-wide (NOT filtered to this property): Hatyai + Thungsao share ONE bank
  // account, so the balance here must reflect every branch's money movements, even
  // though the rest of this report (occupancy/bookings) is Hatyai-only.
  const [{ data: cfPayouts }, { data: cfExpenses }, { data: cfManual }] = await Promise.all([
    admin.from('payouts').select('payout_date, amount, source, reference'),
    admin.from('expenses').select('date, amount, category, note, paid_by'),
    admin.from('cash_entries').select('date, direction, amount, label, note, director'),
  ])
  interface CFMove { date: string; label: string; sub: string | null; inAmt: number; outAmt: number }
  const cfMoves: CFMove[] = []
  for (const p of cfPayouts ?? []) cfMoves.push({ date: p.payout_date, label: `รับชำระ · ${srcMeta(p.source || 'other').l}`, sub: p.reference ?? null, inAmt: Number(p.amount) || 0, outAmt: 0 })
  for (const e of cfExpenses ?? []) if (!e.paid_by || e.paid_by === 'bank') cfMoves.push({ date: e.date, label: CAT_TH[e.category] ?? e.category, sub: e.note ?? null, inAmt: 0, outAmt: Number(e.amount) || 0 })
  for (const m of cfManual ?? []) cfMoves.push({ date: m.date, label: m.label || (m.direction === 'in' ? 'เงินเข้า' : 'เงินออก'), sub: m.note ?? null, inAmt: m.direction === 'in' ? Number(m.amount) || 0 : 0, outAmt: m.direction === 'out' ? Number(m.amount) || 0 : 0 })

  const cfNet = (m: CFMove) => m.inAmt - m.outAmt
  const cfOpening = cfMoves.filter(m => m.date < monthStart).reduce((s, m) => s + cfNet(m), 0)
  const cfBalanceToday = cfMoves.filter(m => m.date <= today).reduce((s, m) => s + cfNet(m), 0)
  const cfMonth = cfMoves.filter(m => m.date >= monthStart && m.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  let cfRun = cfOpening
  const cfEntries = cfMonth.map(m => { cfRun += cfNet(m); return { ...m, balance: Math.round(cfRun * 100) / 100 } })
  const dp: Record<string, number> = {}
  for (const e of cfExpenses ?? []) if (e.paid_by && e.paid_by !== 'bank') dp[e.paid_by] = (dp[e.paid_by] || 0) + (Number(e.amount) || 0)
  for (const m of cfManual ?? []) if (m.director && m.direction === 'out') dp[m.director] = (dp[m.director] || 0) - (Number(m.amount) || 0)
  const directorPayable = Object.entries(dp).map(([director, amount]) => ({ director, amount: Math.round(amount * 100) / 100 })).filter(d => Math.abs(d.amount) > 0.005)

  return {
    propertyName,
    today,
    occupiedTonight: tonight.length > 0,
    unitsTotal: roomCount,
    unitsOccupied: tonight.length,
    occupantTonight: tonight.length === 0 ? null
      : tonight.map(b => `${gname(b)}${b.num_guests ? ` · ${b.num_guests} guests` : ''}`).join(' · '),
    revenueTonight: revTonight,
    arrivalsToday: onDate(bookings, 'check_in_date', today),
    departuresToday: onDate(bookings, 'check_out_date', today),
    arrivalsTomorrow: onDate(bookings, 'check_in_date', tomorrow),
    checkoutsTomorrow: onDate(bookings, 'check_out_date', tomorrow),
    inHouseTonight: tonight,
    newToday, newTodayValue: newToday.reduce((s, b) => s + (Number(b.total_amount) || 0), 0),
    newTodayBySource: Object.entries(newBySrc).map(([source, revenue]) => ({ source, revenue })).sort((a, b) => b.revenue - a.revenue),
    mtd: { revenue: mtdRev, nights: mtdNights, available: roomCount * daysElapsed, occ: roomCount * daysElapsed > 0 ? (mtdNights / (roomCount * daysElapsed)) * 100 : 0 },
    fc: { revenue: fcRev, nights: fcNights, available: roomCount * 90, occ: roomCount * 90 > 0 ? (fcNights / (roomCount * 90)) * 100 : 0, bookings: bookings.filter(b => ACTIVE_SOURCES.includes(b.status) && b.check_out_date > today && b.check_in_date < horizon90).length },
    fcBySource: Object.entries(fcSrc).map(([source, v]) => ({ source, revenue: v.revenue, nights: v.nights })).sort((a, b) => b.revenue - a.revenue),
    upcoming: bookings.filter(b => ACTIVE_SOURCES.includes(b.status) && b.check_in_date >= today).sort((a, b) => a.check_in_date.localeCompare(b.check_in_date)).slice(0, 8),
    occ12,
    cashflow: {
      balanceToday: Math.round(cfBalanceToday * 100) / 100,
      opening: Math.round(cfOpening * 100) / 100,
      inMTD: Math.round(cfMonth.reduce((s, m) => s + m.inAmt, 0) * 100) / 100,
      outMTD: Math.round(cfMonth.reduce((s, m) => s + m.outAmt, 0) * 100) / 100,
      entries: cfEntries, directorPayable,
    },
  }
}

// ── HTML email ──
const RED = '#b23d1d', TEXT = '#2a1f18', MUTED = '#8b8178', LINE = '#ecdfcf', SOFT = '#f4e5d3', CREAM = '#faf6ee'

function peopleLine(rows: BRow[], detail: (b: BRow) => string): string {
  if (rows.length === 0) return '<span style="color:' + MUTED + '">— none</span>'
  return rows.map(detail).join(' · ')
}

function renderEmail(reports: DailyReportData[], recipient: string): { subject: string; html: string } {
  const first = reports[0]
  // The bank account is shared, so the statement is rendered once for the whole
  // company after every property's own numbers.
  const cf = first.cashflow

  const tile = (label: string, value: string, color = TEXT) =>
    `<td style="padding:6px;"><div style="font-size:10px;letter-spacing:.5px;color:${MUTED};text-transform:uppercase;">${label}</div><div style="font-family:Georgia,serif;font-size:19px;margin-top:3px;color:${color};">${value}</div></td>`

  const row = (label: string, value: string, border = true) =>
    `<tr><td style="padding:7px 0;color:${MUTED};${border ? `border-bottom:1px solid ${SOFT};` : ''}">${label}</td><td style="padding:7px 0;text-align:right;font-weight:bold;${border ? `border-bottom:1px solid ${SOFT};` : ''}">${value}</td></tr>`

  const cfRows = cf.entries.length === 0
    ? `<tr><td colspan="5" style="padding:8px 0;color:${MUTED};font-size:12.5px;">No bank movements this month.</td></tr>`
    : cf.entries.map(m => `<tr style="border-top:1px solid ${SOFT};"><td style="padding:5px 0;color:${MUTED};white-space:nowrap;">${fmtDay(m.date)}</td><td>${m.label}${m.sub ? ` <span style="color:${MUTED};font-size:11px;">${m.sub}</span>` : ''}</td><td style="text-align:right;color:#16A34A;">${m.inAmt ? '+' + THB(m.inAmt) : ''}</td><td style="text-align:right;color:#B91C1C;">${m.outAmt ? '−' + THB(m.outAmt) : ''}</td><td style="text-align:right;font-weight:bold;">${THB(m.balance)}</td></tr>`).join('')
  const dpRow = cf.directorPayable.length
    ? `<div style="font-size:12px;color:#7C3AED;margin-top:10px;">ค้างจ่ายกรรมการ: ${cf.directorPayable.map(x => `${DIRECTOR_TH[x.director] ?? x.director} ${THB(x.amount)}`).join(' · ')}</div>`
    : ''

  /** Everything that belongs to one property. */
  const section = (d: DailyReportData): string => {
  const tile = (label: string, value: string, color = TEXT) =>
    `<td style="padding:6px;"><div style="font-size:10px;letter-spacing:.5px;color:${MUTED};text-transform:uppercase;">${label}</div><div style="font-family:Georgia,serif;font-size:19px;margin-top:3px;color:${color};">${value}</div></td>`

  const row = (label: string, value: string, border = true) =>
    `<tr><td style="padding:7px 0;color:${MUTED};${border ? `border-bottom:1px solid ${SOFT};` : ''}">${label}</td><td style="padding:7px 0;text-align:right;font-weight:bold;${border ? `border-bottom:1px solid ${SOFT};` : ''}">${value}</td></tr>`

  const newRows = d.newToday.length === 0
    ? `<tr><td colspan="5" style="padding:8px 0;color:${MUTED};font-size:12.5px;">No new bookings today.</td></tr>`
    : d.newToday.map(b => `<tr style="border-top:1px solid ${SOFT};"><td style="padding:6px 0;font-family:monospace;color:${RED};">${b.booking_ref}</td><td>${gname(b)}</td><td>${fmtDay(b.check_in_date)}–${fmtDay(b.check_out_date)}</td><td>${srcMeta(b.booking_source).l}</td><td style="text-align:right;font-weight:bold;">${THB(Number(b.total_amount) || 0)}</td></tr>`).join('')

  const newBySrcRows = d.newTodayBySource.map(s => `<tr><td style="padding:3px 0;"><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${srcMeta(s.source).c};margin-right:7px;"></span>${srcMeta(s.source).l}</td><td style="text-align:right;font-weight:bold;">${THB(s.revenue)}</td></tr>`).join('')

  const fcSrcRows = d.fcBySource.map(s => `<tr><td style="padding:4px 0;"><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${srcMeta(s.source).c};margin-right:7px;"></span>${srcMeta(s.source).l}</td><td style="text-align:right;color:${MUTED};font-size:12px;">${s.nights} nts</td><td style="text-align:right;font-weight:bold;padding-left:12px;">${THB(s.revenue)}</td></tr>`).join('')

  const upRows = d.upcoming.length === 0
    ? `<tr><td colspan="5" style="padding:8px 0;color:${MUTED};font-size:12.5px;">No upcoming arrivals.</td></tr>`
    : d.upcoming.map(b => `<tr style="border-top:1px solid ${SOFT};"><td style="padding:6px 0;">${fmtDay(b.check_in_date)}</td><td>${gname(b)}</td><td>${b.nights ?? '—'}</td><td>${srcMeta(b.booking_source).l}</td><td style="text-align:right;">${THB(Number(b.total_amount) || 0)}</td></tr>`).join('')

  const maxBar = 80
  const occCells = d.occ12.map(m => `<td style="text-align:center;vertical-align:bottom;"><div style="background:${RED};height:${Math.max(Math.round((m.occ / 100) * maxBar), 2)}px;margin:0 2px;border-radius:3px 3px 0 0;"></div></td>`).join('')
  const occLabels = d.occ12.map(m => `<td style="text-align:center;font-size:11px;color:${MUTED};padding-top:4px;">${fmtMonth(m.month)}</td>`).join('')
  const occVals = d.occ12.map(m => `<td style="text-align:center;font-size:10px;font-weight:bold;color:${TEXT};">${Math.round(m.occ)}</td>`).join('')

  const cf = d.cashflow
  const cfRows = cf.entries.length === 0
    ? `<tr><td colspan="5" style="padding:8px 0;color:${MUTED};font-size:12.5px;">No bank movements this month.</td></tr>`
    : cf.entries.map(m => `<tr style="border-top:1px solid ${SOFT};"><td style="padding:5px 0;color:${MUTED};white-space:nowrap;">${fmtDay(m.date)}</td><td>${m.label}${m.sub ? ` <span style="color:${MUTED};font-size:11px;">${m.sub}</span>` : ''}</td><td style="text-align:right;color:#16A34A;">${m.inAmt ? '+' + THB(m.inAmt) : ''}</td><td style="text-align:right;color:#B91C1C;">${m.outAmt ? '−' + THB(m.outAmt) : ''}</td><td style="text-align:right;font-weight:bold;">${THB(m.balance)}</td></tr>`).join('')
  const dpRow = cf.directorPayable.length
    ? `<div style="font-size:12px;color:#7C3AED;margin-top:10px;">ค้างจ่ายกรรมการ: ${cf.directorPayable.map(x => `${DIRECTOR_TH[x.director] ?? x.director} ${THB(x.amount)}`).join(' · ')}</div>`
    : ''

  const subject = `${BRAND_NAME} Daily Report · ${fmtDay(d.today)} · ${THB(d.fc.revenue)} on the books`
    return `
    <div style="padding:4px 26px 0;">
      <div style="font-family:Georgia,serif;font-size:19px;color:${TEXT};border-bottom:2px solid ${RED};display:inline-block;padding-bottom:3px;">${d.propertyName}</div>
    </div>
    <div style="padding:22px 26px;">

      <div style="font-family:Georgia,serif;font-size:17px;color:${RED};margin:0 0 12px;">Today</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:14px;table-layout:fixed;"><tr>
        ${tile('Revenue tonight', THB(d.revenueTonight))}
        ${tile('Tonight', d.unitsTotal > 1 ? `${d.unitsOccupied} / ${d.unitsTotal}` : (d.occupiedTonight ? 'Occupied' : 'Vacant'), d.occupiedTonight ? '#5c7a4f' : MUTED)}
        ${tile('New bookings today', `${d.newToday.length} · ${THB(d.newTodayValue)}`)}
      </tr></table>

      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
        ${row('Arrivals today', peopleLine(d.arrivalsToday, b => `${gname(b)}`))}
        ${row('Departures today', peopleLine(d.departuresToday, b => `${gname(b)}`))}
        ${row('In-house tonight', d.occupantTonight || '<span style="color:' + MUTED + '">— vacant</span>')}
        ${row('Arrivals tomorrow (' + fmtDay(addDays(d.today, 1)) + ')', peopleLine(d.arrivalsTomorrow, b => `${gname(b)}${b.num_guests ? ` (${b.num_guests})` : ''}`))}
        ${row('Check-outs tomorrow (' + fmtDay(addDays(d.today, 1)) + ')', peopleLine(d.checkoutsTomorrow, b => `${gname(b)}${b.num_guests ? ` (${b.num_guests})` : ''}`), false)}
      </table>

      <div style="font-size:11px;letter-spacing:1px;color:${MUTED};text-transform:uppercase;margin-bottom:5px;">New bookings received today</div>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:${d.newTodayBySource.length ? '14px' : '4px'};">
        <tr style="color:${MUTED};text-align:left;"><th style="font-weight:normal;padding:4px 0;">Ref</th><th style="font-weight:normal;">Guest</th><th style="font-weight:normal;">Dates</th><th style="font-weight:normal;">Source</th><th style="font-weight:normal;text-align:right;">Amount</th></tr>
        ${newRows}
      </table>
      ${d.newTodayBySource.length ? `<div style="font-size:11px;letter-spacing:1px;color:${MUTED};text-transform:uppercase;margin-bottom:5px;">Today's revenue by source</div><table style="width:100%;border-collapse:collapse;font-size:12.5px;">${newBySrcRows}</table>` : ''}
    </div>

    <div style="height:1px;background:${LINE};margin:0 26px;"></div>
    <div style="padding:20px 26px;">
      <div style="font-family:Georgia,serif;font-size:17px;color:${RED};margin:0 0 10px;">This month · ${new Date(d.today + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long' })}</div>
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr>
        ${tile('MTD revenue', THB(d.mtd.revenue))}
        ${tile('Occupancy (to date)', d.mtd.occ.toFixed(0) + '%')}
        ${tile('Nights sold', `${d.mtd.nights} / ${d.mtd.available}`)}
      </tr></table>
    </div>
    <div style="height:1px;background:${LINE};margin:0 26px;"></div>
    <div style="padding:20px 26px;">
      <div style="font-family:Georgia,serif;font-size:17px;color:${RED};margin:0 0 2px;">Booking forecast</div>
      <div style="font-size:11px;color:${MUTED};margin-bottom:12px;">On the books · next 90 days</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px;table-layout:fixed;"><tr>
        ${tile('Revenue booked', THB(d.fc.revenue))}
        ${tile('Occupancy', d.fc.occ.toFixed(0) + '%')}
        ${tile('Nights', `${d.fc.nights} / ${d.fc.available}`)}
        ${tile('Bookings', String(d.fc.bookings))}
      </tr></table>
      ${d.fcBySource.length ? `<div style="font-size:11px;letter-spacing:1px;color:${MUTED};text-transform:uppercase;margin-bottom:6px;">Revenue by source</div><table style="width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:16px;">${fcSrcRows}</table>` : ''}
      <div style="font-size:11px;letter-spacing:1px;color:${MUTED};text-transform:uppercase;margin-bottom:5px;">Upcoming arrivals</div>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
        <tr style="color:${MUTED};text-align:left;"><th style="font-weight:normal;padding:4px 0;">Check-in</th><th style="font-weight:normal;">Guest</th><th style="font-weight:normal;">Nights</th><th style="font-weight:normal;">Source</th><th style="font-weight:normal;text-align:right;">Total</th></tr>
        ${upRows}
      </table>
    </div>

    <div style="height:1px;background:${LINE};margin:0 26px;"></div>
    <div style="padding:20px 26px;">
      <div style="font-family:Georgia,serif;font-size:17px;color:${RED};margin:0 0 2px;">12-month occupancy outlook</div>
      <div style="font-size:11px;color:${MUTED};margin-bottom:14px;">Forecast occupancy on the books</div>
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <tr style="height:${maxBar}px;vertical-align:bottom;">${occCells}</tr>
        <tr>${occLabels}</tr>
        <tr>${occVals}</tr>
      </table>
    </div>
`
  }

  const totalOnBooks = reports.reduce((sum, r) => sum + r.fc.revenue, 0)
  const subject = `${BRAND_NAME} Daily Report · ${fmtDay(first.today)} · ${THB(totalOnBooks)} on the books`
  const html = `

  <div style="font-family:Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;color:${TEXT};">
    <div style="background:${CREAM};padding:22px 26px;border-bottom:1px solid ${LINE};">
      <table style="width:100%;"><tr>
        <td style="vertical-align:bottom;"><img src="${LOGO_URL}" alt="${BRAND_NAME}" height="40" style="height:40px;width:auto;display:block;"/><div style="font-size:10px;letter-spacing:3px;color:${MUTED};margin-top:6px;">HAT YAI · THAILAND</div></td>
        <td style="text-align:right;vertical-align:bottom;"><div style="font-size:11px;letter-spacing:2px;color:${MUTED};text-transform:uppercase;">Daily Report</div><div style="font-size:13px;font-weight:bold;margin-top:2px;">${fmtFull(first.today)}</div></td>
      </tr></table>
    </div>

    <div style="padding:22px 26px 0;">
      <p style="font-size:14px;line-height:1.6;margin:0;color:#6b4f3a;">Hi ${recipient} — tonight's snapshot for <b>${reports.map(r => r.propertyName).join('</b> and <b>')}</b>, month-to-date, and everything on the books ahead.</p>
    </div>

    ${reports.map(section).join(`<div style="height:1px;background:${LINE};margin:0 26px;"></div>`)}

    <div style="height:1px;background:${LINE};margin:0 26px;"></div>
    <div style="padding:20px 26px;">
      <div style="font-family:Georgia,serif;font-size:17px;color:${RED};margin:0 0 2px;">Cash flow · บัญชีธนาคาร</div>
      <div style="font-size:11px;color:${MUTED};margin-bottom:12px;">รวมทุกสาขา (บัญชีเดียวกัน) · ยอดคงเหลือควรตรงกับ statement ธนาคาร</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:14px;table-layout:fixed;"><tr>
        ${tile('Bank balance', THB(cf.balanceToday), cf.balanceToday >= 0 ? '#5c7a4f' : '#B91C1C')}
        ${tile('Money in · MTD', '+' + THB(cf.inMTD), '#16A34A')}
        ${tile('Money out · MTD', '−' + THB(cf.outMTD), '#B91C1C')}
      </tr></table>
      <div style="font-size:11px;letter-spacing:1px;color:${MUTED};text-transform:uppercase;margin-bottom:5px;">Statement · this month</div>
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
        <tr style="color:${MUTED};text-align:left;"><th style="font-weight:normal;padding:4px 0;">Date</th><th style="font-weight:normal;">Item</th><th style="font-weight:normal;text-align:right;">In</th><th style="font-weight:normal;text-align:right;">Out</th><th style="font-weight:normal;text-align:right;">Balance</th></tr>
        <tr><td colspan="4" style="padding:4px 0;color:${MUTED};">ยอดยกมาต้นเดือน</td><td style="text-align:right;color:${MUTED};">${THB(cf.opening)}</td></tr>
        ${cfRows}
      </table>
      ${dpRow}
    </div>
    <div style="background:${CREAM};padding:16px 26px;border-top:1px solid ${LINE};text-align:center;font-size:11px;color:${MUTED};line-height:1.6;">
      Mounta PMS · <span style="color:${RED};">${ADMIN_HOST}/admin</span>
    </div>
  </div>`
  return { subject, html }
}

// Build + send to all shareholders. Returns a summary (never throws).
export async function sendDailyReport(): Promise<{ ok: boolean; sent: number; date?: string; error?: string }> {
  try {
    // Every active property, in a stable order, in ONE email — the bank section
    // is company-wide so sending a separate mail per property would repeat it.
    const admin = createAdminClient()
    const { data: props } = await admin.from('properties')
      .select('slug').eq('active', true).order('created_at')
    const slugs = (props ?? []).map(p => p.slug as string)
    const reports = (await Promise.all(slugs.map(sl => buildDailyReport(sl))))
      .filter((r): r is DailyReportData => !!r)
    if (reports.length === 0) return { ok: false, sent: 0, error: 'no active property' }
    const d = reports[0]
    let sent = 0
    for (let i = 0; i < RECIPIENTS.length; i++) {
      const r = RECIPIENTS[i]
      const { subject, html } = renderEmail(reports, r.name)
      // One retry on failure, with a pause — Resend's free tier allows 2 req/s.
      let res = await sendEmail({ to: r.email, subject, html })
      if (!(res && (res as { ok?: boolean }).ok)) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        res = await sendEmail({ to: r.email, subject, html })
      }
      if (res && (res as { ok?: boolean }).ok) sent++
      if (i < RECIPIENTS.length - 1) await new Promise((resolve) => setTimeout(resolve, 700))
    }
    return { ok: true, sent, date: d.today }
  } catch (e) {
    return { ok: false, sent: 0, error: e instanceof Error ? e.message : 'failed' }
  }
}
