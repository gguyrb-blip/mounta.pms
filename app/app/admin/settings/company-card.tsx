'use client'
// Settings › บริษัท — the company printed as the seller on tax invoices and
// credit notes. Saves on its own (api/admin/company). An empty field falls back
// to the deployment's env var, shown as the placeholder. Documents already
// issued keep the seller they were issued with.
import React, { useCallback, useEffect, useState } from 'react'

interface Company { name_th: string; name_en: string; address_th: string; tax_id: string; branch: string }
const EMPTY: Company = { name_th: '', name_en: '', address_th: '', tax_id: '', branch: '' }

const titleStyle: React.CSSProperties = { fontSize: 'var(--fs-small)', fontWeight: 700, marginBottom: 4, color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }
const inputStyle: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', width: '100%', fontFamily: 'inherit', boxSizing: 'border-box' }
const labelStyle: React.CSSProperties = { fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, marginBottom: 4, display: 'block' }
const seg = (on: boolean): React.CSSProperties => ({
  flex: 1, padding: '8px 12px', borderRadius: 999, border: 0, cursor: 'pointer', fontFamily: 'inherit',
  fontSize: 'var(--fs-small)', fontWeight: 600, background: on ? 'var(--mt-ink)' : 'transparent', color: on ? '#fff' : 'var(--mt-muted)',
})

/** Same check-digit rule as the server, so a typo shows before Save. */
function validTaxId(id: string) {
  if (!/^\d{13}$/.test(id)) return false
  let s = 0
  for (let i = 0; i < 12; i++) s += Number(id[i]) * (13 - i)
  return (11 - (s % 11)) % 10 === Number(id[12])
}

