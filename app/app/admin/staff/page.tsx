'use client'
import { useModal } from '@/lib/use-modal'
import React, { useEffect, useState } from 'react'
import { AdminTopbar } from '../admin-shell'
import { PERMISSION_KEYS, ROLE_DEFAULT_PERMISSIONS, type PermissionKey, type StaffRole } from '@/lib/auth-types'
import { BrandLoader } from '@/components/brand-loader'

interface StaffRow {
  id: string
  full_name: string
  email: string
  phone: string | null
  role: StaffRole
  permissions: Partial<Record<PermissionKey, boolean>>
  property_ids: string[]
  active: boolean
  last_login_at: string | null
  created_at: string
}

const ROLE_LABELS: Record<StaffRole, { label: string; color: string; desc: string }> = {
  owner:       { label: 'Owner',       color: '#7C3AED', desc: 'Full access to everything' },
  manager:     { label: 'Manager',     color: '#0891B2', desc: 'All operations, no user mgmt' },
  staff:       { label: 'Staff',       color: '#16A34A', desc: 'Front desk + bookings' },
  housekeeper: { label: 'Housekeeper', color: '#CA8A04', desc: 'Housekeeping only' },
}

const PERM_LABELS: Record<PermissionKey, string> = {
  dashboard:   'Dashboard / Overview',
  rooms:       'Rooms & beds',
  guests:      'Guests',
  bookings:    'Bookings',
  walkins:     'Walk-ins',
  housekeeping:'Housekeeping',
  revenue:     'Finance / Revenue',
  channels:    'OTA Channels',
  agents:      'Travel Agents',
  ai_insights: 'AI Insights',
  experience:  'Guest Experience',
  reports:     'Reports',
  properties:  'Properties',
  settings:    'Settings',
  staff:       'Staff Management',
  help:        'Help & Docs',
  // Split out of the four above. Named for the page they open, because that is
  // what the person ticking the box is thinking about.
  accounting:  'Accounting · P&L',
  night_audit: 'Night audit',
  rates:       'Rate calendar',
  tm30:        'TM30',
  activity_log:'Activity log',
  tax_invoices:'Tax invoices',
}

