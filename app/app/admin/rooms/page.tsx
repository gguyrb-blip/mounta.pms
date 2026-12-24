'use client'
// Rooms — occupancy view + self-service room configuration:
// create rooms/dorms, edit price/capacity/key-box codes, manage dorm beds,
// activate/deactivate, delete (blocked when bookings reference the room).
import { useModal } from '@/lib/use-modal'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useAdminProperty, AdminTopbar } from '../admin-shell'
import { guestDisplayName } from '@/lib/guest-name'
import { BedIcon } from '@/components/kiosk/icons'
import { roomLabel } from '@/lib/room-label'
import { BrandLoader } from '@/components/brand-loader'
import { ROOM_AMENITIES } from '@/lib/room-amenities'
import { SITE_HOST } from '@/lib/brand'

interface BedRow { id: string; bed_code: string; position: string; key_box_code: string | null }
interface RoomData {
  id: string
  room_number: string
  floor: number
  type: string
  capacity: number
  price_per_night: number
  active: boolean
  key_box_code: string | null
  key_box_number: string | null   // the number printed on the box (migration 055)
  ttlock_lock_id: number | string | null
  ota_allotment: number | null // dorm: beds the OTAs may sell (see migration 048)
  photos: string[] | null      // public storage paths shown on /book (migration 050)
  amenities: string[] | null   // amenity keys shown on /book
  bed_info: string | null      // guest-facing sleeping arrangement (shown on /book)
  description: string | null   // guest-facing blurb (shown on /book)
  beds: BedRow[]
  bookings?: BookingLite[]
}
interface BookingLite {
  id: string
  booking_ref: string
  check_in_date: string
  check_out_date: string
  status: string
  ota_guest_name: string | null
  guests?: { full_name: string } | null
}

const TYPE_LABEL: Record<string, string> = {
  private_queen: 'Private room · double bed',
  private_twin: 'Private room · twin beds',
  mixed_dorm: 'Mixed dorm (sold per bed)',
  female_dorm: 'Female dorm (sold per bed)',
  male_dorm: 'Male dorm (sold per bed)',
}
const isDormType = (t: string) => t === 'mixed_dorm' || t === 'female_dorm' || t === 'male_dorm'

function today() { return new Date().toISOString().slice(0, 10) }
function fmtDate(s: string) { return new Date(s).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) }

const inp: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--mt-line)',
  borderRadius: 8, fontSize: 'var(--fs-body)', fontFamily: 'inherit', background: 'var(--mt-bg)', color: 'var(--mt-ink)', boxSizing: 'border-box',
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--mt-muted)', marginBottom: 5 }}>{label}</div>
      {children}
    </div>
  )
}

