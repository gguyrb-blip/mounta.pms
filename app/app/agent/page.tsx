'use client'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BRAND_NAME } from '@/lib/brand'

export default function AgentLoginPage() {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    fetch('/api/agent/me').then(r => r.json()).then(d => { if (d.agent) router.push('/agent/book') }).catch(() => null)
  }, [router])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null); setLoading(true)
    try {
      const res = await fetch('/api/agent/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'รหัสไม่ถูกต้อง')
      router.push('/agent/book')
    } catch (e) {
      setError((e as Error).message)
    } finally { setLoading(false) }
  }

  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/logo.png" alt={BRAND_NAME} style={{ height: 30, width: 'auto', margin: '0 auto', display: 'block' }} />
          <h1 style={{ fontFamily: 'serif', fontSize: 'var(--fs-title)', margin: '12px 0 4px', color: '#3F2B22' }}>Agent Portal</h1>
          <div style={{ fontSize: 'var(--fs-body)', color: '#8B8178' }}>Travel Agent Booking Portal</div>
        </div>
        <form onSubmit={submit}>
          <label style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color: '#6B5346' }}>รหัสเข้าระบบ (Access code)</label>
          <input
            autoFocus
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase())}
            placeholder="เช่น HATYAITOURS"
            style={input}
          />
          {error && <div style={{ color: '#B23D1D', fontSize: 'var(--fs-small)', marginTop: 10 }}>{error}</div>}
          <button type="submit" disabled={loading || !code.trim()} style={btn}>
            {loading ? 'กำลังเข้า…' : 'เข้าสู่ระบบ'}
          </button>
        </form>
        <div style={{ textAlign: 'center', marginTop: 18, fontSize: 'var(--fs-caption)', color: '#A99C8C' }}>
          ยังไม่มีรหัส? ติดต่อ {BRAND_NAME} เพื่อขอเปิดใช้งาน
        </div>
      </div>
    </div>
  )
}

const wrap: React.CSSProperties = {
  minHeight: '100vh', background: 'linear-gradient(180deg,#F8F6F2,#FAEEE1)',
  display: 'grid', placeItems: 'center', padding: 20,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
}
const card: React.CSSProperties = {
  background: '#fff', borderRadius: 20, padding: 32, width: '100%', maxWidth: 380,
  boxShadow: '0 24px 60px -20px rgba(74,52,46,.25)', border: '1px solid #ECDFCF',
}
const mark: React.CSSProperties = {
  width: 56, height: 56, borderRadius: 16, background: '#B23D1D', color: '#fff',
  display: 'inline-grid', placeItems: 'center', fontFamily: 'serif', fontWeight: 700, fontSize: 'var(--fs-display-sm)',
}
const input: React.CSSProperties = {
  width: '100%', padding: '13px 14px', marginTop: 6, border: '1px solid #ECDFCF',
  borderRadius: 10, fontSize: 'var(--fs-heading)', fontFamily: 'monospace', letterSpacing: '.08em',
  textTransform: 'uppercase', boxSizing: 'border-box', outline: 'none',
}
const btn: React.CSSProperties = {
  width: '100%', marginTop: 16, padding: 14, border: 0, borderRadius: 12,
  background: '#B23D1D', color: '#fff', fontSize: 'var(--fs-heading)', fontWeight: 700, cursor: 'pointer',
}
