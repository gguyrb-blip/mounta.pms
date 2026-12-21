'use client'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  BedIcon, MoneyIcon, UserIcon, LogoutIcon, StarIcon, SparkIcon,
  ArrowRIcon, PlusIcon, PrinterIcon, QRIcon, WalkIcon, PhoneIcon, CleanIcon,
} from '@/components/kiosk/icons'
import { useAdminProperty, AdminTopbar, Segmented, Stat } from './admin-shell'
import { OTA_BRAND, otaBrand } from '@/lib/ota-brand'

interface OverviewData {
  greeting_name?: string
  checkins_today: BookingLite[]
  checkouts_today: BookingLite[]
  new_bookings_today: number
  in_house: number
  checked_in_now?: number
  in_house_guests?: number
  capacity: number
  occupancy_pct: number
  revenue_mtd: number
  revenue_lm: number
  upcoming: UpcomingBooking[]
  revenue_today?: number
  revenue_expected_today?: number
  expected_today_stays?: number
  revenue_ytd?: number
  adr?: number
  activity?: ActivityItem[]
  channels?: Record<string, number>
  insights?: Insight[]
  room_status?: Record<string, number>
  /** Units left out of the occupancy denominator as Out of Order. */
  out_of_order?: number
  closed_units?: number
  revenue_series_14d?: RevenueDay[]
}
interface RevenueDay { date: string; direct: number; ota: number; walkin: number; total: number }

interface BookingLite {
  id: string; booking_ref: string
  check_in_date: string; check_out_date: string
  status: string; ota_guest_name: string | null; num_guests: number
  guests?: { full_name: string; phone?: string; nationality?: string }
}
interface UpcomingBooking extends BookingLite {
  booking_source: string
  checkin_form_completed_at: string | null
  checkin_form_sent_at: string | null
}
interface ActivityItem { time: string; who: string; what: string; type: string }
interface Insight { title: string; body: string; action: string; tone?: 'warn' }

type Range = 'today' | 'mtd' | 'ytd'

function fmtMoney(n: number) { return '฿ ' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) }
function fmtDate(s: string) { return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }

