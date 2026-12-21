import React from 'react'

interface KioskFooterProps {
  left?: React.ReactNode
  right?: React.ReactNode
}

export default function KioskFooter({ left, right }: KioskFooterProps) {
  return (
    <div style={{
      position: 'absolute', bottom: 0, left: 0, right: 0, height: 88,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '0 32px',
      borderTop: '1px solid var(--sann-line)',
      background: 'rgba(248,246,242,.92)',
      backdropFilter: 'blur(8px)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{left}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{right}</div>
    </div>
  )
}