// ── Photos shown to guests on sannstay.com/book ─────────────────────────
function RoomPhotos({ roomId }: { roomId: string }) {
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    fetch(`/api/admin/room-photos?room_id=${roomId}`)
      .then(r => r.json()).then(d => setPhotos(d.photos ?? [])).catch(() => {})
  }, [roomId])
  useEffect(() => { load() }, [load])

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setErr('')
    try {
      // One at a time: each upload appends to rooms.photos, and a parallel batch
      // would race on that column and lose entries.
      for (const file of Array.from(files)) {
        // Shrunk here, not only on the server: Vercel drops a request body
        // over 4.5 MB before the route runs. See lib/photo-shrink.
        const blob = await shrinkForUpload(file)
        if (tooBig(blob)) throw new Error(`${file.name}: ไฟล์ใหญ่เกินไป (เกิน 4 MB)`)
        const fd = new FormData()
        fd.append('file', blob, file.name); fd.append('room_id', roomId)
        const r = await fetch('/api/admin/room-photos', { method: 'POST', body: fd })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(`${file.name}: ${j.error || 'Upload failed'}`)
      }
      if (fileRef.current) fileRef.current.value = ''
      load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  async function remove(path: string) {
    if (!confirm('Delete this photo permanently?')) return
    setBusy(true); setErr('')
    try {
      const r = await fetch(`/api/admin/room-photos?room_id=${roomId}&path=${encodeURIComponent(path)}`, { method: 'DELETE' })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Delete failed')
      load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  async function move(i: number, dir: -1 | 1) {
    const next = [...photos]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setPhotos(next)
    await fetch('/api/admin/room-photos', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: roomId, photos: next.map(p => p.path) }),
    }).catch(() => {})
  }

  return (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
        Room photos (shown on the booking page)
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10 }}>
        The first photo is the cover guests see first · use the arrows to reorder
      </div>

      {err && <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 8, padding: '8px 11px', fontSize: 'var(--fs-caption)', marginBottom: 10 }}>{err}</div>}

      {photos.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8, marginBottom: 10 }}>
          {photos.map((ph, i) => (
            <div key={ph.path} style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: i === 0 ? '2px solid var(--mt-terracotta)' : '1px solid var(--mt-line)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.url} alt="" style={{ width: '100%', height: 78, objectFit: 'cover', display: 'block' }} />
              {i === 0 && (
                <span style={{ position: 'absolute', top: 4, left: 4, background: 'var(--mt-terracotta)', color: '#fff', fontSize: 'var(--fs-micro)', fontWeight: 700, borderRadius: 4, padding: '1px 5px' }}>Cover</span>
              )}
              <div style={{ display: 'flex', borderTop: '1px solid var(--mt-line)' }}>
                <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)}
                  style={{ flex: 1, border: 'none', background: '#fff', cursor: 'pointer', fontSize: 12, padding: '3px 0', opacity: i === 0 ? .3 : 1 }}>←</button>
                <button type="button" disabled={busy || i === photos.length - 1} onClick={() => move(i, 1)}
                  style={{ flex: 1, border: 'none', borderLeft: '1px solid var(--mt-line)', background: '#fff', cursor: 'pointer', fontSize: 12, padding: '3px 0', opacity: i === photos.length - 1 ? .3 : 1 }}>→</button>
                <button type="button" disabled={busy} onClick={() => remove(ph.path)}
                  style={{ flex: 1, border: 'none', borderLeft: '1px solid var(--mt-line)', background: '#fff', color: '#B91C1C', cursor: 'pointer', fontSize: 12, padding: '3px 0' }}>✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <input ref={fileRef} type="file" multiple accept="image/*" disabled={busy}
        onChange={e => void upload(e.target.files)} style={{ fontSize: 'var(--fs-caption)', width: '100%' }} />
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 5 }}>
        Select several at once · max 10 MB each{busy && ' · uploading…'}
      </div>
    </div>
  )
}

