'use client'
import { APP_URL } from '@/lib/app-url'
import React, { useCallback, useEffect, useState } from 'react'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { BrandLoader } from '@/components/brand-loader'
import { SasaniCard } from './sasani-card'
import { GuestNoticesCard } from './guest-notices-card'
import { CompanyCard } from './company-card'
import { otaBrand } from '@/lib/ota-brand'

type ChannelKey = 'direct' | 'walk_in' | 'airbnb' | 'booking_com' | 'agoda' | 'trip_com' | 'line_oa' | 'travel_agent'

interface PropertyFull {
  id: string
  name: string
  slug: string
  address: string | null
  phone: string | null
  wifi_name: string | null
  wifi_password: string | null
  lockbox_code: string | null
  ttlock_lock_id: string | number | null
  property_type: string
  description: string | null
  base_price_per_night: number | null
  channel_prices: Partial<Record<ChannelKey, number>> | null
  airbnb_ical_url: string | null
  booking_com_ical_url: string | null
  agoda_ical_url: string | null
  trip_com_ical_url: string | null
  line_id: string | null
  email: string | null
  website: string | null
  instagram: string | null
  check_in_time: string | null
  check_out_time: string | null
  quiet_hours_from: string | null
  quiet_hours_to: string | null
}

const CHANNEL_META: { key: ChannelKey; label: string; color: string; note: string }[] = [
  { key: 'direct',       label: 'Direct (website)',    color: otaBrand('direct').color, note: 'Your own website / inquiries' },
  { key: 'walk_in',      label: 'Walk-in',             color: otaBrand('walk_in').color, note: 'Guests showing up without booking' },
  { key: 'airbnb',       label: 'Airbnb',              color: otaBrand('airbnb').color, note: 'Airbnb takes ~3%' },
  { key: 'booking_com',  label: 'Booking.com',         color: otaBrand('booking_com').color, note: 'Booking.com takes ~15%' },
  { key: 'agoda',        label: 'Agoda',               color: otaBrand('agoda').color, note: 'Agoda takes ~15–20%' },
  { key: 'trip_com',     label: 'Trip.com',            color: otaBrand('trip_com').color, note: 'Trip.com takes ~15–18%' },
  { key: 'line_oa',      label: 'LINE OA',             color: otaBrand('line_oa').color, note: 'Direct chat bookings' },
  { key: 'travel_agent', label: 'Travel Agent (net)',  color: otaBrand('travel_agent').color, note: 'Net rate after TA commission' },
]

/** What /api/cron/expire-door-codes reports back. */
interface DoorCodes {
  ready?: boolean
  ttlock?: string
  cron_secret?: string
  days?: number
  cutoff?: string
  eligible_total?: number
  examined?: number
  would_delete?: number
  deleted?: number
  failed?: number
  remaining?: number
  dry?: boolean
  stopped_early?: boolean
  results?: { ref: string; check_out: string; status: string; ok: boolean; error?: string }[]
  error?: string
}

