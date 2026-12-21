'use client'
import Link from 'next/link'
import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  GlobeIcon, CalendarIcon, BellIcon, ClockIcon,
  RefreshIcon, PlusIcon, PenIcon, SparkIcon,
} from '@/components/kiosk/icons'
import { useAdminProperty, AdminTopbar, Segmented, Stat } from '../admin-shell'
import { guestDisplayName } from '@/lib/guest-name'
import { otaBrand, OTA_SEGMENTS } from '@/lib/ota-brand'

interface PropertyDetail {
  id: string
  name: string
  slug: string
  property_type: 'hostel' | 'house'
  airbnb_ical_url: string | null
  booking_com_ical_url: string | null
  agoda_ical_url: string | null
  trip_com_ical_url: string | null
  ical_last_sync_at: string | null
}

interface ChannelRowData {
  brand: 'airbnb' | 'booking' | 'agoda' | 'trip' | 'line' | 'direct'
  name: string
  propName: string
  status: 'live' | 'paused'
  sub?: string
  sync: string
  last: string
  bookings: number
  today: number
  url?: string
}

interface ChannelStatus {
  property: { id: string; name: string; type: string }
  channels: {
    source: string
    connected: boolean
    scope: 'property' | 'rooms' | null
    units: { room_id: string; room_number: string; dorm: boolean; allotment: number | null }[]
    last_sync_at: string | null
    bookings_total: number
    bookings_today: number
  }[]
  direct: { bookings_total: number; bookings_today: number }
  line_oa: { bookings_total: number; bookings_today: number }
}

interface CalendarData {
  start: string
  days: number
  rooms: { id: string; room_number: string; type: string; floor: number }[]
  bookings: CalBooking[]
}
interface CalBooking {
  id: string; booking_ref: string; room_id: string | null
  check_in_date: string; check_out_date: string
  booking_source: string; ota_guest_name: string | null
  conflict: boolean
  guests?: { full_name: string }
}

// From lib/ota-brand, the palette every screen shares.
const srcColor = (src: string) => otaBrand(src).color