export default function StaffPage() {
  const [rows, setRows] = useState<StaffRow[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [editing, setEditing] = useState<StaffRow | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    try {
      const r = await fetch('/api/admin/staff')
      const j = await r.json()
      setRows(j.staff || [])
    } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  async function toggleActive(s: StaffRow) {
    if (!confirm(s.active ? `Disable ${s.full_name}?` : `Re-enable ${s.full_name}?`)) return
    const r = await fetch(`/api/admin/staff/${s.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !s.active }),
    })
    if (!r.ok) { const j = await r.json(); alert(j.error || 'Failed'); return }
    load()
  }

  async function remove(s: StaffRow) {
    if (!confirm(`PERMANENTLY DELETE ${s.full_name}? This cannot be undone.`)) return
    const r = await fetch(`/api/admin/staff/${s.id}`, { method: 'DELETE' })
    if (!r.ok) { const j = await r.json(); alert(j.error || 'Failed'); return }
    load()
  }

  return (
    <>
      <AdminTopbar title="Staff & permissions" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Staff & permissions</h1>
            <div className="sub">Manage who can access this admin panel and what they can see</div>
          </div>
          <button className="mt-btn" onClick={() => { setError(null); setShowCreate(true) }}>+ Add staff</button>
        </div>

        {loading ? (
          <BrandLoader />
        ) : (
          <div className="admin-card" style={{ padding: 0, overflow: 'auto' }}>
            <table className="admin-table--cards" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
              <thead>
                <tr style={{ background: 'var(--mt-bg-2)', textAlign: 'left' }}>
                  <th style={th}>Name</th>
                  <th style={th}>Email</th>
                  <th style={th}>Role</th>
                  <th style={th}>Last login</th>
                  <th style={th}>Status</th>
                  <th style={{ ...th, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(s => (
                  <tr key={s.id} style={{ borderTop: '1px solid var(--mt-line)' }}>
                    <td style={td} data-label="">
                      <div style={{ fontWeight: 600 }}>{s.full_name}</div>
                      {s.phone && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{s.phone}</div>}
                    </td>
                    <td style={{ ...td, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }} data-label="Email">{s.email}</td>
                    <td style={td} data-label="Role">
                      <span style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: ROLE_LABELS[s.role].color + '20',
                        color: ROLE_LABELS[s.role].color,
                        fontSize: 'var(--fs-caption)',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '.05em',
                      }}>
                        {ROLE_LABELS[s.role].label}
                      </span>
                    </td>
                    <td style={{ ...td, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }} data-label="Last login">
                      {s.last_login_at ? new Date(s.last_login_at).toLocaleString() : '—'}
                    </td>
                    <td style={td} data-label="Status">
                      {s.active
                        ? <span style={{ color: '#16A34A', fontWeight: 600, fontSize: 'var(--fs-caption)' }}>● Active</span>
                        : <span style={{ color: '#94A3B8', fontWeight: 600, fontSize: 'var(--fs-caption)' }}>○ Disabled</span>}
                    </td>
                    <td style={{ ...td, textAlign: 'right' }} data-label="">
                      <button style={btnSmall} onClick={() => setEditing(s)}>Edit</button>
                      <button style={btnSmall} onClick={() => toggleActive(s)}>{s.active ? 'Disable' : 'Enable'}</button>
                      <button style={{ ...btnSmall, color: '#B91C1C' }} onClick={() => remove(s)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: 'var(--mt-muted)', padding: 30 }}>
                    No staff yet. Click "Add staff" to create the first owner account.
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Role legend */}
        <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {(Object.keys(ROLE_LABELS) as StaffRole[]).map(r => (
            <div key={r} className="admin-card" style={{ padding: '12px 14px' }}>
              <div style={{
                fontSize: 'var(--fs-caption)',
                fontWeight: 700,
                color: ROLE_LABELS[r].color,
                textTransform: 'uppercase',
                letterSpacing: '.06em',
              }}>{ROLE_LABELS[r].label}</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 3 }}>{ROLE_LABELS[r].desc}</div>
            </div>
          ))}
        </div>
      </div>

      {showCreate && <CreateModal onClose={() => setShowCreate(false)} onSaved={load} />}
      {editing && <EditModal staff={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </>
  )
}

// ─── Create modal ─────────────────────────────────────────────────────
function CreateModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [full_name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState<StaffRole>('staff')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setSaving(true); setError(null)
    try {
      const r = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name, email, password, phone, role }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Failed')
      onSaved(); onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
    finally { setSaving(false) }
  }

  return (
    <Modal title="Add new staff member" onClose={onClose}>
      <Field label="Full name"><input style={input} value={full_name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Email"><input type="email" style={input} value={email} onChange={e => setEmail(e.target.value)} /></Field>
      <Field label="Phone (optional)"><input style={input} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
      <Field label="Temporary password (min 8 chars)">
        <input type="text" style={input} value={password} onChange={e => setPassword(e.target.value)} placeholder="Share this with them" />
      </Field>
      <Field label="Role">
        <select style={input} value={role} onChange={e => setRole(e.target.value as StaffRole)}>
          {(Object.keys(ROLE_LABELS) as StaffRole[]).map(r => (
            <option key={r} value={r}>{ROLE_LABELS[r].label} — {ROLE_LABELS[r].desc}</option>
          ))}
        </select>
      </Field>
      {error && <ErrorBox>{error}</ErrorBox>}
      <ModalActions>
        <button style={btnGhost} onClick={onClose}>Cancel</button>
        <button style={btnPrimary} disabled={saving || !full_name || !email || password.length < 8} onClick={submit}>
          {saving ? 'Creating…' : 'Create staff'}
        </button>
      </ModalActions>
    </Modal>
  )
}

// ─── Edit modal (with permission grid) ────────────────────────────────
function EditModal({ staff, onClose, onSaved }: { staff: StaffRow; onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<StaffRole>(staff.role)
  const initialPerms = staff.permissions && Object.keys(staff.permissions).length > 0
    ? staff.permissions
    : ROLE_DEFAULT_PERMISSIONS[staff.role]
  const [perms, setPerms] = useState<Partial<Record<PermissionKey, boolean>>>({ ...initialPerms })
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function togglePerm(k: PermissionKey) {
    setPerms(p => ({ ...p, [k]: !p[k] }))
  }

  function applyRoleDefaults(r: StaffRole) {
    setRole(r)
    setPerms({ ...ROLE_DEFAULT_PERMISSIONS[r] })
  }

  async function submit() {
    setSaving(true); setError(null)
    try {
      const body: Record<string, unknown> = { role, permissions: perms }
      if (password) body.password = password
      const r = await fetch(`/api/admin/staff/${staff.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Failed')
      onSaved(); onClose()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
    finally { setSaving(false) }
  }

  return (
    <Modal title={`Edit · ${staff.full_name}`} onClose={onClose}>
      <Field label="Role">
        <select style={input} value={role} onChange={e => applyRoleDefaults(e.target.value as StaffRole)}>
          {(Object.keys(ROLE_LABELS) as StaffRole[]).map(r => (
            <option key={r} value={r}>{ROLE_LABELS[r].label}</option>
          ))}
        </select>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 4 }}>
          Changing role resets permissions to defaults. You can fine-tune below.
        </div>
      </Field>

      <div style={{ marginTop: 14 }}>
        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, marginBottom: 8, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
          Page permissions
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, border: '1px solid var(--mt-line)', borderRadius: 8, padding: 12 }}>
          {PERMISSION_KEYS.map(k => (
            <label key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-small)', padding: '4px 6px', cursor: 'pointer' }}>
              <input type="checkbox" checked={!!perms[k]} onChange={() => togglePerm(k)} />
              <span>{PERM_LABELS[k]}</span>
            </label>
          ))}
        </div>
      </div>

      <Field label="Reset password (leave blank to keep current)">
        <input type="text" style={input} value={password} onChange={e => setPassword(e.target.value)} placeholder="New temporary password" />
      </Field>

      {error && <ErrorBox>{error}</ErrorBox>}
      <ModalActions>
        <button style={btnGhost} onClick={onClose}>Cancel</button>
        <button style={btnPrimary} disabled={saving} onClick={submit}>{saving ? 'Saving…' : 'Save changes'}</button>
      </ModalActions>
    </Modal>
  )
}

