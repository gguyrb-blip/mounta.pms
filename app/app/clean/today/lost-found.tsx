'use client'
// Lost & Found on the housekeeper's round.
//
// She is the one who finds things, standing in the room holding the thing, so
// this is the end that has to be quick: a photo and four short answers, big
// targets, no scrolling. Everything else about the record — matching it to a
// booking, deciding when to throw it out — is the desk's and lives in
// /admin/lost-found.
//
// She can also press "มารับแล้ว", because the owner was explicit that handing
// a charger back at the gate should not need a manager. She cannot delete: the
// record is what protects her when a guest says they left a watch.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import { STALE_DAYS } from '@/lib/lost-found'


const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const thDate = (d: string) =>
  new Date(`${d}T00:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })

export function LostFoundCard({ properties, defaultProperty }: {
  properties: { id: string; name: string }[]
  defaultProperty: string | null
}) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<any[] | null>(null)

  const load = useCallback(() => {
    fetch('/api/clean/lost-found?status=stored')
      .then(r => r.json())
      .then(d => setItems(d.error ? [] : d.items))
      .catch(() => setItems([]))
  }, [])
  useEffect(() => { load() }, [load])

  const stored = items?.length ?? 0

  return (
    <>
      <div style={{
        border: '1px solid var(--sann-line)', borderRadius: 14, padding: 14,
        background: '#fff', marginTop: 14,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 'var(--fs-body)', fontWeight: 700, color: '#3A322C' }}>🧳 Lost &amp; Found</span>
          {stored > 0 && (
            <span style={{
              fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '1px 7px', borderRadius: 5,
              background: '#F6E9D4', color: '#845D1E',
            }}>เก็บไว้ {stored} ชิ้น</span>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" onClick={() => setOpen(true)} style={{
            minHeight: 40, padding: '0 16px', borderRadius: 999, border: 0, cursor: 'pointer',
            background: 'var(--sann-terracotta)', color: '#fff', font: 'inherit',
            fontSize: 'var(--fs-small)', fontWeight: 700,
          }}>+ บันทึกของที่พบ</button>
        </div>

        {items && items.length > 0 && (
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.slice(0, 6).map(r => <Row key={r.id} r={r} onChanged={load} />)}
            {items.length > 6 && (
              <div style={{ fontSize: 'var(--fs-caption)', color: '#8B8178' }}>และอีก {items.length - 6} ชิ้น</div>
            )}
          </div>
        )}
      </div>

      {open && (
        <AddSheet
          properties={properties}
          defaultProperty={defaultProperty}
          onClose={() => setOpen(false)}
          onDone={() => { setOpen(false); load() }}
        />
      )}
    </>
  )
}

function Row({ r, onChanged }: { r: any; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  async function claim() {
    if (!window.confirm(`ยืนยันว่ามีคนมารับ "${r.item}" ไปแล้ว?`)) return
    setBusy(true)
    await fetch('/api/clean/lost-found', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: r.id, status: 'claimed' }),
    }).catch(() => null)
    setBusy(false)
    onChanged()
  }
  return (
    <div style={{
      display: 'flex', gap: 10, alignItems: 'center',
      borderTop: '1px solid var(--sann-line)', paddingTop: 8,
    }}>
      {r.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.photo} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
      ) : (
        <span aria-hidden style={{
          width: 40, height: 40, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center',
          background: 'var(--sann-bg-2, #F2ECE4)', fontSize: 16,
        }}>🧳</span>
      )}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 'var(--fs-small)', fontWeight: 600, color: '#3A322C' }}>{r.item}</span>
        <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: '#8B8178' }}>
          {[r.found_place, r.stored_at ? `เก็บที่ ${r.stored_at}` : null, thDate(r.found_on)].filter(Boolean).join(' · ')}
          {r.days_held >= STALE_DAYS && <b style={{ color: '#845D1E' }}> · ค้าง {r.days_held} วัน</b>}
        </span>
      </span>
      <button type="button" disabled={busy} onClick={() => void claim()} style={{
        minHeight: 36, padding: '0 12px', borderRadius: 999, flexShrink: 0, cursor: 'pointer',
        border: '1px solid var(--sann-line)', background: '#fff', font: 'inherit',
        fontSize: 'var(--fs-caption)', fontWeight: 600, color: '#3A322C', opacity: busy ? .5 : 1,
      }}>มารับแล้ว</button>
    </div>
  )
}

function AddSheet({ properties, defaultProperty, onClose, onDone }: {
  properties: { id: string; name: string }[]
  defaultProperty: string | null
  onClose: () => void; onDone: () => void
}) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [f, setF] = useState({
    property_id: defaultProperty ?? properties[0]?.id ?? '',
    item: '', found_place: '', stored_at: '',
  })

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setErr(null)
    try {
      // The reason the housekeeper could not attach a laundry bill in October:
      // Vercel refuses a body over 4.5 MB and a phone photo is routinely eight.
      const blob = await shrinkForUpload(file)
      if (tooBig(blob)) { setErr('รูปใหญ่เกินไป ลองถ่ายใหม่อีกครั้ง'); return }
      setPhoto({ blob, url: URL.createObjectURL(blob) })
    } catch { setErr('อ่านรูปไม่สำเร็จ') }
  }

  async function save() {
    if (!f.item.trim()) { setErr('ใส่ชื่อของก่อนครับ'); return }
    if (!f.property_id) { setErr('เลือกสาขาก่อนครับ'); return }
    setBusy(true); setErr(null)
    const fd = new FormData()
    fd.append('property_id', f.property_id)
    fd.append('item', f.item.trim())
    if (f.found_place.trim()) fd.append('found_place', f.found_place.trim())
    if (f.stored_at.trim()) fd.append('stored_at', f.stored_at.trim())
    fd.append('found_on', today())
    if (photo) fd.append('photo', photo.blob, 'photo.jpg')
    const r = await fetch('/api/clean/lost-found', { method: 'POST', body: fd })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) { setErr(d.error ?? 'บันทึกไม่สำเร็จ'); return }
    onDone()
  }

  if (!mounted) return null

  const field: React.CSSProperties = {
    width: '100%', minHeight: 48, padding: '0 14px', borderRadius: 12, boxSizing: 'border-box',
    border: '1px solid var(--sann-line)', background: '#fff', color: '#3A322C',
    font: 'inherit', fontSize: 'var(--fs-body)',
  }
  const label: React.CSSProperties = {
    display: 'block', fontSize: 'var(--fs-caption)', color: '#8B8178', marginBottom: 4,
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="บันทึกของที่พบ" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(27,23,20,.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 460, maxHeight: '90dvh', overflowY: 'auto', background: 'var(--sann-bg, #FAF7F3)',
        borderRadius: '24px 24px 0 0', padding: '20px 18px calc(24px + env(safe-area-inset-bottom, 0px))',
        display: 'grid', gap: 12,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 'var(--fs-title)', fontWeight: 800, color: '#3A322C' }}>บันทึกของที่พบ</div>
          <button type="button" onClick={onClose} aria-label="ปิด" style={{
            width: 44, height: 44, borderRadius: 22, border: 0, background: '#fff', cursor: 'pointer', fontSize: 18,
          }}>✕</button>
        </div>

        {properties.length > 1 && (
          <label><span style={label}>สาขา</span>
            <select style={field} value={f.property_id} onChange={e => setF(s => ({ ...s, property_id: e.target.value }))}>
              {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}

        <label><span style={label}>ของอะไร</span>
          <input style={field} autoFocus value={f.item} inputMode="text"
            onChange={e => setF(s => ({ ...s, item: e.target.value }))} placeholder="เช่น สายชาร์จสีขาว" />
        </label>
        <label><span style={label}>เจอที่ไหน</span>
          <input style={field} value={f.found_place}
            onChange={e => setF(s => ({ ...s, found_place: e.target.value }))} placeholder="เช่น ใต้เตียง 103" />
        </label>
        <label><span style={label}>เอาไปเก็บไว้ที่ไหน</span>
          <input style={field} value={f.stored_at}
            onChange={e => setF(s => ({ ...s, stored_at: e.target.value }))} placeholder="เช่น ลิ้นชักหลังเคาน์เตอร์" />
        </label>

        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={pick} style={{ display: 'none' }} />
        <button type="button" onClick={() => fileRef.current?.click()} style={{
          ...field, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          cursor: 'pointer', fontWeight: 600,
        }}>
          📷 {photo ? 'ถ่ายใหม่' : 'ถ่ายรูปของ'}
        </button>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.url} alt="" style={{ width: '100%', maxHeight: 200, objectFit: 'contain', borderRadius: 12, background: '#fff' }} />
        )}

        {err && <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-danger, #A8453B)' }}>{err}</div>}

        <button type="button" disabled={busy} onClick={() => void save()} style={{
          minHeight: 52, borderRadius: 999, border: 0, cursor: 'pointer',
          background: 'var(--sann-terracotta)', color: '#fff', font: 'inherit',
          fontSize: 'var(--fs-body)', fontWeight: 700, opacity: busy ? .6 : 1,
        }}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
      </div>
    </div>,
    document.body,
  )
}
