'use client'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BRAND_NAME } from '@/lib/brand'

// PIN entry page — big 10-button numpad, mobile-first
export default function HousekeeperLoginPage() {
  const router = useRouter()
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // Auto-check existing session
  useEffect(() => {
    fetch('/api/clean/me')
      .then(r => r.json())
      .then(d => { if (d.housekeeper) router.push('/clean/today') })
      .catch(() => null)
  }, [router])

  // Auto-submit when 4 digits entered
  useEffect(() => {
    if (pin.length === 4) {
      submitPin(pin)
    }
  }, [pin]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submitPin(value: string) {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/clean/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: value }),
      })
      const j = await res.json()
      if (!res.ok) {
        setError(j.error ?? 'รหัสไม่ถูกต้อง')
        setPin('')
        // Shake animation hint — clear after 600ms
        setTimeout(() => setError(null), 3500)
        return
      }
      // Success!
      router.push('/clean/today')
    } catch {
      setError('เกิดข้อผิดพลาด ลองใหม่อีกครั้ง')
      setPin('')
    } finally {
      setLoading(false)
    }
  }

  function press(d: string) {
    if (loading) return
    if (d === 'backspace') {
      setPin(p => p.slice(0, -1))
      return
    }
    if (d === 'clear') {
      setPin('')
      return
    }
    if (pin.length >= 4) return
    setPin(p => p + d)
    setError(null)
  }

  return (
    <div style={pageStyle}>
      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: 24 }}>
        <div style={{ fontSize: 60, marginBottom: 8 }}>🧹</div>
        <h1 style={{ margin: 0, fontSize: 'var(--fs-display-sm)', fontWeight: 700, color: '#1E293B' }}>{BRAND_NAME} แม่บ้าน</h1>
        <div style={{ fontSize: 'var(--fs-body)', color: '#64748B', marginTop: 6 }}>ใส่รหัส 4 หลักของคุณ</div>
      </div>

      {/* PIN display dots */}
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        gap: 16,
        marginBottom: 30,
        animation: error ? 'shake .4s' : undefined,
      }}>
        {[0, 1, 2, 3].map(i => {
          const filled = i < pin.length
          return (
            <div key={i} style={{
              width: 20, height: 20,
              borderRadius: '50%',
              background: error ? '#DC2626' : filled ? '#1E293B' : 'transparent',
              border: `2px solid ${error ? '#DC2626' : filled ? '#1E293B' : '#CBD5E1'}`,
              transition: 'background .12s, border-color .12s',
            }} />
          )
        })}
      </div>

      {/* Error message */}
      {error && (
        <div style={{
          textAlign: 'center',
          color: '#DC2626',
          fontSize: 'var(--fs-body)',
          fontWeight: 600,
          marginBottom: 20,
          minHeight: 20,
        }}>
          {error}
        </div>
      )}
      {!error && <div style={{ minHeight: 40 }} />}

      {/* Numpad */}
      <div style={numpadStyle}>
        {['1','2','3','4','5','6','7','8','9'].map(d => (
          <button key={d} style={keyStyle} onClick={() => press(d)} disabled={loading}>
            {d}
          </button>
        ))}
        <button style={{ ...keyStyle, fontSize: 'var(--fs-heading)', color: '#64748B' }} onClick={() => press('clear')} disabled={loading}>
          ล้าง
        </button>
        <button style={keyStyle} onClick={() => press('0')} disabled={loading}>0</button>
        <button style={{ ...keyStyle, fontSize: 'var(--fs-display-sm)', color: '#64748B' }} onClick={() => press('backspace')} disabled={loading}>
          ⌫
        </button>
      </div>

      <div style={{ textAlign: 'center', marginTop: 30, fontSize: 'var(--fs-small)', color: '#94A3B8' }}>
        ถ้ายังไม่มีรหัส กรุณาติดต่อผู้จัดการ
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-8px); }
          40%, 80% { transform: translateX(8px); }
        }
      `}</style>
    </div>
  )
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#F8FAFC',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  padding: '40px 20px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  maxWidth: 400,
  margin: '0 auto',
}

const numpadStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 12,
}

const keyStyle: React.CSSProperties = {
  height: 70,
  borderRadius: 14,
  border: 0,
  background: '#fff',
  fontSize: 'var(--fs-display-md)',
  fontWeight: 500,
  color: '#1E293B',
  cursor: 'pointer',
  fontFamily: 'inherit',
  boxShadow: '0 1px 3px rgba(0,0,0,.08)',
  WebkitTapHighlightColor: 'transparent',
  userSelect: 'none',
}