export default function AdminOverview() {
  const { activeId, activeProperty } = useAdminProperty()
  const [data, setData] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  // Fixed. Overview is the today screen; Reports and Accounting own the month
  // and the year, where the comparisons actually belong.
  const range: Range = 'today'

  useEffect(() => {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/stats?property_id=${activeId}&range=${range}`)
      .then(r => r.json()).then(d => { setData(d); setLoading(false) })
      .catch(() => setLoading(false))
  }, [activeId, range])

  const now = new Date()
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening'
  const dateLabel = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', ' ·')

  const propName = activeProperty?.name.replace('SANN ', '').split(' - ')[0] ?? 'Property'
  const revenueDelta = data && data.revenue_lm > 0
    ? Math.round(((data.revenue_mtd - data.revenue_lm) / data.revenue_lm) * 100)
    : null
  // What tonight is worth, not what has been collected — see the stats route.
  const periodRevenue = data?.revenue_expected_today ?? 0
  const periodRevenueLabel = 'Revenue Today'
  const periodRevenueSub = `expected · ${data?.expected_today_stays ?? 0} in house`

  // What is still outstanding, rather than what already happened — an arrival
  // that has checked in needs nothing more from the desk, and neither does a
  // departure already processed. The number the desk acts on is the remainder.
  const arrivalsPending = (data?.checkins_today ?? []).filter(b => b.status !== 'checked_in').length
  const departuresPending = (data?.checkouts_today ?? []).filter(b => b.status !== 'checked_out').length
  const inHouseGuests = data?.in_house_guests ?? 0

  return (
    <>
      <AdminTopbar
        breadcrumb={{ property: propName, current: 'Overview' }}
        // Today only. Overview answers "what is happening right now" — the
        // month and the year are questions Reports and Accounting already
        // answer properly, and a toggle here quietly changed what every card
        // on the page meant without saying so.
        right={<span className="mono" style={{ fontSize: 'var(--fs-caption)', letterSpacing: '.08em', color: 'var(--sann-muted)' }}>TODAY</span>}
      />

      <div className="admin-content">
        {/* Greeting row */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div className="admin-greeting">
            <div className="label">{dateLabel}</div>
            <h1>{greeting}, <i>{data?.greeting_name ?? 'there'}</i>.</h1>
            <div className="sub">
              {data
                ? `${data.checkins_today.length} check-ins today · ${data.checkouts_today.length} check-outs · ${data.checked_in_now ?? data.in_house} in-house.`
                : 'Loading…'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            {/* Was a <button> with no onClick, on the screen staff open every
                morning. The report is real — lib/daily-report sends it, and
                Reports has the control that triggers it — so this goes there
                rather than firing an email from the dashboard by accident. */}
            <Link href="/admin/reports" className="sann-btn secondary"><PrinterIcon size={16} /> Daily report</Link>
            <Link href="/admin/bookings" className="sann-btn dark"><PlusIcon size={16} color="#fff" /> New booking</Link>
          </div>
        </div>

        {loading || !data ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="admin-stat" style={{ height: 110, background: 'var(--sann-bg-2)', animation: 'pulse 1.5s ease-in-out infinite' }} />
            ))}
          </div>
        ) : (
          <>
            {/* KPI row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
              <Stat label="Occupancy" value={`${data.occupancy_pct}%`} sub={`${data.in_house}/${data.capacity} units`} icon={BedIcon} />
              <Stat label={periodRevenueLabel} value={fmtMoney(periodRevenue)} sub={periodRevenueSub} icon={MoneyIcon} />
              {/* The three numbers the desk is asked for all day, and they mean
                  three different things: due to arrive, actually here, due to
                  leave. Each subtitle says what is LEFT to do rather than
                  repeating the number above it — "4 arriving" matters less
                  than "1 still to come". */}
              <Stat label="Arrivals" value={data.checkins_today.length}
                sub={arrivalsPending ? `${arrivalsPending} expected (EA)`
                   : data.checkins_today.length ? 'all arrived' : 'none due'}
                icon={UserIcon} />
              <Stat label="In-house" value={data.checked_in_now ?? 0}
                sub={inHouseGuests ? `${inHouseGuests} guest${inHouseGuests === 1 ? '' : 's'} staying` : 'nobody staying'}
                icon={BedIcon} />
              <Stat label="Departures" value={data.checkouts_today.length}
                sub={departuresPending ? `${departuresPending} expected (ED)`
                   : data.checkouts_today.length ? 'all departed' : 'none due'}
                icon={LogoutIcon} />
              <Stat label="ADR" value={fmtMoney(data.adr ?? 0)} sub="avg per night" icon={StarIcon} />
            </div>

            {/* Main grid: chart + donut */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
              <div className="sann-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Revenue · last 14 days</div>
                    <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-sm)', fontWeight: 500, marginTop: 6 }}>
                      {fmtMoney((data.revenue_series_14d ?? []).reduce((s, r) => s + r.total, 0))}
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: revenueDelta !== null && revenueDelta >= 0 ? 'var(--sann-success)' : 'var(--sann-danger)' }}>
                      {revenueDelta !== null ? `${revenueDelta >= 0 ? '+' : ''}${revenueDelta}% MTD vs LM` : '— vs prior period'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span className="sann-chip dot" style={{ color: 'var(--sann-terracotta)' }}>Direct</span>
                    <span className="sann-chip dot" style={{ color: 'var(--sann-ink-2)' }}>OTA</span>
                    <span className="sann-chip dot" style={{ color: 'var(--sann-warning)' }}>Walk-in</span>
                  </div>
                </div>
                <RevenueChart data={data} />
              </div>

              <div className="sann-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Room status · live</div>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                    {data.capacity} units
                    {/* OOO is excluded from the denominator, so the figure has
                        to say why it shrank rather than look like a mistake. */}
                    {(data.out_of_order ?? 0) > 0 && ` · ${data.out_of_order} OOO excluded`}
                    {(data.closed_units ?? 0) > 0 && ` · ปิดห้อง ${data.closed_units} ไม่นับ`}
                  </span>
                </div>
                <DonutStatus pct={data.occupancy_pct} status={data.room_status ?? {}} capacity={data.capacity} occupied={data.in_house} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  {[
                    ['Occupied', data.in_house, 'var(--sann-terracotta)'],
                    ['Vacant', Math.max(0, data.capacity - data.in_house), 'var(--sann-success)'],
                    ['Dirty — VD / OD', data.room_status?.dirty ?? 0, '#DC2626'],
                    ['Cleaning in progress', data.room_status?.cleaning ?? 0, 'var(--sann-warning)'],
                    ['Out of Order — OOO', data.room_status?.out_of_order ?? 0, 'var(--sann-muted)'],
                    ['Out of Service — OOS', data.room_status?.out_of_service ?? 0, '#7E22CE'],
                    // Still to arrive — the ones who already checked in are
                    // counted as Occupied, not as arrivals pending.
                    ['Reserved (arriving)', data.checkins_today.filter(b => b.status !== 'checked_in').length, '#3D7AB2'],
                  ].map(([l, v, c], i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 'var(--fs-small)' }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: c as string }} />
                      <span style={{ flex: 1, color: 'var(--sann-ink)' }}>{l}</span>
                      <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)' }}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18 }}>
              {/* OTA mix */}
              <div className="sann-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Bookings by channel</div>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>7d</span>
                </div>
                <ChannelMix channels={data.channels ?? {}} />
              </div>

              {/* Activity */}
              <div className="sann-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Recent activity</div>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Live</span>
                </div>
                <ActivityFeed items={data.activity ?? []} />
              </div>

              {/* AI insights */}
              <div className="sann-card" style={{
                padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14,
                background: 'linear-gradient(180deg, var(--sann-card) 0%, var(--sann-bg-2) 100%)',
                borderColor: 'var(--sann-terracotta-soft)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--sann-terracotta)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <SparkIcon size={15} color="#fff" />
                  </div>
                  <div>
                    <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>AI insights</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{(data.insights ?? []).length} suggestions today</div>
                  </div>
                </div>
                {(data.insights ?? defaultInsights(data)).map((ins, i) => (
                  <InsightCard key={i} title={ins.title} body={ins.body} action={ins.action} tone={ins.tone} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.5} }`}</style>
    </>
  )
}

