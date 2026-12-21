'use client'
// Housekeeping calendar — every property's cleaning roster on one page.
//
// This replaces a shared spreadsheet whose OUT/IN room numbers were copied by
// hand from the bookings. Those columns are derived here instead: a booking
// that moves updates the roster by itself, which the spreadsheet could never
// do. What staff still type — who cleans, the linen run, a note — is all this
// page stores.
import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { AdminTopbar } from '../../admin-shell'
import { RequestTag, specialRequest } from '@/lib/special-requests'

interface Unit { unit: string; ref: string; id: string; guest: string; requests?: string[] }
interface Cell {
  property_id: string
  outs: Unit[]
  ins: Unit[]
  stays: Unit[]
  staying: number
  housekeeper: string
  linen: string
  note: string
}
interface DayRow { day: string; properties: Cell[] }
interface Prop { id: string; name: string }

/** The sheet's own shorthand: TS for Thungsao, HDY for the Hatyai house. */
const shortName = (name: string) => (/thungsao/i.test(name) ? 'TS' : 'HDY')

const LINEN = ['รับ+ส่ง', 'ส่งอย่างเดียว', 'รับอย่างเดียว', '-']

const TH_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.']

/** The housekeeper reads Thai; the desk's English label rides along in brackets. */
const REQ_TH: Record<string, string> = {
  early_checkin: 'เข้าก่อนเวลา', late_checkin: 'เข้าดึก', late_checkout: 'ออกช้า',
  early_checkout: 'ออกก่อนเวลา', extra_bed: 'เตียงเสริม',
}
const reqText = (k: string) => REQ_TH[k] ? `${REQ_TH[k]} (${specialRequest(k).label})` : specialRequest(k).label

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
const shift = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * One day of the roster as a message to paste into LINE for the housekeeper —
 * what used to be a screenshot. Plain lines, one block per property, nothing
 * that only makes sense on this screen.
 */
function dayMessage(d: DayRow, props: Prop[]): string {
  const dt = new Date(`${d.day}T00:00:00Z`)
  const head = `งานแม่บ้าน · ${TH_DAYS[dt.getUTCDay()]} ${dt.getUTCDate()}/${dt.getUTCMonth() + 1}/${dt.getUTCFullYear()}`
  const list = (us: Unit[]) => us.length ? us.map(u => u.unit).join(', ') : '—'
  const blocks = d.properties.map(c => {
    const name = props.find(p => p.id === c.property_id)?.name ?? ''
    const lines = [`${shortName(name)} · ${name}`]
    if (!c.outs.length && !(c.stays ?? []).length && !c.ins.length) {
      lines.push('• ไม่มีห้องต้องทำ')
    } else {
      // Each room with a request gets its own line under the list it is in.
      const withAsks = (label: string, us: Unit[]) => {
        lines.push(`• ${label}: ${list(us)}`)
        us.filter(u => u.requests?.length).forEach(u => lines.push(`   – ${u.unit}: ${u.requests!.map(reqText).join(', ')}`))
      }
      withAsks('ออก (ทำความสะอาด)', c.outs)
      withAsks('พักต่อ', c.stays ?? [])
      withAsks('เข้า (เตรียมห้อง)', c.ins)
    }
    const who = [c.housekeeper && `แม่บ้าน: ${c.housekeeper}`, c.linen && `ผ้า: ${c.linen}`].filter(Boolean).join(' · ')
    if (who) lines.push(`• ${who}`)
    if (c.note) lines.push(`• โน้ต: ${c.note}`)
    return lines.join('\n')
  })
  return [head, ...blocks].join('\n\n')
}

/** Clipboard, with the old textarea route for browsers that refuse it. */
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy'); ta.remove(); return ok
  } catch { return false }
}

function fmtDay(day: string) {
  const d = new Date(`${day}T00:00:00Z`)
  return `${TH_DAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`
}

