'use client'
// /laundry — the laundry book, on a phone, for whoever is working today.
//
// Replaces a carbon-paper slip. Three stages, because three different people
// are answerable for a bundle of linen:
//
//   1. ส่งผ้า      — count what leaves, sign for it
//   2. นับผ้ากลับ  — count what comes back, sign for it; the shortfall is
//                    computed on the spot, while the driver is still there
//   3. ตรวจสอบ     — an HK Manager re-checks in the admin app
//
// There is no login here on purpose: there is no permanent housekeeper, and a
// password nobody has been issued is a reason to write the count on the back of
// a receipt instead. The drawn signature carries the same weight the paper slip
// gave it, and the third stage — the one that actually catches a loss — is the
// one that requires a staff account.
//
// SHAPE
//
// The same stepped frame as the guest check-in at /stay: sticky bar, progress
// rail, one question per screen, action pinned to the thumb. Staff already read
// that flow over guests' shoulders, and a form that behaves the way the one
// beside it behaves needs less explaining than any instructions would.
//
// The order matters. Review comes before the signature, and the signature is
// last — you sign a completed document, not a blank one, and a summary shown
// after signing is a receipt rather than a check.
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { propertyTh } from '@/lib/property-th'
import { shrinkForUpload, MAX_UPLOAD } from '@/lib/photo-shrink'
import {
  LAUNDRY_ITEMS, LAUNDRY_VENDORS, LAUNDRY_STATUS,
  totalsOf, shortLines, daysOut, vendorLabel, ONE_VENDOR,
  type LaundryStatus,
} from '@/lib/laundry-items'

/* eslint-disable @typescript-eslint/no-explicit-any */

// ── Frame primitives, matched to /stay ─────────────────────────────────
function makeIcon(d: React.ReactNode) {
  return function Icon({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
        {typeof d === 'string' ? <path d={d} /> : d}
      </svg>
    )
  }
}
const Ico = {
  Lock: makeIcon(<g><rect x="5" y="11" width="14" height="9.5" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2.5" /></g>),
  Check: makeIcon('m4.5 12 5 5 10-10'),
  ArrowR: makeIcon('M4.5 12h15m-5-5 5 5-5 5'),
  Basket: makeIcon(<g><path d="M4 9h16l-1.4 9.2A2 2 0 0 1 16.6 20H7.4a2 2 0 0 1-2-1.8L4 9Z" /><path d="M9 9 12 3l3 6" /></g>),
  User: makeIcon(<g><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20.5a7 7 0 0 1 14 0" /></g>),
  Calendar: makeIcon(<g><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></g>),
  Pen: makeIcon('M4 20l3-1 11-11-2-2L5 17l-1 3Zm12-12 2 2'),
  Note: makeIcon(<g><rect x="4" y="3.5" width="16" height="17" rx="2" /><path d="M8 8.5h8M8 12.5h8M8 16.5h5" /></g>),
  Warn: makeIcon(<g><path d="M12 3.5 21 19H3l9-15.5Z" /><path d="M12 10v4M12 16.5h.01" /></g>),
  Home: makeIcon('M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5Z'),
  Camera: makeIcon(<g><path d="M3.5 8.5h3.2l1.6-2.4h7.4l1.6 2.4h3.2v10a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-10Z" /><circle cx="12" cy="13.2" r="3.4" /></g>),
  X: makeIcon('M6 6l12 12M18 6 6 18'),
}

const serif: React.CSSProperties = { fontFamily: 'var(--ff-serif)' }
const mono: React.CSSProperties = { fontFamily: 'var(--ff-mono)', letterSpacing: '-.01em' }

function TopBar({ url, busy, busyLabel }: { url: string; busy?: boolean; busyLabel?: string }) {
  return (
    <>
      {busy && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(250,246,238,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(2px)' }}>
          <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)' }}>{busyLabel ?? 'กำลังบันทึก…'}</div>
        </div>
      )}
      <div style={{ flexShrink: 0, height: 52, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line)', position: 'sticky', top: 0, zIndex: 20 }}>
        <div style={{ flex: 1, height: 34, display: 'flex', alignItems: 'center', gap: 7, padding: '0 12px', borderRadius: 999, background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', minWidth: 0 }}>
          <Ico.Lock size={13} color="var(--sann-success)" />
          <span style={{ ...mono, fontSize: 'var(--fs-small)', color: 'var(--sann-ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{url}</span>
        </div>
      </div>
    </>
  )
}

function Progress({ flow, step, total }: { flow: string; step: number; total: number }) {
  return (
    <div style={{ flexShrink: 0, padding: '14px 20px 12px', background: 'var(--sann-card)', borderBottom: '1px solid var(--sann-line-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }}>
        <span style={{ fontSize: 'var(--fs-small)', fontWeight: 500 }}>{flow}</span>
        <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ขั้น {step}/{total}</span>
      </div>
      <div style={{ display: 'flex', gap: 5 }}>
        {Array.from({ length: total }).map((_, i) => (
          <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i < step ? 'var(--sann-terracotta)' : 'var(--sann-line)' }} />
        ))}
      </div>
    </div>
  )
}

const Body = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) =>
  <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 16, ...style }}>{children}</div>

function CTA({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div style={{ flexShrink: 0, padding: '14px 20px 22px', background: 'var(--sann-card)', borderTop: '1px solid var(--sann-line)', display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 -8px 24px -16px rgba(74,52,46,.2)', position: 'sticky', bottom: 0, zIndex: 20 }}>
      {note && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', textAlign: 'center' }}>{note}</div>}
      <div style={{ display: 'flex', gap: 10 }}>{children}</div>
      <div style={{ height: 4, width: 120, borderRadius: 2, background: 'var(--sann-line)', alignSelf: 'center', marginTop: 2 }} />
    </div>
  )
}

function Btn({ children, primary, ghost, flex = 1, small, disabled, onClick }: {
  children: React.ReactNode; primary?: boolean; ghost?: boolean; flex?: number; small?: boolean; disabled?: boolean; onClick?: () => void
}) {
  const base: React.CSSProperties = {
    flex, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    padding: small ? '12px 16px' : '16px 20px', borderRadius: 'var(--r-md)',
    fontFamily: 'var(--ff-sans)', fontSize: small ? 14 : 16, fontWeight: 500,
    cursor: disabled ? 'default' : 'pointer', border: '1px solid transparent',
    opacity: disabled ? 0.55 : 1, whiteSpace: 'nowrap',
  }
  if (primary) return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-terracotta)', color: '#fff', boxShadow: '0 8px 20px -8px rgba(178,61,29,.6)' }}>{children}</button>
  // Outlined rather than bare: a secondary action still has to look like an
  // action. Next to a filled primary, borderless text reads as a caption.
  if (ghost) return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-card)', color: 'var(--sann-muted)', border: '1px solid var(--sann-line)' }}>{children}</button>
  return <button disabled={disabled} onClick={onClick} style={{ ...base, background: 'var(--sann-card)', color: 'var(--sann-ink)', border: '1px solid var(--sann-line)' }}>{children}</button>
}

const Eyebrow = ({ children }: { children: React.ReactNode }) =>
  <div style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', letterSpacing: '.14em', textTransform: 'uppercase' }}>{children}</div>
const Title = ({ children, size = 28 }: { children: React.ReactNode; size?: number }) =>
  <div style={{ ...serif, fontSize: size, lineHeight: 1.1 }}>{children}</div>
const Sub = ({ children }: { children: React.ReactNode }) =>
  <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-muted)', marginTop: 8 }}>{children}</div>

function Field({ label, value, onChange, placeholder, icon: I, ok, type = 'text' }: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string
  icon?: React.ComponentType<{ size?: number; color?: string }>; ok?: boolean; type?: string
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {label && <Eyebrow>{label}</Eyebrow>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--sann-card)', border: '1px solid var(--sann-line)' }}>
        {I && <I size={18} color="var(--sann-muted)" />}
        <input type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
          style={{ flex: 1, fontSize: 'var(--fs-heading)', color: 'var(--sann-ink)', border: 'none', outline: 'none', background: 'transparent', minWidth: 0, fontFamily: 'var(--ff-sans)' }} />
        {ok && <Ico.Check size={16} color="var(--sann-success)" />}
      </div>
    </div>
  )
}

/** key: value, the same line the check-in review screen uses. */
const Row = ({ k, v, accent }: { k: string; v: React.ReactNode; accent?: boolean }) => (
  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 14, padding: '9px 0', borderBottom: '1px solid var(--sann-line-2)' }}>
    <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', flexShrink: 0 }}>{k}</span>
    <span style={{ fontSize: 'var(--fs-body)', color: accent ? 'var(--sann-terracotta)' : 'var(--sann-ink)', fontWeight: accent ? 600 : 400, textAlign: 'right' }}>{v}</span>
  </div>
)