function defaultInsights(d: OverviewData): Insight[] {
  const out: Insight[] = []
  if (d.occupancy_pct >= 85) out.push({
    title: 'High occupancy — consider raising rates',
    body: `You're at ${d.occupancy_pct}% — push the next 7 days +฿100/night on Airbnb.`,
    action: 'Open channels',
  })
  if (d.upcoming.some(u => !u.checkin_form_completed_at)) out.push({
    title: `${d.upcoming.filter(u => !u.checkin_form_completed_at).length} guests haven't filled forms`,
    body: 'Send check-in form links so passport details arrive before they do.',
    action: 'Open bookings',
    tone: 'warn',
  })
  if (out.length === 0) out.push({
    title: 'Everything looks calm',
    body: 'No issues flagged. Take a deep breath ☕',
    action: 'View details',
  })
  return out
}

// ── Revenue chart (stacked area, 14 days) ──────────────────────────────
// Uses real daily breakdown from /api/admin/stats → revenue_series_14d
function RevenueChart({ data }: { data: OverviewData }) {
  const series = data.revenue_series_14d ?? []
  const W = 720, H = 220, P = 24
  const days = series.length

  if (days === 0) {
    return (
      <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
        No revenue data yet · bookings will populate this chart automatically
      </div>
    )
  }

  const pw = days === 1 ? 0 : (W - P * 2) / (days - 1)
  const max = Math.max(1, ...series.map(s => s.direct + s.ota + s.walkin)) * 1.15

  // x at index, y at value (counting from 0 at bottom)
  const xAt = (i: number) => P + i * pw
  const yAt = (v: number) => H - P - (v / max) * (H - P * 2)

  // Stacked: walkin bottom, then ota, then direct on top
  function stackPath(layer: 'walkin' | 'ota' | 'direct'): { line: string; area: string } {
    const lineParts: string[] = []
    const areaTop: string[] = []
    const areaBottom: string[] = []
    series.forEach((s, i) => {
      const x = xAt(i)
      const below = layer === 'walkin' ? 0 : layer === 'ota' ? s.walkin : s.walkin + s.ota
      const above = below + s[layer]
      lineParts.push((i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + yAt(above).toFixed(1))
      areaTop.push(x.toFixed(1) + ',' + yAt(above).toFixed(1))
      areaBottom.unshift(x.toFixed(1) + ',' + yAt(below).toFixed(1))
    })
    return {
      line: lineParts.join(' '),
      area: areaTop.concat(areaBottom).join(' '),
    }
  }

  const walkin = stackPath('walkin')
  const ota    = stackPath('ota')
  const direct = stackPath('direct')

  const lastI = days - 1
  const lastTotal = series[lastI].walkin + series[lastI].ota + series[lastI].direct
  const lastX = xAt(lastI)
  const lastY = yAt(lastTotal)

  // X labels: show every other day to avoid crowding
  const labelStep = Math.max(1, Math.floor(days / 7))

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 220 }}>
        {/* Y grid */}
        {[0, 1, 2, 3, 4].map(i => {
          const y = P + (i / 4) * (H - P * 2)
          return <line key={i} x1={P} x2={W - P} y1={y} y2={y} stroke="var(--sann-line)" strokeDasharray="2 4" />
        })}
        {/* Stacked areas */}
        <polygon points={walkin.area} fill="rgba(198,143,62,.22)" />
        <path d={walkin.line} stroke="var(--sann-warning)" strokeWidth="1.5" fill="none" />
        <polygon points={ota.area} fill="rgba(74,52,46,.14)" />
        <path d={ota.line} stroke="var(--sann-ink-2)" strokeWidth="1.5" fill="none" />
        <polygon points={direct.area} fill="rgba(178,61,29,.26)" />
        <path d={direct.line} stroke="var(--sann-terracotta)" strokeWidth="2" fill="none" />
        {/* Today marker */}
        <line x1={lastX} x2={lastX} y1={lastY} y2={H - P} stroke="var(--sann-terracotta)" strokeDasharray="2 3" />
        <circle cx={lastX} cy={lastY} r="4" fill="var(--sann-terracotta)" stroke="#fff" strokeWidth="2" />
        {/* Hover dots with tooltips */}
        {series.map((s, i) => {
          const total = s.walkin + s.ota + s.direct
          if (total === 0) return null
          return (
            <circle key={i} cx={xAt(i)} cy={yAt(total)} r="3" fill="var(--sann-terracotta)" opacity={0.0001}>
              <title>{`${s.date}\nDirect ฿${s.direct.toLocaleString()}\nOTA ฿${s.ota.toLocaleString()}\nWalk-in ฿${s.walkin.toLocaleString()}\nTotal ฿${total.toLocaleString()}`}</title>
            </circle>
          )
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 24px', marginTop: 6 }}>
        {series.filter((_, i) => i % labelStep === 0 || i === lastI).map((s, i) => {
          const d = new Date(s.date + 'T00:00:00Z')
          return (
            <span key={i} style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>
              {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </span>
          )
        })}
      </div>
    </div>
  )
}

// ── Donut chart ───────────────────────────────────────────────────────
function DonutStatus({ pct, occupied, capacity, status }: {
  pct: number; occupied: number; capacity: number; status: Record<string, number>
}) {
  const segs = [
    { v: occupied, c: 'var(--sann-terracotta)' },
    { v: Math.max(0, capacity - occupied - (status.cleaning ?? 0) - (status.maintenance ?? 0)), c: 'var(--sann-success)' },
    { v: status.cleaning ?? 0, c: 'var(--sann-warning)' },
    { v: status.maintenance ?? 0, c: 'var(--sann-muted)' },
  ].filter(s => s.v > 0)

  const total = Math.max(1, segs.reduce((a, s) => a + s.v, 0))
  const R = 56, r = 38, C = 70
  let acc = -Math.PI / 2

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px 0 10px' }}>
      <svg width="140" height="140" viewBox="0 0 140 140">
        {segs.map((s, i) => {
          const ang = (s.v / total) * Math.PI * 2
          const x1 = C + Math.cos(acc) * R, y1 = C + Math.sin(acc) * R
          const x2 = C + Math.cos(acc + ang) * R, y2 = C + Math.sin(acc + ang) * R
          const x3 = C + Math.cos(acc + ang) * r, y3 = C + Math.sin(acc + ang) * r
          const x4 = C + Math.cos(acc) * r, y4 = C + Math.sin(acc) * r
          const large = ang > Math.PI ? 1 : 0
          const d = `M${x1} ${y1} A${R} ${R} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${r} ${r} 0 ${large} 0 ${x4} ${y4} Z`
          acc += ang
          return <path key={i} d={d} fill={s.c} />
        })}
        <text x="70" y="68" textAnchor="middle" style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-display-sm)', fontWeight: 500, fill: 'var(--sann-ink)' }}>{pct}%</text>
        <text x="70" y="84" textAnchor="middle" style={{ fontFamily: 'var(--ff-sans)', fontSize: 'var(--fs-micro)', fill: 'var(--sann-muted)' }}>occupied</text>
      </svg>
    </div>
  )
}

