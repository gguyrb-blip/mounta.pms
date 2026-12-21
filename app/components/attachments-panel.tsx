'use client'
// Documents attached to one expense or one booking. A single transaction often
// needs several — transfer slip, vendor receipt, tax invoice — so this is a list
// with a per-file type, not a single upload field.
import { openFileAfter } from '@/lib/open-file'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import React, { useCallback, useEffect, useRef, useState } from 'react'

export interface Attachment {
  id: string
  path: string
  kind: string
  note: string | null
  created_at: string
}

export const DOC_KINDS: { key: string; label: string; icon: string }[] = [
  { key: 'slip', label: 'สลิปโอนเงิน', icon: '💸' },
  { key: 'receipt', label: 'ใบเสร็จ', icon: '🧾' },
  { key: 'tax_invoice', label: 'ใบกำกับภาษี', icon: '📑' },
  { key: 'other', label: 'อื่น ๆ', icon: '📎' },
]
const kindMeta = (k: string) => DOC_KINDS.find(d => d.key === k) ?? DOC_KINDS[3]

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })

export default function AttachmentsPanel({ entityType, entityId, title, subtitle, onClose, onChanged }: {
  entityType: 'expense' | 'booking'
  entityId: string
  title: string
  subtitle?: string
  onClose: () => void
  onChanged?: (count: number) => void
}) {
  const [items, setItems] = useState<Attachment[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState('receipt')
  const [note, setNote] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  // Callers pass an inline arrow, so onChanged is a new function on every parent
  // render. Keeping it out of load's deps stops the loop it would otherwise
  // cause: load → onChanged → parent setState → new onChanged → load → …
  const onChangedRef = useRef(onChanged)
  useEffect(() => { onChangedRef.current = onChanged }, [onChanged])

  const load = useCallback(async () => {
    setLoading(true); setErr('')
    try {
      const r = await fetch(`/api/admin/attachments?entity_type=${entityType}&entity_id=${entityId}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `โหลดไม่สำเร็จ (HTTP ${r.status})`)
      setItems(j.attachments ?? [])
      onChangedRef.current?.((j.attachments ?? []).length)
    } catch (e) { setErr((e as Error).message) } finally { setLoading(false) }
  }, [entityType, entityId])
  useEffect(() => { void load() }, [load])

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setErr('')
    try {
      // Sequential, not parallel: each upload writes to storage and may promote
      // the legacy receipt_url, and a clear per-file error beats a racy batch.
      for (const file of Array.from(files)) {
        // Shrunk before it leaves, because Vercel refuses a request body over
        // 4.5 MB before the route runs. A PDF passes through untouched, which
        // is what the size check below is for. See lib/photo-shrink.
        const blob = await shrinkForUpload(file)
        if (tooBig(blob)) throw new Error(`${file.name}: ไฟล์ใหญ่เกินไป (เกิน 4 MB)`)
        const fd = new FormData()
        fd.append('file', blob, file.name)
        fd.append('entity_type', entityType)
        fd.append('entity_id', entityId)
        fd.append('kind', kind)
        if (note) fd.append('note', note)
        const r = await fetch('/api/admin/attachments', { method: 'POST', body: fd })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(`${file.name}: ${j.error || 'อัปโหลดไม่สำเร็จ'}`)
      }
      setNote('')
      if (fileRef.current) fileRef.current.value = ''
      await load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  async function view(path: string) {
    let why = ''
    const ok = await openFileAfter(fetch(`/api/admin/expenses/receipt?path=${encodeURIComponent(path)}`)
      .then(r => r.json().catch(() => ({}))).then(j => { why = j.error || ''; return j.url }))
    if (!ok) setErr(why || 'เปิดไฟล์ไม่ได้')
  }

  async function remove(a: Attachment) {
    if (!confirm(`ลบ "${kindMeta(a.kind).label}" ถาวร?`)) return
    setBusy(true); setErr('')
    try {
      const r = await fetch(`/api/admin/attachments?id=${a.id}`, { method: 'DELETE' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'ลบไม่สำเร็จ')
      await load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const inp: React.CSSProperties = {
    padding: '8px 10px', border: '1px solid var(--sann-line)', borderRadius: 8,
    fontSize: 'var(--fs-small)', fontFamily: 'inherit', background: '#fff', color: 'var(--sann-ink)', boxSizing: 'border-box',
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 250, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 20, overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 22, maxWidth: 520, width: '100%', marginTop: 40, marginBottom: 40, boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--sann-ink)' }}>เอกสารแนบ</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>{title}{subtitle ? ` · ${subtitle}` : ''}</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 'var(--fs-title)', cursor: 'pointer', color: 'var(--sann-muted)', lineHeight: 1 }}>×</button>
        </div>

        {err && <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '9px 12px', fontSize: 'var(--fs-caption)', marginTop: 12 }}>{err}</div>}

        <div style={{ marginTop: 16, border: '1px solid var(--sann-line)', borderRadius: 10, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 16, fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>กำลังโหลด…</div>
          ) : items.length === 0 ? (
            <div style={{ padding: 16, fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>ยังไม่มีเอกสารแนบ</div>
          ) : items.map((a, i) => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderTop: i === 0 ? 'none' : '1px solid var(--sann-line)' }}>
              <span style={{ fontSize: 'var(--fs-heading)' }}>{kindMeta(a.kind).icon}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{kindMeta(a.kind).label}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.note ? `${a.note} · ` : ''}{fmtWhen(a.created_at)} · .{a.path.split('.').pop()}
                </div>
              </div>
              <button onClick={() => void view(a.path)} style={{ border: '1px solid var(--sann-line)', background: '#fff', borderRadius: 7, cursor: 'pointer', padding: '4px 10px', fontSize: 'var(--fs-caption)' }}>ดู</button>
              <button onClick={() => void remove(a)} disabled={busy} style={{ border: '1px solid #FECACA', background: '#fff', borderRadius: 7, color: '#B91C1C', cursor: 'pointer', padding: '4px 9px', fontSize: 'var(--fs-caption)' }}>ลบ</button>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--sann-line)' }}>
          <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', marginBottom: 8 }}>เพิ่มเอกสาร</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select value={kind} onChange={e => setKind(e.target.value)} style={{ ...inp, width: 150 }}>
              {DOC_KINDS.map(d => <option key={d.key} value={d.key}>{d.icon} {d.label}</option>)}
            </select>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="หมายเหตุ (ถ้ามี)" style={{ ...inp, flex: 1, minWidth: 140 }} />
          </div>
          <input ref={fileRef} type="file" multiple accept="image/*,application/pdf" disabled={busy}
            onChange={e => void upload(e.target.files)}
            style={{ marginTop: 10, fontSize: 'var(--fs-caption)', width: '100%' }} />
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 6 }}>
            เลือกได้หลายไฟล์พร้อมกัน · รูปภาพหรือ PDF · ไม่เกิน 10 MB ต่อไฟล์
            {busy && ' · กำลังอัปโหลด…'}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <button onClick={onClose} className="sann-btn dark" style={{ padding: '8px 18px', fontSize: 'var(--fs-small)' }}>เสร็จสิ้น</button>
        </div>
      </div>
    </div>
  )
}