const ErrBanner = ({ msg }: { msg: string }) => (
  <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 'var(--r-md)', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 'var(--fs-small)', lineHeight: 1.6 }}>
    <Ico.Warn size={17} color="#B91C1C" /> <span>{msg}</span>
  </div>
)

// ── Signature pad, styled to the frame ─────────────────────────────────
function SignPad({ name, onChange }: { name: string; onChange: (d: string | null) => void }) {
  const ref = useState<{ el: HTMLCanvasElement | null }>({ el: null })[0]
  const [empty, setEmpty] = useState(true)
  const drawing = useState<{ on: boolean }>({ on: false })[0]

  const setup = useCallback((el: HTMLCanvasElement | null) => {
    ref.el = el
    if (!el) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const r = el.getBoundingClientRect()
    el.width = Math.round(r.width * dpr); el.height = Math.round(r.height * dpr)
    const ctx = el.getContext('2d'); if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.strokeStyle = '#4A342E'
  }, [ref])

  const at = (e: React.PointerEvent) => {
    const r = ref.el!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    const ctx = ref.el?.getContext('2d'); if (!ctx) return
    try { ref.el!.setPointerCapture(e.pointerId) } catch { /* headless */ }
    drawing.on = true
    const { x, y } = at(e)
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + .1, y + .1); ctx.stroke()
    setEmpty(false)
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.on) return
    e.preventDefault()
    const ctx = ref.el?.getContext('2d'); if (!ctx) return
    const { x, y } = at(e); ctx.lineTo(x, y); ctx.stroke()
  }
  const up = () => {
    if (!drawing.on) return
    drawing.on = false
    onChange(ref.el?.toDataURL('image/png') ?? null)
  }
  const clear = () => {
    const el = ref.el, ctx = el?.getContext('2d'); if (!el || !ctx) return
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.width, el.height); ctx.restore()
    setEmpty(true); onChange(null)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Eyebrow>ลายเซ็น {name || ''}</Eyebrow>
        {!empty && <button onClick={clear} style={{ border: 0, background: 'none', color: 'var(--sann-terracotta)', fontSize: 'var(--fs-caption)', cursor: 'pointer', padding: 0 }}>ล้าง</button>}
      </div>
      <div style={{ position: 'relative' }}>
        <canvas ref={setup} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
          style={{
            width: '100%', height: 170, display: 'block', borderRadius: 'var(--r-md)',
            background: 'var(--sann-card)', touchAction: 'none', cursor: 'crosshair',
            border: `1px ${empty ? 'dashed' : 'solid'} var(--sann-line)`,
          }} />
        {empty && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: 'var(--sann-muted)' }}>
            <Ico.Pen size={20} color="var(--sann-muted)" />
            <span style={{ fontSize: 'var(--fs-small)' }}>เซ็นชื่อตรงนี้ด้วยนิ้ว</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Types ──────────────────────────────────────────────────────────────