// ── Channel mix bars ──────────────────────────────────────────────────
function ChannelMix({ channels }: { channels: Record<string, number> }) {
  const total = Math.max(1, Object.values(channels).reduce((a, b) => a + b, 0))
  // BUILT FROM THE DATA, NOT FROM A LIST SOMEBODY HAS TO REMEMBER TO EDIT.
  //
  // This used to name five channels by hand. Trip.com was never one of them,
  // and Trip.com is the single biggest channel in the business — 106 bookings,
  // more than any other. Its bookings still counted toward the total, so they
  // shrank every other bar while showing nothing of their own: one week at
  // Thungsao read 15/4/21/0/17, and the 43% that was Trip.com was simply
  // absent. A chart that adds up to 57% is worse than no chart.
  //
  // So every channel present gets a bar, biggest first, and the known ones
  // appear even at zero so "we sold nothing on Agoda" stays visible. A channel
  // nobody has branded yet still shows, under its own name.
  const keys = [...new Set([...Object.keys(OTA_BRAND), ...Object.keys(channels)])]
  const entries: [string, number, string][] = keys
    .map(k => {
      const b = otaBrand(k)
      // Direct and LINE are both "sold by us"; the bar says so.
      const label = k === 'direct' ? 'Direct (LINE OA + Web)' : b.label
      return [label, channels[k] ?? 0, b.color] as [string, number, string]
    })
    .sort((a, b) => b[1] - a[1])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {entries.map(([l, v, c]) => {
        const pct = Math.round((v / total) * 100)
        return (
          <div key={l} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)' }}>
              <span>{l}</span>
              <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)' }}>{pct}%</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: 'var(--sann-bg-2)', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: c, borderRadius: 3 }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Activity feed ─────────────────────────────────────────────────────
const ACTIVITY_ICON: Record<string, [React.ComponentType<{ size?: number; color?: string }>, string]> = {
  self_checkin: [QRIcon, 'var(--sann-success)'],
  walk_in:      [WalkIcon, 'var(--sann-terracotta)'],
  check_out:    [LogoutIcon, 'var(--sann-muted)'],
  line_oa:      [PhoneIcon, 'var(--sann-ink-2)'],
  cleaning:     [CleanIcon, 'var(--sann-warning)'],
}
function ActivityFeed({ items }: { items: ActivityItem[] }) {
  if (items.length === 0) {
    return <div style={{ padding: 32, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No activity yet today</div>
  }
  return (
    <>
      {items.map((it, i) => {
        const [I, c] = ACTIVITY_ICON[it.type] ?? [UserIcon, 'var(--sann-muted)']
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '8px 0', borderTop: i === 0 ? 'none' : '1px solid var(--sann-line-2)' }}>
            <div style={{ width: 30, height: 30, borderRadius: 8, background: c + '22', color: c, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <I size={15} color={c} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--fs-small)' }}>{it.who}</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{it.what}</div>
            </div>
            <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{it.time}</div>
          </div>
        )
      })}
    </>
  )
}

// ── Insight card ──────────────────────────────────────────────────────
function InsightCard({ title, body, action, tone }: { title: string; body: string; action: string; tone?: 'warn' }) {
  return (
    <div style={{ padding: 14, borderRadius: 12, background: 'var(--sann-card)', border: '1px solid var(--sann-line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: tone === 'warn' ? 'var(--sann-warning)' : 'var(--sann-terracotta)', marginTop: 8, flexShrink: 0 }} />
        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500, lineHeight: 1.35 }}>{title}</div>
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.5 }}>{body}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
        <button style={{ background: 'transparent', border: 0, color: 'var(--sann-terracotta)', fontFamily: 'inherit', fontSize: 'var(--fs-caption)', fontWeight: 500, cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: 4 }}>
          {action} <ArrowRIcon size={12} color="var(--sann-terracotta)" />
        </button>
        <span style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', cursor: 'pointer' }}>Dismiss</span>
      </div>
    </div>
  )
}