function timeAgo(iso: string | null) {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function ChannelsPage() {
  const { activeId, activeProperty, properties } = useAdminProperty()
  const [allProps, setAllProps] = useState<PropertyDetail[]>([])
  const [calendar, setCalendar] = useState<CalendarData | null>(null)
  // Real connection state + counts, covering BOTH property-level iCal columns
  // and per-room feeds. Without this the page read only the former and reported
  // every Thungsao channel as "Not connected".
  const [status, setStatus] = useState<ChannelStatus | null>(null)
  const [filter, setFilter] = useState<'all' | 'live' | 'paused'>('all')
  const [syncing, setSyncing] = useState(false)
  const [syncResults, setSyncResults] = useState<{ source: string; room?: string; inserted: number; updated: number; errors: string[]; note?: string }[]>([])
  const [toast, setToast] = useState('')
  const autoRan = useRef<string | null>(null)

  const loadProps = useCallback(async () => {
    const res = await fetch('/api/admin/properties')
    const { properties } = await res.json()
    setAllProps(properties ?? [])
  }, [])

  const loadCalendar = useCallback(async () => {
    if (!activeId) return
    const res = await fetch(`/api/admin/calendar?property_id=${activeId}&days=14`)
    setCalendar(await res.json())
  }, [activeId])

  const loadStatus = useCallback(async () => {
    if (!activeId) return
    const res = await fetch(`/api/admin/channel-status?property_id=${activeId}`)
    if (res.ok) setStatus(await res.json())
  }, [activeId])

  useEffect(() => { loadProps() }, [loadProps])
  useEffect(() => { loadCalendar() }, [loadCalendar])
  useEffect(() => { loadStatus() }, [loadStatus])

  // Hobby plan cron can only run daily, so top up on arrival: if the last pull
  // is over 15 minutes old, refresh in the background while staff read the page.
  useEffect(() => {
    if (!activeId || !status) return
    const newest = status.channels.map(c => c.last_sync_at).filter(Boolean).sort().slice(-1)[0]
    const stale = !newest || Date.now() - Date.parse(newest) > 15 * 60_000
    if (!stale || autoRan.current === activeId) return
    autoRan.current = activeId
    void (async () => {
      await fetch('/api/admin/sync-ical', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: activeId }),
      }).catch(() => {})
      await loadStatus(); await loadCalendar()
    })()
  }, [activeId, status, loadStatus, loadCalendar])

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  async function syncAll() {
    if (!activeId) return
    setSyncing(true)
    const res = await fetch('/api/admin/sync-ical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ property_id: activeId }),
    })
    const json = await res.json()
    setSyncResults(json.results ?? [])
    setSyncing(false)
    await loadProps()
    await loadCalendar()
    await loadStatus()
    showToast('✓ Synced')
  }

  // Build channel rows from the active property
  const active = allProps.find(p => p.id === activeId)
  const rows: ChannelRowData[] = buildChannelRows(active, status)
  const filteredRows = filter === 'all' ? rows : rows.filter(r => r.status === filter)

  // Stats
  const connected = rows.filter(r => r.status === 'live').length
  const todaySynced = rows.reduce((s, r) => s + r.today, 0)
  const conflicts = (calendar?.bookings ?? []).filter(b => b.conflict).length / 2 // pairs
  const avgDelay = active?.ical_last_sync_at ? timeAgo(active.ical_last_sync_at) : '—'

  const propName = activeProperty?.name.replace('SANN ', '').split(' - ')[0] ?? 'Property'

  return (
    <>
      <AdminTopbar
        breadcrumb={{ property: 'Sann Stay', current: 'OTA channels' }}
        right={<div className="sann-chip dot" style={{ color: 'var(--sann-success)' }}>Live · {connected} channels</div>}
        search={false}
      />

      <div className="admin-content">
        {/* Title */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div className="admin-greeting">
            <div className="label">Channel manager · {propName}</div>
            <h1>Channels & <i>calendar sync</i></h1>
            <div className="sub">
              One calendar across every platform · iCal pulled every 15 minutes · last full sync {avgDelay}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="sann-btn secondary" onClick={syncAll} disabled={syncing}>
              <RefreshIcon size={16} /> {syncing ? 'Syncing…' : 'Sync now'}
            </button>
            <a href="/admin/properties" className="sann-btn dark"><PlusIcon size={16} color="#fff" /> Connect channel</a>
          </div>
        </div>

        {/* Stats row */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
          <Stat label="Connected" value={connected} sub={rows.filter(r => r.status === 'live').map(r => r.brand[0].toUpperCase() + r.brand.slice(1)).join(' · ') || '—'} icon={GlobeIcon} />
          <Stat label="Bookings synced today" value={todaySynced} sub={todaySynced > 0 ? `${todaySynced} today` : 'no syncs today'} tone={todaySynced > 0 ? 'up' : undefined} icon={CalendarIcon} />
          <Stat label="Conflicts" value={Math.round(conflicts)} sub={conflicts > 0 ? `Check live calendar` : 'none — all clear'} tone={conflicts > 0 ? 'down' : undefined} icon={BellIcon} />
          <Stat label="Last sync" value={avgDelay} sub="iCal · within target" icon={ClockIcon} />
        </div>

        {/* Channels list */}
        <div className="sann-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Connected channels</div>
            <Segmented value={filter} onChange={setFilter} items={[
              { v: 'all', l: 'All' }, { v: 'live', l: 'Live' }, { v: 'paused', l: 'Paused' },
            ]} />
          </div>

          {filteredRows.length === 0
            ? <div style={{ padding: 32, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No channels match filter</div>
            : <div style={{ overflowX: 'auto' }}>{filteredRows.map((r, i) => <ChannelRow key={i} {...r} onSync={syncAll} />)}</div>
          }
        </div>

        {/* Conflict alert */}
        {conflicts > 0 && (
          <div className="sann-card" style={{ padding: 0, overflow: 'hidden', borderColor: 'rgba(168,69,59,.3)' }}>
            <div style={{ padding: '14px 18px', background: 'rgba(168,69,59,.06)', display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--sann-danger)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <BellIcon size={16} color="#fff" />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500, color: 'var(--sann-danger)' }}>Double booking · {Math.round(conflicts)} conflict{conflicts > 1 ? 's' : ''} detected</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>Two channels pulled a booking for the same dates. Open the room board to see the clash and move one of them.</div>
              </div>
              <Link href="/admin/room-board" className="sann-btn dark">Open room board</Link>
            </div>
          </div>
        )}

        {/* Sync results */}
        {syncResults.length > 0 && (
          <div className="sann-card" style={{ padding: 16 }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500, marginBottom: 8 }}>Last sync result</div>
            {syncResults.map((r, i) => (
              <div key={i} style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: r.note ? 6 : 2 }}>
                <span style={{ textTransform: 'capitalize', color: 'var(--sann-ink)', fontWeight: 500 }}>{r.source.replace('_', ' ')}</span>
                {r.room && <span style={{ color: 'var(--sann-ink)' }}> · {r.room}</span>}:
                {' '}+{r.inserted} new · {r.updated} updated{r.errors.length > 0 && <span style={{ color: 'var(--sann-danger)' }}> · {r.errors.length} errors</span>}
                {/* Some feeds deliberately import nothing — say so, or it reads as a bug. */}
                {r.note && <div style={{ fontSize: 'var(--fs-caption)', marginTop: 2, paddingLeft: 10, borderLeft: '2px solid var(--sann-line)' }}>{r.note}</div>}
              </div>
            ))}
          </div>
        )}

        {/* Availability lives on the Calendar page, which already draws a lane
            per dorm bed. A second, coarser copy here showed the whole dorm as
            one row — no way to see which beds were free. */}
        <div style={{ padding: '14px 16px', background: 'var(--sann-bg-2)', borderRadius: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-ink-2)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <CalendarIcon size={17} color="var(--sann-terracotta)" />
          <div style={{ flex: 1, minWidth: 220, lineHeight: 1.6 }}>
            <b>ดูห้องว่าง/เตียงว่างที่หน้า Calendar</b> — แสดงแยกรายเตียงของ Dorm ครบทุกเตียง
          </div>
          <a href="/admin/calendar" className="sann-btn secondary" style={{ fontSize: 'var(--fs-caption)', padding: '7px 14px', textDecoration: 'none' }}>
            เปิด Calendar →
          </a>
        </div>

        {/* How syncing actually works here — the old copy promised a 15-minute
            two-way sync that nothing was scheduled to perform. */}
        <div style={{ padding: '12px 16px', background: 'var(--sann-bg-2)', borderRadius: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-ink-2)', display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <SparkIcon size={16} color="var(--sann-terracotta)" />
          <div style={{ lineHeight: 1.7 }}>
            <b>การ sync ทำงานยังไง</b> — ดึงอัตโนมัติวันละครั้ง และดึงให้อีกครั้งเมื่อเปิดหน้านี้ถ้าข้อมูลเก่าเกิน 15 นาที ·
            กด <b>Sync now</b> ได้ทุกเมื่อเมื่อมีอีเมลจองใหม่เข้ามา<br />
            ใส่ลิงก์ปฏิทิน: โฮสเทลที่แยกประเภทห้อง ใส่ที่ <a href="/admin/rooms" style={{ color: 'var(--sann-terracotta)' }}>Rooms → ⚙ จัดการ</a> ·
            บ้านทั้งหลังใส่ที่ <a href="/admin/properties" style={{ color: 'var(--sann-terracotta)' }}>Properties</a>
          </div>
        </div>

        {toast && <div className="admin-toast">{toast}</div>}
      </div>
    </>
  )
}

function buildChannelRows(active: PropertyDetail | undefined, status: ChannelStatus | null): ChannelRowData[] {
  if (!active) return []
  const propName = active.name.replace('SANN ', '').split(' - ')[0]
  const ch = (src: string) => status?.channels.find(c => c.source === src)

  const OTA: { brand: ChannelRowData['brand']; source: string; name: string }[] = [
    { brand: 'airbnb', source: 'airbnb', name: 'Airbnb' },
    { brand: 'booking', source: 'booking_com', name: 'Booking.com' },
    { brand: 'agoda', source: 'agoda', name: 'Agoda' },
    { brand: 'trip', source: 'trip_com', name: 'Trip.com' },
  ]

  const otaRows: ChannelRowData[] = OTA.map(({ brand, source, name }) => {
    const c = ch(source)
    const connected = !!c?.connected
    // Name the rooms the channel is wired to — on a hostel that is the only way
    // to tell a working connection from a missing one.
    const units = c?.units ?? []
    const sub = connected && c?.scope === 'rooms'
      ? units.map(u => u.room_number).join(' · ')
      : connected ? 'ทั้งที่พัก' : undefined
    const dormNote = units.some(u => u.dorm)
      ? ' · Dorm ใช้โควตาแทนปฏิทิน'
      : ''
    return {
      brand, name, propName,
      status: connected ? 'live' : 'paused',
      sub: sub ? sub + dormNote : undefined,
      sync: connected ? `iCal · ${c!.scope === 'rooms' ? `${units.length} ห้อง` : 'ทั้งที่พัก'}` : 'ยังไม่เชื่อมต่อ',
      last: c?.last_sync_at ? timeAgo(c.last_sync_at) : '—',
      bookings: c?.bookings_total ?? 0,
      today: c?.bookings_today ?? 0,
    }
  })

  return [
    ...otaRows,
    {
      brand: 'line', name: 'LINE OA', propName: 'All properties',
      status: 'paused', sub: 'Webhook not set up',
      sync: 'Webhook · realtime (planned)',
      last: '—',
      bookings: status?.line_oa.bookings_total ?? 0,
      today: status?.line_oa.bookings_today ?? 0,
    },
    {
      brand: 'direct', name: 'sannstay.com · direct', propName: 'All properties',
      status: 'live',
      sync: 'Internal · realtime',
      last: 'realtime',
      bookings: status?.direct.bookings_total ?? 0,
      today: status?.direct.bookings_today ?? 0,
    },
  ]
}

// ── Channel row ────────────────────────────────────────────────────────
function ChannelRow({
  brand, name, propName, status, sub, sync, last, bookings, today, onSync,
}: ChannelRowData & { onSync: () => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '42px 1.5fr 1.5fr 1fr 0.8fr 0.8fr 110px', gap: 18, alignItems: 'center', padding: '14px 0', borderTop: '1px solid var(--sann-line-2)', minWidth: 720 }}>
      <BrandLogo brand={brand} />
      <div>
        <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{name}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{propName}</div>
        {sub && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-warning)', marginTop: 2 }}>{sub}</div>}
      </div>
      <div>
        <div className="sann-chip dot" style={{
          color: status === 'live' ? 'var(--sann-success)' : 'var(--sann-warning)',
          fontSize: 'var(--fs-caption)',
        }}>
          {status === 'live' ? 'Live' : 'Paused'}
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 5 }}>{sync}</div>
      </div>
      <div>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>{last}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>last sync</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 500 }}>{bookings}</div>
        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>total bookings</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 500, color: today > 0 ? 'var(--sann-terracotta)' : 'var(--sann-muted)' }}>{today}</div>
        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>today</div>
      </div>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button className="admin-icon-btn" style={{ width: 32, height: 32 }} onClick={onSync} title="Sync now">
          <RefreshIcon size={14} />
        </button>
        <a href="/admin/properties" className="admin-icon-btn" style={{ width: 32, height: 32, textDecoration: 'none' }} title="Edit URL">
          <PenIcon size={14} />
        </a>
      </div>
    </div>
  )
}