export function CompanyCard() {
  const [migrated, setMigrated] = useState(true)
  const [form, setForm] = useState<Company>(EMPTY)
  const [env, setEnv] = useState<{ name: string; name_en: string; address: string; tax_id: string; branch: string } | null>(null)
  const [blocker, setBlocker] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/company')
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
      setMigrated(j.migrated); setEnv(j.env); setBlocker(j.blocker)
      const c = j.company ?? {}
      setForm({ name_th: c.name_th ?? '', name_en: c.name_en ?? '', address_th: c.address_th ?? '', tax_id: c.tax_id ?? '', branch: c.branch ?? '' })
      setLoaded(true)
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }) }
  }, [])
  useEffect(() => { void load() }, [load])

  const set = (k: keyof Company, v: string) => { setForm(f => ({ ...f, [k]: v })); setMsg(null) }
  const branchVal = form.branch || env?.branch || 'สำนักงานใหญ่'
  const isHq = branchVal === 'สำนักงานใหญ่'
  const taxBad = form.tax_id.length > 0 && !validTaxId(form.tax_id)

  async function save() {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/admin/company', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'บันทึกไม่สำเร็จ')
      setBlocker(j.blocker)
      setMsg({ ok: true, text: j.blocker ? 'บันทึกแล้ว' : 'บันทึกแล้ว · ออกใบกำกับภาษีได้' })
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }) } finally { setBusy(false) }
  }

  return (
    <div id="company" className="mt-card" style={{ padding: '20px 24px', scrollMarginTop: 80 }}>
      <div style={titleStyle}>บริษัท · ผู้ออกใบกำกับภาษี</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14, lineHeight: 1.6 }}>
        พิมพ์เป็นผู้ขายบนใบกำกับภาษีและใบลดหนี้ ใช้กับทุกที่พัก · ใบที่ออกไปแล้วไม่เปลี่ยนตาม
      </div>

      {!migrated && (
        <div style={{ background: '#FFF7E8', border: '1px solid #F2D9A6', color: '#7A4B00', borderRadius: 10, padding: '10px 12px', fontSize: 'var(--fs-caption)', lineHeight: 1.6 }}>
          ยังไม่ได้สร้างตารางข้อมูลบริษัท · รันไฟล์ <code>20261224000200_company_settings.sql</code> ใน Supabase SQL Editor ก่อน
        </div>
      )}

      {migrated && loaded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label><span style={labelStyle}>ชื่อบริษัท (ไทย) *</span>
              <input style={inputStyle} value={form.name_th} placeholder={env?.name || 'เช่น บริษัท กู๊ด เมาน์เท่น จำกัด'} onChange={e => set('name_th', e.target.value)} /></label>
            <label><span style={labelStyle}>ชื่อบริษัท (อังกฤษ)</span>
              <input style={inputStyle} value={form.name_en} placeholder={env?.name_en || 'GOOD MOUNTAIN CO., LTD.'} onChange={e => set('name_en', e.target.value)} /></label>
          </div>
          <label><span style={labelStyle}>ที่อยู่ตามทะเบียน ภ.พ.20 *</span>
            <textarea rows={2} style={{ ...inputStyle, resize: 'vertical' }} value={form.address_th} placeholder={env?.address || 'เลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์'} onChange={e => set('address_th', e.target.value)} /></label>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label><span style={labelStyle}>เลขประจำตัวผู้เสียภาษี (13 หลัก) *</span>
              <input style={{ ...inputStyle, fontFamily: 'var(--ff-mono)', borderColor: taxBad ? '#B42335' : undefined }} inputMode="numeric" maxLength={13}
                value={form.tax_id} placeholder={env?.tax_id || '0000000000000'} onChange={e => set('tax_id', e.target.value.replace(/\D/g, ''))} />
              {taxBad && <span style={{ fontSize: 'var(--fs-caption)', color: '#B42335' }}>{form.tax_id.length < 13 ? `กรอกแล้ว ${form.tax_id.length}/13 หลัก` : 'เลขตรวจสอบไม่ถูกต้อง ลองดูอีกครั้ง'}</span>}
            </label>
            <div><span style={labelStyle}>สาขา</span>
              <div style={{ display: 'flex', background: 'var(--mt-bg)', borderRadius: 999, padding: 3, marginBottom: 6 }}>
                <button type="button" style={seg(isHq)} onClick={() => set('branch', 'สำนักงานใหญ่')}>สำนักงานใหญ่</button>
                <button type="button" style={seg(!isHq)} onClick={() => set('branch', isHq ? '00001' : branchVal)}>สาขา</button>
              </div>
              {!isHq && <input style={{ ...inputStyle, fontFamily: 'var(--ff-mono)' }} inputMode="numeric" maxLength={5} value={form.branch}
                placeholder="เลขสาขา 5 หลัก เช่น 00001" onChange={e => set('branch', e.target.value.replace(/\D/g, ''))} />}
            </div>
          </div>

          <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.6, color: blocker ? '#7A4B00' : '#1E6B3A' }}>
            {blocker ? `⚠ ${blocker}` : '✓ ออกใบกำกับภาษีได้'}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>
            ออกใบกำกับภาษีได้เฉพาะบริษัทที่จดทะเบียนภาษีมูลค่าเพิ่ม (VAT) · ถ้ายังไม่ได้จด VAT ให้เว้นเลขประจำตัวผู้เสียภาษีไว้ ระบบจะปิดการออกใบกำกับภาษี
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={save} disabled={busy || taxBad || (!isHq && form.branch.length !== 5)}
              style={{ padding: '9px 20px', borderRadius: 999, border: 0, background: 'var(--mt-ink)', color: '#fff', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: busy || taxBad ? 0.5 : 1 }}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูลบริษัท'}</button>
            {msg && <span style={{ fontSize: 'var(--fs-caption)', color: msg.ok ? '#1E6B3A' : '#B42335' }}>{msg.text}</span>}
          </div>
        </div>
      )}
      {!loaded && migrated && !msg && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>กำลังโหลด…</div>}
      {!loaded && msg && <div style={{ fontSize: 'var(--fs-caption)', color: '#B42335' }}>{msg.text}</div>}
    </div>
  )
}