// ── Facilities & amenities ──────────────────────────────────────────────
function RoomAmenities({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const has = (k: string) => value.includes(k)
  const toggle = (k: string) => onChange(has(k) ? value.filter(x => x !== k) : [...value, k])
  return (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
        Amenities (shown on the booking page)
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10 }}>
        Tick only what this room really has · then press “Save” below
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))', gap: 6 }}>
        {ROOM_AMENITIES.map(a => (
          <button key={a.key} type="button" onClick={() => toggle(a.key)}
            style={{
              display: 'flex', alignItems: 'center', gap: 7, textAlign: 'left',
              padding: '7px 9px', borderRadius: 8, fontSize: 'var(--fs-caption)', cursor: 'pointer',
              border: has(a.key) ? '1.5px solid var(--mt-terracotta)' : '1px solid var(--mt-line)',
              background: has(a.key) ? '#EEF5FF' : '#fff',
              color: 'var(--mt-ink)',
            }}>
            <span>{a.icon}</span>
            <span style={{ flex: 1 }}>{a.th}</span>
            {has(a.key) && <span style={{ color: 'var(--mt-terracotta)', fontWeight: 700 }}>✓</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── OTA calendars for ONE room type ─────────────────────────────────────
// Booking.com gives each room type its own calendar connection ("10-Bed Male
// Dormitory Room", "Family Room with Private Bathroom", …), so the URLs belong
// on the room, not the property. Import closes only THIS room type's units.
const FEED_SOURCES: { key: string; label: string }[] = [
  { key: 'booking_com', label: 'Booking.com' },
  { key: 'airbnb', label: 'Airbnb' },
  { key: 'agoda', label: 'Agoda' },
  { key: 'trip_com', label: 'Trip.com' },
]

function RoomFeeds({ roomId, isDorm, bedCount, allotment, onSaveAllotment }: {
  roomId: string; isDorm: boolean; bedCount: number
  allotment: number | null; onSaveAllotment: (v: string) => Promise<void>
}) {
  const [exportUrl, setExportUrl] = useState('')
  const [feeds, setFeeds] = useState<Record<string, { url: string; last_sync_at: string | null }>>({})
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(() => {
    fetch(`/api/admin/room-feeds?room_id=${roomId}`)
      .then(r => r.json())
      .then(d => { setExportUrl(d.export_url ?? ''); setFeeds(d.feeds ?? {}) })
      .catch(() => {})
  }, [roomId])
  useEffect(() => { load() }, [load])

  async function saveFeed(source: string, url: string) {
    setMsg('')
    const r = await fetch('/api/admin/room-feeds', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: roomId, source, url }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setMsg(j.error || 'Save failed'); return }
    setMsg('Calendar saved'); load()
  }

  return (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
        OTA calendars (this room type only)
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10 }}>
        Booking.com keeps a separate calendar per room type — paste the link for <b>this room type</b> only
      </div>

      <Field label="Our calendar link (Export → paste into Booking.com)">
        <div style={{ display: 'flex', gap: 6 }}>
          <input readOnly value={exportUrl} style={{ ...inp, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }} />
          <button className="mt-btn secondary" style={{ padding: '6px 12px', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}
            onClick={() => { void navigator.clipboard.writeText(exportUrl); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
            {copied ? '✓ Copied' : 'Copy'}
          </button>
        </div>
      </Field>

      {isDorm && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 10, lineHeight: 1.6, background: 'var(--mt-bg-2)', border: '1px solid var(--mt-line)', borderRadius: 8, padding: '9px 11px' }}>
          ℹ <b>Dorms:</b> an imported dorm calendar <b>never blocks a bed</b>, because iCal cannot say WHICH bed was sold —
          the thing that actually prevents overselling is the <b>allotment below</b> · the Export link still works normally
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
        {FEED_SOURCES.map(s => (
          <Field key={s.key} label={`${s.label} — their calendar link (Import)`}>
            <input defaultValue={feeds[s.key]?.url ?? ''} placeholder="https://…ics"
              style={{ ...inp, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}
              onBlur={e => { if (e.target.value.trim() !== (feeds[s.key]?.url ?? '')) void saveFeed(s.key, e.target.value) }} />
          </Field>
        ))}
      </div>

      {/* Overbooking guard. iCal can only say open/closed, so without a reserve
          the OTA keeps selling its own allotment on top of our direct sales.
          Closing early by exactly the OTA's allotment removes the overlap. */}
      {isDorm && (
        <div style={{ marginTop: 14, background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: '12px 13px' }}>
          <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#92400E', marginBottom: 6 }}>
            🛡 Oversell guard (dorms)
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: '#92400E', lineHeight: 1.65, marginBottom: 10 }}>
            iCal can only tell an OTA &ldquo;full / not full&rdquo; — it cannot say how many beds are left,
            so without a guard the OTA will resell a bed we already sold direct.<br />
            Enter the <b>same number as the allotment in the OTA extranet</b>; we stop publishing availability once only that many beds remain.
          </div>
          <Field label={`OTA bed allotment (this room has ${bedCount} beds)`}>
            <input type="number" min="0" max={Math.max(0, bedCount - 1)}
              defaultValue={allotment ?? ''} placeholder="Blank = no guard (risk of overselling)"
              style={{ ...inp, background: '#fff' }}
              onBlur={e => { if (e.target.value !== String(allotment ?? '')) void onSaveAllotment(e.target.value) }} />
          </Field>
          <div style={{ fontSize: 'var(--fs-caption)', color: '#92400E', marginTop: 7, lineHeight: 1.6 }}>
            {allotment && allotment > 0
              ? <>Now: OTAs stop selling once {allotment} beds remain · <b>direct and website keep selling all {bedCount}</b></>
              : <>Now: no guard — availability closes only when every bed is full</>}
          </div>
        </div>
      )}

      {msg && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 8 }}>{msg}</div>}
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 8, lineHeight: 1.6 }}>
        Saved automatically as you edit · pull the real calendars from Channels → Sync
      </div>
    </div>
  )
}

