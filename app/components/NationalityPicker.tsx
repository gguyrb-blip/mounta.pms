'use client'
// Searchable nationality combobox — type a code (ALB), country name (albania),
// or Thai name (แอลเบเนีย). Stores the ICAO 3-letter code; the TM30 export uses
// the code, so display is free to be friendly. Dropdown is position:fixed so it
// is never clipped inside overflow:auto containers (e.g. the TM30 review table).
import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import {
  NATIONALITIES,
  NATIONALITY_BY_CODE,
  POPULAR_NATIONALITY_CODES,
  type Nationality,
} from '@/lib/tm30/nationalities'

const POP = new Set<string>(POPULAR_NATIONALITY_CODES as readonly string[])
const DEFAULT_LIST: Nationality[] = [
  ...NATIONALITIES.filter((n) => POP.has(n.code)),
  ...NATIONALITIES.filter((n) => !POP.has(n.code)).sort((a, b) => a.en.localeCompare(b.en)),
]

export default function NationalityPicker({
  value,
  onChange,
  className,
  style,
  invalid,
  placeholder,
  id,
}: {
  value: string
  onChange: (code: string) => void
  className?: string
  style?: React.CSSProperties
  invalid?: boolean
  placeholder?: string
  /** Put on the text input, so a form error can focus this control. */
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const sel = value ? NATIONALITY_BY_CODE[value] : undefined
  const label = sel ? `${sel.code} · ${sel.en}` : ''

  const results = useMemo(() => {
    const k = query.trim().toLowerCase()
    if (!k) return DEFAULT_LIST.slice(0, 80)
    const th = query.trim()
    return NATIONALITIES.filter(
      (n) => n.code.toLowerCase().includes(k) || n.en.toLowerCase().includes(k) || n.th.includes(th),
    ).slice(0, 80)
  }, [query])

  const place = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({ top: r.bottom + 2, left: r.left, width: Math.max(r.width, 240) })
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setEditing(false)
    setQuery('')
  }, [])

  useEffect(() => {
    if (!open) return
    place()
    const onScroll = () => place()
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    document.addEventListener('mousedown', onDoc)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
      document.removeEventListener('mousedown', onDoc)
    }
  }, [open, place, close])

  function openMenu() {
    setEditing(true)
    setQuery('')
    setActive(0)
    setOpen(true)
  }
  function pick(code: string) {
    onChange(code)
    close()
    inputRef.current?.blur()
  }
  function onKey(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') openMenu()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results[active]) pick(results[active].code)
    } else if (e.key === 'Escape') {
      close()
    }
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <input
        id={id}
        ref={inputRef}
        className={className}
        style={{ ...style, ...(invalid ? { borderColor: '#C0392B' } : {}) }}
        value={editing ? query : label}
        placeholder={placeholder || 'พิมพ์ค้นหา / type to search'}
        onFocus={openMenu}
        onChange={(e) => {
          setEditing(true)
          setQuery(e.target.value)
          setActive(0)
          if (!open) setOpen(true)
        }}
        onKeyDown={onKey}
        autoComplete="off"
        spellCheck={false}
      />
      {open && pos && (
        <ul
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: pos.width,
            maxHeight: 260,
            overflowY: 'auto',
            margin: 0,
            padding: 4,
            listStyle: 'none',
            background: '#fff',
            border: '1px solid var(--sann-line, #E5DED4)',
            borderRadius: 10,
            boxShadow: '0 12px 32px rgba(0,0,0,.16)',
            zIndex: 1000,
            fontSize: 'var(--fs-small)',
          }}
        >
          {results.length === 0 && (
            <li style={{ padding: '8px 10px', color: 'var(--sann-muted, #8B8178)' }}>ไม่พบ / no match</li>
          )}
          {results.map((n, i) => (
            <li
              key={n.code}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(n.code)
              }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '7px 10px',
                borderRadius: 6,
                cursor: 'pointer',
                background: i === active ? 'var(--sann-cream, #F4EFE8)' : 'transparent',
                display: 'flex',
                gap: 8,
                alignItems: 'baseline',
              }}
            >
              <span style={{ fontWeight: 700, minWidth: 34, color: 'var(--sann-red, #B23D1D)' }}>{n.code}</span>
              <span style={{ flex: 1 }}>{n.en}</span>
              <span style={{ color: 'var(--sann-muted, #8B8178)', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}>{n.th}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
