'use client'
import React, { useEffect, useRef, useState } from 'react'

interface KioskFrameProps {
  children: React.ReactNode
  className?: string
}

export default function KioskFrame({ children, className = '' }: KioskFrameProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    function updateScale() {
      const scaleX = window.innerWidth / 1280
      const scaleY = window.innerHeight / 800
      setScale(Math.min(scaleX, scaleY))
    }
    updateScale()
    window.addEventListener('resize', updateScale)
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFsChange)
    return () => {
      window.removeEventListener('resize', updateScale)
      document.removeEventListener('fullscreenchange', onFsChange)
    }
  }, [])

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen()
    } else {
      document.exitFullscreen()
    }
  }

  return (
    <div className="kiosk-viewport">
      <div
        ref={containerRef}
        className={`kiosk-frame ${className}`}
        style={{ transform: `scale(${scale})` }}
      >
        {children}
      </div>
      {!isFullscreen && (
        <button
          onClick={toggleFullscreen}
          style={{
            position: 'fixed', bottom: 16, right: 16, zIndex: 9999,
            background: 'rgba(74,52,46,.7)', color: '#F8F6F2',
            border: 'none', borderRadius: 10, padding: '8px 14px',
            fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', cursor: 'pointer',
            backdropFilter: 'blur(6px)', letterSpacing: '.06em',
          }}
        >
          ⛶ Fullscreen
        </button>
      )}
    </div>
  )
}
