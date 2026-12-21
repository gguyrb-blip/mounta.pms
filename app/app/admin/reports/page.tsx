'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import ForecastView from './ForecastView'
import { otaBrand } from '@/lib/ota-brand'

interface ReportData {
  period:  { from: string; to: string; nights: number; room_count: number }
  kpis: {
    occupancy_rate: number
    adr: number
    revpar: number
    total_revenue: number
    occupied_nights: number
    available_unit_nights: number
    bookings_count: number
    avg_lead_time: number
    avg_los: number
    delta: { occupancy: number; adr: number; revpar: number; revenue: number }
  }
  revenue_series: { date: string; revenue: number; bookings: number }[]
  sources:       { source: string; count: number; revenue: number; nights: number }[]
  nationalities: { nationality: string; count: number }[]
  book_window_distribution: { label: string; count: number }[]
  los_distribution:         { label: string; count: number }[]
}

type Preset = 'today' | 'mtd' | 'ytd' | 'month'

const PRESETS: { v: Preset; l: string }[] = [
  { v: 'today', l: 'Today' },
  { v: 'mtd',   l: 'MTD' },
  { v: 'ytd',   l: 'YTD' },
  { v: 'month', l: 'Month' },
]

function todayISO() { return new Date().toISOString().slice(0, 10) }
function addDays(iso: string, n: number) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function firstOfMonth(d = new Date()) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10) }
function firstOfYear(d = new Date()) { return new Date(Date.UTC(d.getUTCFullYear(), 0, 1)).toISOString().slice(0, 10) }
function currentMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` } // browser-local (Thailand)
// First day of the month AFTER `ym` (YYYY-MM) — the exclusive upper bound for that month.
function firstOfNextMonth(ym: string) { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) }

function rangeForPreset(p: Preset, month: string): { from: string; to: string } {
  const today = todayISO()
  const tomorrow = addDays(today, 1) // exclusive upper bound
  switch (p) {
    case 'today': return { from: today, to: tomorrow }
    case 'mtd':   return { from: firstOfMonth(), to: tomorrow }
    case 'ytd':   return { from: firstOfYear(), to: tomorrow }
    case 'month': return { from: `${month}-01`, to: firstOfNextMonth(month) }
    default:      return { from: firstOfMonth(), to: tomorrow }
  }
}


const THB = (n: number) => '฿' + n.toLocaleString('th-TH', { maximumFractionDigits: 0 })

export default function ReportsPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [preset, setPreset] = useState<Preset>('mtd')
  const [month, setMonth] = useState(currentMonth)
  const [range, setRange] = useState(() => rangeForPreset('mtd', currentMonth()))
  const [data, setData] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'performance' | 'forecast'>('performance')

  useEffect(() => {
    setRange(rangeForPreset(preset, month))
  }, [preset, month])

  useEffect(() => {
    if (!activeId) return
    setLoading(true); setError(null)
    const url = `/api/admin/reports?property_id=${activeId}&from=${range.from}&to=${range.to}`
    fetch(url)
      .then(r => r.json())
      .then(d => { if (d.error) throw new Error(d.error); setData(d) })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [activeId, range.from, range.to])

  function exportCSV() {
    if (!data) return
    const rows = [
      ['Date', 'Revenue (THB)', 'Bookings created'],
      ...data.revenue_series.map(r => [r.date, r.revenue.toFixed(2), String(r.bookings)]),
    ]
    const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `report-${range.from}-to-${range.to}.csv`
    a.click()
  }

  return (
    <>
      <AdminTopbar title="Reports" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>{view === 'forecast' ? 'Forecast report' : 'Performance reports'}</h1>
            <div className="sub">
              {view === 'forecast'
                ? `On-the-books occupancy & revenue · ${activeProperty?.name?.replace('SANN ', '') ?? '—'}`
                : `Occupancy, ADR, RevPAR, revenue · ${activeProperty?.name?.replace('SANN ', '') ?? '—'}`}
            </div>
          </div>
          {view === 'performance' && <button className="sann-btn" onClick={exportCSV} disabled={!data}>Export CSV</button>}
        </div>

        {/* View tabs */}
        <div className="admin-segmented" style={{ marginBottom: 18 }}>
          <button className={view === 'performance' ? 'active' : ''} aria-pressed={view === 'performance'} onClick={() => setView('performance')}>Performance</button>
          <button className={view === 'forecast' ? 'active' : ''} aria-pressed={view === 'forecast'} onClick={() => setView('forecast')}>Forecast</button>
        </div>

        {view === 'forecast' && <ForecastView propertyId={activeId} />}

        {view === 'performance' && (<>
        {/* Period selector */}
        <div className="admin-card" style={{ padding: '14px 18px', marginBottom: 18, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>
            Period
          </span>
          <div className="admin-segmented">
            {PRESETS.map(p => (
              <button key={p.v} className={preset === p.v ? 'active' : ''} aria-pressed={preset === p.v} onClick={() => setPreset(p.v)}>{p.l}</button>
            ))}
          </div>
          {preset === 'month' && (
            <input
              type="month"
              value={month}
              max={currentMonth()}
              onChange={e => { if (e.target.value) setMonth(e.target.value) }}
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--sann-line)', fontSize: 'var(--fs-small)', fontFamily: 'inherit', color: 'var(--sann-ink)', background: 'var(--sann-card)' }}
            />
          )}
          <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
            {range.from} → {range.to} ({data?.period.nights ?? '—'} nights)
          </span>
        </div>

        {error && (
          <div style={{ padding: 14, background: '#FEF2F2', color: '#B91C1C', borderRadius: 8, marginBottom: 16, fontSize: 'var(--fs-small)' }}>
            {error}
          </div>
        )}

        {loading && !data && <div style={{ color: 'var(--sann-muted)' }}>Loading…</div>}

        {data && (
          <>
            {/* KPI cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 22 }}>
              <KpiCard label="Occupancy"     value={data.kpis.occupancy_rate.toFixed(1) + '%'} delta={data.kpis.delta.occupancy} />
              <KpiCard label="ADR"           value={THB(data.kpis.adr)}                        delta={data.kpis.delta.adr}        sub="per occupied night" />
              <KpiCard label="RevPAR"        value={THB(data.kpis.revpar)}                     delta={data.kpis.delta.revpar}     sub="per available night" />
              <KpiCard label="Total Revenue" value={THB(data.kpis.total_revenue)}              delta={data.kpis.delta.revenue} />
            </div>

            {/* Revenue chart */}
            <div className="admin-card" style={{ padding: 22, marginBottom: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                    Revenue trend
                  </div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>
                    Daily revenue spread across booked nights
                  </div>
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                  {data.kpis.occupied_nights} of {data.kpis.available_unit_nights} unit-nights booked
                </div>
              </div>
              <RevenueChart series={data.revenue_series} />
            </div>

            {/* Mid row: sources + Top 5 countries + Booking patterns */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginBottom: 18 }}>
              <SourcesPanel sources={data.sources} />
              <TopCountriesPanel items={data.nationalities} />
              <ExtrasPanel kpis={data.kpis} />
            </div>

            {/* Bottom row: Book Window + Length of Stay distributions */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 14, marginBottom: 18 }}>
              <DistributionPanel
                title="Book window"
                subtitle={`How far ahead guests book · avg ${data.kpis.avg_lead_time.toFixed(0)} days`}
                items={data.book_window_distribution}
                color="#0891B2"
              />
              <DistributionPanel
                title="Length of stay"
                subtitle={`Nights per booking · avg ${data.kpis.avg_los.toFixed(1)} nights`}
                items={data.los_distribution}
                color="var(--sann-terracotta)"
              />
            </div>
          </>
        )}
        </>)}
      </div>
    </>
  )
}

// ── KPI card ──────────────────────────────────────────────────────────
function KpiCard({ label, value, delta, sub }: { label: string; value: string; delta?: number; sub?: string }) {
  const tone = delta == null ? null : delta > 0 ? 'up' : delta < 0 ? 'down' : null
  return (
    <div className="admin-card" style={{ padding: '18px 20px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
        {label}
      </div>
      <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', marginTop: 6, color: 'var(--sann-ink)' }}>{value}</div>
      {delta != null && (
        <div style={{
          fontSize: 'var(--fs-caption)',
          marginTop: 6,
          color: tone === 'up' ? '#16A34A' : tone === 'down' ? '#B91C1C' : 'var(--sann-muted)',
          fontWeight: 600,
        }}>
          {tone === 'up' && '▲ '}{tone === 'down' && '▼ '}{Math.abs(delta).toFixed(1)}% vs previous period
        </div>
      )}
      {sub && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

// ── Revenue line chart (pure SVG, no libs) ────────────────────────────
function RevenueChart({ series }: { series: { date: string; revenue: number; bookings: number }[] }) {
  const W = 920
  const H = 200
  const PAD = { top: 10, right: 12, bottom: 26, left: 50 }
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom

  const max = useMemo(() => Math.max(1, ...series.map(s => s.revenue)), [series])
  const niceMax = useMemo(() => {
    const m = Math.pow(10, Math.floor(Math.log10(max)))
    return Math.ceil(max / m) * m
  }, [max])

  if (series.length === 0) return <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No data</div>

  const xAt = (i: number) => PAD.left + (series.length === 1 ? innerW / 2 : (i * innerW) / (series.length - 1))
  const yAt = (v: number) => PAD.top + innerH - (v / niceMax) * innerH

  const path = series.map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)} ${yAt(s.revenue)}`).join(' ')
  const areaPath = `${path} L ${xAt(series.length - 1)} ${PAD.top + innerH} L ${xAt(0)} ${PAD.top + innerH} Z`

  // X-axis ticks: show ~6 evenly-spaced dates
  const tickCount = Math.min(6, series.length)
  const tickIdx = Array.from({ length: tickCount }, (_, i) =>
    Math.round((i * (series.length - 1)) / Math.max(tickCount - 1, 1)))

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {/* Y grid */}
      {[0, 0.25, 0.5, 0.75, 1].map(t => {
        const y = PAD.top + innerH - t * innerH
        return (
          <g key={t}>
            <line x1={PAD.left} x2={PAD.left + innerW} y1={y} y2={y} stroke="var(--sann-line)" strokeDasharray={t === 0 ? '0' : '2 4'} />
            <text x={PAD.left - 8} y={y + 4} fontSize="10" fill="var(--sann-muted)" textAnchor="end" fontFamily="var(--ff-mono)">
              ฿{Math.round(t * niceMax).toLocaleString()}
            </text>
          </g>
        )
      })}
      {/* Area */}
      <path d={areaPath} fill="var(--sann-terracotta)" opacity={0.08} />
      {/* Line */}
      <path d={path} fill="none" stroke="var(--sann-terracotta)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {/* Dots */}
      {series.map((s, i) => (
        <circle key={i} cx={xAt(i)} cy={yAt(s.revenue)} r="2.5" fill="var(--sann-terracotta)">
          <title>{s.date}: ฿{Math.round(s.revenue).toLocaleString()}</title>
        </circle>
      ))}
      {/* X labels */}
      {tickIdx.map(i => (
        <text key={i} x={xAt(i)} y={H - 6} fontSize="10" fill="var(--sann-muted)" textAnchor="middle" fontFamily="var(--ff-mono)">
          {series[i].date.slice(5)}
        </text>
      ))}
    </svg>
  )
}