// ── Room occupancy + config card ────────────────────────────────────────
function RoomCard({ room, onManage }: { room: RoomData; onManage: () => void }) {
  const now = today()
  const active = (room.bookings ?? []).filter(b =>
    b.check_in_date <= now && b.check_out_date > now && ['confirmed', 'checked_in'].includes(b.status))
  const upcoming = (room.bookings ?? []).filter(b =>
    b.check_in_date > now && ['confirmed', 'checked_in'].includes(b.status)).slice(0, 3)
  const isOccupied = active.length > 0
  const guestName = active[0] ? guestDisplayName(active[0]) : null

  return (
    <div className="mt-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, opacity: room.active ? 1 : .6 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, letterSpacing: '-.01em' }}>
            {isDormType(room.type) && room.room_number !== 'WHOLE' ? `🛏 ${room.room_number}` : roomLabel(room.room_number, 'th')}
            {!room.active && <span style={{ marginLeft: 8, fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 6, padding: '2px 7px' }}>Disabled</span>}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2 }}>
            Floor {room.floor} · {TYPE_LABEL[room.type] ?? room.type} · {isDormType(room.type) ? `${room.beds.length} beds` : `sleeps ${room.capacity}`}
          </div>
          {room.bed_info && (
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2 }}>🛏 {room.bed_info}</div>
          )}
        </div>
        <span className={`admin-pill ${isOccupied ? 'pill-checkin' : 'pill-available'}`}>
          {isOccupied ? 'Occupied' : 'Vacant'}
        </span>
      </div>

      {isOccupied && active[0] && (
        <div style={{ background: 'var(--mt-bg)', border: '1px solid var(--mt-line)', borderRadius: 10, padding: '12px 14px', display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--mt-terracotta)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 14, fontWeight: 700, flexShrink: 0 }}>
            {(guestName ?? 'G')[0].toUpperCase()}
          </div>
          <div>
            <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{guestName}</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>Departure {fmtDate(active[0].check_out_date)} · {active[0].booking_ref}</div>
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', marginBottom: 6 }}>Expected arrivals</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {upcoming.map(b => (
              <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-caption)', padding: '6px 0', borderBottom: '1px solid var(--mt-line)' }}>
                <span>{b.guests?.full_name || b.ota_guest_name || 'Guest'}</span>
                <span style={{ color: 'var(--mt-muted)' }}>{fmtDate(b.check_in_date)} → {fmtDate(b.check_out_date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid var(--mt-line)', paddingTop: 10 }}>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
          <strong style={{ color: 'var(--mt-ink)' }}>฿{Number(room.price_per_night).toLocaleString()}</strong>
          /night{isDormType(room.type) ? ' / bed' : ''}
          {room.key_box_code && <span style={{ marginLeft: 8 }}>· box <b style={{ fontFamily: 'var(--ff-mono)' }}>{room.key_box_code}</b></span>}
        </div>
        <button className="mt-btn secondary" style={{ padding: '6px 14px', fontSize: 'var(--fs-small)' }} onClick={onManage}>⚙ Manage</button>
      </div>
    </div>
  )
}

