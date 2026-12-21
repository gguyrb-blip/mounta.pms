'use client'
// /admin/marketing — the campaign email: who it goes to, how far it has got,
// and what it earned.
//
// The dashboard leads with the number that is money, not the number that is
// flattering. Opens come last and carry a warning, because Apple Mail Privacy
// Protection fetches the tracking pixel for every message whether or not a
// human looked at it and Gmail proxies images too: a 60% open rate might be
// 25% of people. Clicks are honest. Vouchers bought are the point.
//
// Sending is a batch somebody presses, not a job that runs. Resend's free plan
// stops at 100 a day, and a background sender that fails half-way has nobody
// to tell.
import { useCallback, useEffect, useState } from 'react'
import { AdminTopbar } from '../admin-shell'
import { SannLoader } from '@/components/sann-loader'

/* eslint-disable @typescript-eslint/no-explicit-any */

const th = (n: number) => n.toLocaleString('en-US')
const mailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())

export default function MarketingPage() {
  const [data, setData] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // How many THIS press sends. Resend's free plan allows 100 a day across
  // everything we send, booking confirmations and door codes included, so the
  // number is a decision made at the moment of sending rather than a constant
  // somebody has to redeploy.
  const [batch, setBatch] = useState<number | null>(null)

  // the create form
  const [testTo, setTestTo] = useState('')
  const [segment, setSegment] = useState('dorm')
  const [name, setName] = useState('11.11 Super Sale')
  const [subject, setSubject] = useState('เตียงดอร์ม ฿299/คืน · 11.11 Super Sale · SANN Thungsao Hostel')

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/marketing')
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setErr(j.error ?? 'โหลดไม่สำเร็จ'); return }
    setData(j); setErr(null)
  }, [])
  useEffect(() => { load() }, [load])

  const openCampaign = useCallback(async (id: string) => {
    setOpen(id); setDetail(null)
    const r = await fetch(`/api/admin/marketing/${id}`)
    setDetail(await r.json().catch(() => null))
  }, [])

  async function sendTest() {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/admin/marketing', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test: true, email: testTo.trim(), subject }),
      })
      const j = await r.json().catch(() => ({}))
      setMsg(r.ok ? `ส่งทดสอบไปที่ ${j.to} แล้ว — เช็คในมือถือด้วย` : (j.error ?? 'ส่งทดสอบไม่สำเร็จ'))
    } finally { setBusy(false) }
  }

  async function create() {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/admin/marketing', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ segment, name, subject }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg(j.error ?? 'สร้างไม่สำเร็จ'); return }
      setMsg(`สร้างแล้ว · ผู้รับ ${th(j.recipients)} คน — ยังไม่ได้ส่ง`)
      await load(); await openCampaign(j.campaign.id)
    } finally { setBusy(false) }
  }

  async function sendBatch(id: string, n: number) {
    if (!confirm(
      `ส่งอีเมลจริง ${n} ฉบับเดี๋ยวนี้\n\n`
      + 'ส่งแล้วเรียกคืนไม่ได้ ตรวจกลุ่มผู้รับและหัวข้อให้แน่ใจก่อน')) return
    setBusy(true); setMsg(null)
    try {
      const r = await fetch(`/api/admin/marketing/${id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: n }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg(j.error ?? 'ส่งไม่สำเร็จ'); return }
      setMsg(`ส่งแล้ว ${th(j.sent)} ฉบับ`
        + (j.skipped ? ` · ข้าม ${j.skipped} (ยกเลิกรับข่าวสาร)` : '')
        + (j.duplicate ? ` · ข้าม ${j.duplicate} (เพิ่งได้รับจากแคมเปญอื่น ไม่ส่งซ้ำ)` : '')
        + (j.failed ? ` · ล้มเหลว ${j.failed}` : '')
        + ` · วันนี้ส่งรวม ${th(j.sentToday ?? 0)}/${th(j.dailyCap ?? 0)}`
        + (j.remaining ? ` · เหลืออีก ${th(j.remaining)} คน` : ' · ครบแล้ว'))
      await load(); await openCampaign(id)
    } finally { setBusy(false) }
  }

  if (err) return (
    <><AdminTopbar title="Marketing" /><div className="admin-content"><p style={{ color: '#B91C1C' }}>{err}</p></div></>
  )
  if (!data) return (<><AdminTopbar title="Marketing" /><div className="admin-content"><SannLoader /></div></>)

  const counts = data.counts ?? {}

  return (
    <>
      <AdminTopbar title="Marketing" />
      <div className="admin-content">

        <div className="admin-page-header">
          <div>
            <h1>อีเมลการตลาด</h1>
            <p className="sub">ส่งโปรโมชั่นถึงลูกค้าที่เคยเข้าพัก · ส่งได้วันละ {th(data.dailyCap)} ฉบับ</p>
          </div>
        </div>

        {/* ── who ── */}
        <section className="sann-card" style={{ padding: 18, marginBottom: 16 }}>
          <h2 style={{ fontSize: 'var(--fs-body)', fontWeight: 700, margin: '0 0 4px' }}>สร้างการส่งใหม่</h2>
          <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', margin: '0 0 14px' }}>
            เลือกกลุ่มแล้วกดสร้าง — รายชื่อจะถูกบันทึกไว้ทันที <b>ยังไม่ส่ง</b> จนกว่าจะกดปุ่มส่ง
          </p>

          <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
            {(data.segments ?? []).map((s: any) => (
              <label key={s.key} style={{
                display: 'flex', alignItems: 'flex-start', gap: 10, padding: '11px 13px',
                border: `1px solid ${segment === s.key ? 'var(--sann-terracotta)' : 'var(--sann-line)'}`,
                background: segment === s.key ? 'var(--sann-bg-2)' : 'var(--sann-card)',
                borderRadius: 10, cursor: 'pointer',
              }}>
                <input type="radio" name="seg" checked={segment === s.key}
                  onChange={() => setSegment(s.key)} style={{ marginTop: 3 }} />
                <span style={{ flex: 1 }}>
                  <b style={{ fontSize: 'var(--fs-small)' }}>{s.th}</b>
                  <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                    {s.en} · {s.why}
                  </span>
                </span>
                <b style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)' }}>
                  {th(counts[s.key] ?? 0)}
                </b>
              </label>
            ))}
          </div>

          <label style={lbl}>ชื่อแคมเปญ (ใช้ภายใน)</label>
          <input value={name} onChange={e => setName(e.target.value)} style={input} />
          <label style={{ ...lbl, marginTop: 10 }}>หัวข้ออีเมล</label>
          <input value={subject} onChange={e => setSubject(e.target.value)} style={input} />
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4 }}>
            {subject.length} ตัวอักษร · เกิน 70 จะถูกตัดในรายการอีเมลของมือถือ
          </div>

          {/* Before anything is created, let alone sent. A preview in a
              browser is not the email: Gmail strips the style block, Outlook
              renders tables through Word, and both hide images until asked. */}
          <div style={{
            marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--sann-line)',
            display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap',
          }}>
            <label style={{ flex: '1 1 220px' }}>
              <span style={lbl}>ส่งทดสอบถึงตัวเองก่อน</span>
              <input style={input} type="email" value={testTo} placeholder="you@example.com"
                onChange={e => setTestTo(e.target.value)} />
            </label>
            <button className="sann-btn secondary" disabled={busy || !mailOk(testTo)} onClick={sendTest}>
              {busy ? 'กำลังส่ง…' : 'ส่งทดสอบ 1 ฉบับ'}
            </button>
            <p style={{
              fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)',
              margin: 0, flex: '1 1 100%', lineHeight: 1.6,
            }}>
              ไม่สร้างแคมเปญและไม่นับสถิติ — เปิดในมือถือด้วย แล้วลองปิดการโหลดรูป
              เพราะ Gmail กับ Outlook ซ่อนรูปไว้ก่อนเป็นค่าเริ่มต้น ข้อเสนอต้องอ่านได้โดยไม่มีรูป
            </p>
          </div>

          <button className="sann-btn" disabled={busy} onClick={create} style={{ marginTop: 16 }}>
            {busy ? 'กำลังสร้าง…' : `สร้างการส่ง — ${th(counts[segment] ?? 0)} คน`}
          </button>

          <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10, lineHeight: 1.6 }}>
            ระบบหักคนที่กดยกเลิกรับข่าวสาร อีเมลที่เคยตีกลับ และที่อยู่ตัวกลางของ OTA ออกให้อัตโนมัติ
            {data.optoutCount > 0 && <> · ตอนนี้มี {th(data.optoutCount)} คนที่ยกเลิกรับข่าวสารแล้ว</>}
          </p>
        </section>

        {msg && (
          <p style={{
            fontSize: 'var(--fs-small)', padding: '10px 13px', borderRadius: 9,
            background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', marginBottom: 16,
          }}>{msg}</p>
        )}

        {/* ── sends ── */}
        <h2 style={{ fontSize: 'var(--fs-body)', fontWeight: 700, margin: '0 0 10px' }}>การส่งที่ผ่านมา</h2>
        {!(data.campaigns ?? []).length && (
          <p style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>ยังไม่มีการส่ง</p>
        )}

        {(data.campaigns ?? []).map((c: any) => (
          <div key={c.id} className="sann-card" style={{ padding: 16, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <b style={{ fontSize: 'var(--fs-small)' }}>{c.name}</b>
                <span className={`admin-pill ${c.status === 'sent' ? 'checked_out' : c.status === 'sending' ? 'partial' : 'pending'}`}
                  style={{ marginLeft: 8 }}>{c.status}</span>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>
                  {c.subject}
                </div>
              </div>
              <button className="sann-btn secondary" onClick={() => open === c.id ? setOpen(null) : openCampaign(c.id)}>
                {open === c.id ? 'ปิด' : 'ดูรายละเอียด'}
              </button>
            </div>

            {open === c.id && (
              !detail ? <div style={{ marginTop: 14 }}><SannLoader /></div> : (
                <div style={{ marginTop: 16 }}>
                  {/* Money first, then behaviour, then delivery. Opens come
                      last and carry a warning, because they are the one number
                      here that cannot be trusted. */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(104px,1fr))', gap: 10 }}>
                    <Stat n={detail.stats.revenue} l={`รายรับ (${th(detail.stats.vouchers)} ใบ)`} baht good />
                    <Stat n={detail.stats.paid}    l="ชำระแล้ว" good />
                    <Stat n={detail.stats.ordered} l="สั่งซื้อ" />
                    <Stat n={detail.stats.clicked} l="กดลิงก์" />
                    <Stat n={detail.stats.sent}    l="ส่งแล้ว" />
                    <Stat n={detail.stats.queued}  l="รอส่ง" />
                    <Stat n={detail.stats.bounced} l="ตีกลับ" bad={detail.stats.bounced > 0} />
                    <Stat n={detail.stats.total}   l="ผู้รับทั้งหมด" />
                  </div>

                  <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10, lineHeight: 1.6 }}>
                    <b>สั่งซื้อ</b> คือกดซื้อแล้วแต่ยังไม่รู้ว่าจ่ายหรือเปล่า · <b>ชำระแล้ว</b> คือเงินเข้าแล้วจริง
                    {detail.stats.skipped > 0 && <> · ข้าม {th(detail.stats.skipped)} (ยกเลิกรับข่าวสารก่อนถึงคิว)</>}
                  </p>
                  <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 6, lineHeight: 1.6 }}>
                    เปิดอ่าน {th(detail.stats.opened)} — <b>ตัวเลขนี้เชื่อไม่ได้</b> Apple Mail
                    ดาวน์โหลดรูปติดตามให้ทุกฉบับโดยอัตโนมัติไม่ว่าคนจะเปิดจริงหรือไม่ ให้ดู <b>กดลิงก์</b> แทน
                  </p>

                  {detail.stats.queued > 0 && (() => {
                    // The day's allowance, not this press's. Two presses on
                    // 10 Nov each thought they were alone and 101 left in a
                    // day that allows 100.
                    const room = detail.roomLeftToday ?? data.dailyCap
                    const max = Math.max(0, Math.min(detail.stats.queued, room))
                    const n = Math.max(1, Math.min(batch ?? max, max || 1))
                    const dup = detail.stats.wouldDuplicate ?? 0
                    return (
                      <div style={{ marginTop: 14 }}>
                        <p style={{
                          fontSize: 'var(--fs-caption)', margin: '0 0 10px', lineHeight: 1.65,
                          padding: '10px 13px', borderRadius: 9,
                          background: room > 0 ? 'var(--sann-bg-2)' : 'var(--sann-warning-soft)',
                          color: room > 0 ? 'var(--sann-muted)' : 'var(--sann-warning-ink)',
                          border: '1px solid var(--sann-line)',
                        }}>
                          วันนี้ส่งไปแล้ว <b>{th(detail.sentToday ?? 0)}</b> จากโควตา {th(data.dailyCap)} ฉบับ/วัน
                          {' · '}เหลือส่งได้อีก <b>{th(room)}</b>
                          <span style={{ display: 'block', marginTop: 4 }}>
                            โควตานี้นับรวมทุกอีเมลที่ระบบส่ง <b>รวมอีเมลยืนยันการจองและรหัสประตูของแขก</b> — เผื่อไว้ด้วย
                          </span>
                          {dup > 0 && (
                            <span style={{ display: 'block', marginTop: 6, color: 'var(--sann-warning-ink)' }}>
                              ⚠ มี <b>{th(dup)}</b> คนในคิวที่เพิ่งได้รับอีเมลจากแคมเปญอื่นภายใน {detail.recentDays ?? 7} วัน
                              — ระบบจะข้ามให้อัตโนมัติ ไม่ส่งซ้ำ
                            </span>
                          )}
                        </p>

                        {room <= 0 ? (
                          <p style={{ fontSize: 'var(--fs-small)', margin: 0, fontWeight: 600 }}>
                            ครบโควตาวันนี้แล้ว — กดส่งต่อได้พรุ่งนี้ ({th(detail.stats.queued)} คนยังรออยู่)
                          </p>
                        ) : (
                          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                            <label>
                              <span style={{ ...lbl, marginBottom: 5 }}>ส่งรอบนี้กี่ฉบับ</span>
                              <input type="number" min={1} max={max} value={n}
                                onChange={e => setBatch(Number(e.target.value))}
                                style={{ ...input, width: 110 }} />
                            </label>
                            <button className="sann-btn" disabled={busy} onClick={() => sendBatch(c.id, n)}>
                              {busy ? 'กำลังส่ง…' : `ส่ง ${th(n)} ฉบับเดี๋ยวนี้`}
                            </button>
                            <p style={{
                              fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)',
                              margin: 0, flex: '1 1 200px', lineHeight: 1.6,
                            }}>
                              {detail.stats.queued > n
                                ? <>เหลืออีก {th(detail.stats.queued - n)} กดส่งรอบต่อไปได้</>
                                : <>รอบนี้ครบทุกคนที่เหลือ</>}
                            </p>
                          </div>
                        )}
                      </div>
                    )
                  })()}

                  <details style={{ marginTop: 14 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                      รายชื่อผู้รับ ({th(detail.recipients.length)})
                    </summary>
                    <table className="admin-table" style={{ marginTop: 10 }}>
                      <thead><tr><th>อีเมล</th><th>สถานะ</th><th>กดลิงก์</th><th>คำสั่งซื้อ</th></tr></thead>
                      <tbody>
                        {detail.recipients.slice(0, 200).map((r: any) => (
                          <tr key={r.id}>
                            <td style={{ fontSize: 'var(--fs-caption)' }}>
                              {r.email}
                              {r.name && <span style={{ color: 'var(--sann-muted)' }}> · {r.name}</span>}
                            </td>
                            <td><span className={`admin-pill ${
                              r.status === 'bounced' || r.status === 'complained' || r.status === 'failed' ? 'cancelled'
                              : r.status === 'queued' ? 'pending'
                              : r.status === 'skipped' ? 'no_show' : 'checked_out'}`}>{r.status}</span></td>
                            <td style={{ fontFamily: 'var(--ff-mono)' }}>{r.click_count || '—'}</td>
                            <td style={{ fontSize: 'var(--fs-caption)' }}>
                              {!r.order_ref ? '—' : (<>
                                <span className={`admin-pill ${r.paid ? 'paid' : 'pending'}`}>
                                  {r.paid ? 'ชำระแล้ว' : 'ยังไม่จ่าย'}
                                </span>
                                <span style={{ fontFamily: 'var(--ff-mono)', marginLeft: 6 }}>{r.order_ref}</span>
                              </>)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {detail.recipients.length > 200 && (
                      <p style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 8 }}>
                        แสดง 200 รายแรกจาก {th(detail.recipients.length)}
                      </p>
                    )}
                  </details>
                </div>
              )
            )}
          </div>
        ))}
      </div>
    </>
  )
}

function Stat({ n, l, good, bad, baht }: {
  n: number; l: string; good?: boolean; bad?: boolean; baht?: boolean
}) {
  return (
    <div style={{
      padding: '11px 12px', borderRadius: 10, background: 'var(--sann-bg-2)',
      border: '1px solid var(--sann-line)',
    }}>
      <div style={{
        fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', fontWeight: 600,
        color: bad ? '#B91C1C' : good && n > 0 ? '#15803D' : 'var(--sann-ink)',
      }}>{baht ? `฿${th(n)}` : th(n)}</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{l}</div>
    </div>
  )
}

const lbl: React.CSSProperties = {
  display: 'block', fontSize: 'var(--fs-caption)', fontWeight: 600, marginBottom: 5,
}
const input: React.CSSProperties = {
  width: '100%', padding: '9px 12px', border: '1px solid var(--sann-line)',
  borderRadius: 8, fontSize: 'var(--fs-small)', fontFamily: 'inherit',
  background: 'var(--sann-card)', color: 'var(--sann-ink)',
}