interface Prop { id: string; name: string; slug: string }
interface Batch {
  id: string; vendor: string; sent_date: string; sent_by: string
  status: LaundryStatus; returned_date: string | null; received_by: string | null
  verified_by: string | null; verify_note: string | null
  items: Record<string, { sent?: number; returned?: number; returned_reported?: number }>
  note: string | null
  totals: { sent: number; returned: number; short: number }
}

const SHELL: React.CSSProperties = {
  minHeight: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--sann-bg)',
  maxWidth: 520, margin: '0 auto',
}

export default function LaundryPage() {
  return (
    <Suspense fallback={<div style={SHELL}><TopBar url="app.sannstay.com/laundry" /><Body><Sub>กำลังโหลด…</Sub></Body></div>}>
      <Inner />
    </Suspense>
  )
}

function Inner() {
  const router = useRouter()
  const slug = useSearchParams().get('p')

  const [props, setProps] = useState<Prop[]>([])
  const [property, setProperty] = useState<Prop | null>(null)
  const [batches, setBatches] = useState<Batch[]>([])
  const [today, setToday] = useState('')
  const [loading, setLoading] = useState(true)
  const [flow, setFlow] = useState<'list' | 'send' | 'return'>('list')
  const [target, setTarget] = useState<Batch | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/laundry${slug ? `?property=${slug}` : ''}`)
      const j = await r.json()
      setProps(j.properties ?? []); setProperty(j.property ?? null)
      setBatches(j.batches ?? []); setToday(j.today ?? '')
    } catch { setMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' }) }
    finally { setLoading(false) }
  }, [slug])
  useEffect(() => { void load() }, [load])

  // ── Landing ──────────────────────────────────────────────────────────
  if (!slug) {
    return (
      <div style={SHELL}>
        <TopBar url="app.sannstay.com/laundry" />
        <Body>
          <div>
            <Title>บันทึกส่งผ้าซัก</Title>
            <Sub>เลือกที่พักที่จะบันทึก</Sub>
          </div>
          {loading && <Sub>กำลังโหลด…</Sub>}
          <div style={{ display: 'grid', gap: 12 }}>
            {props.map(p => (
              <button key={p.id} onClick={() => router.push(`/laundry?p=${p.slug}`)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 14, width: '100%', textAlign: 'left',
                  padding: '18px', borderRadius: 'var(--r-lg)', cursor: 'pointer', font: 'inherit',
                  background: 'var(--sann-card)', border: '1px solid var(--sann-line)', boxShadow: 'var(--shadow-sm)',
                }}>
                <span style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--sann-bg-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Ico.Home size={21} color="var(--sann-terracotta)" />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 'var(--fs-heading)', color: 'var(--sann-ink)' }}>{propertyTh(p)}</span>
                  <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>แตะเพื่อบันทึกผ้าซัก</span>
                </span>
                <Ico.ArrowR size={18} color="var(--sann-muted)" />
              </button>
            ))}
          </div>
        </Body>
      </div>
    )
  }

  if (flow === 'send' && property) {
    return <SendFlow property={property} today={today}
      onDone={n => { setFlow('list'); setMsg({ ok: true, text: `บันทึกส่งผ้าแล้ว ${n} ชิ้น` }); void load() }}
      onCancel={() => setFlow('list')} />
  }
  if (flow === 'return' && target) {
    return <ReturnFlow batch={target} today={today}
      onDone={short => {
        setFlow('list'); setTarget(null)
        setMsg(short > 0
          ? { ok: false, text: `บันทึกแล้ว — ผ้าขาด ${short} ชิ้น ส่งให้ HK Manager ตรวจสอบ` }
          : { ok: true, text: 'บันทึกแล้ว — ผ้าครบทุกชิ้น' })
        void load()
      }}
      onCancel={() => { setFlow('list'); setTarget(null) }} />
  }

  const open = batches.filter(b => b.status === 'sent')
  const done = batches.filter(b => b.status !== 'sent')

  return (
    <div style={SHELL}>
      <TopBar url="app.sannstay.com/laundry" />
      <Body>
        <div>
          {/* A bordered pill, not a coloured word. This is the only way back
              to the property picker, and a housekeeper who cannot find it
              records Hat Yai's linen against Thungsao — text floating above a
              heading does not read as something you press. */}
          <button onClick={() => router.push('/laundry')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 7, marginBottom: 12,
              padding: '8px 15px', borderRadius: 999, cursor: 'pointer', font: 'inherit',
              fontSize: 'var(--fs-small)', fontWeight: 600, color: 'var(--sann-ink)',
              background: 'var(--sann-card)', border: '1px solid var(--sann-line)',
              boxShadow: 'var(--shadow-sm)',
            }}>
            <Ico.Home size={15} color="var(--sann-terracotta)" /> เปลี่ยนที่พัก
          </button>
          <Title>{property ? propertyTh(property) : ''}</Title>
          <Sub>บันทึกส่งผ้าซัก · วันนี้ {today}</Sub>
        </div>

        {msg && (
          <div style={{
            display: 'flex', gap: 9, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 'var(--r-md)', fontSize: 'var(--fs-small)', lineHeight: 1.6,
            background: msg.ok ? '#F0F7EE' : '#FEF2F2', border: `1px solid ${msg.ok ? '#CBE0C2' : '#FECACA'}`,
            color: msg.ok ? '#3F5A34' : '#991B1B',
          }}>
            {msg.ok ? <Ico.Check size={17} color="#5C7A4F" /> : <Ico.Warn size={17} color="#B91C1C" />}
            <span>{msg.text}</span>
          </div>
        )}

        {loading && <Sub>กำลังโหลด…</Sub>}

        {open.length > 0 && (
          <div>
            <Eyebrow>รอผ้ากลับ · {open.length} รอบ</Eyebrow>
            <div style={{ display: 'grid', gap: 10, marginTop: 9 }}>
              {open.map(b => {
                // Two nights is the normal turnaround. Past that somebody needs
                // to ring the laundry rather than wait another day.
                const out = daysOut(b.sent_date, today)
                return (
                  <div key={b.id} style={{ background: 'var(--sann-card)', border: `1px solid ${out >= 2 ? '#FCA5A5' : 'var(--sann-line)'}`, borderRadius: 'var(--r-lg)', padding: 15, boxShadow: 'var(--shadow-sm)' }}>
                    <BatchLines b={b} today={today} />
                    {out >= 2 && (
                      <div style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 'var(--fs-caption)', color: '#B91C1C', fontWeight: 600, marginTop: 8 }}>
                        <Ico.Warn size={15} color="#B91C1C" /> ส่งไปแล้ว {out} วัน — ติดต่อโรงซัก
                      </div>
                    )}
                    <div style={{ marginTop: 12 }}>
                      <Btn small onClick={() => { setMsg(null); setTarget(b); setFlow('return') }}>
                        <Ico.Check size={15} /> นับผ้ากลับ
                      </Btn>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {done.length > 0 && (
          <div>
            <Eyebrow>ประวัติล่าสุด</Eyebrow>
            <div style={{ display: 'grid', gap: 10, marginTop: 9 }}>
              {done.map(b => (
                <div key={b.id} style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 15, boxShadow: 'var(--shadow-sm)' }}>
                  <BatchLines b={b} today={today} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* An empty book showed one button and the words "no history yet",
            which reads as though sending is all this app does. The counting-back
            half only appears once something has been sent — there is nothing to
            count back before that — so with no batches on file the screen has to
            say the second step exists rather than let it be discovered by
            accident. */}
        {!loading && !batches.length && (
          <div style={{ background: 'var(--sann-card)', border: '1px dashed var(--sann-line)', borderRadius: 'var(--r-lg)', padding: 18 }}>
            <Sub>ยังไม่มีประวัติการส่งผ้า</Sub>
            <div style={{ display: 'grid', gap: 11, marginTop: 14 }}>
              {[
                ['1', 'ส่งผ้าซัก', 'นับผ้าที่ส่ง เลือกโรงซัก แล้วเซ็นชื่อผู้ส่ง'],
                ['2', 'นับผ้ากลับ', 'พอผ้ามาส่งคืน รอบที่ค้างจะขึ้นตรงนี้ ให้กดปุ่ม “นับผ้ากลับ” บนรอบนั้น'],
              ].map(([n, head, sub]) => (
                <div key={n} style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
                  <span style={{
                    ...mono, flexShrink: 0, width: 22, height: 22, borderRadius: 999, fontSize: 11.5,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'var(--sann-terracotta)', color: '#fff', fontWeight: 700,
                  }}>{n}</span>
                  <div>
                    <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{head}</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', lineHeight: 1.6 }}>{sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Body>

      <CTA>
        <Btn primary onClick={() => { setMsg(null); setFlow('send') }}>
          <Ico.Basket size={18} /> ส่งผ้าซักใหม่
        </Btn>
      </CTA>
    </div>
  )
}

// ── Send: 1 ข้อมูล → 2 นับผ้า → 3 ตรวจทาน → 4 เซ็นชื่อ ─────────────────
function SendFlow({ property, today, onDone, onCancel }: {
  property: Prop; today: string; onDone: (total: number) => void; onCancel: () => void
}) {
  const [step, setStep] = useState(1)
  // Pre-selected when there is only one laundry to send to. A list of one is
  // not a choice, and asking for it teaches the reader to tap past this screen
  // — which is the screen that also carries the date.
  const [vendor, setVendor] = useState(ONE_VENDOR ? LAUNDRY_VENDORS[0].key : '')
  const [date, setDate] = useState(today)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [sig, setSig] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const filled = LAUNDRY_ITEMS.filter(i => (Number(counts[i.key]) || 0) > 0)
  const total = filled.reduce((s, i) => s + (Number(counts[i.key]) || 0), 0)

  async function submit() {
    setErr(null)
    if (!sig) return setErr('กรุณาเซ็นชื่อก่อนยืนยัน')
    setBusy(true)
    try {
      const r = await fetch('/api/laundry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property: property.slug, vendor, sent_date: date, sent_by: name.trim(),
          sent_signature: sig, note,
          items: Object.fromEntries(LAUNDRY_ITEMS.map(i => [i.key, Number(counts[i.key]) || 0])),
        }),
      })
      const j = await r.json()
      if (!r.ok) { setErr(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      onDone(total)
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  return (
    <div style={SHELL}>
      <TopBar url="app.sannstay.com/laundry" busy={busy} />
      <Progress flow={`ส่งผ้าซัก · ${propertyTh(property)}`} step={step} total={4} />

      {step === 1 && (
        <>
          <Body>
            <div>
              <Title>{ONE_VENDOR ? 'ส่งผ้าซัก' : 'ส่งไปโรงซักไหน'}</Title>
              <Sub>{ONE_VENDOR ? 'ใส่วันที่และชื่อผู้ส่ง' : 'เลือกโรงซัก แล้วใส่วันที่และชื่อผู้ส่ง'}</Sub>
            </div>
            {ONE_VENDOR ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: 'var(--r-md)', background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)' }}>
                <Ico.Basket size={19} color="var(--sann-terracotta)" />
                <span>
                  <span style={{ display: 'block', fontSize: 'var(--fs-body)', color: 'var(--sann-ink)', fontWeight: 600 }}>{LAUNDRY_VENDORS[0].th}</span>
                  {LAUNDRY_VENDORS[0].sub && <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 1 }}>{LAUNDRY_VENDORS[0].sub}</span>}
                </span>
              </div>
            ) : (
            <div style={{ display: 'grid', gap: 9 }}>
              {LAUNDRY_VENDORS.map(v => (
                <button key={v.key} onClick={() => setVendor(v.key)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12, padding: '15px 16px', borderRadius: 'var(--r-md)',
                    cursor: 'pointer', textAlign: 'left', font: 'inherit',
                    border: `1.5px solid ${vendor === v.key ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                    background: vendor === v.key ? 'var(--sann-bg-2)' : 'var(--sann-card)',
                  }}>
                  <span style={{ width: 19, height: 19, borderRadius: 10, flexShrink: 0, background: 'var(--sann-card)', border: `5.5px solid ${vendor === v.key ? 'var(--sann-terracotta)' : 'var(--sann-line)'}` }} />
                  <span>
                    <span style={{ display: 'block', fontSize: 'var(--fs-body)', color: 'var(--sann-ink)' }}>{v.th}</span>
                    {v.sub && <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 1 }}>{v.sub}</span>}
                  </span>
                </button>
              ))}
            </div>
            )}
            <Field label="วันที่ส่งผ้า" type="date" value={date} onChange={setDate} icon={Ico.Calendar} />
            <Field label="ชื่อผู้ส่ง" value={name} onChange={setName} placeholder="ชื่อ-นามสกุล" icon={Ico.User} ok={!!name.trim()} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA>
            <Btn ghost flex={0} onClick={onCancel}>ยกเลิก</Btn>
            <Btn primary flex={2} onClick={() => {
              if (!vendor) return setErr('กรุณาเลือกโรงซัก')
              if (!name.trim()) return setErr('กรุณาใส่ชื่อผู้ส่ง')
              setErr(null); setStep(2)
            }}>ถัดไป <Ico.ArrowR size={17} /></Btn>
          </CTA>
        </>
      )}

      {step === 2 && (
        <>
          <Body>
            <div><Title>นับจำนวนผ้า</Title><Sub>ใส่เฉพาะรายการที่ส่ง เว้นว่างได้ถ้าไม่มี</Sub></div>
            <CountGrid values={counts} onChange={(k, v) => setCounts(c => ({ ...c, [k]: v }))} />
            <Field label="หมายเหตุ (ถ้ามี)" value={note} onChange={setNote} placeholder="เช่น ผ้าเปื้อนหนัก 2 ผืน" icon={Ico.Note} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA note={`รวม ${total} ชิ้น · ${filled.length} รายการ`}>
            <Btn ghost flex={0} onClick={() => setStep(1)}>ย้อนกลับ</Btn>
            <Btn primary flex={2} onClick={() => {
              if (!total) return setErr('กรุณาใส่จำนวนผ้าอย่างน้อย 1 รายการ')
              setErr(null); setStep(3)
            }}>ตรวจทาน <Ico.ArrowR size={17} /></Btn>
          </CTA>
        </>
      )}

      {/* The check the paper slip never had: read it back before you sign. */}
      {step === 3 && (
        <>
          <Body>
            <div><Title>ตรวจทานก่อนยืนยัน</Title><Sub>ตรวจให้ตรงกับผ้าที่อยู่ตรงหน้า แก้ได้ก่อนเซ็นชื่อ</Sub></div>
            <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: '4px 16px 10px', boxShadow: 'var(--shadow-sm)' }}>
              <Row k="ที่พัก" v={propertyTh(property)} />
              <Row k="โรงซัก" v={vendorLabel(vendor)} />
              <Row k="วันที่ส่ง" v={date} />
              <Row k="ผู้ส่ง" v={name} />
              {note && <Row k="หมายเหตุ" v={note} />}
            </div>
            <div>
              <Eyebrow>รายการผ้าที่ส่ง</Eyebrow>
              <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: '4px 16px 10px', marginTop: 8, boxShadow: 'var(--shadow-sm)' }}>
                {filled.map(i => <Row key={i.key} k={i.th} v={`${Number(counts[i.key])} ชิ้น`} />)}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 12 }}>
                  <span style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-ink)' }}>รวมทั้งหมด</span>
                  <span style={{ ...serif, fontSize: 'var(--fs-display-sm)', color: 'var(--sann-terracotta)' }}>{total} <span style={{ fontSize: 'var(--fs-body)', fontFamily: 'var(--ff-sans)', color: 'var(--sann-muted)' }}>ชิ้น</span></span>
                </div>
              </div>
            </div>
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA>
            <Btn ghost flex={0} onClick={() => setStep(2)}>แก้ไข</Btn>
            <Btn primary flex={2} onClick={() => { setErr(null); setStep(4) }}>
              ถูกต้อง เซ็นชื่อ <Ico.ArrowR size={17} />
            </Btn>
          </CTA>
        </>
      )}

      {step === 4 && (
        <>
          <Body>
            <div><Title>เซ็นชื่อผู้ส่ง</Title><Sub>ยืนยันว่าส่งผ้า {total} ชิ้น ให้ {vendorLabel(vendor)} วันที่ {date}</Sub></div>
            <SignPad name={name} onChange={setSig} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA note={!sig ? 'เซ็นชื่อก่อนจึงจะบันทึกได้' : undefined}>
            <Btn ghost flex={0} onClick={() => setStep(3)}>ย้อนกลับ</Btn>
            <Btn primary flex={2} disabled={!sig || busy} onClick={submit}>
              {busy ? 'กำลังบันทึก…' : <>ยืนยันการส่งผ้า <Ico.Check size={17} /></>}
            </Btn>
          </CTA>
        </>
      )}
    </div>
  )
}

