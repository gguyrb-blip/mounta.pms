'use client'
import React, { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { BRAND_NAME } from '@/lib/brand'

// Reads the query string, so it sits inside a Suspense boundary: without one
// this page cannot be built once and served static (see app/layout.tsx).
// The boundary shows nothing for the instant before the query is read.
export default function LoginPage() {
  return <Suspense fallback={null}><LoginPageBody /></Suspense>
}

function LoginPageBody() {
  const router = useRouter()
  const search = useSearchParams()
  const next = search.get('next') || '/admin'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const json = await r.json()
      // Supabase's own wording is "Invalid login credentials"; say it plainly.
      if (!r.ok) throw new Error(/invalid login credentials/i.test(json.error ?? '') ? 'Wrong email or password. Check both and try again.' : json.error || 'Login failed')
      router.push(next)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--mt-bg)',
      padding: 20,
    }}>
      <div style={{
        width: '100%',
        maxWidth: 380,
        background: 'var(--mt-card)',
        border: '1px solid var(--mt-line)',
        borderRadius: 14,
        // 36px on a phone leaves the fields too narrow at 320px wide.
        padding: 'clamp(22px, 7vw, 36px)',
        boxShadow: '0 4px 24px rgba(0,0,0,.04)',
      }}>
        <div style={{ textAlign: 'center', marginBottom: 26 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/logo.png" alt={BRAND_NAME} style={{ height: 32, width: 'auto', margin: '0 auto', display: 'block' }} />
          <div style={{
            fontFamily: 'var(--ff-mono)',
            fontSize: 'var(--fs-caption)',
            letterSpacing: '.16em',
            color: 'var(--mt-muted)',
            textTransform: 'uppercase',
            marginTop: 2,
          }}>
            Cloud PMS · admin
          </div>
          <div style={{ fontSize: 'var(--fs-body)', marginTop: 18, color: 'var(--mt-ink)' }}>Sign in to continue</div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', fontWeight: 600 }}>Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={e => setEmail(e.target.value)}
              style={{
                padding: '11px 13px',
                border: '1px solid var(--mt-line)',
                borderRadius: 8,
                fontSize: 'var(--fs-body)',
                background: 'var(--mt-bg)',
                color: 'var(--mt-ink)',
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', fontWeight: 600 }}>Password</span>
            <span style={{ position: 'relative', display: 'block' }}>
              <input
                type={show ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                style={{
                  width: '100%',
                  padding: '11px 64px 11px 13px',
                  border: '1px solid var(--mt-line)',
                  borderRadius: 8,
                  fontSize: 'var(--fs-body)',
                  background: 'var(--mt-bg)',
                  color: 'var(--mt-ink)',
                }}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                aria-label={show ? 'Hide password' : 'Show password'}
                aria-pressed={show}
                style={{
                  position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)',
                  minHeight: 40, padding: '0 10px', border: 'none', background: 'transparent',
                  color: 'var(--mt-muted)', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer',
                }}
              >
                {show ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>

          {error && (
            <div role="alert" style={{
              fontSize: 'var(--fs-small)',
              color: '#B91C1C',
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              padding: '9px 12px',
              borderRadius: 8,
            }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              minHeight: 46,
              padding: '11px 14px',
              background: 'var(--mt-terracotta)',
              color: '#fff',
              border: 'none',
              borderRadius: 8,
              fontSize: 'var(--fs-body)',
              fontWeight: 600,
              cursor: loading ? 'wait' : 'pointer',
              opacity: loading ? .7 : 1,
              marginTop: 6,
            }}
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div style={{
          marginTop: 22,
          fontSize: 'var(--fs-small)',
          color: 'var(--mt-muted)',
          textAlign: 'center',
          lineHeight: 1.6,
        }}>
          Forgot your password? Contact your administrator.
        </div>
      </div>
    </div>
  )
}