// ── Sources donut ─────────────────────────────────────────────────────
function SourcesPanel({ sources }: { sources: { source: string; count: number; revenue: number; nights: number }[] }) {
  const totalRev = sources.reduce((s, x) => s + x.revenue, 0)
  return (
    <div className="admin-card" style={{ padding: '20px 22px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12 }}>
        Booking sources
      </div>
      {sources.length === 0
        ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No data</div>
        : sources.map(s => {
          const meta = { label: otaBrand(s.source).label, color: otaBrand(s.source).color }
          const pct = totalRev > 0 ? (s.revenue / totalRev) * 100 : 0
          return (
            <div key={s.source} style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-caption)', marginBottom: 4 }}>
                <span style={{ fontWeight: 600 }}>
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: meta.color, marginRight: 7, verticalAlign: 'middle' }} />
                  {meta.label}
                </span>
                <span style={{ color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)' }}>
                  {THB(s.revenue)} · {pct.toFixed(0)}%
                </span>
              </div>
              <div style={{ height: 5, background: 'var(--sann-line)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: pct + '%', background: meta.color, transition: 'width .3s' }} />
              </div>
              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 2 }}>
                {s.count} bookings · {s.nights} nights
              </div>
            </div>
          )
        })
      }
    </div>
  )
}

// Flag emoji helper — best-effort mapping by common nationality words
const NATIONALITY_FLAG: Record<string, string> = {
  thai: '🇹🇭', malaysian: '🇲🇾', singaporean: '🇸🇬', chinese: '🇨🇳',
  'hong kong': '🇭🇰', taiwanese: '🇹🇼', indonesian: '🇮🇩', vietnamese: '🇻🇳',
  filipino: '🇵🇭', japanese: '🇯🇵', korean: '🇰🇷', indian: '🇮🇳',
  american: '🇺🇸', british: '🇬🇧', australian: '🇦🇺', canadian: '🇨🇦',
  french: '🇫🇷', german: '🇩🇪', spanish: '🇪🇸', italian: '🇮🇹',
  russian: '🇷🇺', dutch: '🇳🇱', swedish: '🇸🇪', israeli: '🇮🇱',
  saudi: '🇸🇦', emirati: '🇦🇪', pakistani: '🇵🇰', bangladeshi: '🇧🇩',
  'sri lankan': '🇱🇰', nepali: '🇳🇵',
}
const flagFor = (n: string) => NATIONALITY_FLAG[n.toLowerCase()] ?? '🌐'