function BrandLogo({ brand }: { brand: ChannelRowData['brand'] }) {
  // The same marks as every other screen (lib/ota-brand).
  const SOURCE: Record<string, string> = { airbnb: 'airbnb', booking: 'booking_com', agoda: 'agoda', trip: 'trip_com', line: 'line_oa', direct: 'direct' }
  const b = otaBrand(SOURCE[brand] ?? 'direct')
  const s = { bg: b.color, char: b.mark }
  return (
    <div style={{ width: 38, height: 38, borderRadius: 10, background: s.bg, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--ff-sans)', fontWeight: 700, fontSize: 18 }}>
      {s.char}
    </div>
  )
}

// ── Live calendar (rooms × days) ──────────────────────────────────────
function ChannelCalendar({ calendar }: { calendar: CalendarData }) {
  const colW = 56
  const start = new Date(calendar.start)
  const days = Array.from({ length: calendar.days }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i)
    return d
  })
  const todayStr = new Date().toISOString().slice(0, 10)
  const todayCol = days.findIndex(d => d.toISOString().slice(0, 10) === todayStr)

  function offsetDays(d: string) {
    return Math.round((new Date(d).getTime() - start.getTime()) / 86_400_000)
  }

  return (
    <div className="sann-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>Live calendar · all channels</div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>Tap a booking to see the channel source</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {OTA_SEGMENTS.flatMap(g => g.sources).map(k => <SrcChip key={k} c={srcColor(k)} l={otaBrand(k).label} />)}
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <div style={{ display: 'inline-block', minWidth: '100%' }}>
          {/* Day header */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 0, paddingLeft: 180, marginBottom: 8 }}>
            {days.map((d, i) => (
              <div key={i} style={{ width: colW, textAlign: 'center', padding: '4px 0' }}>
                <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', textTransform: 'uppercase' }}>
                  {d.toLocaleDateString('en-US', { weekday: 'short' })}
                </div>
                <div style={{
                  fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)',
                  fontWeight: i === todayCol ? 600 : 400,
                  color: i === todayCol ? 'var(--sann-terracotta)' : 'var(--sann-ink)',
                }}>
                  {d.getDate()}
                </div>
              </div>
            ))}
          </div>

          {/* Rows */}
          <div style={{ position: 'relative' }}>
            {todayCol >= 0 && (
              <div style={{
                position: 'absolute',
                left: 180 + todayCol * colW + colW / 2,
                top: 0, bottom: 0,
                width: 1, background: 'var(--sann-terracotta)', opacity: .5, zIndex: 2,
              }} />
            )}

            {calendar.rooms.length === 0
              ? <div style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>No rooms configured for this property</div>
              : calendar.rooms.map((r, ri) => {
                const roomBookings = calendar.bookings.filter(b => b.room_id === r.id)
                return (
                  <div key={r.id} style={{ display: 'flex', alignItems: 'center', height: 54, borderTop: ri === 0 ? 'none' : '1px solid var(--sann-line-2)' }}>
                    <div style={{ width: 180, paddingRight: 14, flexShrink: 0 }}>
                      <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500 }}>Room {r.room_number}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textTransform: 'capitalize' }}>{r.type.replace('_', ' ')}</div>
                    </div>
                    <div style={{ flex: 1, position: 'relative', height: '100%' }}>
                      {days.map((_, di) => (
                        <div key={di} style={{ position: 'absolute', left: di * colW, top: 8, bottom: 8, width: colW, borderLeft: di === 0 ? 'none' : '1px dashed var(--sann-line-2)' }} />
                      ))}
                      {roomBookings.map((b) => {
                        const startOff = Math.max(0, offsetDays(b.check_in_date))
                        const endOff   = Math.min(calendar.days, offsetDays(b.check_out_date))
                        const span = Math.max(1, endOff - startOff)
                        const w = span * colW - 6
                        const color = srcColor(b.booking_source)
                        const name = guestDisplayName(b, b.booking_ref)
                        return (
                          <a
                            key={b.id}
                            href={`/admin/bookings/${b.id}`}
                            style={{
                              position: 'absolute',
                              left: startOff * colW + 3,
                              top: b.conflict ? 6 : 12,
                              width: w,
                              height: b.conflict ? 16 : 32,
                              background: color,
                              borderRadius: 6,
                              padding: '2px 8px',
                              display: 'flex', alignItems: 'center',
                              color: '#fff', fontSize: 'var(--fs-caption)', fontWeight: 500,
                              boxShadow: '0 2px 4px rgba(0,0,0,.08)',
                              border: b.conflict ? '1.5px solid #fff' : 'none',
                              outline: b.conflict ? '2px solid var(--sann-danger)' : 'none',
                              textDecoration: 'none',
                              cursor: 'pointer', zIndex: b.conflict ? 3 : 1,
                              overflow: 'hidden', whiteSpace: 'nowrap',
                            }}
                            title={`${name} · ${b.booking_source} · ${b.check_in_date} → ${b.check_out_date}`}
                          >
                            {b.conflict && <BellIcon size={11} color="#fff" />}
                            {name}
                          </a>
                        )
                      })}
                    </div>
                  </div>
                )
              })
            }
          </div>
        </div>
      </div>
    </div>
  )
}

function SrcChip({ c, l }: { c: string; l: string }) {
  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 10px', borderRadius: 999,
      background: c + '18', border: '1px solid ' + c + '40',
      fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)',
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: c }} />
      {l}
    </div>
  )
}
