'use client'
import { useModal } from '@/lib/use-modal'
import React, { useEffect, useState } from 'react'
import { AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'

interface Agent {
  id: string
  name: string
  company_name: string | null
  contact_person: string | null
  phone: string | null
  email: string | null
  address: string | null
  tax_id: string | null
  commission_rate: number
  payment_terms: string | null
  notes: string | null
  active: boolean
  net_rate?: number | null
  net_rate_weekend?: number | null
  net_rate_peaks?: PeakPeriod[] | null
  access_code?: string | null
  portal_enabled?: boolean
  count?: number
  revenue?: number
  created_at: string
}

interface PeakPeriod { from: string; to: string; rate: number; label?: string }

function fmtMoney(n: number) { return '฿' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) }

// Generate an access code from the agent name (letters only) + 2 random digits
function genCode(name: string): string {
  const base = (name || 'AGENT').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'AGENT'
  return base + Math.floor(10 + Math.random() * 90)
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [editing, setEditing] = useState<Agent | null>(null)
  const [search, setSearch] = useState('')

  async function load() {
    setLoading(true)
    try {
      const r = await fetch('/api/admin/agents')
      const j = await r.json()
      setAgents(j.agents ?? [])
    } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  const filtered = search
    ? agents.filter(a =>
        a.name.toLowerCase().includes(search.toLowerCase()) ||
        a.contact_person?.toLowerCase().includes(search.toLowerCase()) ||
        a.email?.toLowerCase().includes(search.toLowerCase()))
    : agents

  async function toggleActive(a: Agent) {
    const r = await fetch(`/api/admin/agents/${a.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !a.active }),
    })
    if (!r.ok) { const j = await r.json(); alert(j.error || 'Failed'); return }
    load()
  }

  async function remove(a: Agent) {
    if (!confirm(`Delete ${a.name}? This cannot be undone.`)) return
    const r = await fetch(`/api/admin/agents/${a.id}`, { method: 'DELETE' })
    if (!r.ok) { const j = await r.json(); alert(j.error || 'Failed'); return }
    load()
  }

  const totalRevenue = agents.reduce((s, a) => s + (a.revenue ?? 0), 0)
  const totalBookings = agents.reduce((s, a) => s + (a.count ?? 0), 0)
  const activeCount = agents.filter(a => a.active).length

  return (
    <>
      <AdminTopbar title="Travel agents" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Travel agents</h1>
            <div className="sub">Manage TA profiles, commission rates & contracted partners</div>
          </div>
          <button className="sann-btn" onClick={() => setShowCreate(true)}>+ Add agent</button>
        </div>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 18 }}>
          <StatCard label="Active agents"   value={String(activeCount) + ' / ' + agents.length} />
          <StatCard label="Total bookings"  value={String(totalBookings)} />
          <StatCard label="Total revenue"   value={fmtMoney(totalRevenue)} />
          <StatCard label="Avg commission"  value={agents.length > 0 ? (agents.reduce((s, a) => s + Number(a.commission_rate || 0), 0) / agents.length).toFixed(1) + '%' : '—'} />
        </div>

        {/* Search */}
        <div style={{ marginBottom: 14 }}>
          <input
            placeholder="Search agent name, contact, email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ ...inputStyle, maxWidth: 380 }}
          />
        </div>

        {loading ? (
          <SannLoader />
        ) : (
          <div className="admin-card" style={{ padding: 0, overflow: 'auto' }}>
            <table className="admin-table--cards" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
              <thead>
                <tr style={{ background: 'var(--sann-bg-2)', textAlign: 'left' }}>
                  <th style={th}>Agent</th>
                  <th style={th}>Contact</th>
                  <th style={th}>Commission</th>
                  <th style={th}>Payment terms</th>
                  <th style={th}>Bookings</th>
                  <th style={th}>Revenue</th>
                  <th style={th}>Status</th>
                  <th style={{ ...th, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(a => (
                  <tr key={a.id} style={{ borderTop: '1px solid var(--sann-line)' }}>
                    <td style={td} data-label="">
                      <div style={{ fontWeight: 600 }}>{a.name}</div>
                      {a.company_name && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{a.company_name}</div>}
                    </td>
                    <td style={td} data-label="Contact">
                      {a.contact_person && <div style={{ fontSize: 'var(--fs-caption)' }}>{a.contact_person}</div>}
                      {a.phone && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)' }}>{a.phone}</div>}
                      {a.email && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontFamily: 'var(--ff-mono)' }}>{a.email}</div>}
                    </td>
                    <td style={{ ...td, fontFamily: 'var(--ff-mono)', fontWeight: 600 }} data-label="Commission">{Number(a.commission_rate).toFixed(1)}%</td>
                    <td style={{ ...td, fontSize: 'var(--fs-caption)' }} data-label="Payment terms">{a.payment_terms ?? '—'}</td>
                    <td style={{ ...td, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)' }} data-label="Bookings">{a.count ?? 0}</td>
                    <td style={{ ...td, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)' }} data-label="Revenue">{fmtMoney(a.revenue ?? 0)}</td>
                    <td style={td} data-label="Status">
                      {a.active
                        ? <span style={{ color: '#16A34A', fontWeight: 600, fontSize: 'var(--fs-caption)' }}>● Active</span>
                        : <span style={{ color: '#94A3B8', fontWeight: 600, fontSize: 'var(--fs-caption)' }}>○ Disabled</span>}
                    </td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }} data-label="">
                      <button style={btnSmall} onClick={() => setEditing(a)}>Edit</button>
                      <button style={btnSmall} onClick={() => toggleActive(a)}>{a.active ? 'Disable' : 'Enable'}</button>
                      <button style={{ ...btnSmall, color: '#B91C1C' }} onClick={() => remove(a)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={8} style={{ ...td, textAlign: 'center', color: 'var(--sann-muted)', padding: 40 }}>
                    {search ? 'No agents match search' : 'No agents yet. Click "+ Add agent" to create your first partner.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && <AgentModal onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); load() }} />}
      {editing && <AgentModal agent={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="admin-card" style={{ padding: '14px 18px' }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{label}</div>
      <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', marginTop: 4 }}>{value}</div>
    </div>
  )
}

// ─── Modal ────────────────────────────────────────────────────────────
function AgentModal({ agent, onClose, onSaved }: { agent?: Agent; onClose: () => void; onSaved: () => void }) {
  const modal = useModal(true, onClose)
  const editing = !!agent
  const [form, setForm] = useState({
    name:            agent?.name ?? '',
    company_name:    agent?.company_name ?? '',
    contact_person:  agent?.contact_person ?? '',
    phone:           agent?.phone ?? '',
    email:           agent?.email ?? '',
    address:         agent?.address ?? '',
    tax_id:          agent?.tax_id ?? '',
    commission_rate: String(agent?.commission_rate ?? 10),
    payment_terms:   agent?.payment_terms ?? 'Net 30',
    notes:           agent?.notes ?? '',
    active:          agent?.active ?? true,
    net_rate:         agent?.net_rate != null ? String(agent.net_rate) : '',
    net_rate_weekend: agent?.net_rate_weekend != null ? String(agent.net_rate_weekend) : '',
    access_code:      agent?.access_code ?? '',
    portal_enabled:   agent?.portal_enabled ?? true,
  })
  const [peaks, setPeaks] = useState<PeakPeriod[]>(agent?.net_rate_peaks ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function set<K extends keyof typeof form>(key: K, value: typeof form[K]) {
    setForm(f => ({ ...f, [key]: value }))
  }

  async function submit() {
    setSaving(true); setError(null)
    try {
      const payload = {
        ...form,
        commission_rate: Number(form.commission_rate) || 0,
        net_rate: form.net_rate.trim() === '' ? null : Number(form.net_rate),
        net_rate_weekend: form.net_rate_weekend.trim() === '' ? null : Number(form.net_rate_weekend),
        net_rate_peaks: peaks.filter(p => p.from && p.to && p.rate),
        access_code: form.access_code.trim() || null,
      }
      const r = await fetch(editing ? `/api/admin/agents/${agent!.id}` : '/api/admin/agents', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Failed')
      onSaved()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
    finally { setSaving(false) }
  }

  return (
    <div {...modal} aria-label={editing ? 'Edit agent' : 'Add agent'} onClick={onClose} style={overlay}>
      <div onClick={e => e.stopPropagation()} style={modalBox}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 18 }}>
          <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', color: 'var(--sann-terracotta)', margin: 0 }}>
            {editing ? `Edit · ${agent!.name}` : 'New travel agent'}
          </h2>
          <button onClick={onClose} style={closeBtn}>×</button>
        </div>

        <SectionLabel>Basic info</SectionLabel>
        <Field label="Agent name *">
          <input style={inputStyle} value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Hat Yai Tours" />
        </Field>
        <Field label="Company name (legal)">
          <input style={inputStyle} value={form.company_name} onChange={e => set('company_name', e.target.value)} placeholder="Full legal entity name" />
        </Field>

        <SectionLabel>Contact</SectionLabel>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Contact person">
            <input style={inputStyle} value={form.contact_person} onChange={e => set('contact_person', e.target.value)} />
          </Field>
          <Field label="Phone">
            <input style={inputStyle} value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+66…" />
          </Field>
          <Field label="Email">
            <input type="email" style={inputStyle} value={form.email} onChange={e => set('email', e.target.value)} />
          </Field>
          <Field label="Tax ID">
            <input style={inputStyle} value={form.tax_id} onChange={e => set('tax_id', e.target.value)} placeholder="For invoicing" />
          </Field>
        </div>
        <Field label="Address">
          <textarea rows={2} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} value={form.address} onChange={e => set('address', e.target.value)} />
        </Field>

        <SectionLabel>Commercial terms</SectionLabel>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
          <Field label="Commission rate (%)">
            <input type="number" step="0.5" style={inputStyle} value={form.commission_rate} onChange={e => set('commission_rate', e.target.value)} />
          </Field>
          <Field label="Payment terms">
            <input style={inputStyle} value={form.payment_terms} onChange={e => set('payment_terms', e.target.value)} placeholder="Net 30 / On check-out / Prepaid" />
          </Field>
        </div>

        <SectionLabel>🔑 TA Self-Booking Portal</SectionLabel>
        <div style={{ background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 10, padding: 14, marginBottom: 12 }}>
          {/* Net rates: weekday + weekend */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Net rate · Weekday (จ–พฤ) ฿/คืน">
              <input type="number" step="100" style={inputStyle} value={form.net_rate}
                onChange={e => set('net_rate', e.target.value)} placeholder="เช่น 3800" />
            </Field>
            <Field label="Net rate · Weekend (ศ–ส) ฿/คืน">
              <input type="number" step="100" style={inputStyle} value={form.net_rate_weekend}
                onChange={e => set('net_rate_weekend', e.target.value)} placeholder="ว่าง = ใช้ราคา weekday" />
            </Field>
          </div>

          {/* Peak periods */}
          <div style={{ marginTop: 4 }}>
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--sann-muted)', marginBottom: 6 }}>
              🔥 Peak periods (ช่วงราคาพิเศษ — มาก่อน weekday/weekend)
            </div>
            {peaks.map((p, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px 1fr 28px', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                <input type="date" style={{ ...inputStyle, fontSize: 'var(--fs-caption)' }} value={p.from}
                  onChange={e => setPeaks(ps => ps.map((x, j) => j === i ? { ...x, from: e.target.value } : x))} />
                <input type="date" style={{ ...inputStyle, fontSize: 'var(--fs-caption)' }} value={p.to}
                  onChange={e => setPeaks(ps => ps.map((x, j) => j === i ? { ...x, to: e.target.value } : x))} />
                <input type="number" step="100" placeholder="฿" style={{ ...inputStyle, fontSize: 'var(--fs-caption)' }} value={p.rate || ''}
                  onChange={e => setPeaks(ps => ps.map((x, j) => j === i ? { ...x, rate: Number(e.target.value) } : x))} />
                <input type="text" placeholder="ชื่อ (ปีใหม่)" style={{ ...inputStyle, fontSize: 'var(--fs-caption)' }} value={p.label ?? ''}
                  onChange={e => setPeaks(ps => ps.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                <button type="button" onClick={() => setPeaks(ps => ps.filter((_, j) => j !== i))}
                  style={{ ...btnGhost, padding: '6px 0', color: '#B91C1C' }}>✕</button>
              </div>
            ))}
            <button type="button" onClick={() => setPeaks(ps => [...ps, { from: '', to: '', rate: 0, label: '' }])}
              style={{ ...btnGhost, fontSize: 'var(--fs-caption)', marginTop: 2 }}>+ เพิ่มช่วง Peak</button>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 6 }}>
              วันที่ = คืนที่เข้าพัก (รวมทั้งวันเริ่มและวันสุดท้าย) · เช่น ปีใหม่ 28 ธ.ค.–1 ม.ค.
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <Field label="Access code (รหัสเข้าระบบ)">
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ ...inputStyle, fontFamily: 'var(--ff-mono)', textTransform: 'uppercase' }}
                  value={form.access_code} onChange={e => set('access_code', e.target.value.toUpperCase())} placeholder="HATYAITOURS" />
                <button type="button" onClick={() => set('access_code', genCode(form.name))}
                  style={{ ...btnGhost, padding: '0 10px', whiteSpace: 'nowrap' }}>🎲</button>
              </div>
            </Field>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 'var(--fs-small)' }}>
            <input type="checkbox" checked={form.portal_enabled} onChange={e => set('portal_enabled', e.target.checked)} />
            เปิดให้ agent นี้จองเองผ่าน portal
          </label>
          {form.access_code.trim() && form.net_rate.trim() && (
            <div style={{ marginTop: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              🔗 ลิงก์สำหรับ agent: <b style={{ color: 'var(--sann-ink)' }}>app.sannstay.com/agent</b> · รหัส <b style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-terracotta)' }}>{form.access_code.trim().toUpperCase()}</b>
            </div>
          )}
          {(!form.access_code.trim() || !form.net_rate.trim()) && (
            <div style={{ marginTop: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
              ตั้งทั้ง Net rate + Access code เพื่อเปิดให้ agent จองเอง
            </div>
          )}
        </div>

        <Field label="Notes (internal)">
          <textarea rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Contract details, special arrangements, etc." />
        </Field>

        {editing && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 'var(--fs-small)' }}>
            <input type="checkbox" checked={form.active} onChange={e => set('active', e.target.checked)} />
            Active (uncheck to disable but keep history)
          </label>
        )}

        {error && (
          <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', padding: '9px 12px', borderRadius: 8, marginTop: 12 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--sann-line)' }}>
          <button onClick={onClose} style={btnGhost} disabled={saving}>Cancel</button>
          <button onClick={submit} style={btnPrimary} disabled={saving || !form.name.trim()}>
            {saving ? 'Saving…' : (editing ? 'Save changes' : 'Create agent')}
          </button>
        </div>
      </div>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 10, marginBottom: 8, fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 12 }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</span>
      {children}
    </label>
  )
}

const th: React.CSSProperties = { padding: '12px 14px', fontSize: 'var(--fs-caption)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--sann-muted)' }
const td: React.CSSProperties = { padding: '12px 14px', verticalAlign: 'middle' }
const inputStyle: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--sann-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--sann-bg)', color: 'var(--sann-ink)', width: '100%', boxSizing: 'border-box' }
const btnSmall: React.CSSProperties = { padding: '5px 10px', fontSize: 'var(--fs-caption)', background: 'none', border: '1px solid var(--sann-line)', borderRadius: 6, marginLeft: 6, cursor: 'pointer', color: 'var(--sann-ink)' }
const btnPrimary: React.CSSProperties = { padding: '11px 22px', background: 'var(--sann-terracotta)', color: '#fff', border: 'none', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 6px rgba(178,61,29,.22)' }
const btnGhost: React.CSSProperties = { padding: '11px 20px', background: '#fff', border: '1.5px solid var(--sann-line)', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', color: 'var(--sann-ink)' }
const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }
const modalBox: React.CSSProperties = { width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto', background: 'var(--sann-card)', borderRadius: 14, padding: 26, border: '1px solid var(--sann-line)' }
const closeBtn: React.CSSProperties = { width: 32, height: 32, borderRadius: '50%', background: 'transparent', border: 'none', fontSize: 24, cursor: 'pointer', color: 'var(--sann-muted)', lineHeight: 1 }