function TopCountriesPanel({ items }: { items: { nationality: string; count: number }[] }) {
  const total = items.reduce((s, x) => s + x.count, 0)
  const top5 = items.slice(0, 5)
  return (
    <div className="admin-card" style={{ padding: '20px 22px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12 }}>
        Top 5 countries
      </div>
      {top5.length === 0
        ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No data — add nationality when creating bookings</div>
        : top5.map((n, idx) => {
          const pct = total > 0 ? (n.count / total) * 100 : 0
          return (
            <div key={n.nationality} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)', width: 18 }}>{idx + 1}</span>
              <span style={{ fontSize: 'var(--fs-heading)', width: 24 }}>{flagFor(n.nationality)}</span>
              <span style={{ fontSize: 'var(--fs-small)', fontWeight: 500, minWidth: 80, flexShrink: 0 }}>{n.nationality}</span>
              <div style={{ flex: 1, height: 6, background: 'var(--sann-line)', borderRadius: 3, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: pct + '%', background: 'var(--sann-terracotta)' }} />
              </div>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', fontFamily: 'var(--ff-mono)', minWidth: 50, textAlign: 'right', fontWeight: 600 }}>
                {n.count} <span style={{ color: 'var(--sann-muted)', fontWeight: 400 }}>({pct.toFixed(0)}%)</span>
              </span>
            </div>
          )
        })
      }
      {items.length > 5 && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 8 }}>
          + {items.length - 5} more countries ({items.slice(5).reduce((s, n) => s + n.count, 0)} bookings)
        </div>
      )}
    </div>
  )
}