/**
 * The laundry's own slip, photographed at the door.
 *
 * Uploaded the moment it is chosen rather than held until the end: the
 * housekeeper is on a phone next to the van, and a 3 MB photo travelling at the
 * same instant as the final submit is how a submit times out. By the time she
 * signs, the file is already stored and the count carries only its path.
 *
 * `capture="environment"` opens the rear camera straight away on a phone while
 * still allowing a saved file to be picked, so photographing the slip and
 * attaching a scan the shop emailed are the same button.
 *
 * SHRUNK ON THE PHONE FIRST, which is not an optimisation. Vercel refuses a
 * request body over 4.5 MB before any of our code runs, and an Android camera
 * hands over a full-resolution JPEG of 4–12 MB where an iPhone's HEIC is 2 —
 * so this upload worked for whoever tested it and failed for the housekeeper
 * actually standing next to the van. See lib/photo-shrink.
 */
function BillTile({ batchId, path, onPath }: {
  batchId: string; path: string | null; onPath: (p: string | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function pick(f: File) {
    setErr(null)
    // Shown from the local file, so the slip appears instantly and stays
    // visible even if the upload is still in flight.
    setPreview(f.type.startsWith('image/') ? URL.createObjectURL(f) : null)
    setBusy(true)
    try {
      const blob = await shrinkForUpload(f)
      // Only something that could not be redrawn gets here still oversized: a
      // PDF, or an image this browser cannot decode. Said in words, because
      // the alternative is the platform answering with English and a code.
      if (blob.size > MAX_UPLOAD) {
        setErr('ไฟล์ใหญ่เกินไป (เกิน 4 MB) — ถ้าเป็นไฟล์ PDF ลองถ่ายรูปบิลแทน')
        setPreview(null); return
      }
      const fd = new FormData()
      fd.append('id', batchId)
      // With the filename, so the server can still read an extension off it
      // when a phone hands over a photo with no content type at all.
      fd.append('file', blob, f.name || 'bill.jpg')
      const r = await fetch('/api/laundry/bill', { method: 'POST', body: fd })
      if (!r.ok) {
        // A 413 comes from Vercel, not from us, and carries plain text — so
        // reading it as JSON would turn a knowable cause into 'แนบไฟล์ไม่สำเร็จ'.
        const j = r.status === 413 ? null : await r.json().catch(() => null)
        setErr(j?.error ?? (r.status === 413
          ? 'รูปใหญ่เกินไป ลองถ่ายใหม่อีกครั้ง'
          : 'แนบไฟล์ไม่สำเร็จ'))
        setPreview(null); return
      }
      const j = await r.json().catch(() => ({} as any))
      onPath(j.path)
    } catch { setErr('เชื่อมต่อไม่สำเร็จ'); setPreview(null) }
    finally { setBusy(false) }
  }

  return (
    <div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 6 }}>
        รูปบิลจากโรงซัก <span style={{ color: 'var(--sann-muted)' }}>· ไม่บังคับ</span>
      </div>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" capture="environment"
        style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = '' }} />

      {path ? (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 12, borderRadius: 'var(--r-md)', background: '#F0F7EE', border: '1px solid #CBE0C2' }}>
          {preview
            ? <img src={preview} alt="" style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
            : <span style={{ width: 54, height: 54, borderRadius: 8, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Ico.Note size={22} color="#5C7A4F" /></span>}
          <span style={{ flex: 1, fontSize: 'var(--fs-small)', color: '#3F5A34', fontWeight: 600 }}>แนบบิลแล้ว</span>
          <button onClick={() => { setPreview(null); onPath(null) }}
            style={{ border: 0, background: 'none', cursor: 'pointer', padding: 6, display: 'flex' }} aria-label="เอาออก">
            <Ico.X size={17} color="#8A7A6D" />
          </button>
        </div>
      ) : (
        <button onClick={() => inputRef.current?.click()} disabled={busy}
          style={{
            width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
            padding: '20px 14px', borderRadius: 'var(--r-md)', cursor: busy ? 'default' : 'pointer',
            font: 'inherit', background: 'var(--sann-bg-2)', border: '1.5px dashed var(--sann-line)',
          }}>
          <Ico.Camera size={24} color="var(--sann-terracotta)" />
          <span style={{ fontSize: 'var(--fs-body)', fontWeight: 600, color: 'var(--sann-ink)' }}>
            {busy ? 'กำลังอัปโหลด…' : 'ถ่ายรูปบิล หรือเลือกไฟล์'}
          </span>
          <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>เก็บไว้เป็นหลักฐานคู่กับยอดที่นับได้</span>
        </button>
      )}
      {err && <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginTop: 6 }}>{err}</div>}
    </div>
  )
}

