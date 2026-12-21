'use client'
// Guest pop-ups on Settings: the notices a guest must acknowledge on their
// Stay Pass, written here instead of in the code (migration 100, lib/guest-notices).
//
// Each one: Thai title and message (Claude fills in English and Chinese on
// request, editable before saving), who sees it — everyone, some room types,
// or some rooms / beds — optional dates, and an on/off switch. Saving a change
// to the words makes guests who already acknowledged it see it once more.
import React, { useCallback, useEffect, useState } from 'react'

interface Notice {
  id: string
  title_th: string; body_th: string
  title_en: string | null; body_en: string | null
  title_zh: string | null; body_zh: string | null
  target: 'all' | 'type' | 'unit'
  room_types: string[]; unit_ids: string[]
  tone: 'info' | 'warning' | 'lock'
  starts_on: string | null; ends_on: string | null
  active: boolean; sort: number
}
type Draft = Omit<Notice, 'id'> & { id?: string }

const EMPTY: Draft = {
  title_th: '', body_th: '', title_en: '', body_en: '', title_zh: '', body_zh: '',
  target: 'all', room_types: [], unit_ids: [], tone: 'info', starts_on: null, ends_on: null, active: true, sort: 0,
}
const TONES: { v: Notice['tone']; label: string }[] = [
  { v: 'info', label: 'ℹ️ แจ้งให้ทราบ' }, { v: 'warning', label: '⚠️ คำเตือน' }, { v: 'lock', label: '🔒 ทรัพย์สิน / ล็อกเกอร์' },
]