// Distribution chart (horizontal bars) — Book Window or LOS
function DistributionPanel({
  title, subtitle, items, color,
}: {
  title: string
  subtitle: string
  items: { label: string; count: number }[]
  color: string
}) {
  const total = items.reduce((s, x) => s + x.count, 0)
  const max = Math.max(1, ...items.map(x => x.count))
  return (
    <div className="admin-card" style={{ padding: '20px 22px' }}>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
          {title}
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{subtitle}</div>
      </div>
      {total === 0
        ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No data</div>
        : items.map(it => {
          const pct = max > 0 ? (it.count / max) * 100 : 0
          const sharePct = total > 0 ? (it.count / total) * 100 : 0
          return (
            <div key={it.label} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', minWidth: 96, flexShrink: 0 }}>{it.label}</span>
              <div style={{ flex: 1, height: 18, background: 'var(--sann-bg-2)', borderRadius: 4, overflow: 'hidden', position: 'relative' }}>
                <div style={{ height: '100%', width: pct + '%', background: color, transition: 'width .3s' }} />
              </div>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', fontFamily: 'var(--ff-mono)', minWidth: 64, textAlign: 'right', fontWeight: 600 }}>
                {it.count} <span style={{ color: 'var(--sann-muted)', fontWeight: 400 }}>({sharePct.toFixed(0)}%)</span>
              </span>
            </div>
          )
        })
      }
    </div>
  )
}

function ExtrasPanel({ kpis }: { kpis: ReportData['kpis'] }) {
  return (
    <div className="admin-card" style={{ padding: '20px 22px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12 }}>
        Booking patterns
      </div>
      <Row label="Bookings in period"  value={kpis.bookings_count.toString()} />
      <Row label="Avg length of stay"  value={kpis.avg_los.toFixed(1) + ' nights'} />
      <Row label="Avg lead time"       value={kpis.avg_lead_time.toFixed(0) + ' days'} sub="Book-ahead window" />
      <Row label="Occupied nights"     value={kpis.occupied_nights.toString()} sub={`of ${kpis.available_unit_nights} available`} />
    </div>
  )
}
function Row({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '8px 0', borderBottom: '1px solid var(--sann-line)' }}>
      <div>
        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500 }}>{label}</div>
        {sub && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 2 }}>{sub}</div>}
      </div>
      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', fontWeight: 600 }}>{value}</div>
    </div>
  )
}