// ── Return: 1 ข้อมูล → 2 นับผ้า → 3 ตรวจทาน → 4 เซ็นชื่อ ───────────────
function ReturnFlow({ batch, today, onDone, onCancel }: {
  batch: Batch; today: string; onDone: (short: number) => void; onCancel: () => void
}) {
  const [step, setStep] = useState(1)
  const [date, setDate] = useState(today)
  const [name, setName] = useState('')
  const [sig, setSig] = useState<string | null>(null)
  const [bill, setBill] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Pre-filled with what was sent, because the answer is usually "all of it"
  // and typing 24 numbers to say so is how a count stops being done.
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(LAUNDRY_ITEMS.map(i => [i.key, String(batch.items?.[i.key]?.sent ?? 0)])))

  const sentTotal = totalsOf(batch.items).sent
  const backTotal = LAUNDRY_ITEMS.reduce((s, i) => s + (Number(counts[i.key]) || 0), 0)
  const short = sentTotal - backTotal
  const off = LAUNDRY_ITEMS
    .map(i => ({ th: i.th, sent: Number(batch.items?.[i.key]?.sent) || 0, back: Number(counts[i.key]) || 0 }))
    .filter(x => x.sent !== x.back)

  async function submit() {
    setErr(null)
    if (!sig) return setErr('กรุณาเซ็นชื่อก่อนยืนยัน')
    setBusy(true)
    try {
      const r = await fetch('/api/laundry', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: batch.id, returned_date: date, received_by: name.trim(), received_signature: sig,
          items: Object.fromEntries(LAUNDRY_ITEMS.map(i => [i.key, Number(counts[i.key]) || 0])),
          bill_photo_url: bill,
        }),
      })
      const j = await r.json()
      if (!r.ok) { setErr(j.error ?? 'บันทึกไม่สำเร็จ'); return }
      onDone(Math.max(0, short))
    } catch { setErr('เชื่อมต่อไม่สำเร็จ') }
    finally { setBusy(false) }
  }

  return (
    <div style={SHELL}>
      <TopBar url="app.sannstay.com/laundry" busy={busy} />
      <Progress flow="นับผ้ากลับ" step={step} total={4} />

      {step === 1 && (
        <>
          <Body>
            <div><Title>รับผ้ากลับ</Title><Sub>{vendorLabel(batch.vendor)} · ส่งเมื่อ {batch.sent_date} โดย {batch.sent_by} · รวม {sentTotal} ชิ้น</Sub></div>
            <Field label="วันที่รับผ้ากลับ" type="date" value={date} onChange={setDate} icon={Ico.Calendar} />
            <Field label="ชื่อผู้รับ / ผู้นับ" value={name} onChange={setName} placeholder="ชื่อ-นามสกุล" icon={Ico.User} ok={!!name.trim()} />
            <BillTile batchId={batch.id} path={bill} onPath={setBill} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA>
            <Btn ghost flex={0} onClick={onCancel}>ยกเลิก</Btn>
            <Btn primary flex={2} onClick={() => {
              if (!name.trim()) return setErr('กรุณาใส่ชื่อผู้รับ/นับ')
              setErr(null); setStep(2)
            }}>ถัดไป <Ico.ArrowR size={17} /></Btn>
          </CTA>
        </>
      )}

      {step === 2 && (
        <>
          <Body>
            <div><Title>นับผ้าที่ได้กลับ</Title><Sub>กรอกไว้ให้เท่าจำนวนที่ส่งแล้ว — แก้เฉพาะรายการที่ไม่ครบ</Sub></div>
            <CountGrid values={counts} sentRef={batch.items} onChange={(k, v) => setCounts(c => ({ ...c, [k]: v }))} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA note={`ส่งไป ${sentTotal} · นับได้ ${backTotal}`}>
            <Btn ghost flex={0} onClick={() => setStep(1)}>ย้อนกลับ</Btn>
            <Btn primary flex={2} onClick={() => { setErr(null); setStep(3) }}>ตรวจทาน <Ico.ArrowR size={17} /></Btn>
          </CTA>
        </>
      )}

      {step === 3 && (
        <>
          <Body>
            <div><Title>ตรวจทานก่อนยืนยัน</Title><Sub>ยอดนี้จะถูกส่งให้ HK Manager ตรวจสอบ</Sub></div>

            {/* The shortfall, before the signature — so a wrong count is caught
                while the driver is still standing there. */}
            <div style={{
              padding: '16px 18px', borderRadius: 'var(--r-lg)',
              background: short > 0 ? '#FEF2F2' : short < 0 ? '#FFF7ED' : '#F0F7EE',
              border: `1px solid ${short > 0 ? '#FECACA' : short < 0 ? '#FED7AA' : '#CBE0C2'}`,
            }}>
              <div style={{ ...serif, fontSize: 'var(--fs-display-sm)', color: short > 0 ? '#991B1B' : short < 0 ? '#9A3412' : '#3F5A34' }}>
                {short > 0 ? `ผ้าขาด ${short} ชิ้น` : short < 0 ? `เกินมา ${-short} ชิ้น` : 'ผ้าครบทุกชิ้น'}
              </div>
              <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginTop: 5 }}>ส่งไป {sentTotal} · ได้กลับ {backTotal}</div>
            </div>

            <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', padding: '4px 16px 10px', boxShadow: 'var(--shadow-sm)' }}>
              <Row k="โรงซัก" v={vendorLabel(batch.vendor)} />
              <Row k="ส่งเมื่อ" v={`${batch.sent_date} · ${batch.sent_by}`} />
              <Row k="รับกลับ" v={date} />
              <Row k="ผู้นับ" v={name} />
              <Row k="บิลจากโรงซัก" v={bill ? "แนบแล้ว" : "ไม่ได้แนบ"} accent={!bill} />
            </div>

            {off.length > 0 && (
              <div>
                <Eyebrow>รายการที่ไม่ตรง</Eyebrow>
                <div style={{ background: 'var(--sann-card)', border: '1px solid #FECACA', borderRadius: 'var(--r-lg)', padding: '4px 16px 10px', marginTop: 8 }}>
                  {off.map(o => (
                    <Row key={o.th} k={o.th} accent
                      v={`ส่ง ${o.sent} → กลับ ${o.back} · ${o.sent > o.back ? `ขาด ${o.sent - o.back}` : `เกิน ${o.back - o.sent}`}`} />
                  ))}
                </div>
              </div>
            )}
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA>
            <Btn ghost flex={0} onClick={() => setStep(2)}>แก้ไข</Btn>
            <Btn primary flex={2} onClick={() => { setErr(null); setStep(4) }}>ถูกต้อง เซ็นชื่อ <Ico.ArrowR size={17} /></Btn>
          </CTA>
        </>
      )}

      {step === 4 && (
        <>
          <Body>
            <div>
              <Title>เซ็นชื่อผู้รับ</Title>
              <Sub>ยืนยันว่านับผ้าได้ {backTotal} ชิ้น จากที่ส่งไป {sentTotal} ชิ้น</Sub>
            </div>
            <SignPad name={name} onChange={setSig} />
            {err && <ErrBanner msg={err} />}
          </Body>
          <CTA note={!sig ? 'เซ็นชื่อก่อนจึงจะบันทึกได้' : short > 0 ? `จะบันทึกผ้าขาด ${short} ชิ้น` : undefined}>
            <Btn ghost flex={0} onClick={() => setStep(3)}>ย้อนกลับ</Btn>
            <Btn primary flex={2} disabled={!sig || busy} onClick={submit}>
              {busy ? 'กำลังบันทึก…' : <>ยืนยันการรับผ้า <Ico.Check size={17} /></>}
            </Btn>
          </CTA>
        </>
      )}
    </div>
  )
}

