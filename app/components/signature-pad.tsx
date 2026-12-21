'use client'
// A finger-drawn signature, for a form nobody signs into.
//
// The laundry log has no password on purpose — whoever is working that day
// records it on their own phone. A typed name in that setting is just a
// string; anyone can key "สมชาย". A drawn signature is not proof of identity
// either, but it is the same evidence the paper slip carried, and it is what
// the person signing understands themselves to be doing.
import { useEffect, useRef, useState } from 'react'

export default function SignaturePad({ value, onChange, label }: {
  value: string | null
  onChange: (dataUrl: string | null) => void
  label?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const dirty = useRef(false)
  const [empty, setEmpty] = useState(!value)

  // Backing store at device resolution, CSS box at layout size — otherwise a
  // signature drawn on a phone is a blurred smear when it is read back.
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const rect = c.getBoundingClientRect()
    c.width = Math.round(rect.width * dpr)
    c.height = Math.round(rect.height * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#1F2937'
  }, [])

  function pos(e: React.PointerEvent) {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function down(e: React.PointerEvent) {
    e.preventDefault()
    const ctx = canvasRef.current?.getContext('2d'); if (!ctx) return
    canvasRef.current!.setPointerCapture(e.pointerId)
    drawing.current = true
    const { x, y } = pos(e)
    ctx.beginPath(); ctx.moveTo(x, y)
    // A signature can be a single dot (a tap); without this it would draw
    // nothing and read as empty.
    ctx.lineTo(x + 0.1, y + 0.1); ctx.stroke()
    dirty.current = true
    setEmpty(false)
  }

  function move(e: React.PointerEvent) {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = canvasRef.current?.getContext('2d'); if (!ctx) return
    const { x, y } = pos(e)
    ctx.lineTo(x, y); ctx.stroke()
  }

  function up() {
    if (!drawing.current) return
    drawing.current = false
    if (dirty.current) onChange(canvasRef.current?.toDataURL('image/png') ?? null)
  }

  function clear() {
    const c = canvasRef.current; const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height); ctx.restore()
    dirty.current = false
    setEmpty(true)
    onChange(null)
  }

  return (
    <div>
      {label && (
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted, #8B8178)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
            {label}
          </span>
          {!empty && (
            <button type="button" onClick={clear}
              style={{ border: 0, background: 'none', color: 'var(--sann-terracotta, #B23D1D)', fontSize: 'var(--fs-caption)', cursor: 'pointer', padding: 0 }}>
              ล้างลายเซ็น
            </button>
          )}
        </div>
      )}
      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
          style={{
            width: '100%', height: 150, display: 'block',
            borderRadius: 12, background: '#fff',
            border: `1px ${empty ? 'dashed' : 'solid'} var(--sann-line, #E5DED4)`,
            // Without this the browser pans the page instead of drawing.
            touchAction: 'none', cursor: 'crosshair',
          }}
        />
        {empty && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            pointerEvents: 'none', color: 'var(--sann-muted, #B0A79C)', fontSize: 'var(--fs-small)',
          }}>
            ✍️ เซ็นชื่อตรงนี้
          </div>
        )}
      </div>
    </div>
  )
}