export default function HousekeepingCalendarPage() {
  const [from, setFrom] = useState(today)
  const [span, setSpan] = useState(14)
  const [props, setProps] = useState<Prop[]>([])
  const [days, setDays] = useState<DayRow[]>([])
  const [names, setNames] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState<Record<string, number>>({})

  const to = shift(from, span - 1)

  const load = useCallback(() => {
    setLoading(true)
    fetch(`/api/admin/housekeeping/calendar?from=${from}&to=${to}`)
      .then(r => r.json())
      .then(j => {
        setProps(j.properties ?? []); setDays(j.days ?? []); setNames(j.housekeepers ?? [])
      })
      .finally(() => setLoading(false))
  }, [from, to])
  useEffect(load, [load])

  // Typing must never wait for the network: the cell updates locally, the save
  // follows, and a tick confirms it landed.
  async function save(day: string, propertyId: string, field: 'housekeeper' | 'linen' | 'note', value: string) {
    setDays(ds => ds.map(d => d.day !== day ? d : {
      ...d, properties: d.properties.map(c => c.property_id === propertyId ? { ...c, [field]: value } : c),
    }))
    const r = await fetch('/api/admin/housekeeping/calendar', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ property_id: propertyId, day, [field]: value }),
    })
    if (r.ok) {
      const key = `${day}|${propertyId}`
      setSaved(s => ({ ...s, [key]: Date.now() }))
      setTimeout(() => setSaved(s => { const n = { ...s }; delete n[key]; return n }), 1600)
    }
  }

  const now = today()

  // Which button just copied, so it can say so for a moment.
  const [copied, setCopied] = useState<string | null>(null)
  async function copy(id: string, text: string) {
    if (await copyText(text)) { setCopied(id); setTimeout(() => setCopied(c => (c === id ? null : c)), 1800) }
    else window.prompt('คัดลอกข้อความนี้', text)
  }

  return (
    <>
      <AdminTopbar title="Housekeeping calendar" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>ปฏิทินแม่บ้าน</h1>
            <div className="sub">ทุกสาขาในหน้าเดียว · ห้องที่ต้องทำ ระบบดึงจากการจองให้อัตโนมัติ</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Link href="/admin/housekeeping" className="sann-btn secondary">← สถานะห้อง</Link>
            <button className="sann-btn secondary" onClick={load}>↻ Refresh</button>
            <button className="sann-btn" disabled={!days.length}
              onClick={() => void copy('today', dayMessage(days.find(d => d.day === now) ?? days[0], props))}>
              {copied === 'today' ? '✓ คัดลอกแล้ว' : 'คัดลอกงานวันนี้'}
            </button>
          </div>
        </div>

        {/* Range controls */}
        <div className="sann-card" style={{ padding: 12, marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="sann-btn secondary" onClick={() => setFrom(shift(from, -span))}>‹ ก่อนหน้า</button>
          <button className="sann-btn secondary" onClick={() => setFrom(now)}>วันนี้</button>
          <button className="sann-btn secondary" onClick={() => setFrom(shift(from, span))}>ถัดไป ›</button>
          <input type="date" className="form-input" value={from} onChange={e => setFrom(e.target.value)}
            style={{ width: 165, padding: '7px 10px' }} />
          <select className="form-input" value={span} onChange={e => setSpan(Number(e.target.value))}
            style={{ width: 120, padding: '7px 10px' }}>
            <option value={7}>7 วัน</option>
            <option value={14}>14 วัน</option>
            <option value={30}>30 วัน</option>
          </select>
          <span style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>{from} → {to}</span>
        </div>

        {loading ? (
          <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)' }}>กำลังโหลด…</div>
        ) : (
          <div className="sann-card" style={{ padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)', minWidth: 1020 }}>
              <thead>
                <tr style={{ background: '#F9FAFB', borderBottom: '2px solid #E5E7EB' }}>
                  {['วันที่', 'สาขา', 'OUT (เช็คเอาต์)', 'STAY (พักต่อ)', 'IN (เช็คอิน)', 'แม่บ้าน', 'ผ้า', 'โน้ต'].map((h, i) => (
                    <th key={h} style={{ ...th, textAlign: i < 2 ? 'center' : 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map(d => {
                  const isToday = d.day === now
                  const dow = new Date(`${d.day}T00:00:00Z`).getUTCDay()
                  const bg = isToday ? '#FFF7ED' : (dow === 0 || dow === 6) ? '#FAFAF9' : '#fff'
                  return d.properties.map((c, pi) => {
                    const p = props.find(x => x.id === c.property_id)
                    const key = `${d.day}|${c.property_id}`
                    return (
                      <tr key={key} style={{
                        background: bg,
                        borderBottom: pi === d.properties.length - 1 ? '2px solid #E5E7EB' : '1px solid #F3F4F6',
                      }}>
                        {pi === 0 && (
                          <td rowSpan={d.properties.length} style={{ ...td, textAlign: 'center', verticalAlign: 'middle', borderRight: '1px solid #E5E7EB', fontWeight: 600 }}>
                            <div style={{ color: isToday ? '#B23D1D' : '#1F2937' }}>{fmtDay(d.day)}</div>
                            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', fontWeight: 400 }}>{d.day.slice(0, 4)}</div>
                            {isToday && <div style={{ fontSize: 'var(--fs-micro)', color: '#B23D1D', fontWeight: 700 }}>วันนี้</div>}
                            <button type="button" onClick={() => void copy(d.day, dayMessage(d, props))}
                              style={{
                                marginTop: 6, fontSize: 'var(--fs-micro)', fontWeight: 600, padding: '3px 8px', borderRadius: 999,
                                border: '1px solid #E5E7EB', background: copied === d.day ? '#ECFDF5' : '#fff',
                                color: copied === d.day ? '#047857' : '#374151', cursor: 'pointer', whiteSpace: 'nowrap',
                              }}>
                              {copied === d.day ? '✓ คัดลอกแล้ว' : 'คัดลอก'}
                            </button>
                          </td>
                        )}
                        <td style={{ ...td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                          <span style={{
                            fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '2px 7px', borderRadius: 6,
                            background: shortName(p?.name ?? '') === 'TS' ? '#EEF2FF' : '#ECFDF5',
                            color: shortName(p?.name ?? '') === 'TS' ? '#4338CA' : '#047857',
                          }}>{shortName(p?.name ?? '')}</span>
                        </td>
                        <td style={td}><Units list={c.outs} tone="out" /></td>
                        <td style={td}><Units list={c.stays ?? []} tone="stay" /></td>
                        <td style={td}><Units list={c.ins} tone="in" /></td>
                        <td style={td}>
                          {/* A list, not a free-text box. The box offered these
                              same names as suggestions and accepted anything
                              typed past them, which is how the calendar ended
                              up holding "พ", "-", "แม่บ้านทดลอว" and four
                              spellings of one person — names that match no
                              account and group in no report.

                              A value already saved that is not on the list
                              stays selectable so editing the linen beside it
                              cannot silently wipe it; it is marked, because
                              the fix is to add that person under Housekeepers,
                              not to keep the typo. */}
                          <select className="form-input" style={{ ...cellInput, width: 150 }}
                            value={c.housekeeper}
                            onChange={e => void save(d.day, c.property_id, 'housekeeper', e.target.value)}>
                            <option value="">—</option>
                            {names.map(n => <option key={n} value={n}>{n}</option>)}
                            {c.housekeeper && !names.includes(c.housekeeper) && (
                              <option value={c.housekeeper}>{c.housekeeper} (ไม่มีในรายชื่อ)</option>
                            )}
                          </select>
                        </td>
                        <td style={td}>
                          <select className="form-input" style={{ ...cellInput, width: 130 }} value={c.linen}
                            onChange={e => void save(d.day, c.property_id, 'linen', e.target.value)}>
                            <option value="">—</option>
                            {LINEN.map(l => <option key={l} value={l}>{l}</option>)}
                          </select>
                        </td>
                        <td style={{ ...td, minWidth: 190 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input className="form-input" style={{ ...cellInput, flex: 1 }} placeholder="โน้ต"
                              defaultValue={c.note} key={key + c.note}
                              onBlur={e => { if (e.target.value !== c.note) void save(d.day, c.property_id, 'note', e.target.value) }} />
                            <span style={{ width: 14, color: '#16A34A', fontWeight: 700 }}>{saved[key] ? '✓' : ''}</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ marginTop: 12, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
          เลขที่แสดงคือเลขเตียง / เลขกล่องกุญแจ ดึงจากการจองอัตโนมัติ · OUT = ห้องที่ต้องทำความสะอาดหลังแขกออก · STAY = แขกพักต่อ (ยังอยู่ในห้อง) · IN = ห้องที่ต้องพร้อมรับแขกเข้า — ถ้าย้ายห้องหรือแก้การจอง ตารางนี้จะเปลี่ยนตามเอง ·
          ช่องแม่บ้าน / ผ้า / โน้ต บันทึกทันทีที่พิมพ์เสร็จ · กด "คัดลอก" ใต้วันที่ แล้ววางใน LINE ส่งแม่บ้านได้เลย ไม่ต้องแคปหน้าจอ
        </div>
      </div>
    </>
  )
}

const TONE = {
  out: { bg: '#F3F4F6', fg: '#374151', line: '#E5E7EB' },
  // Staying over: a guest still in the room — blue, so it never reads as a
  // room to strip (grey) or one to have ready (red).
  stay: { bg: '#EFF6FF', fg: '#1D4ED8', line: '#BFDBFE' },
  in: { bg: '#FEF2F2', fg: '#DC2626', line: '#FECACA' },
}

/** The room numbers in one column — out, staying over, or in — or a dash. */
function Units({ list, tone }: { list: Unit[]; tone: keyof typeof TONE }) {
  if (!list.length) {
    return <span style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>—</span>
  }
  const t = TONE[tone]
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
      {list.map(u => (
        <span key={u.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
        <Link href={`/admin/bookings/${u.id}`} title={`${u.ref} · ${u.guest}`}
          style={{
            fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '2px 7px', borderRadius: 6, textDecoration: 'none',
            background: t.bg, color: t.fg, border: `1px solid ${t.line}`,
          }}>{u.unit}</Link>
        {(u.requests ?? []).map(k => <RequestTag key={k} k={k} size={10} />)}
        </span>
      ))}
    </div>
  )
}

const th: React.CSSProperties = { padding: '10px 10px', fontSize: 'var(--fs-caption)', fontWeight: 700, color: '#374151' }
const td: React.CSSProperties = { padding: '7px 10px', verticalAlign: 'middle' }
const cellInput: React.CSSProperties = { padding: '5px 8px', fontSize: 'var(--fs-caption)', width: '100%', minWidth: 110 }