// ── Shared bits ────────────────────────────────────────────────────────
function CountGrid({ values, onChange, sentRef }: {
  values: Record<string, string>
  onChange: (key: string, value: string) => void
  sentRef?: Record<string, { sent?: number }>
}) {
  return (
    <div style={{ background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 'var(--r-lg)', overflow: 'hidden', boxShadow: 'var(--shadow-sm)' }}>
      {LAUNDRY_ITEMS.map((it, i) => {
        const sent = sentRef ? (Number(sentRef[it.key]?.sent) || 0) : null
        const now = Number(values[it.key]) || 0
        const off = sent !== null && now !== sent
        return (
          <div key={it.key} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
            borderTop: i ? '1px solid var(--sann-line-2)' : 0,
            // Rows that were not sent stay quiet: on the return screen twenty of
            // the twenty-four lines are usually zero.
            opacity: sentRef && !sent ? 0.4 : 1,
            background: off ? '#FEF2F2' : 'transparent',
          }}>
            <span style={{ ...mono, width: 20, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{it.no}</span>
            <span style={{ flex: 1, fontSize: 'var(--fs-body)', color: 'var(--sann-ink)' }}>
              {it.th}
              {sent !== null && sent > 0 && <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}> · ส่งไป {sent}</span>}
            </span>
            <input type="number" inputMode="numeric" min={0} max={9999}
              value={values[it.key] ?? ''} placeholder="0"
              onChange={e => onChange(it.key, e.target.value)}
              onFocus={e => e.currentTarget.select()}
              style={{
                width: 64, padding: '9px 8px', textAlign: 'center', fontSize: 'var(--fs-heading)',
                borderRadius: 'var(--r-sm, 12px)', background: 'var(--sann-bg-2)',
                border: `1px solid ${off ? '#FCA5A5' : 'var(--sann-line)'}`,
                color: 'var(--sann-ink)', fontFamily: 'var(--ff-sans)', outline: 'none',
              }} />
          </div>
        )
      })}
    </div>
  )
}