// ── Create / edit modal ─────────────────────────────────────────────────
function RoomModal({ propertyId, room, onClose, onSaved }: {
  propertyId: string
  room: RoomData | null   // null = create
  onClose: () => void
  onSaved: () => void
}) {
  const isNew = !room
  const [num, setNum] = useState(room?.room_number ?? '')
  const [floor, setFloor] = useState(String(room?.floor ?? 1))
  const [type, setType] = useState(room?.type ?? 'private_queen')
  const [capacity, setCapacity] = useState(String(room?.capacity ?? 2))
  const [price, setPrice] = useState(room?.price_per_night != null ? String(room.price_per_night) : '')
  const [boxCode, setBoxCode] = useState(room?.key_box_code ?? '')
  const [boxNumber, setBoxNumber] = useState(room?.key_box_number ?? '')
  const [lockId, setLockId] = useState(room?.ttlock_lock_id != null ? String(room.ttlock_lock_id) : '')
  const [bedInfo, setBedInfo] = useState(room?.bed_info ?? '')
  const [desc, setDesc] = useState(room?.description ?? '')
  const [amenities, setAmenities] = useState<string[]>(
    Array.isArray(room?.amenities) ? room!.amenities! : [])
  const [bedCount, setBedCount] = useState('10') // create-only, dorm
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const dorm = isDormType(type)

  async function call(method: string, body?: unknown, qs = '') {
    const r = await fetch(`/api/admin/rooms${qs}`, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Save failed')
    return j
  }

  async function save() {
    setErr(''); setSaving(true)
    try {
      if (isNew) {
        await call('POST', {
          property_id: propertyId, room_number: num, floor, type, capacity,
          price_per_night: price, key_box_code: boxCode, key_box_number: boxNumber, ttlock_lock_id: lockId,
          bed_info: bedInfo, description: desc, amenities,
          bed_count: dorm ? Number(bedCount) || 0 : 0,
        })
      } else {
        await call('PATCH', {
          id: room!.id, room_number: num, floor, type, capacity,
          price_per_night: price, key_box_code: boxCode, key_box_number: boxNumber, ttlock_lock_id: lockId,
          bed_info: bedInfo, description: desc, amenities,
        })
      }
      onSaved()
    } catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  async function toggleActive() {
    setErr(''); setSaving(true)
    try { await call('PATCH', { id: room!.id, active: !room!.active }); onSaved() }
    catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  async function removeRoom() {
    if (!confirm(`Delete "${room!.room_number}" permanently? (only rooms with no bookings attached can be deleted)`)) return
    setErr(''); setSaving(true)
    try { await call('DELETE', undefined, `?id=${room!.id}`); onSaved() }
    catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }

  async function addBed() {
    setErr(''); setSaving(true)
    try { await call('PATCH', { id: room!.id, add_beds: 1 }); onSaved() }
    catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }
  async function removeBed(bedId: string) {
    setErr(''); setSaving(true)
    try { await call('PATCH', { id: room!.id, remove_bed_id: bedId }); onSaved() }
    catch (e) { setErr((e as Error).message) } finally { setSaving(false) }
  }
  async function saveBedBox(bed: BedRow, code: string) {
    try { await call('PATCH', { id: room!.id, update_bed: { id: bed.id, key_box_code: code } }) }
    catch (e) { setErr((e as Error).message) }
  }

  // Only rendered while open, so the hook is always on.
  const modal = useModal(true, onClose)

  return (
    <div className="mt-dialog" {...modal} aria-label={isNew ? 'Add a room' : 'Edit room'} onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 100, padding: 20, overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 520, background: 'var(--mt-card)', borderRadius: 14, padding: 24, border: '1px solid var(--mt-line)', marginTop: 30, marginBottom: 30 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)' }}>{isNew ? 'Add a room' : `Edit · ${room!.room_number}`}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 'var(--fs-title)', cursor: 'pointer', color: 'var(--mt-muted)', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 16 }}>
          {isNew ? 'Create a new room or dorm for this property' : 'Room details · type · price · key box code · website copy'}
        </div>

        {err && <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '9px 12px', fontSize: 'var(--fs-small)', marginBottom: 12 }}>{err}</div>}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Name / room number *"><input style={inp} value={num} onChange={e => setNum(e.target.value)} placeholder="e.g. 13 or Dorm B" /></Field>
          <Field label="Floor"><input type="number" style={inp} value={floor} onChange={e => setFloor(e.target.value)} /></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Field label="Type">
            <select style={inp} value={type} onChange={e => setType(e.target.value)}>
              <option value="private_queen">Private room · double bed</option>
              <option value="private_twin">Private room · twin beds</option>
              <option value="mixed_dorm">Mixed dorm (sold per bed)</option>
              <option value="female_dorm">Female dorm (sold per bed)</option>
              <option value="male_dorm">Male dorm (sold per bed)</option>
            </select>
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <Field label={dorm ? 'Total capacity (guests)' : 'Sleeps up to (guests)'}>
            <input type="number" min="1" style={inp} value={capacity} onChange={e => setCapacity(e.target.value)} />
          </Field>
          <Field label={dorm ? 'Price ฿ / night / bed *' : 'Price ฿ / night *'}>
            <input type="number" min="0" step="50" style={inp} value={price} onChange={e => setPrice(e.target.value)} placeholder="e.g. 890" />
          </Field>
        </div>
        {!dorm && (
          <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {/* The number printed on the box in the corridor — not the room's
                name, which is prose and reads absurdly in "open key box no. …" */}
            <Field label="Key box number">
              <input style={inp} value={boxNumber} onChange={e => setBoxNumber(e.target.value)} placeholder="e.g. 111" />
            </Field>
            <Field label="Key box code (if any)">
              <input style={inp} value={boxCode} onChange={e => setBoxCode(e.target.value)} placeholder="e.g. 1300" />
            </Field>
          </div>
        )}
        {/* The guest's door code is issued on this lock; empty = the property's front-door lock (Settings). */}
        <div style={{ marginTop: 12 }}>
          <Field label="TTLock lock ID (room door · empty = use the property's front door)">
            <input style={inp} inputMode="numeric" value={lockId} onChange={e => setLockId(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 12345678" />
          </Field>
        </div>
        {isNew && dorm && (
          <div style={{ marginTop: 12 }}>
            <Field label="Number of beds (created automatically · odd = lower, even = upper)">
              <input type="number" min="1" max="50" style={inp} value={bedCount} onChange={e => setBedCount(e.target.value)} />
            </Field>
          </div>
        )}

        {/* Guest-facing copy — this is exactly what sannstay.com/book renders
            under the room name, so staff can rename/re-describe a room without
            a code change. */}
        <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
          <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>
            Shown on the booking website
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10 }}>
            {SITE_HOST}/book shows the <b>room name/number</b> plus these two fields · both may be left blank
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Bed details">
              <input style={inp} value={bedInfo} onChange={e => setBedInfo(e.target.value)}
                placeholder="e.g. 2 queen beds + 1 bunk bed · sleeps 6" />
            </Field>
            <Field label="Description">
              <textarea rows={3} style={{ ...inp, resize: 'vertical', lineHeight: 1.5 }}
                value={desc} onChange={e => setDesc(e.target.value)}
                placeholder="e.g. spacious third-floor room with en-suite bathroom, air-con, TV and a sofa — good for families" />
            </Field>
          </div>
        </div>

        {/* Beds editor (existing dorm) */}
        {!isNew && dorm && (
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>Beds ({room!.beds.length})</div>
              <button className="mt-btn secondary" style={{ padding: '4px 12px', fontSize: 'var(--fs-caption)' }} disabled={saving} onClick={addBed}>+ Add bed</button>
            </div>
            <div style={{ border: '1px solid var(--mt-line)', borderRadius: 10, overflow: 'hidden' }}>
              {room!.beds.map((b, i) => (
                <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderTop: i === 0 ? 'none' : '1px solid var(--mt-line)', fontSize: 'var(--fs-small)' }}>
                  <span style={{ fontFamily: 'var(--ff-mono)', fontWeight: 700, width: 28 }}>{b.bed_code}</span>
                  <span style={{ color: 'var(--mt-muted)', width: 34 }}>{b.position === 'upper' ? 'Upper' : 'Lower'}</span>
                  <input defaultValue={b.key_box_code ?? ''} placeholder="Box code"
                    onBlur={e => { if (e.target.value !== (b.key_box_code ?? '')) void saveBedBox(b, e.target.value) }}
                    style={{ ...inp, flex: 1, padding: '6px 10px', fontSize: 'var(--fs-small)', fontFamily: 'var(--ff-mono)' }} />
                  <button onClick={() => removeBed(b.id)} disabled={saving}
                    style={{ background: 'none', border: '1px solid var(--mt-line)', borderRadius: 7, color: '#B91C1C', cursor: 'pointer', padding: '4px 9px', fontSize: 'var(--fs-caption)' }}>Delete</button>
                </div>
              ))}
              {room!.beds.length === 0 && <div style={{ padding: 12, fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>No beds yet — press &quot;+ Add bed&quot;</div>}
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 6 }}>Key box code for each bed — saved automatically as you type</div>
          </div>
        )}

        {/* Photos need a room id to attach to, so they appear after the room exists. */}
        {!isNew && <RoomPhotos roomId={room!.id} />}

        <RoomAmenities value={amenities} onChange={setAmenities} />

        {!isNew && (
          <RoomFeeds roomId={room!.id} isDorm={dorm} bedCount={room!.beds.length}
            allotment={room!.ota_allotment}
            onSaveAllotment={async v => { await call('PATCH', { id: room!.id, ota_allotment: v }); onSaved() }} />
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--mt-line)', flexWrap: 'wrap' }}>
          <button className="mt-btn dark" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : isNew ? '✓ Create room' : '✓ Save'}
          </button>
          {!isNew && (
            <>
              <button className="mt-btn secondary" disabled={saving} onClick={toggleActive}>
                {room!.active ? '⏸ Disable' : '▶ Enable'}
              </button>
              <button disabled={saving} onClick={removeRoom}
                style={{ marginLeft: 'auto', background: 'none', border: '1px solid #FECACA', borderRadius: 10, color: '#B91C1C', cursor: 'pointer', padding: '8px 14px', fontSize: 'var(--fs-small)' }}>
                🗑 Delete room
              </button>
            </>
          )}
        </div>
        {!isNew && (
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 10 }}>
            Disable = the room disappears from the booking page and calendars, but its booking history stays · only rooms with no bookings attached can be deleted permanently
          </div>
        )}
      </div>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────────