const titleStyle: React.CSSProperties = { fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 4, color: 'var(--sann-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }
const inputStyle: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)', width: '100%', fontFamily: 'inherit' }
const labelStyle: React.CSSProperties = { fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, marginBottom: 4, display: 'block' }
const chip = (on: boolean): React.CSSProperties => ({
  padding: '6px 11px', borderRadius: 999, fontSize: 'var(--fs-caption)', cursor: 'pointer', fontFamily: 'inherit',
  border: `1px solid ${on ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
  background: on ? 'var(--sann-terracotta)' : 'var(--sann-card)', color: on ? '#fff' : 'var(--sann-ink)',
})

export function GuestNoticesCard({ propertyId }: { propertyId: string | null }) {
  const [migrated, setMigrated] = useState(true)
  const [notices, setNotices] = useState<Notice[] | null>(null)
  const [roomTypes, setRoomTypes] = useState<{ value: string; label: string }[]>([])
  const [units, setUnits] = useState<{ id: string; label: string }[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<'' | 'save' | 'translate' | 'delete'>('')
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    if (!propertyId) return
    setErr('')
    try {
      const r = await fetch(`/api/admin/guest-notices?property_id=${propertyId}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setMigrated(j.migrated); setNotices(j.notices); setRoomTypes(j.roomTypes); setUnits(j.units)
    } catch (e) { setErr((e as Error).message) }
  }, [propertyId])
  useEffect(() => { setNotices(null); setDraft(null); void load() }, [load])

  const targetText = (n: Notice | Draft) =>
    n.target === 'all' ? 'แขกทุกคน'
      : n.target === 'type' ? (n.room_types.map(t => roomTypes.find(x => x.value === t)?.label ?? t).join(', ') || '— ยังไม่เลือกประเภทห้อง')
      : (n.unit_ids.map(id => units.find(u => u.id === id)?.label ?? '?').join(', ') || '— ยังไม่เลือกห้อง/เตียง')

  async function translate() {
    if (!draft) return
    setBusy('translate'); setErr('')
    try {
      const r = await fetch('/api/admin/guest-notices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translate: { title: draft.title_th, body: draft.body_th } }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setDraft(d => d && { ...d, title_en: j.title_en, body_en: j.body_en, title_zh: j.title_zh, body_zh: j.body_zh })
    } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }

  async function save() {
    if (!draft || !propertyId) return
    setBusy('save'); setErr('')
    try {
      const r = await fetch('/api/admin/guest-notices', {
        method: draft.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, property_id: propertyId }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setDraft(null); await load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }

  async function remove(id: string) {
    if (!confirm('ลบป๊อปอัปนี้? แขกจะไม่เห็นอีก และกู้คืนไม่ได้')) return
    setBusy('delete'); setErr('')
    try {
      const r = await fetch(`/api/admin/guest-notices?id=${id}`, { method: 'DELETE' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setDraft(null); await load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
  }

  async function toggle(n: Notice) {
    setErr('')
    const r = await fetch('/api/admin/guest-notices', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...n, active: !n.active }),
    })
    if (!r.ok) setErr((await r.json().catch(() => ({}))).error || 'บันทึกไม่ได้')
    await load()
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft(d => d && { ...d, [k]: v })
  const flip = (k: 'room_types' | 'unit_ids', v: string) => setDraft(d => d && {
    ...d, [k]: d[k].includes(v) ? d[k].filter(x => x !== v) : [...d[k], v],
  })

  return (
    <div className="sann-card" style={{ padding: '20px 24px' }}>
      <div style={titleStyle}>ป๊อปอัปแจ้งเตือนแขก · Stay Pass</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 14, lineHeight: 1.6 }}>
        ข้อความที่แขกต้องกด “รับทราบ” เมื่อเปิด Stay Pass เลือกได้ว่าจะแจ้งแขกทุกคน, ประเภทห้อง หรือห้อง/เตียงที่ระบุ
        แขกเห็นครั้งเดียว — ถ้าแก้ข้อความ แขกจะเห็นใหม่อีกครั้ง
      </div>

      {err && <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>}
      {!migrated && (
        <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 13px', fontSize: 'var(--fs-caption)' }}>
          ⚠ รัน migration 100_guest_notices.sql ใน Supabase ก่อน
        </div>
      )}
      {migrated && notices === null && !err && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>กำลังโหลด…</div>}

      {migrated && notices && !draft && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {notices.length === 0 && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ยังไม่มีป๊อปอัป</div>}
          {notices.map(n => (
            <div key={n.id} style={{ border: '1px solid var(--sann-line)', borderRadius: 10, padding: '10px 12px', display: 'flex', gap: 10, alignItems: 'flex-start', opacity: n.active ? 1 : .55 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--fs-small)' }}>{TONES.find(t => t.v === n.tone)?.label.split(' ')[0]} {n.title_th}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                  แจ้ง: {targetText(n)}
                  {(n.starts_on || n.ends_on) && <> · {n.starts_on ?? '…'} → {n.ends_on ?? '…'}</>}
                  {!n.active && <> · ปิดอยู่</>}
                </div>
              </div>
              <button type="button" className="sann-btn secondary" style={{ fontSize: 'var(--fs-caption)' }} onClick={() => toggle(n)}>{n.active ? 'ปิด' : 'เปิด'}</button>
              <button type="button" className="sann-btn secondary" style={{ fontSize: 'var(--fs-caption)' }} onClick={() => setDraft({ ...n, title_en: n.title_en ?? '', body_en: n.body_en ?? '', title_zh: n.title_zh ?? '', body_zh: n.body_zh ?? '' })}>แก้ไข</button>
            </div>
          ))}
          <div><button type="button" className="sann-btn" style={{ fontSize: 'var(--fs-caption)', marginTop: 4 }} onClick={() => setDraft({ ...EMPTY })}>+ เพิ่มป๊อปอัป</button></div>
        </div>
      )}

      {draft && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <span style={labelStyle}>หัวข้อ (ไทย)</span>
            <input style={inputStyle} value={draft.title_th} maxLength={200} onChange={e => set('title_th', e.target.value)} placeholder="เช่น โปรดดูแลทรัพย์สินมีค่าของท่าน" />
          </div>
          <div>
            <span style={labelStyle}>ข้อความ (ไทย)</span>
            <textarea style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.55 }} rows={4} maxLength={4000} value={draft.body_th} onChange={e => set('body_th', e.target.value)} />
          </div>

          <div style={{ border: '1px dashed var(--sann-line)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ ...labelStyle, marginBottom: 0 }}>English / 中文</span>
              <button type="button" className="sann-btn secondary" style={{ fontSize: 'var(--fs-caption)' }} disabled={!!busy || (!draft.title_th && !draft.body_th)} onClick={translate}>
                {busy === 'translate' ? 'กำลังแปล…' : '✨ แปลจากภาษาไทย'}
              </button>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>แก้คำแปลได้ก่อนบันทึก · เว้นว่างไว้จะแสดงภาษาไทย</span>
            </div>
            <input style={inputStyle} placeholder="Title (English)" value={draft.title_en ?? ''} onChange={e => set('title_en', e.target.value)} />
            <textarea style={{ ...inputStyle, resize: 'vertical' }} rows={3} placeholder="Message (English)" value={draft.body_en ?? ''} onChange={e => set('body_en', e.target.value)} />
            <input style={inputStyle} placeholder="标题（中文）" value={draft.title_zh ?? ''} onChange={e => set('title_zh', e.target.value)} />
            <textarea style={{ ...inputStyle, resize: 'vertical' }} rows={3} placeholder="内容（中文）" value={draft.body_zh ?? ''} onChange={e => set('body_zh', e.target.value)} />
          </div>

          <div>
            <span style={labelStyle}>แจ้งใคร</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <button type="button" style={chip(draft.target === 'all')} onClick={() => set('target', 'all')}>แขกทุกคน</button>
              <button type="button" style={chip(draft.target === 'type')} onClick={() => set('target', 'type')}>ประเภทห้อง</button>
              <button type="button" style={chip(draft.target === 'unit')} onClick={() => set('target', 'unit')}>เลือกห้อง / เตียง</button>
            </div>
            {draft.target === 'type' && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {roomTypes.map(t => <button key={t.value} type="button" style={chip(draft.room_types.includes(t.value))} onClick={() => flip('room_types', t.value)}>{t.label}</button>)}
              </div>
            )}
            {draft.target === 'unit' && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {units.map(u => <button key={u.id} type="button" style={chip(draft.unit_ids.includes(u.id))} onClick={() => flip('unit_ids', u.id)}>{u.label}</button>)}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 140px' }}>
              <span style={labelStyle}>เริ่มแสดง (ไม่ใส่ = ตั้งแต่ตอนนี้)</span>
              <input type="date" style={inputStyle} value={draft.starts_on ?? ''} onChange={e => set('starts_on', e.target.value || null)} />
            </label>
            <label style={{ flex: '1 1 140px' }}>
              <span style={labelStyle}>หยุดแสดงหลังวันที่ (ไม่ใส่ = ตลอด)</span>
              <input type="date" style={inputStyle} value={draft.ends_on ?? ''} onChange={e => set('ends_on', e.target.value || null)} />
            </label>
          </div>

          <div>
            <span style={labelStyle}>ไอคอน</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {TONES.map(t => <button key={t.v} type="button" style={chip(draft.tone === t.v)} onClick={() => set('tone', t.v)}>{t.label}</button>)}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-small)' }}>
            <input type="checkbox" checked={draft.active} onChange={e => set('active', e.target.checked)} /> เปิดใช้งาน
          </label>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="sann-btn" disabled={!!busy || !draft.title_th.trim() || !draft.body_th.trim()} onClick={save}>{busy === 'save' ? 'กำลังบันทึก…' : 'บันทึก'}</button>
            <button type="button" className="sann-btn secondary" disabled={!!busy} onClick={() => setDraft(null)}>ยกเลิก</button>
            {draft.id && <button type="button" className="sann-btn secondary" style={{ marginLeft: 'auto', color: '#B91C1C' }} disabled={!!busy} onClick={() => remove(draft.id!)}>ลบ</button>}
          </div>
        </div>
      )}
    </div>
  )
}