function BatchLines({ b, today }: { b: Batch; today: string }) {
  const st = LAUNDRY_STATUS[b.status]
  const t = b.totals ?? totalsOf(b.items)
  const lines = b.status !== 'sent' ? shortLines(b.items) : []
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
        <span style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: st.bg, color: st.fg }}>{st.th}</span>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{vendorLabel(b.vendor)}</span>
        <span style={{ flex: 1 }} />
        <span style={{ ...mono, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{b.sent_date}</span>
      </div>
      <div style={{ fontSize: 'var(--fs-body)', color: 'var(--sann-ink)' }}>
        ส่ง <b>{t.sent}</b> ชิ้น
        {b.status !== 'sent' && <> · กลับ <b>{t.returned}</b> ชิ้น</>}
        {b.status !== 'sent' && t.short > 0 && <span style={{ color: '#B91C1C', fontWeight: 700 }}> · ขาด {t.short}</span>}
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, lineHeight: 1.6 }}>
        ผู้ส่ง {b.sent_by}
        {b.received_by && <> · ผู้รับ {b.received_by} ({b.returned_date})</>}
        {b.verified_by && <> · ✓ ตรวจโดย {b.verified_by}</>}
        {b.status === 'sent' && <> · ออกไปแล้ว {daysOut(b.sent_date, today)} วัน</>}
      </div>
      {lines.length > 0 && (
        <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginTop: 5, lineHeight: 1.6 }}>
          {lines.map(l => `${l.th} ${l.short > 0 ? `ขาด ${l.short}` : `เกิน ${-l.short}`}`).join(' · ')}
        </div>
      )}
      {b.verify_note && (
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, fontStyle: 'italic' }}>ผู้ตรวจ: {b.verify_note}</div>
      )}
    </>
  )
}
