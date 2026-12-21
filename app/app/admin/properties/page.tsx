'use client'
import { APP_URL } from '@/lib/app-url'
import React, { useEffect, useState, useCallback } from 'react'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'

interface PropertyFull {
  id: string
  name: string
  slug: string
  address: string | null
  phone: string | null
  property_type: 'hostel' | 'house'
  description: string | null
  airbnb_ical_url: string | null
  booking_com_ical_url: string | null
  agoda_ical_url: string | null
  trip_com_ical_url: string | null
  ical_last_sync_at: string | null
  base_price_per_night: number | null
}

interface SyncResult {
  source: string
  fetched: number
  inserted: number
  updated: number
  skipped: number
  errors: string[]
}

function fmtDateTime(s: string | null) {
  if (!s) return 'Never'
  return new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export default function PropertiesPage() {
  const { activeId } = useAdminProperty()
  const [properties, setProperties] = useState<PropertyFull[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Record<string, Partial<PropertyFull>>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [syncResults, setSyncResults] = useState<Record<string, SyncResult[]>>({})
  const [toast, setToast] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch('/api/admin/properties')
    const { properties } = await res.json()
    setProperties(properties ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  function setField(id: string, field: keyof PropertyFull, value: string | number | null) {
    setEditing(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))
  }

  function getValue(p: PropertyFull, field: keyof PropertyFull) {
    return editing[p.id]?.[field] ?? p[field] ?? ''
  }

  async function save(id: string) {
    if (!editing[id]) return
    setSavingId(id)
    await fetch('/api/admin/properties', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...editing[id] }),
    })
    setEditing(prev => { const next = { ...prev }; delete next[id]; return next })
    await load()
    setSavingId(null)
    showToast('✓ Saved')
  }

  async function sync(id: string) {
    setSyncingId(id)
    const res = await fetch('/api/admin/sync-ical', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ property_id: id }),
    })
    const json = await res.json()
    setSyncResults(prev => ({ ...prev, [id]: json.results ?? [] }))
    setSyncingId(null)
    await load()
    showToast('✓ Synced')
  }

  return (
    <>
      <AdminTopbar title="Properties" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Properties</h1>
            <div className="sub">Configure iCal sync with Airbnb, Booking.com, Agoda, Trip.com</div>
          </div>
        </div>

      {loading ? (
        <SannLoader />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {properties.map(p => {
            const dirty = !!editing[p.id]
            const isActive = p.id === activeId
            const results = syncResults[p.id] ?? []
            return (
              <div key={p.id} className="admin-card" style={{ borderColor: isActive ? 'var(--sann-terracotta)' : undefined, borderWidth: isActive ? 2 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <div>
                    <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>{p.name}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)', textTransform: 'uppercase', letterSpacing: '.08em' }}>
                      {p.property_type} · slug: {p.slug}
                    </div>
                  </div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                    Last synced: {fmtDateTime(p.ical_last_sync_at)}
                  </div>
                </div>
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 16 }}>{p.address}</div>

                {/* iCal URLs — property level, so a blocked night closes the
                    WHOLE property. A hostel's OTA calendars are per room type
                    and live on the room instead (Rooms → ⚙ จัดการ). */}
                {p.property_type === 'hostel' && (
                  <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', lineHeight: 1.6, marginBottom: 14 }}>
                    ⚠ หลายประเภทห้อง — ใส่ลิงก์ปฏิทินที่ <b>Rooms → ⚙ จัดการ</b> ของแต่ละห้อง ·
                    ช่องด้านล่างจะปิด<b>ทั้งที่พัก</b> ควรปล่อยว่าง
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
                  <Channel
                    label="Airbnb iCal URL"
                    hint="Hosting → Listings → Calendar → Availability → Export calendar"
                    value={String(getValue(p, 'airbnb_ical_url'))}
                    onChange={v => setField(p.id, 'airbnb_ical_url', v)}
                  />
                  <Channel
                    label="Booking.com iCal URL"
                    hint="Extranet → Property → iCal export"
                    value={String(getValue(p, 'booking_com_ical_url'))}
                    onChange={v => setField(p.id, 'booking_com_ical_url', v)}
                  />
                  <Channel
                    label="Agoda iCal URL"
                    hint="YCS → Connectivity → iCal"
                    value={String(getValue(p, 'agoda_ical_url'))}
                    onChange={v => setField(p.id, 'agoda_ical_url', v)}
                  />
                  <Channel
                    label="Trip.com iCal URL"
                    hint="Extranet (eBooking) → Calendar / Sync → iCal export"
                    value={String(getValue(p, 'trip_com_ical_url'))}
                    onChange={v => setField(p.id, 'trip_com_ical_url', v)}
                  />
                </div>

                {/* Export this calendar — paste into each OTA's "Import calendar" */}
                <div style={{ marginBottom: 16, padding: '12px 14px', background: 'var(--sann-bg-2)', borderRadius: 10, border: '1px solid var(--sann-line)' }}>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, marginBottom: 6 }}>
                    📤 Export URL — Import this on Airbnb / Booking.com / Agoda / Trip.com so they block your dates
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input readOnly
                      value={`${APP_URL}/api/ical/${p.id}.ics`}
                      onFocus={e => e.currentTarget.select()}
                      style={{ flex: 1, padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-caption)', background: 'var(--sann-card)', color: 'var(--sann-ink)', fontFamily: 'var(--ff-mono)' }} />
                    <button type="button" className="admin-btn secondary" style={{ whiteSpace: 'nowrap' }}
                      onClick={() => { navigator.clipboard.writeText(`${APP_URL}/api/ical/${p.id}.ics`); setToast('Copied export URL') }}>
                      Copy
                    </button>
                  </div>
                </div>

                {/* Base price */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
                  <div>
                    <div className="admin-label">Base price per night (฿)</div>
                    <input
                      type="number"
                      className="admin-input"
                      value={String(getValue(p, 'base_price_per_night'))}
                      onChange={e => setField(p.id, 'base_price_per_night', Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="admin-label">Phone</div>
                    <input
                      className="admin-input"
                      value={String(getValue(p, 'phone'))}
                      onChange={e => setField(p.id, 'phone', e.target.value)}
                    />
                  </div>
                </div>

                {/* Buttons */}
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    className="admin-btn primary"
                    onClick={() => save(p.id)}
                    disabled={!dirty || savingId === p.id}
                  >
                    {savingId === p.id ? 'Saving…' : 'Save changes'}
                  </button>
                  <button
                    className="admin-btn secondary"
                    onClick={() => sync(p.id)}
                    disabled={syncingId === p.id || (!p.airbnb_ical_url && !p.booking_com_ical_url && !p.agoda_ical_url)}
                  >
                    {syncingId === p.id ? '⟳ Syncing…' : '↻ Sync iCal now'}
                  </button>
                </div>

                {/* Sync results */}
                {results.length > 0 && (
                  <div style={{ marginTop: 16, padding: 14, background: '#FAF7F3', borderRadius: 10, border: '1px solid var(--sann-line)' }}>
                    <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 500, marginBottom: 8 }}>Last sync results:</div>
                    {results.map((r, i) => (
                      <div key={i} style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 4 }}>
                        <span style={{ textTransform: 'capitalize', fontWeight: 500, color: 'var(--sann-ink)' }}>{r.source.replace('_',' ')}</span>:
                        {' '}{r.fetched} events · {r.inserted} new · {r.updated} updated · {r.skipped} skipped
                        {r.errors.length > 0 && <span style={{ color: 'var(--sann-danger)' }}> · {r.errors.length} errors</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {toast && <div className="admin-toast">{toast}</div>}
      </div>
    </>
  )
}

function Channel({ label, hint, value, onChange }: {
  label: string
  hint: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div>
      <div className="admin-label">{label}</div>
      <input
        className="admin-input"
        placeholder="https://..."
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}
      />
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>{hint}</div>
    </div>
  )
}
