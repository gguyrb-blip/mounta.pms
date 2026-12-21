'use client'
// /admin/lost-found — the drawer of things guests left behind.
//
// Before this, a found charger lived in a conversation. The housekeeper told
// someone, that someone remembered or did not, and when the guest emailed two
// weeks later the answer depended on whose shift it was. The questions the
// desk is actually asked are the columns: what is it, where was it found,
// when, who found it, where is it now, and has anybody collected it.
//
// Both ends write here. A housekeeper records a find from /clean/today and can
// mark it collected herself — handing a charger back at the gate should not
// need a manager. Only the desk may delete, because the record is what
// protects her when a guest says they left a watch.
//
// Furniture is the admin's own — admin-page-header, admin-table, admin-pill,
// sann-btn — so this reads as another page of the same product.
import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import { STATUS_TH, STALE_DAYS, type LostStatus } from '@/lib/lost-found'


type Filter = 'stored' | 'claimed' | 'all'

/** Borrowing the booking pills rather than inventing colours — admin-v2.css
 *  only reshapes the variants it knows, and a fifth would keep its v1 look. */
const PILL: Record<LostStatus, string> = {
  stored: 'confirmed', claimed: 'checked_out', discarded: 'cancelled',
}

const thDate = (d: string) =>
  new Date(`${d}T00:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

export default function LostFoundPage() {
  const { activeId, properties } = useAdminProperty()
  const [items, setItems] = useState<any[] | null>(null)
  const [filter, setFilter] = useState<Filter>('stored')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [viewer, setViewer] = useState<string | null>(null)

  const load = useCallback(() => {
    const qs = new URLSearchParams()
    if (activeId) qs.set('property_id', activeId)
    if (filter !== 'all') qs.set('status', filter)
    fetch(`/api/admin/lost-found?${qs}`)
      .then(r => r.json())
      .then(d => { if (d.error) { setMsg({ ok: false, text: d.error }); setItems([]) } else setItems(d.items) })
      .catch(() => setItems([]))
  }, [activeId, filter])
  useEffect(() => { load() }, [load])

  async function patch(body: Record<string, unknown>) {
    const r = await fetch('/api/admin/lost-found', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? 'บันทึกไม่สำเร็จ' }); return }
    setMsg({ ok: true, text: 'บันทึกแล้ว' })
    load()
  }

  async function claim(row: any) {
    const who = window.prompt(`ใครมารับ "${row.item}" ไปครับ (เว้นว่างได้)`, '')
    if (who === null) return
    await patch({ id: row.id, status: 'claimed', claimed_by: who.trim() || undefined })
  }

  async function remove(row: any) {
    if (!window.confirm(`ลบรายการ "${row.item}" ถาวร? รูปจะถูกลบไปด้วย และกู้คืนไม่ได้`)) return
    const r = await fetch('/api/admin/lost-found', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: row.id }),
    })
    if (!r.ok) { setMsg({ ok: false, text: 'ลบไม่สำเร็จ' }); return }
    load()
  }

  const stale = (items ?? []).filter(i => i.stale).length

  return (
    <>
      <AdminTopbar title="Lost & Found" />
      <div className="admin-content">
        <div className="admin-page-header">
          <h1>Lost &amp; Found</h1>
          <div className="sub">ของที่แขกลืมไว้ ใครเจอ เก็บไว้ที่ไหน และมีคนมารับหรือยัง</div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          {(['stored', 'claimed', 'all'] as Filter[]).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)}
              className={`sann-chip${filter === f ? ' is-active' : ''}`}>
              {f === 'stored' ? 'ยังเก็บไว้' : f === 'claimed' ? 'รับกลับแล้ว' : 'ทั้งหมด'}
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button type="button" className="sann-btn" onClick={() => setAdding(true)}>+ บันทึกของที่พบ</button>
        </div>

        {stale > 0 && filter !== 'claimed' && (
          <div role="status" style={{
            padding: '12px 14px', borderRadius: 14, marginBottom: 14,
            background: 'var(--sann-warning-soft)', color: 'var(--sann-warning-ink)',
            fontSize: 'var(--fs-small)', lineHeight: 1.6,
          }}>
            มีของค้างเกิน {STALE_DAYS} วัน {stale} ชิ้น — ถึงเวลาตัดสินใจว่าจะเก็บต่อ บริจาค หรือทิ้ง
            <span style={{ opacity: .75 }}> (ระบบไม่ลบให้เอง)</span>
          </div>
        )}

        {msg && (
          <div role="status" style={{
            padding: '10px 14px', borderRadius: 12, marginBottom: 12, fontSize: 'var(--fs-small)',
            background: msg.ok ? 'rgba(92,122,79,.12)' : 'rgba(168,69,59,.1)',
            color: msg.ok ? 'var(--sann-success)' : 'var(--sann-danger)',
          }}>{msg.text}</div>
        )}

        {adding && (
          <AddForm
            properties={properties}
            defaultProperty={activeId ?? properties?.[0]?.id ?? null}
            onClose={() => setAdding(false)}
            onDone={() => { setAdding(false); load() }}
          />
        )}

        {items === null ? <SannLoader /> : items.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>
            ยังไม่มีรายการ
          </div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>ของ</th><th>เจอที่ไหน / เมื่อไหร่</th><th>เก็บไว้ที่</th><th>ผู้พบ</th><th>สถานะ</th><th></th>
              </tr>
            </thead>
            <tbody>
              {items.map(r => (
                <tr key={r.id}>
                  <td data-label="ของ">
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      {r.photo ? (
                        <button type="button" onClick={() => setViewer(r.photo)} aria-label={`ดูรูป ${r.item}`}
                          style={{ border: 0, padding: 0, background: 'none', cursor: 'zoom-in', flexShrink: 0 }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={r.photo} alt="" style={{ width: 46, height: 46, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
                        </button>
                      ) : (
                        <span aria-hidden style={{
                          width: 46, height: 46, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center',
                          background: 'var(--sann-bg-2)', color: 'var(--sann-muted)', fontSize: 18,
                        }}>🧳</span>
                      )}
                      <span>
                        <span style={{ display: 'block', fontWeight: 600 }}>{r.item}</span>
                        {r.note && <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{r.note}</span>}
                      </span>
                    </div>
                  </td>
                  <td data-label="เจอที่ไหน">
                    <div style={{ fontSize: 'var(--fs-small)' }}>{r.found_place || '—'}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                      {thDate(r.found_on)} · เก็บมา {r.days_held} วัน
                    </div>
                  </td>
                  <td data-label="เก็บไว้ที่" style={{ fontSize: 'var(--fs-small)' }}>{r.stored_at || '—'}</td>
                  <td data-label="ผู้พบ" style={{ fontSize: 'var(--fs-small)' }}>{r.found_by}</td>
                  <td data-label="สถานะ">
                    <span className={`admin-pill ${PILL[r.status as LostStatus]}`}>{STATUS_TH[r.status as LostStatus]}</span>
                    {r.stale && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-warning-ink)', fontWeight: 700, marginTop: 3 }}>ค้างเกิน {STALE_DAYS} วัน</div>}
                    {r.status === 'claimed' && r.claimed_by && (
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{r.claimed_by}</div>
                    )}
                  </td>
                  <td data-label="" style={{ whiteSpace: 'nowrap' }}>
                    {r.status === 'stored' ? (
                      <>
                        <button type="button" className="sann-btn" onClick={() => void claim(r)}>มารับแล้ว</button>
                        <button type="button" className="sann-chip" style={{ marginLeft: 6 }}
                          onClick={() => void patch({ id: r.id, status: 'discarded' })}>ทิ้ง/บริจาค</button>
                      </>
                    ) : (
                      <button type="button" className="sann-chip" onClick={() => void patch({ id: r.id, status: 'stored' })}>ย้อนกลับ</button>
                    )}
                    <button type="button" className="sann-chip" style={{ marginLeft: 6 }} onClick={() => void remove(r)}>ลบ</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {viewer && (
        <div role="dialog" aria-modal="true" aria-label="รูปของที่พบ" onClick={() => setViewer(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(27,23,20,.85)', display: 'grid', placeItems: 'center', padding: 20, cursor: 'zoom-out' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={viewer} alt="" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 12 }} />
        </div>
      )}
    </>
  )
}

/** Recording a find from the desk — the same five answers /clean asks for. */
function AddForm({ properties, defaultProperty, onClose, onDone }: {
  properties: any[]; defaultProperty: string | null
  onClose: () => void; onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState({
    property_id: defaultProperty ?? '', item: '', found_place: '', stored_at: '', note: '',
    found_on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()),
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setErr(null)
    try {
      // Shrunk here, not on the way out: Vercel refuses a body over 4.5 MB
      // before the route runs, and a phone photo is routinely eight.
      const blob = await shrinkForUpload(f)
      if (tooBig(blob)) { setErr('รูปใหญ่เกินไป ลองถ่ายใหม่'); return }
      setPhoto({ blob, url: URL.createObjectURL(blob) })
    } catch { setErr('อ่านรูปไม่สำเร็จ') }
  }

  async function save() {
    if (!form.property_id || !form.item.trim()) { setErr('ต้องเลือกสาขาและใส่ชื่อของ'); return }
    setBusy(true); setErr(null)
    const fd = new FormData()
    for (const [k, v] of Object.entries(form)) if (v) fd.append(k, v)
    if (photo) fd.append('photo', photo.blob, 'photo.jpg')
    const r = await fetch('/api/admin/lost-found', { method: 'POST', body: fd })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) { setErr(d.error ?? 'บันทึกไม่สำเร็จ'); return }
    onDone()
  }

  const field: React.CSSProperties = {
    width: '100%', minHeight: 44, padding: '0 12px', borderRadius: 10,
    border: '1px solid var(--sann-line)', background: 'var(--sann-card)',
    color: 'var(--sann-ink)', font: 'inherit', fontSize: 'var(--fs-body)',
  }
  const label: React.CSSProperties = {
    display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 4,
  }

  return (
    <div style={{
      border: '1px solid var(--sann-line)', borderRadius: 16, padding: 18, marginBottom: 16,
      background: 'var(--sann-card)', display: 'grid', gap: 12,
    }}>
      <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700 }}>บันทึกของที่พบ</div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <label><span style={label}>สาขา</span>
          <select style={field} value={form.property_id} onChange={set('property_id')}>
            <option value="">— เลือก —</option>
            {(properties ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label><span style={label}>ของอะไร</span>
          <input style={field} value={form.item} onChange={set('item')} placeholder="เช่น สายชาร์จ iPhone สีขาว" />
        </label>
        <label><span style={label}>เจอที่ไหน / ยังไง</span>
          <input style={field} value={form.found_place} onChange={set('found_place')} placeholder="เช่น ใต้เตียง 103" />
        </label>
        <label><span style={label}>เก็บไว้ที่ไหน</span>
          <input style={field} value={form.stored_at} onChange={set('stored_at')} placeholder="เช่น ลิ้นชักหลังเคาน์เตอร์" />
        </label>
        <label><span style={label}>วันที่เจอ</span>
          <input style={field} type="date" value={form.found_on} onChange={set('found_on')} />
        </label>
        <label><span style={label}>หมายเหตุ</span>
          <input style={field} value={form.note} onChange={set('note')} />
        </label>
      </div>

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <input ref={fileRef} type="file" accept="image/*" onChange={pick} style={{ display: 'none' }} />
        <button type="button" className="sann-chip" onClick={() => fileRef.current?.click()}>📷 แนบรูป</button>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.url} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />
        )}
      </div>

      {err && <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-danger)' }}>{err}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="sann-btn" disabled={busy} onClick={() => void save()}>
          {busy ? 'กำลังบันทึก…' : 'บันทึก'}
        </button>
        <button type="button" className="sann-chip" onClick={onClose}>ยกเลิก</button>
      </div>
    </div>
  )
}