// ─── Shared modal pieces ──────────────────────────────────────────────
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  // Escape, scroll lock and the dialog role — this component only renders
  // while the dialog is open, so the hook is always on.
  const modal = useModal(true, onClose)
  return (
    <div className="mt-dialog" {...modal} aria-label={title} onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto',
        background: 'var(--mt-card)', borderRadius: 14, padding: 26,
        border: '1px solid var(--mt-line)',
      }}>
        <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', color: 'var(--mt-terracotta)', margin: 0, marginBottom: 18 }}>{title}</h2>
        {children}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 12 }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  )
}
function ModalActions({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>{children}</div>
}
function ErrorBox({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', padding: '9px 12px', borderRadius: 8, marginTop: 8 }}>{children}</div>
}

// ─── Inline styles ────────────────────────────────────────────────────
const th: React.CSSProperties = { padding: '12px 14px', fontSize: 'var(--fs-caption)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--mt-muted)' }
const td: React.CSSProperties = { padding: '12px 14px', verticalAlign: 'middle' }
const input: React.CSSProperties = { padding: '9px 12px', border: '1px solid var(--mt-line)', borderRadius: 8, fontSize: 'var(--fs-small)', background: 'var(--mt-bg)', color: 'var(--mt-ink)', width: '100%' }
const btnSmall: React.CSSProperties = { padding: '5px 10px', fontSize: 'var(--fs-caption)', background: 'none', border: '1px solid var(--mt-line)', borderRadius: 6, marginLeft: 6, cursor: 'pointer', color: 'var(--mt-ink)' }
const btnPrimary: React.CSSProperties = { padding: '11px 22px', background: 'var(--mt-terracotta)', color: '#fff', border: 'none', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 6px rgba(23,116,237,.22)' }
const btnGhost: React.CSSProperties = { padding: '11px 20px', background: '#fff', border: '1.5px solid var(--mt-line)', borderRadius: 10, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', color: 'var(--mt-ink)' }