export default function RoomsPage() {
  const { activeId, activeProperty } = useAdminProperty()
  const [rooms, setRooms] = useState<RoomData[]>([])
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [modal, setModal] = useState<'create' | RoomData | null>(null)

  // A failed load used to fall through to "No rooms yet", which reads as
  // "this property has no rooms" — the alarming version of "the query broke".
  // Surface the real reason instead.
  const load = useCallback(() => {
    if (!activeId) return
    setLoading(true); setLoadErr('')
    fetch(`/api/admin/rooms?property_id=${activeId}`)
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `Could not load rooms (HTTP ${r.status})`)
        setRooms(d.rooms ?? [])
      })
      .catch(e => setLoadErr((e as Error).message))
      .finally(() => setLoading(false))
  }, [activeId])
  useEffect(() => { load() }, [load])

  return (
    <>
      <AdminTopbar title="Rooms" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Rooms</h1>
            <div className="sub" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <BedIcon size={14} />
              {activeProperty?.name ?? '—'} · create and edit rooms yourself
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Link href="/admin/rooms/key-boxes" className="mt-btn">Key boxes</Link>
            <button className="mt-btn dark" onClick={() => setModal('create')}>+ Add room</button>
          </div>
        </div>

        {loading ? (
          <BrandLoader label="Loading rooms…" />
        ) : loadErr ? (
          <div className="admin-card" style={{ padding: 24, background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Could not load rooms</div>
            <div style={{ fontSize: 'var(--fs-small)', fontFamily: 'var(--ff-mono)', marginBottom: 10 }}>{loadErr}</div>
            {/does not exist/i.test(loadErr) && (
              <div style={{ fontSize: 'var(--fs-small)', color: '#7F1D1D' }}>
                A migration has not been run yet — open Supabase → SQL Editor and run the outstanding files in <code>supabase/migrations/</code> ·
                <b> nothing has been lost</b>, the rooms are all still there
              </div>
            )}
            <button className="mt-btn secondary" style={{ marginTop: 12, padding: '6px 14px', fontSize: 'var(--fs-small)' }} onClick={load}>Try again</button>
          </div>
        ) : rooms.length === 0 ? (
          <div className="admin-card" style={{ padding: 32, textAlign: 'center', color: 'var(--mt-muted)' }}>
            No rooms yet — press &quot;+ Add room&quot; to start
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
            {rooms.map(r => <RoomCard key={r.id} room={r} onManage={() => setModal(r)} />)}
          </div>
        )}
      </div>

      {modal && activeId && (
        <RoomModal
          propertyId={activeId}
          room={modal === 'create' ? null : modal}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load() }}
        />
      )}
    </>
  )
}
