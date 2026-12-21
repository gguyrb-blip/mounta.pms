'use client'
import React, { useEffect, useState } from 'react'
import Image from 'next/image'
import { WifiIcon } from './icons'
import { BRAND_NAME } from '@/lib/brand'

interface TopBarProps {
  lang?: 'EN' | 'TH'
  onLangChange?: (lang: 'EN' | 'TH') => void
}

export default function KioskTopBar({ lang = 'EN', onLangChange }: TopBarProps) {
  const [time, setTime] = useState('')

  useEffect(() => {
    function tick() {
      const now = new Date()
      setTime(now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  return (
    <div style={{
      position: 'absolute', top: 0, left: 0, right: 0, height: 68,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '0 32px',
      borderBottom: '1px solid var(--mt-line)',
      background: 'rgba(248,246,242,.92)',
      backdropFilter: 'blur(8px)',
      zIndex: 10,
    }}>
      <Image src="/images/logo.png" alt={BRAND_NAME} height={24} width={117} style={{ objectFit: 'contain' }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--mt-muted)', fontSize: 'var(--fs-small)' }}>
          <WifiIcon size={14} />
          <span style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}>mt_guest</span>
        </div>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', color: 'var(--mt-ink)', fontWeight: 500 }}>
          {time}
        </div>
        {onLangChange && (
          <div style={{ display: 'inline-flex', background: 'var(--mt-bg-2)', border: '1px solid var(--mt-line)', borderRadius: 999, padding: 3 }}>
            {(['EN', 'TH'] as const).map(l => (
              <button key={l}
                onClick={() => onLangChange(l)}
                style={{
                  padding: '7px 16px', borderRadius: 999, border: 0, cursor: 'pointer',
                  fontFamily: 'var(--ff-sans)', fontSize: 'var(--fs-small)', fontWeight: 500,
                  background: lang === l ? 'var(--mt-ink)' : 'transparent',
                  color: lang === l ? '#fff' : 'var(--mt-muted)',
                  transition: 'all .15s',
                }}>
                {l === 'EN' ? 'EN' : 'ภาษาไทย'}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
