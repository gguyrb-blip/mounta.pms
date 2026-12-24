'use client'
import React, { useEffect, useState } from 'react'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import { BrandLoader } from '@/components/brand-loader'
import { BRAND_PREFIX } from '@/lib/brand'

interface Housekeeper {
  id: string
  name: string
  pin: string
  phone: string | null
  active: boolean
  property_ids: string[]
  created_at: string
}

interface Property { id: string; name: string }

function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000))
}

export default function HousekeepersPage() {
  const { activeProperty } = useAdminProperty()
  const [hks, setHks] = useState<Housekeeper[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ name: '', pin: '', phone: '', property_ids: [] as string[] })
  const [editId, setEditId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revealedPin, setRevealedPin] = useState<Record<string, boolean>>({})

  function load() {
    setLoading(true)
    // Load both endpoints independently — if one fails, the other still works
    fetch('/api/admin/housekeepers')
      .then(r => r.ok ? r.json() : { housekeepers: [] })
      .then(d => setHks(d.housekeepers ?? []))
      .catch(() => setHks([]))
      .finally(() => setLoading(false))
    fetch('/api/admin/properties')
      .then(r => r.ok ? r.json() : { properties: [] })
      .then(d => setProperties(d.properties ?? []))
      .catch(() => setProperties([]))
  }
  useEffect(() => { load() }, [])

  function openAdd() {
    setForm({ name: '', pin: randomPin(), phone: '', property_ids: [] })
    setEditId(null)
    setError(null)
    setShowAdd(true)
  }

  function openEdit(hk: Housekeeper) {
    setForm({
      name: hk.name,
      pin: hk.pin,
      phone: hk.phone ?? '',
      property_ids: hk.property_ids ?? [],
    })
    setEditId(hk.id)
    setError(null)
    setShowAdd(true)
  }

  async function save() {
    setError(null)
    try {
      const url = '/api/admin/housekeepers'
      const method = editId ? 'PATCH' : 'POST'
      const body = editId ? { id: editId, ...form } : form
      const res = await fetch(url, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Save failed')
      setShowAdd(false)
      load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function toggleActive(hk: Housekeeper) {
    await fetch('/api/admin/housekeepers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: hk.id, active: !hk.active }),
    })
    load()
  }

  async function deleteHk(hk: Housekeeper) {
    if (!confirm(`Delete housekeeper "${hk.name}"?\nTheir PIN will stop working immediately.`)) return
    await fetch('/api/admin/housekeepers', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: hk.id }),
    })
    load()
  }

  return (
    <>
      <AdminTopbar title="Housekeepers" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Housekeepers</h1>
            <div className="sub">Manage cleaning staff PINs · {activeProperty?.name?.replace(BRAND_PREFIX, '') ?? '—'}</div>
          </div>
          <button className="mt-btn dark" onClick={openAdd}>+ Add housekeeper</button>
        </div>

        {/* Info banner */}
        <div style={{
          background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10,
          padding: '12px 16px', marginBottom: 18, fontSize: 'var(--fs-small)', color: '#1E40AF',
        }}>
          💡 Housekeepers enter their PIN at <strong>/clean</strong> on their phone to access the cleaning checklist — no email/password needed.
        </div>

        {loading ? (
          <BrandLoader />
        ) : hks.length === 0 ? (
          <div className="mt-card" style={{ padding: 40, textAlign: 'center', color: 'var(--mt-muted)' }}>
            No housekeepers yet. Add one to get started.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {hks.map(hk => (
              <div key={hk.id} className="mt-card" style={{
                padding: '16px 20px',
                display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
                opacity: hk.active ? 1 : 0.6,
              }}>
                <div style={{
                  width: 44, height: 44, borderRadius: '50%',
                  background: 'var(--mt-terracotta)', color: '#fff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 700, fontSize: 'var(--fs-heading)',
                }}>
                  {hk.name.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()}
                </div>
                <div style={{ flex: '0 0 auto', minWidth: 180 }}>
                  <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>
                    {hk.name}
                    {!hk.active && <span style={{ marginLeft: 8, fontSize: 'var(--fs-micro)', padding: '2px 8px', background: '#FEE2E2', color: '#B91C1C', borderRadius: 10 }}>INACTIVE</span>}
                  </div>
                  {hk.phone && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>📱 {hk.phone}</div>}
                </div>
                <div style={{ flex: '0 0 auto' }}>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 2 }}>PIN</div>
                  <div style={{
                    fontFamily: 'monospace', fontSize: 'var(--fs-title)', fontWeight: 700,
                    letterSpacing: '.2em', display: 'flex', alignItems: 'center', gap: 8,
                  }}>
                    {revealedPin[hk.id] ? hk.pin : '••••'}
                    <button onClick={() => setRevealedPin(p => ({ ...p, [hk.id]: !p[hk.id] }))}
                      style={{ background: 'transparent', border: 0, color: 'var(--mt-terracotta)', cursor: 'pointer', fontSize: 'var(--fs-caption)' }}>
                      {revealedPin[hk.id] ? 'hide' : 'show'}
                    </button>
                  </div>
                </div>
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <button className="mt-btn secondary" onClick={() => toggleActive(hk)}>
                    {hk.active ? 'Disable' : 'Enable'}
                  </button>
                  <button className="mt-btn secondary" onClick={() => openEdit(hk)}>Edit</button>
                  <button className="mt-btn secondary" onClick={() => deleteHk(hk)}
                    style={{ color: '#B91C1C' }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add/Edit modal */}
        {showAdd && (
          <div className="mt-dialog" onClick={() => setShowAdd(false)} style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
          }}>
            <div onClick={e => e.stopPropagation()} style={{
              background: '#fff', borderRadius: 14, padding: 24, maxWidth: 480, width: '90%',
            }}>
              <h2 style={{ margin: 0, marginBottom: 18 }}>{editId ? 'Edit housekeeper' : 'Add housekeeper'}</h2>

              {error && (
                <div style={{ padding: 10, background: '#FEF2F2', color: '#B91C1C', borderRadius: 8, marginBottom: 14, fontSize: 'var(--fs-small)' }}>
                  {error}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <Field label="Name">
                  <input type="text" placeholder="e.g. Pim" value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })} style={inputStyle} />
                </Field>

                <Field label="4-digit PIN">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input type="text" maxLength={4} placeholder="0000" value={form.pin}
                      onChange={e => setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 'var(--fs-heading)', letterSpacing: '.3em', textAlign: 'center' }} />
                    <button className="mt-btn secondary" onClick={() => setForm({ ...form, pin: randomPin() })}>🎲 Random</button>
                  </div>
                </Field>

                <Field label="Phone (optional)">
                  <input type="tel" placeholder="+66 81 234 5678" value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })} style={inputStyle} />
                </Field>

                {properties.length > 1 && (
                  <Field label="Properties (leave empty for all)">
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {properties.map(p => {
                        const sel = form.property_ids.includes(p.id)
                        return (
                          <button key={p.id} onClick={() => {
                            setForm(f => ({
                              ...f,
                              property_ids: sel ? f.property_ids.filter(x => x !== p.id) : [...f.property_ids, p.id],
                            }))
                          }} style={{
                            padding: '6px 12px',
                            border: sel ? '2px solid var(--mt-terracotta)' : '1px solid var(--mt-line)',
                            background: sel ? 'var(--mt-terracotta)' : '#fff',
                            color: sel ? '#fff' : 'var(--mt-ink)',
                            borderRadius: 16, fontSize: 'var(--fs-caption)', cursor: 'pointer',
                          }}>
                            {p.name.replace(BRAND_PREFIX, '')}
                          </button>
                        )
                      })}
                    </div>
                  </Field>
                )}
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 22, justifyContent: 'flex-end' }}>
                <button className="mt-btn secondary" onClick={() => setShowAdd(false)}>Cancel</button>
                <button className="mt-btn dark" onClick={save}>
                  {editId ? 'Save changes' : 'Create housekeeper'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
        {label}
      </div>
      {children}
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--mt-line)',
  borderRadius: 8, fontSize: 'var(--fs-body)', fontFamily: 'inherit',
}