export default function SettingsPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [prop, setProp] = useState<PropertyFull | null>(null)
  const [loading, setLoading] = useState(true)
  // Door-code cleanup. The switches it needs live in environment variables, so
  // whether it can run at all is something only the server can answer — asked
  // here rather than left to whoever remembers to open an API URL by hand.
  const [doors, setDoors] = useState<DoorCodes | null>(null)
  const [doorBusy, setDoorBusy] = useState<'' | 'preview' | 'run'>('')
  const [doorErr, setDoorErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [icalCopied, setIcalCopied] = useState(false)
  // Always the public domain (lib/app-url), never the address this page was
  // opened on: Agoda refused the *.vercel.app link an admin opened there gave.
  const icalExportUrl = activeId ? `${APP_URL}/api/ical/${activeId}.ics` : ''
  function copyIcal() { if (!icalExportUrl) return; navigator.clipboard.writeText(icalExportUrl); setIcalCopied(true); setTimeout(() => setIcalCopied(false), 1500) }

  useEffect(() => {
    if (!activeId) return
    setLoading(true)
    fetch(`/api/admin/properties?property_id=${activeId}`)
      .then(r => r.json())
      .then(d => { setProp(d.property ?? null); setLoading(false) })
      .catch(() => setLoading(false))
  }, [activeId])

  // A plain GET is always a preview, server-side — so loading this panel can
  // never be the thing that deletes a passcode.
  const loadDoors = useCallback(async () => {
    setDoorBusy('preview'); setDoorErr('')
    try {
      const r = await fetch('/api/cron/expire-door-codes')
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `โหลดไม่สำเร็จ (HTTP ${r.status})`)
      setDoors(j)
    } catch (e) { setDoorErr((e as Error).message) } finally { setDoorBusy('') }
  }, [])
  useEffect(() => { void loadDoors() }, [loadDoors])

  async function runDoors() {
    const n = doors?.eligible_total ?? 0
    if (!confirm(
      `ลบรหัสประตูของการจองที่จบไปแล้วเกิน ${doors?.days ?? 3} วัน\n\n`
      + `รอลบอยู่ ${n} รายการ · รอบนี้ลบได้สูงสุด 100\n\n`
      + 'ลบจริงบนล็อก ย้อนกลับไม่ได้ — ดำเนินการต่อ?',
    )) return
    setDoorBusy('run'); setDoorErr('')
    try {
      const r = await fetch('/api/cron/expire-door-codes?limit=100', { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `ลบไม่สำเร็จ (HTTP ${r.status})`)
      setDoors(j)
    } catch (e) { setDoorErr((e as Error).message) } finally { setDoorBusy('') }
  }

  async function handleSave() {
    if (!prop) return
    setSaving(true)
    await fetch('/api/admin/properties', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...prop, id: prop.id }),
    })
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  function update(key: keyof PropertyFull, value: string | number | null) {
    setProp(prev => prev ? { ...prev, [key]: value } : prev)
  }

  function updateChannelPrice(channel: ChannelKey, value: string) {
    setProp(prev => {
      if (!prev) return prev
      const cp = { ...(prev.channel_prices ?? {}) }
      const n = value === '' ? null : Number(value)
      if (n == null || isNaN(n)) delete cp[channel]
      else                       cp[channel] = n
      return { ...prev, channel_prices: cp }
    })
  }

  if (loading) return (
    <>
      <AdminTopbar title="Settings" />
      <div className="admin-content">
        <BrandLoader />
      </div>
    </>
  )

  return (
    <>
      <AdminTopbar title="Settings" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Settings</h1>
            <div className="sub">Property info, contact details, pricing</div>
          </div>
        </div>

        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Property info */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 14, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>Property info</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { label: 'Property name', key: 'name' as const, type: 'text' },
                { label: 'Address', key: 'address' as const, type: 'text' },
                { label: 'Phone', key: 'phone' as const, type: 'tel' },
                { label: 'WiFi name', key: 'wifi_name' as const, type: 'text' },
                { label: 'WiFi password (shown to guests on the check-in page)', key: 'wifi_password' as const, type: 'text' },
                { label: 'Lockbox code (front-door key box · change anytime for security)', key: 'lockbox_code' as const, type: 'text' },
                { label: 'TTLock lock ID (front door · used when a room has no lock of its own)', key: 'ttlock_lock_id' as const, type: 'text' },
                { label: 'Description', key: 'description' as const, type: 'textarea' },
              ].map(f => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{f.label}</span>
                  {f.type === 'textarea' ? (
                    <textarea
                      value={(prop?.[f.key] as string) ?? ''}
                      onChange={e => update(f.key, e.target.value || null)}
                      rows={3}
                      style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', resize: 'vertical' }}
                    />
                  ) : (
                    <input
                      type={f.type}
                      value={(prop?.[f.key] as string) ?? ''}
                      onChange={e => update(f.key, e.target.value || null)}
                      style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)' }}
                    />
                  )}
                </label>
              ))}
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>Base price per night (฿)</span>
                <input
                  type="number"
                  value={prop?.base_price_per_night ?? ''}
                  onChange={e => update('base_price_per_night', e.target.value ? Number(e.target.value) : null)}
                  style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', maxWidth: 160 }}
                />
              </label>
            </div>
          </div>

          {/* Channel pricing */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 6, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>
              Channel pricing · per night
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14, lineHeight: 1.5 }}>
              Set different rates for each channel because of commissions & market positioning.
              Empty = use Base price ({prop?.base_price_per_night ? `฿${prop.base_price_per_night.toLocaleString()}` : 'not set'}).
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {CHANNEL_META.map(c => {
                const current = prop?.channel_prices?.[c.key]
                const base = prop?.base_price_per_night ?? 0
                const effective = current ?? base
                const diff = base > 0 ? Math.round(((effective - base) / base) * 100) : 0
                return (
                  <div key={c.key} className="chan-row" style={{
                    display: 'grid',
                    gridTemplateColumns: '160px 1fr 110px 80px',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--mt-bg-2)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 8, height: 8, borderRadius: 2, background: c.color, flexShrink: 0 }} />
                      <div>
                        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{c.label}</div>
                      </div>
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{c.note}</div>
                    <input
                      type="number"
                      value={current ?? ''}
                      placeholder={String(base)}
                      onChange={e => updateChannelPrice(c.key, e.target.value)}
                      style={{ padding: '7px 10px', border: '1px solid var(--mt-line)', borderRadius: 6, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)', textAlign: 'right' }}
                    />
                    <div style={{ fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', textAlign: 'right',
                      color: diff > 0 ? '#16A34A' : diff < 0 ? '#B91C1C' : 'var(--mt-muted)' }}>
                      {current == null ? '(base)' : (diff === 0 ? '=base' : (diff > 0 ? '+' : '') + diff + '%')}
                    </div>
                  </div>
                )
              })}
            </div>
            <div style={{ marginTop: 10, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontStyle: 'italic' }}>
              💡 Tip: For Booking.com (~15% commission), set rate higher to net the same. <br />
              For TA, enter the <strong>net rate</strong> (after commission).
            </div>
          </div>

          {/* Brand contact channels */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 14, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>Contact channels (shown to guests)</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { label: 'LINE OA', key: 'line_id' as const, placeholder: '@yourhotel' },
                { label: 'Email', key: 'email' as const, placeholder: 'hello@example.com' },
                { label: 'Website', key: 'website' as const, placeholder: 'yourhotel.com' },
                { label: 'Instagram', key: 'instagram' as const, placeholder: '@yourhotel' },
              ].map(f => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{f.label}</span>
                  <input
                    type="text"
                    value={(prop?.[f.key] as string) ?? ''}
                    onChange={e => update(f.key, e.target.value || null)}
                    placeholder={f.placeholder}
                    style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)' }}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* House rules timing */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 14, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>House rules · timing</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {[
                { label: 'Check-in time', key: 'check_in_time' as const, placeholder: '15:00' },
                { label: 'Check-out time', key: 'check_out_time' as const, placeholder: '12:00' },
                { label: 'Quiet hours from', key: 'quiet_hours_from' as const, placeholder: '22:00' },
                { label: 'Quiet hours to', key: 'quiet_hours_to' as const, placeholder: '08:00' },
              ].map(f => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{f.label}</span>
                  <input
                    type="text"
                    value={(prop?.[f.key] as string) ?? ''}
                    onChange={e => update(f.key, e.target.value || null)}
                    placeholder={f.placeholder}
                    style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-body)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)' }}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* iCal URLs */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 14, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>iCal / OTA URLs</div>
            {/* A property-level feed closes the WHOLE property for a blocked
                night. Correct for a whole-house rental, wrong for a hostel where
                the OTA lists each room type separately — those belong on the
                room (Rooms → ⚙ จัดการ), or a sold-out dorm shuts every room. */}
            {prop?.property_type === 'hostel' && (
              <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', lineHeight: 1.6, marginBottom: 14 }}>
                ⚠ ที่พักนี้มีหลายประเภทห้อง — ให้ใส่ลิงก์ปฏิทินที่ <b>Rooms → ⚙ จัดการ</b> ของแต่ละห้องแทน<br />
                ช่องด้านล่างนี้จะ<b>ปิดทั้งที่พัก</b>เมื่อ OTA บล็อกวันไหน (Dorm เต็ม = ปิดห้องอื่นด้วย) — <b>ปล่อยว่างไว้</b>
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { label: 'Airbnb iCal URL', key: 'airbnb_ical_url' as const },
                { label: 'Booking.com iCal URL', key: 'booking_com_ical_url' as const },
                { label: 'Agoda iCal URL', key: 'agoda_ical_url' as const },
                { label: 'Trip.com iCal URL', key: 'trip_com_ical_url' as const },
              ].map(f => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{f.label}</span>
                  <input
                    type="url"
                    value={(prop?.[f.key] as string) ?? ''}
                    onChange={e => update(f.key, e.target.value || null)}
                    placeholder="https://…"
                    style={{ padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-caption)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)' }}
                  />
                </label>
              ))}
            </div>
            {activeId && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>
                  {prop?.property_type === 'hostel'
                    ? '📤 Whole-property export URL — blocks EVERY room type. Use the per-room URL in Rooms instead.'
                    : '📤 Your calendar export URL — paste into each OTA to block dates when booked elsewhere'}
                </span>
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <input readOnly value={icalExportUrl} onFocus={e => e.currentTarget.select()}
                    style={{ flex: 1, padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-caption)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)' }} />
                  <button type="button" className="mt-btn secondary" onClick={copyIcal} style={{ fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}>{icalCopied ? '✓ Copied' : 'Copy'}</button>
                </div>
              </div>
            )}
          </div>

          {/* Door codes — TTLock cleanup. Company-wide, not per property: one
              TTLock account owns both buildings' locks. */}
          <div className="mt-card" style={{ padding: '20px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 4, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>
              รหัสประตู (TTLock)
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14, lineHeight: 1.6 }}>
              ทุกการเข้าพักสร้างรหัสไว้บนล็อก รหัสหมดอายุเองตอนเช็คเอาต์ แต่ยังค้างอยู่ในลิสต์ของแอป TTLock —
              ระบบจะลบให้อัตโนมัติทุกคืน (ตี 2) เมื่อการจองจบไปแล้วเกิน {doors?.days ?? 3} วัน · <b>ใช้กับทั้ง 2 สาขา</b>
            </div>

            {doorErr && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{doorErr}</div>
            )}

            {doors && (
              <>
                {/* The one line that answers "is this on?" */}
                <div style={{
                  display: 'inline-flex', alignItems: 'center', gap: 7, marginBottom: 12,
                  background: doors.ready ? '#ECFDF3' : '#FFFBEB',
                  border: `1px solid ${doors.ready ? '#A7F3D0' : '#FDE68A'}`,
                  color: doors.ready ? '#067647' : '#B45309',
                  borderRadius: 9, padding: '7px 12px', fontSize: 'var(--fs-small)', fontWeight: 700,
                }}>
                  {doors.ready ? '✓ พร้อมใช้งาน' : '⚠ ยังใช้งานไม่ได้'}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 'var(--fs-caption)', marginBottom: 14 }}>
                  <Line label="TTLock" value={doors.ttlock ?? '—'} ok={doors.ttlock?.startsWith('on')} />
                  <Line label="CRON_SECRET" value={doors.cron_secret ?? '—'} ok={doors.cron_secret?.startsWith('set')} />
                </div>

                <div style={{ background: 'var(--mt-bg)', border: '1px solid var(--mt-line)', borderRadius: 10, padding: '12px 14px', fontSize: 'var(--fs-small)', marginBottom: 14 }}>
                  รอลบอยู่ <b style={{ fontSize: 'var(--fs-heading)', fontFamily: 'var(--ff-mono)', color: doors.eligible_total ? 'var(--mt-terracotta)' : 'var(--mt-ink)' }}>{doors.eligible_total ?? 0}</b> รายการ
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 3 }}>
                    การจองที่เช็คเอาต์ก่อน {doors.cutoff ?? '—'} · แขกที่ยังพักอยู่ไม่ถูกแตะ
                  </div>
                  {!doors.dry && (doors.examined ?? 0) > 0 && (
                    <div style={{ fontSize: 'var(--fs-caption)', marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--mt-line)' }}>
                      รอบล่าสุด: ลบสำเร็จ <b style={{ color: '#067647' }}>{doors.deleted ?? 0}</b>
                      {(doors.failed ?? 0) > 0 && <> · ไม่สำเร็จ <b style={{ color: '#B91C1C' }}>{doors.failed}</b> (จะลองใหม่คืนถัดไป)</>}
                      {doors.stopped_early && <> · หยุดตามเวลา เหลือไว้รอบหน้า</>}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="mt-btn secondary" onClick={() => void loadDoors()} disabled={!!doorBusy} style={{ fontSize: 'var(--fs-caption)' }}>
                    {doorBusy === 'preview' ? 'กำลังตรวจ…' : '↻ ตรวจดูอีกครั้ง'}
                  </button>
                  <button type="button" className="mt-btn" onClick={() => void runDoors()}
                    disabled={!!doorBusy || !doors.ready || !(doors.eligible_total ?? 0)}
                    style={{ fontSize: 'var(--fs-caption)', opacity: (!doors.ready || !(doors.eligible_total ?? 0)) ? .45 : 1 }}
                    title={!doors.ready ? 'ตั้งค่าให้ครบก่อน' : undefined}>
                    {doorBusy === 'run' ? 'กำลังลบ…' : '🗑 ลบเลย (สูงสุด 100)'}
                  </button>
                </div>

                {/* What the lock actually said. Without this a run that fails
                    89 times out of 90 reports only the count, and the reason —
                    which TTLock did give us — stays in a JSON field nobody
                    reads. */}
                {!doors.dry && (doors.failed ?? 0) > 0 && (
                  <div style={{ marginTop: 12, background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: '12px 14px' }}>
                    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#B91C1C', marginBottom: 6 }}>
                      ล็อกตอบกลับว่าลบไม่ได้ — {doors.failed} รายการ
                    </div>
                    {(() => {
                      // One line per distinct message: ninety copies of the same
                      // error is one fact, not ninety.
                      const byErr = new Map<string, number>()
                      for (const r of doors.results ?? []) {
                        if (r.ok) continue
                        const k = r.error || '(ไม่มีข้อความ)'
                        byErr.set(k, (byErr.get(k) ?? 0) + 1)
                      }
                      return [...byErr.entries()].sort((a, b) => b[1] - a[1]).map(([msg, n]) => (
                        <div key={msg} style={{ fontSize: 'var(--fs-caption)', color: '#7F1D1D', fontFamily: 'var(--ff-mono)', marginTop: 3, lineHeight: 1.5 }}>
                          <b>{n}×</b> {msg}
                        </div>
                      ))
                    })()}
                  </div>
                )}

                {/* What would go, so a preview is actually a preview. */}
                {doors.dry && (doors.results?.length ?? 0) > 0 && (
                  <details style={{ marginTop: 12 }}>
                    <summary style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', cursor: 'pointer' }}>
                      ดูรายการที่จะถูกลบ ({doors.results!.length} รายการแรก)
                    </summary>
                    <div style={{ marginTop: 8, maxHeight: 220, overflowY: 'auto', fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)' }}>
                      {/* flexWrap: the two minWidths take 238 of the 301px
                          inside this box on a phone, leaving the status 43px —
                          enough to split "checked_out" over three lines. The
                          row wraps instead, so the status drops down whole. */}
                      {doors.results!.map(r => (
                        <div key={r.ref} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, padding: '3px 0', color: 'var(--mt-muted)' }}>
                          <span style={{ minWidth: 150, color: 'var(--mt-ink)' }}>{r.ref}</span>
                          <span style={{ minWidth: 88 }}>{r.check_out}</span>
                          <span style={{ whiteSpace: 'nowrap' }}>{r.status}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </>
            )}
            {!doors && !doorErr && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>กำลังตรวจสถานะ…</div>}
          </div>

          {/* Company on tax invoices — saves on its own (see company-card). */}
          <CompanyCard />

          {/* Sasani — saves on its own (see sasani-card). */}
          <SasaniCard propertyId={activeId} />

          {/* Stay Pass pop-ups — save on their own (see guest-notices-card). */}
          <GuestNoticesCard propertyId={activeId} />

          {/* System info */}
          <div className="mt-card" style={{ padding: '16px 24px' }}>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 10, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>System</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
              <div>Property ID: <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--mt-ink)' }}>{activeId ?? '—'}</span></div>
              <div>Slug: <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--mt-ink)' }}>{prop?.slug ?? '—'}</span></div>
              <div>Type: <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--mt-ink)' }}>{prop?.property_type ?? '—'}</span></div>
            </div>
          </div>

          {/* Save button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <button className="mt-btn" onClick={handleSave} disabled={saving} style={{ opacity: saving ? .6 : 1 }}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {saved && <span style={{ fontSize: 'var(--fs-caption)', color: '#16A34A', fontWeight: 600 }}>✓ Saved!</span>}
          </div>
        </div>
      </div>
    </>
  )
}

/** One status line: what the server reports, and whether it is good news. */
function Line({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
      <span style={{ color: 'var(--mt-muted)', minWidth: 104, fontWeight: 600 }}>{label}</span>
      <span style={{ color: ok ? '#067647' : '#B45309', fontWeight: 600 }}>{ok ? '✓' : '⚠'}</span>
      <span style={{ color: 'var(--mt-ink)' }}>{value}</span>
    </div>
  )
}
