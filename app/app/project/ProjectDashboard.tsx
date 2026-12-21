'use client'
// /project — three views over the checked register: ภาพรวม, รายการ, รีเช็ค.
// Server work lives in page.tsx and /api/admin/project-review; this file only
// draws and posts. Layout: a pill tab bar, KPI cards, a monthly stacked chart,
// a "ต้องดูก่อน" panel, a table with status dots, and a one-at-a-time review.
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { CheckedRow, FoldedRow } from '@/lib/project-expenses/load'
import { preferKeep } from '@/lib/project-expenses/merge'
import {
  ISSUE_LABEL, MONEY_CODES, DIRECTORS, bestDate,
  type CheckedIssue, type ReviewStatus, type PayerTotal,
} from '@/lib/project-expenses/rules'
import { CATEGORIES, categoryOf } from '@/lib/project-expenses/categories'
import { KIND_LABEL } from '@/lib/project-expenses/vendorcheck'
import { EDITABLE_FIELDS, FIELD_LABEL, NUMERIC_FIELDS, PROJECTS, type EditableField } from '@/lib/project-expenses/edit'
import { billFill, type Fill } from '@/lib/project-expenses/fill'

type Summary = {
  all: { recorded: number; verified: number; pending: number; duplicate: number; openRows: number; dupRows: number; rows: number }
  payers: PayerTotal[]
}
type Data = { list: CheckedRow[]; folded?: FoldedRow[]; summary: Summary; checkedAt: string }
type View = 'overview' | 'rows' | 'review' | 'log' | 'ai'

// ── formatting ──────────────────────────────────────────────────────
const baht = (n: number) => '฿' + Math.round(n).toLocaleString('en-US')
const baht2 = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const short = (n: number) => n >= 1e6 ? `฿${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `฿${Math.round(n / 1e3)}K` : `฿${Math.round(n)}`
const pct = (a: number, b: number) => b ? Math.round(a / b * 100) : 0
const TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const thDate = (iso: string | null) => iso ? `${+iso.slice(8, 10)} ${TH_MONTH[+iso.slice(5, 7) - 1]} ${(+iso.slice(0, 4) + 543) % 100}` : '—'
/** yyyy-mm → the last day of that month, yyyy-mm-dd. */
const lastDay = (ym: string) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)); return d.toISOString().slice(0, 10) }
const firstName = (p: string) => DIRECTORS.find(d => d.name === p)?.short ?? (p || 'ไม่ระบุ')

/** One colour per director, in DIRECTORS order. */
const PAYER_COLOR = ['#1F3A6E', '#2E86DE', '#F39C12']
const payerColor = (p: string) => PAYER_COLOR[DIRECTORS.findIndex(d => d.name === p)] ?? '#C9CFCB'

// ── row status, as a dot ─────────────────────────────────────────────
const live = (i: CheckedIssue) => i.state === 'open' || i.state === 'reopened'
const money = (i: CheckedIssue) => MONEY_CODES.includes(i.code)
const catOpen = (r: CheckedRow) => r.issues.some(i => live(i) && i.code === 'CAT_AI')
/** Paperwork still open, not counting a missing category. */
const paperOpen = (r: CheckedRow) => r.issues.some(i => live(i) && !money(i) && i.code !== 'CAT_AI')
const isDup = (r: CheckedRow) => r.state === 'delete' || r.issues.some(i => live(i) && i.code.startsWith('DUP'))

type Dot = { label: string; color: string }
function dot(r: CheckedRow): Dot {
  if (isDup(r)) return { label: r.state === 'delete' ? 'ให้ลบ (ซ้ำ)' : 'น่าจะซ้ำ', color: '#C2412D' }
  if (r.state === 'reopened') return { label: 'ตีกลับ', color: '#C2412D' }
  if (r.issues.some(i => live(i) && money(i))) return { label: 'รอรีเช็ค', color: '#D99A2B' }
  if (paperOpen(r)) return { label: 'รอเอกสาร', color: '#A9B0AC' }
  if (catOpen(r)) return { label: 'หมวดไม่แน่ใจ', color: '#7F77DD' }
  return { label: r.issues.length ? 'ยืนยันแล้ว' : 'ผ่าน', color: '#2F8A5B' }
}

type Group = 'all' | 'money' | 'dup' | 'reopened' | 'paper' | 'cat' | 'vendor' | 'aifill' | 'done'
const GROUPS: { key: Group; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'money', label: 'ยอด/ชื่อไม่ตรง' },
  { key: 'dup', label: 'น่าจะซ้ำ' },
  { key: 'reopened', label: 'ตีกลับ' },
  { key: 'paper', label: 'รอเอกสาร' },
  { key: 'cat', label: 'หมวดไม่แน่ใจ' },
  { key: 'vendor', label: 'ชื่อร้านไม่ตรงบิล' },
  { key: 'aifill', label: 'AI กรอกให้ รอตรวจ' },
  { key: 'done', label: 'ผ่านแล้ว' },
]
function inGroup(r: CheckedRow, g: Group): boolean {
  switch (g) {
    case 'all': return true
    case 'money': return !isDup(r) && r.issues.some(i => live(i) && money(i))
    case 'dup': return isDup(r)
    case 'reopened': return r.state === 'reopened'
    case 'paper': return !isDup(r) && paperOpen(r) && !r.issues.some(i => live(i) && money(i))
    case 'cat': return catOpen(r)
    case 'vendor': return r.issues.some(i => live(i) && i.code === 'VENDOR_AI')
    case 'aifill': return r.state !== 'delete' && !r.readStale && Object.keys(billFill(r.row.raw, r.read)).length > 0
    case 'done': return !r.issues.some(i => live(i) && i.code !== 'CAT_AI') && r.state !== 'delete'
  }
}

// ── page ────────────────────────────────────────────────────────────
/** Whether /api/admin/project-bill is configured. Off → only the Drive link. */
const BillCtx = createContext(false)
/** Every row by ID, so a duplicate issue can show and merge its partner. */
const RowsCtx = createContext<Map<string, CheckedRow>>(new Map())
const billSrc = (id: string, kind: 'thumb' | 'full') => `/api/admin/project-bill?id=${id}&kind=${kind}`

export default function ProjectDashboard({ data, error, sheetUrl, staffName, billPreview = false }: {
  data: Data | null; error: string | null; sheetUrl: string; staffName: string; billPreview?: boolean
}) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [view, setView] = useState<View>('overview')
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<Group>('all')
  const [payer, setPayer] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [reviewGroup, setReviewGroup] = useState<Group>('money')
  const [focusId, setFocusId] = useState<string | null>(null)
  const refresh = () => startRefresh(() => router.refresh())
  // A new page starts at the top, not wherever the last one was scrolled to.
  useEffect(() => { window.scrollTo({ top: 0 }) }, [view])

  const toReview = data ? data.list.filter(r => r.issues.some(live)).length : 0
  const unread = data ? data.list.filter(r => r.catStale).length : 0
  const byId = useMemo(() => new Map((data?.list ?? []).map(r => [r.row.id, r])), [data])
  const [ai, setAi] = useState<{ busy: boolean; msg: string; bad?: boolean }>({ busy: false, msg: '' })

  // One request does a few batches; keep asking until nothing is unread, so a
  // first run over 240 rows is one click.
  async function runAi() {
    setAi({ busy: true, msg: 'AI กำลังจัดหมวด…' })
    let total = 0, unsure = 0
    for (let round = 0; round < 20; round++) {
      const res = await fetch('/api/admin/project-categorize', { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setAi({ busy: false, msg: j.error || 'จัดหมวดไม่ได้', bad: true }); refresh(); return }
      total += j.done ?? 0; unsure += j.unsure ?? 0
      setAi({ busy: true, msg: `AI จัดหมวดแล้ว ${total} รายการ เหลือ ${j.remaining}…` })
      if (!j.remaining || !j.done) break
    }
    setAi({ busy: false, msg: `จัดหมวดแล้ว ${total} รายการ · ไม่แน่ใจ ${unsure} รายการ ส่งเข้าคิว “หมวดไม่แน่ใจ”` })
    refresh()
  }
  // Same loop for reading bills: a few per request, until none is left. It
  // lives up here, not in the AI page, so it keeps going while the admin
  // looks at other pages; each round refreshes the data so results appear.
  const toRead = data ? data.list.filter(r => r.readStale).length : 0
  const stopRef = useRef(false)
  const [reading, setReading] = useState<ReadRun>({ running: false, done: 0, flagged: 0, failed: 0, remaining: 0, error: null, startedAt: 0, stopping: false })
  // haiku: re-read with Claude Haiku — 'flagged' only the doubtful bills, 'all' every one.
  async function runRead(haiku?: 'flagged' | 'all') {
    if (reading.running) { stopRef.current = true; setReading(x => ({ ...x, stopping: true })); return }
    stopRef.current = false
    const remaining0 = haiku && data ? data.list.filter(r => haikuTodo(r, haiku)).length : toRead
    setReading({ running: true, done: 0, flagged: 0, failed: 0, remaining: remaining0, error: null, startedAt: Date.now(), stopping: false, haiku: !!haiku })
    const body = JSON.stringify(haiku ? { reader: 'haiku', scope: haiku } : {})
    let done = 0, flagged = 0, failed = 0
    for (let round = 0; round < 200 && !stopRef.current; round++) {
      const res = await fetch('/api/admin/project-billread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j.warning) { setReading(x => ({ ...x, running: false, stopping: false, error: j.error || j.warning || 'อ่านบิลไม่ได้' })); refresh(); return }
      done += j.done ?? 0; flagged += j.flagged ?? 0; failed += j.failed ?? 0
      setReading(x => ({ ...x, done, flagged, failed, remaining: j.remaining ?? 0 }))
      refresh()
      if (!j.remaining || !j.done) break
    }
    setReading(x => ({ ...x, running: false, stopping: false }))
    refresh()
  }
  const initials = (staffName || 'S').replace(/^(นาย|นางสาว|นาง)\s*/, '').slice(0, 2)
  const vendorOpen = data ? data.list.filter(r => inGroup(r, 'vendor')).length : 0
  const TITLE: Record<View, [string, string]> = {
    overview: ['Dashboard', 'ภาพรวมค่าใช้จ่ายก่อนเปิดบริษัท'],
    rows: ['รายการบิล', 'ทุกแถวในแท็บ 03 Receipt Register'],
    review: ['รีเช็ค', 'ตรวจทีละรายการ แก้แล้วบันทึกลงชีตทันที'],
    log: ['Activity Log', 'ทุกการเปลี่ยนแปลงจากหน้านี้ — ใคร ทำอะไร เมื่อไร'],
    ai: ['AI อ่านบิล', 'AI อ่านบิลจริงทีละใบ แล้วตรวจว่าชื่อร้านในชีตตรงกับบิลไหม'],
  }

  function openRows(g: Group, p = '', c = '') { setGroup(g); setPayer(p); setCatFilter(c); setView('rows'); setFocusId(null) }
  // Bumped on every open, so clicking the same queue again restarts it at the
  // first item instead of appearing to do nothing.
  const [reviewKey, setReviewKey] = useState(0)
  function openReview(g: Group, id?: string) { setReviewGroup(g); setFocusId(id ?? null); setView('review'); setReviewKey(k => k + 1); window.scrollTo({ top: 0 }) }

  return (
    <BillCtx.Provider value={billPreview}>
    <RowsCtx.Provider value={byId}>
    <div className="pm pm-shell">
      <style>{CSS}</style>
      <aside className="pm-sidebar">
        <div className="pm-sb-brand"><b><IcBuilding /> SANN</b><span>ASCENT CO., LTD.</span></div>
        <p className="pm-sb-h">ภาพรวม</p>
        <SideItem on={view === 'overview'} onClick={() => setView('overview')} icon={<IcGrid />}>Dashboard</SideItem>
        <SideItem on={view === 'rows'} onClick={() => setView('rows')} icon={<IcList />}>รายการบิล</SideItem>
        <SideItem on={view === 'review'} onClick={() => openReview(reviewGroup)} icon={<IcCheck />} badge={toReview}>รีเช็ค</SideItem>
        <SideItem on={view === 'log'} onClick={() => setView('log')} icon={<IcClock />}>Activity Log</SideItem>
        <p className="pm-sb-h">AI</p>
        <SideItem on={view === 'ai'} onClick={() => setView('ai')} icon={reading.running ? <IcRefresh spin /> : <IcScan />} badge={toRead}>
          {reading.running ? (reading.haiku ? 'Haiku กำลังอ่าน…' : 'กำลังอ่านบิล…') : 'AI อ่านบิล'}
        </SideItem>
        <SideItem onClick={() => openReview('vendor')} icon={<IcTag />} badge={vendorOpen} on={view === 'review' && reviewGroup === 'vendor'}>ชื่อร้านไม่ตรงบิล</SideItem>
        <SideItem onClick={runAi} icon={<IcSpark />} badge={unread} disabled={ai.busy || !unread}>{unread ? 'AI จัดหมวด' : 'จัดหมวดครบแล้ว'}</SideItem>
        <p className="pm-sb-h">ลิงก์</p>
        <a className="pm-sb-item" href={sheetUrl} target="_blank" rel="noreferrer"><IcSheet /><span>Google Sheet</span></a>
        <div className="pm-sb-foot"><span className="pm-avatar">{initials}</span><span>{staffName}</span></div>
      </aside>

      <main className="pm-main">
      <header className="pm-page-head">
        <div>
          <h1>{TITLE[view][0]}</h1>
          <p>SANN ASCENT · {TITLE[view][1]}</p>
        </div>
        <div className="pm-top-r">
          <label className="pm-search">
            <IcSearch />
            <input value={q} placeholder="ค้นหา R111, ไทวัสดุ" onChange={e => { setQ(e.target.value); if (e.target.value) setView('rows') }} />
          </label>
          <button className="pm-btn-ai" onClick={() => setView('ai')} title="ให้ AI อ่านบิลและตรวจชื่อร้าน">
            {reading.running ? <IcRefresh spin /> : <IcScan />}{reading.running ? `กำลังอ่าน… เหลือ ${reading.remaining}` : `AI อ่านบิล${toRead ? ` (${toRead})` : ''}`}
          </button>
          <button className="pm-icon-btn" onClick={refresh} title="ตรวจใหม่" aria-label="ตรวจใหม่" disabled={refreshing}>
            <IcRefresh spin={refreshing} />
          </button>
        </div>
      </header>

      {error && <div className="pm-card pm-error">{error}</div>}
      {ai.msg && <div className={`pm-card pm-banner${ai.bad ? ' bad' : ''}`}><IcSpark />{ai.msg}</div>}

      {data && view === 'overview' && <Overview data={data} openRows={openRows} openReview={openReview} />}
      {data && view === 'rows' && (
        <Rows data={data} q={q} group={group} setGroup={setGroup} payer={payer} setPayer={setPayer} cat={catFilter} setCat={setCatFilter}
          focusId={focusId} setFocusId={setFocusId} openReview={openReview} onDone={refresh} />
      )}
      {data && view === 'review' && (
        <Review key={reviewKey} data={data} group={reviewGroup} setGroup={setReviewGroup} focusId={focusId} onDone={refresh} />
      )}
      {data && view === 'ai' && <AiPage data={data} run={reading} toRead={toRead} onToggle={() => runRead()} onHaiku={runRead} openReview={openReview} />}
      {view === 'log' && (
        <section className="pm-card">
          <CardHead icon={<IcClock />} title="ประวัติการเปลี่ยนแปลง" />
          <LogList onOpen={id => { setQ(id); setGroup('all'); setPayer(''); setCatFilter(''); setFocusId(id); setView('rows') }} />
        </section>
      )}

      {data && (
        <p className="pm-foot">
          ตรวจ {data.summary.all.rows} รายการจากแท็บ 03 Receipt Register เมื่อ {new Date(data.checkedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })}
          {' · '}ยอดที่ใช้ในที่ประชุมคือ “ผ่านแล้ว” เท่านั้น
        </p>
      )}
      </main>
    </div>
    </RowsCtx.Provider>
    </BillCtx.Provider>
  )
}

// ── ภาพรวม ──────────────────────────────────────────────────────────
function Overview({ data, openRows, openReview }: {
  data: Data; openRows: (g: Group, p?: string, c?: string) => void; openReview: (g: Group, id?: string) => void
}) {
  const s = data.summary.all
  const count = (g: Group) => data.list.filter(r => inGroup(r, g))
  const sum = (rs: CheckedRow[]) => rs.reduce((a, r) => a + r.row.paid, 0)
  const groups = { money: count('money'), dup: count('dup'), reopened: count('reopened'), paper: count('paper'), cat: count('cat') }

  // The single most expensive money problem, as the headline suggestion.
  const top = [...groups.money, ...groups.dup].sort((a, b) => b.row.paid - a.row.paid)[0]
  const topIssue = top?.issues.find(i => live(i) && money(i))


  return (
    <div className="pm-grid">
      <section className="pm-kpis">
        <Kpi icon={<IcWallet />} label="ยอดที่บันทึก" value={baht(s.recorded)} chip={`${s.rows} รายการ`} />
        <Kpi icon={<IcShield />} label="ผ่านการตรวจแล้ว" value={baht(s.verified)} chip={`${pct(s.verified, s.recorded)}%`} chipTone="ok" note="ของยอดบันทึก" />
        <Kpi icon={<IcClock />} label="รอรีเช็ค" value={baht(s.pending)} chip={`${s.openRows} รายการ`} chipTone="warn" note="ยังมีปัญหาค้าง" />
        <Kpi icon={<IcCopy />} label="น่าจะซ้ำ" value={baht(s.duplicate)} chip={`${s.dupRows} รายการ`} chipTone="bad" note="ต้องตัดออก" />
      </section>

      <section className="pm-card pm-span2">
        <CardHead icon={<IcBars />} title="ยอดจ่ายรายเดือน" right={<span className="pm-pill-sel">แยกตามผู้จ่าย</span>} />
        <MonthChart list={data.list} />
      </section>

      <section className="pm-card">
        <CardHead icon={<IcAlert />} title="ต้องดูก่อน" />
        {top && topIssue && (
          <div className="pm-suggest">
            <div className="pm-suggest-top"><span>✦ รายการใหญ่สุดที่ยังไม่ผ่าน</span><span className="pm-tag-warn">{ISSUE_LABEL[topIssue.code]}</span></div>
            <b>{top.row.id} · {top.row.vendor} · {baht2(top.row.paid)}</b>
            <p>{topIssue.message}</p>
            <div className="pm-suggest-act">
              <button className="pm-btn-main" onClick={() => openReview(isDup(top) ? 'dup' : 'money', top.row.id)}>รีเช็ครายการนี้</button>
              {top.bill && <a className="pm-btn" href={top.bill} target="_blank" rel="noreferrer">เปิดบิล</a>}
            </div>
          </div>
        )}
        <AttnRow icon={<IcCopy />} title="น่าจะซ้ำ" sub={`${groups.dup.length} รายการ · ${baht(sum(groups.dup))}`} status="ต้องตัด" tone="bad" onClick={() => openReview('dup')} />
        <AttnRow icon={<IcTag />} title="ยอด/ชื่อไม่ตรง" sub={`${groups.money.length} รายการ · ${baht(sum(groups.money))}`} status="รอรีเช็ค" tone="warn" onClick={() => openReview('money')} />
        <AttnRow icon={<IcUndo />} title="ตีกลับ" sub={`${groups.reopened.length} รายการ แก้แล้วแต่ยังไม่ผ่าน`} status={groups.reopened.length ? 'ต้องแก้' : 'ไม่มี'} tone={groups.reopened.length ? 'bad' : 'ok'} onClick={() => openReview('reopened')} />
        <AttnRow icon={<IcScan />} title="ชื่อร้านไม่ตรงบิล" sub={`${count('vendor').length} รายการ AI อ่านบิลแล้วชื่อไม่ตรง/ไม่แน่ใจ`} status={count('vendor').length ? 'ตรวจชื่อ' : 'ครบ'} tone={count('vendor').length ? 'bad' : 'ok'} onClick={() => openReview('vendor')} />
        <AttnRow icon={<IcSpark />} title="หมวดไม่แน่ใจ" sub={`${groups.cat.length} รายการ AI ไม่มั่นใจ ให้เลือกหมวด`} status={groups.cat.length ? 'เลือกหมวด' : 'ครบ'} tone={groups.cat.length ? 'warn' : 'ok'} onClick={() => openReview('cat')} />
        <AttnRow icon={<IcFile />} title="รอเอกสาร/วันที่" sub={`${groups.paper.length} รายการ · ${baht(sum(groups.paper))}`} status="ขอบิล" tone="muted" onClick={() => openRows('paper')} />
      </section>

      <section className="pm-card pm-span2">
        <CardHead icon={<IcUsers />} title="ยอดต่อกรรมการ" right={<span className="pm-legend"><i style={{ background: '#2F8A5B' }} />ผ่าน<i style={{ background: '#E0A43A' }} />รอรีเช็ค<i style={{ background: '#C2412D' }} />น่าจะซ้ำ</span>} />
        <div className="pm-budget">
          {data.summary.payers.map(p => {
            const v = pct(p.verified, p.recorded)
            return (
              <button key={p.payer} className="pm-budget-row" onClick={() => openRows('all', p.payer)}>
                <span className="pm-budget-name"><i style={{ background: payerColor(p.payer) }} />{p.short}</span>
                <span className="pm-track">
                  <i style={{ width: `${p.verified / p.recorded * 100}%`, background: '#2F8A5B' }} />
                  <i style={{ width: `${p.pending / p.recorded * 100}%`, background: '#E0A43A' }} />
                  <i style={{ width: `${p.duplicate / p.recorded * 100}%`, background: '#C2412D' }} />
                </span>
                <span className="pm-budget-num">{baht(p.verified)} <em>จาก {baht(p.recorded)}</em></span>
                <span className={`pm-chip ${v >= 80 ? 'ok' : v >= 40 ? 'warn' : 'bad'}`}>{v}%</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="pm-card">
        <CardHead icon={<IcPie />} title="ยอดตามหมวด" right={<button className="pm-link" onClick={() => openRows('all')}>ดูรายการ</button>} />
        <CategoryDonut list={data.list} onPick={k => openRows('all', '', k)} />
      </section>

      <section className="pm-card pm-span3">
        <CardHead icon={<IcList />} title="บิลล่าสุด" right={<button className="pm-btn" onClick={() => openRows('all')}>ดูทั้งหมด →</button>} />
        <RecentTable list={data.list} onOpen={id => openReview(inGroup(data.list.find(r => r.row.id === id)!, 'vendor') ? 'vendor' : 'money', id)} />
      </section>
    </div>
  )
}

function MonthChart({ list }: { list: CheckedRow[] }) {
  const [hover, setHover] = useState<string | null>(null)
  const months = useMemo(() => {
    const m = new Map<string, Record<string, number>>()
    for (const r of list) {
      const d = bestDate(r.row)
      if (!d || !d.startsWith('2026')) continue
      const k = d.slice(0, 7)
      const o = m.get(k) ?? {}
      o[r.row.paidBy] = (o[r.row.paidBy] ?? 0) + r.row.paid
      m.set(k, o)
    }
    const keys = [...m.keys()].sort()
    if (!keys.length) return []
    // Fill the gaps so an empty month shows as empty, not as missing.
    const out: { key: string; by: Record<string, number>; total: number }[] = []
    for (let y = +keys[0].slice(0, 4), mo = +keys[0].slice(5); ; mo++) {
      if (mo > 12) { mo = 1; y++ }
      const k = `${y}-${String(mo).padStart(2, '0')}`
      const by = m.get(k) ?? {}
      out.push({ key: k, by, total: Object.values(by).reduce((a, b) => a + b, 0) })
      if (k >= keys[keys.length - 1]) break
    }
    return out
  }, [list])
  const max = Math.max(1, ...months.map(m => m.total))
  const step = max > 300000 ? 100000 : max > 100000 ? 50000 : 20000
  const top = Math.ceil(max / step) * step
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => top - i * step)
  const h = months.find(m => m.key === hover)

  return (
    <div>
      <div className="pm-legend pm-legend-row">
        {DIRECTORS.map((d, i) => <span key={d.name}><i style={{ background: PAYER_COLOR[i] }} />{d.short}</span>)}
      </div>
      <div className="pm-chart">
        <div className="pm-axis">{ticks.map(t => <span key={t}>{short(t)}</span>)}</div>
        <div className="pm-plot">
          {ticks.map(t => <i key={t} className="pm-gridline" style={{ bottom: `calc(22px + (100% - 22px) * ${t / top})` }} />)}
          {months.map(m => (
            <div key={m.key} className={`pm-col${hover && hover !== m.key ? ' dim' : ''}`} onMouseEnter={() => setHover(m.key)} onMouseLeave={() => setHover(null)}>
              <div className="pm-stack" style={{ height: `${m.total / top * 100}%` }}>
                {DIRECTORS.map((d, i) => m.by[d.name] ? <i key={d.name} style={{ flexGrow: m.by[d.name], background: PAYER_COLOR[i] }} /> : null)}
              </div>
              <span className="pm-col-label">{TH_MONTH[+m.key.slice(5) - 1]}</span>
              {h?.key === m.key && (
                <div className="pm-tip">
                  <b>{TH_MONTH[+m.key.slice(5) - 1]} {+m.key.slice(0, 4) + 543}</b>
                  {DIRECTORS.map((d, i) => <span key={d.name}><i style={{ background: PAYER_COLOR[i] }} />{d.short}<em>{baht(m.by[d.name] ?? 0)}</em></span>)}
                  <span className="pm-tip-total">รวม<em>{baht(m.total)}</em></span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="pm-hint">เดือนจากวันที่ในบิล ถ้าวันที่อ่านผิดใช้วันที่ส่งไฟล์เข้าระบบแทน</p>
    </div>
  )
}

// ── รายการ ──────────────────────────────────────────────────────────
const PAGE = 25

function Rows({ data, q, group, setGroup, payer, setPayer, cat, setCat, focusId, setFocusId, openReview, onDone }: {
  data: Data; q: string; group: Group; setGroup: (g: Group) => void; payer: string; setPayer: (p: string) => void
  cat: string; setCat: (c: string) => void
  focusId: string | null; setFocusId: (id: string | null) => void; openReview: (g: Group, id?: string) => void; onDone: () => void
}) {
  const [project, setProject] = useState('')
  const [page, setPage] = useState(0)
  // Dates: the bill's own date when believable, else the day it reached the
  // bot (bestDate) — the same date the monthly chart files a row under.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState<'new' | 'old' | 'amt' | 'id'>('new')
  const projects = useMemo(() => [...new Set(data.list.map(r => r.row.project).filter(Boolean))], [data])
  const months = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of data.list) { const d = bestDate(r.row); if (d) m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) ?? 0) + 1) }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [data])
  const monthOf = from && to && from.slice(0, 7) === to.slice(0, 7) && from.endsWith('-01') && to === lastDay(from.slice(0, 7)) ? from.slice(0, 7) : ''
  const setMonth = (ym: string) => { if (!ym) { setFrom(''); setTo('') } else { setFrom(`${ym}-01`); setTo(lastDay(ym)) } setPage(0) }
  const base = useMemo(() => {
    const n = q.trim().toLowerCase()
    return data.list.filter(r => {
      const d = bestDate(r.row) ?? ''
      return (!payer || r.row.paidBy === payer) && (!project || r.row.project === project) &&
        (!cat || (cat === '_none' ? !r.category : r.category === cat)) &&
        (!from || (d && d >= from)) && (!to || (d && d <= to)) &&
        (!n || `${r.row.id} ${r.row.vendor} ${r.row.description} ${r.row.notes} ${r.row.docNo}`.toLowerCase().includes(n))
    })
  }, [data, q, payer, project, cat, from, to])
  const rows = useMemo(() => {
    const out = base.filter(r => inGroup(r, group))
    const key = (r: CheckedRow) => bestDate(r.row) ?? ''
    const num = (r: CheckedRow) => Number(r.row.id.slice(1))
    return out.sort(sort === 'amt' ? (a, b) => b.row.paid - a.row.paid
      : sort === 'id' ? (a, b) => num(a) - num(b)
      : sort === 'old' ? (a, b) => key(a).localeCompare(key(b)) || num(a) - num(b)
      : (a, b) => key(b).localeCompare(key(a)) || num(b) - num(a))
  }, [base, group, sort])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const p = Math.min(page, pages - 1)
  const shown = rows.slice(p * PAGE, p * PAGE + PAGE)

  const issueGroups = useMemo(() => {
    const by = new Map<string, { n: number; amt: number }>()
    for (const r of data.list) for (const i of r.issues.filter(live)) {
      const k = ISSUE_LABEL[i.code]; const o = by.get(k) ?? { n: 0, amt: 0 }
      o.n++; o.amt += r.row.paid; by.set(k, o)
    }
    return [...by.entries()].sort((a, b) => b[1].amt - a[1].amt)
  }, [data])

  const byProject = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of data.list) m.set(r.row.project || 'ไม่ระบุ', (m.get(r.row.project || 'ไม่ระบุ') ?? 0) + r.row.paid)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [data])
  const total = data.summary.all.recorded

  return (
    <div className="pm-grid pm-grid-rows">
      <section className="pm-card pm-span2 pm-table-card">
        <CardHead icon={<IcList />} title="รายการค่าใช้จ่าย" right={<button className="pm-btn-main" onClick={() => openReview('money')}><IcCheck />เริ่มรีเช็ค</button>} />
        <div className="pm-seg">
          {GROUPS.map(g => (
            <button key={g.key} className={group === g.key ? 'on' : ''} onClick={() => { setGroup(g.key); setPage(0) }}>
              {g.label} <em>{base.filter(r => inGroup(r, g.key)).length}</em>
            </button>
          ))}
        </div>
        <div className="pm-filters">
          <select value={payer} onChange={e => { setPayer(e.target.value); setPage(0) }}>
            <option value="">ทุกผู้จ่าย</option>
            {data.summary.payers.map(x => <option key={x.payer} value={x.payer}>{x.short}</option>)}
          </select>
          <select value={cat} onChange={e => { setCat(e.target.value); setPage(0) }}>
            <option value="">ทุกหมวด</option>
            {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            <option value="_none">ยังไม่มีหมวด</option>
          </select>
          <select value={project} onChange={e => { setProject(e.target.value); setPage(0) }}>
            <option value="">ทุกโครงการ</option>
            {projects.map(x => <option key={x} value={x}>{x}</option>)}
          </select>
          <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} aria-label="เรียงตาม">
            <option value="new">ใหม่ → เก่า</option>
            <option value="old">เก่า → ใหม่</option>
            <option value="amt">ยอด มาก → น้อย</option>
            <option value="id">เลขรายการ</option>
          </select>
        </div>
        <div className="pm-filters pm-dates">
          <IcCalendar />
          <select value={monthOf} onChange={e => setMonth(e.target.value)} aria-label="เดือน">
            <option value="">{from || to ? 'ช่วงที่เลือก' : 'ทุกเดือน'}</option>
            {months.map(([ym, n]) => <option key={ym} value={ym}>{TH_MONTH[+ym.slice(5) - 1]} {+ym.slice(0, 4) + 543} ({n})</option>)}
          </select>
          <label>ตั้งแต่ <input type="date" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setPage(0) }} /></label>
          <label>ถึง <input type="date" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setPage(0) }} /></label>
          <button className="pm-chip-btn" onClick={() => setMonth(new Date().toISOString().slice(0, 7))}>เดือนนี้</button>
          <button className="pm-chip-btn" onClick={() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); setMonth(d.toISOString().slice(0, 7)) }}>เดือนก่อน</button>
          {(from || to) && <button className="pm-link" onClick={() => setMonth('')}>ล้างวันที่</button>}
          <span className="pm-count">{rows.length} รายการ · {baht(rows.reduce((a, r) => a + r.row.paid, 0))}</span>
        </div>
        <div className="pm-table">
          <div className="pm-tr pm-th"><span>รายการ</span><span>หมวด</span><span className="r">ยอด</span><span>สถานะ</span><span>วันที่</span><span /></div>
          {shown.length === 0 && <p className="pm-empty">ไม่มีรายการในกลุ่มนี้</p>}
          {shown.map(r => {
            const d = dot(r); const open = focusId === r.row.id
            return (
              <div key={r.row.id} className={`pm-tr-wrap${open ? ' open' : ''}`}>
                <button className="pm-tr" onClick={() => setFocusId(open ? null : r.row.id)}>
                  <span className="pm-cell-main">
                    <BillThumb r={r} />
                    <span><b>{r.row.vendor || '—'}</b><em>{r.row.id} · {firstName(r.row.paidBy)} · {r.row.project.replace('SANN Stay ', '').replace(' - Hostel', '')} · {r.row.description.slice(0, 40)}</em></span>
                  </span>
                  <CatChip r={r} />
                  <span className="r pm-num">−{baht2(r.row.paid)}</span>
                  <span className="pm-status"><i style={{ background: d.color }} />{d.label}</span>
                  <span className="pm-muted">{thDate(bestDate(r.row))}</span>
                  <span className="pm-chev">{open ? '⌃' : '›'}</span>
                </button>
                {open && <RowDetail r={r} onDone={onDone} />}
              </div>
            )
          })}
        </div>
        <div className="pm-pager">
          <span>แสดง {rows.length ? p * PAGE + 1 : 0}–{Math.min(rows.length, p * PAGE + PAGE)} จาก {rows.length} · หน้า {p + 1}/{pages}</span>
          <span>
            <button className="pm-btn" disabled={p === 0} onClick={() => setPage(p - 1)}>ก่อนหน้า</button>
            <button className="pm-btn" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>ถัดไป</button>
          </span>
        </div>
        {(data.folded?.length ?? 0) > 0 && (
          <details className="pm-merged-list">
            <summary>บิลที่รวมแล้ว {data.folded!.length} รายการ <span className="pm-hint" style={{ margin: 0 }}>ไม่นับในยอด · ยกเลิกได้</span></summary>
            {data.folded!.map(f => (
              <div key={f.id} className="pm-merged-row">
                <FoldedLine f={f} onDone={onDone} />
                <button className="pm-link" onClick={() => setFocusId(f.into)}>อยู่ใน {f.into}</button>
              </div>
            ))}
          </details>
        )}
      </section>

      <div className="pm-side">
        <section className="pm-card">
          <CardHead icon={<IcCheck />} title="ต้องรีเช็ค" />
          {issueGroups.map(([label, v]) => (
            <div key={label} className="pm-need">
              <span><b>{label}</b><em>{v.n} ประเด็น</em></span>
              <b className="pm-num">{baht(v.amt)}</b>
            </div>
          ))}
          <button className="pm-btn-main pm-block" onClick={() => openReview('money')}><IcCheck />เริ่มรีเช็ค</button>
        </section>
        <section className="pm-card">
          <CardHead icon={<IcPie />} title="แยกตามโครงการ" />
          <p className="pm-big">{baht(total)}</p>
          <p className="pm-hint" style={{ marginTop: 0 }}>ยอดที่บันทึกทั้งหมด</p>
          {byProject.map(([name, amt], i) => (
            <div key={name} className="pm-cat">
              <span><b>{name.replace('SANN Stay ', '')}</b><em>{baht(amt)} · {pct(amt, total)}%</em></span>
              <span className="pm-track thin"><i style={{ width: `${amt / total * 100}%`, background: ['#1F3A6E', '#2E86DE', '#F39C12', '#9AA6C3'][i] ?? '#9AA6C3' }} /></span>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

function RowDetail({ r, onDone }: { r: CheckedRow; onDone: () => void }) {
  const preview = useContext(BillCtx) && !!r.bill
  const partners = useDupPartners(r)
  const [editing, setEditing] = useState(false)
  // What the AI read, as form edits; set when the form is opened "from the bill".
  const [prefill, setPrefill] = useState<Fill | null>(null)
  const fill = useMemo(() => r.readStale ? {} : billFill(r.row.raw, r.read), [r])
  const openFill = () => { setPrefill(fill); setEditing(true) }
  const closeEdit = () => { setEditing(false); setPrefill(null) }
  // After "อ่านใหม่" the new read arrives with the page refresh; when it does,
  // go straight to the filled form so reading → checking → saving is one flow.
  const waitRead = useRef<string | null>(null)
  useEffect(() => {
    if (waitRead.current === null) return
    const at = r.read?.read_at ?? ''
    if (at && at !== waitRead.current) {
      waitRead.current = null
      if (Object.keys(fill).length) openFill()
    }
  }, [r]) // eslint-disable-line react-hooks/exhaustive-deps
  // A row flagged as a duplicate shows both rows and both bills side by side,
  // so deciding "same purchase or not" needs no trip to the other row.
  const compare = partners.length > 0
  const shell = `pm-detail${compare ? ' with-cmp' : preview ? ' with-bill' : ''}`
  const bills = compare ? <DupCompare r={r} partners={partners} /> : preview ? <BillTabs r={r} /> : null
  if (editing) return (
    <div className={shell}>
      {bills}
      <div className="pm-detail-main"><RowEditor r={r} prefill={prefill} onClose={closeEdit} onSaved={() => { closeEdit(); onDone() }} /></div>
    </div>
  )
  return (
    <div className={shell}>
      {bills}
      <div className="pm-detail-main">
      {!compare && (
        <dl>
          <dt>วันที่ในบิล</dt><dd>{r.row.docDate || '—'}</dd>
          <dt>ส่งเข้าระบบ</dt><dd>{thDate(r.row.uploaded)}</dd>
          <dt>เลขที่เอกสาร</dt><dd>{r.row.docNo || '—'}</dd>
          <dt>หมวด</dt><dd>{r.row.category || '—'}</dd>
          <dt>ยอดในบิล / VAT</dt><dd>{r.row.total != null ? baht2(r.row.total) : '—'} / {r.row.vat != null ? baht2(r.row.vat) : '—'}</dd>
          <dt>ผู้จ่าย</dt><dd>{r.row.paidBy || '—'}</dd>
        </dl>
      )}
      {r.row.notes && <p className="pm-hint">{r.row.notes}</p>}
      {r.folded.map(f => <FoldedLine key={f.id} f={f} onDone={onDone} />)}
      <ReadSummary r={r} onDone={onDone} fillCount={Object.keys(fill).length} onFill={openFill}
        onReading={() => { waitRead.current = r.read?.read_at ?? '' }} />
      <div className="pm-detail-bar">
        <button className="pm-btn-main" onClick={() => setEditing(true)}><IcEdit />แก้ไขข้อมูล</button>
        <PaidByQuick r={r} onDone={onDone} />
        {r.bill && <a className="pm-btn" href={r.bill} target="_blank" rel="noreferrer">เปิดบิลใน Drive</a>}
      </div>
      <div className="pm-detail-bar"><CategoryPicker r={r} onDone={onDone} /></div>
      {r.issues.length === 0 ? <p className="pm-ok-line">ไม่พบปัญหา</p> : r.issues.map(i => <IssueLine key={i.code} r={r} i={i} onDone={onDone} />)}
      <RowHistory id={r.row.id} />
      </div>
    </div>
  )
}

// ── activity log ────────────────────────────────────────────────────
type LogItem = { id: string; at: string; action: string; target: string | null; who: string; meta: Record<string, unknown> }

const ACTION_LABEL: Record<string, string> = {
  project_row_edit: 'แก้ข้อมูลในชีต',
  project_review: 'รีเช็ค',
  project_merge: 'รวมบิล',
  project_unmerge: 'ยกเลิกการรวม',
  project_category: 'ตั้งหมวด',
  project_categorize: 'AI จัดหมวด',
  project_billread: 'AI อ่านบิล',
}
const REVIEW_LABEL: Record<string, string> = { fixed: 'แก้ในชีตแล้ว', confirmed: 'ยืนยันว่าถูก', delete: 'ให้ลบ (ซ้ำ)', open: 'เปิดใหม่' }
const str = (v: unknown) => v == null || v === '' ? '(ว่าง)' : String(v)

/** One log line in words. Sheet edits list each field that changed, old → new. */
function LogDetail({ it }: { it: LogItem }) {
  const m = it.meta as Record<string, any>
  switch (it.action) {
    case 'project_row_edit': {
      const before = (m.before ?? {}) as Record<string, unknown>, after = (m.after ?? {}) as Record<string, unknown>
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => str(before[k]) !== str(after[k]))
      if (!keys.length) return <span className="pm-muted">ไม่มีค่าที่เปลี่ยน</span>
      return <span className="pm-log-changes">{keys.map(k => (
        <span key={k}><b>{FIELD_LABEL[k as EditableField] ?? k}</b> <s>{str(before[k])}</s> → <ins>{str(after[k])}</ins></span>
      ))}</span>
    }
    case 'project_review':
      return <span>{ISSUE_LABEL[m.issue_code as keyof typeof ISSUE_LABEL] ?? m.issue_code} → <b>{REVIEW_LABEL[m.status] ?? m.status}</b>{m.note ? <> — “{m.note}”</> : null}</span>
    case 'project_merge':
      return <span>รวม <b>{it.target}</b> เข้า <b>{m.into}</b>{m.paid ? ` (ยอดเดิม ${m.paid} บาท → 0)` : ''}</span>
    case 'project_unmerge':
      return <span>คืน <b>{it.target}</b> ออกจาก <b>{m.into}</b> — กลับมานับยอดตามเดิม</span>
    case 'project_category':
      return <span>หมวด → <b>{m.category ? categoryOf(m.category)?.label ?? m.category : 'ล้างหมวด'}</b></span>
    case 'project_categorize':
      return <span>จัดหมวด {m.done ?? 0} รายการ{m.unsure ? ` · ไม่แน่ใจ ${m.unsure}` : ''}</span>
    case 'project_billread':
      return <span>{m.reader === 'haiku' ? 'Haiku ' : ''}อ่าน {m.done ?? 0} บิล{m.flagged ? ` · ชื่อร้านไม่ตรง ${m.flagged}` : ''}{m.failed ? ` · อ่านไม่ได้ ${m.failed}` : ''}</span>
    default:
      return <span className="pm-muted">{JSON.stringify(m).slice(0, 160)}</span>
  }
}

function LogList({ id, onOpen }: { id?: string; onOpen?: (id: string) => void }) {
  const [items, setItems] = useState<LogItem[]>([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(true)
  const [err, setErr] = useState('')
  const [act, setAct] = useState('')
  async function load(offset: number) {
    setBusy(true); setErr('')
    const p = new URLSearchParams({ limit: id ? '50' : '100', offset: String(offset) })
    if (id) p.set('id', id)
    const res = await fetch(`/api/admin/project-log?${p}`, { cache: 'no-store' })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error || 'โหลดประวัติไม่ได้'); return }
    setItems(x => offset ? [...x, ...j.items] : j.items); setMore(!!j.more)
  }
  useEffect(() => { load(0) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = act ? items.filter(x => x.action === act) : items
  return (
    <div className="pm-log">
      {!id && items.length > 0 && (
        <div className="pm-seg" style={{ marginBottom: 8 }}>
          <button className={act === '' ? 'on' : ''} onClick={() => setAct('')}>ทั้งหมด</button>
          {Object.entries(ACTION_LABEL).filter(([k]) => items.some(x => x.action === k)).map(([k, v]) => (
            <button key={k} className={act === k ? 'on' : ''} onClick={() => setAct(k)}>{v}</button>
          ))}
        </div>
      )}
      {err && <p className="pm-err">{err}</p>}
      {!busy && !err && shown.length === 0 && <p className="pm-hint">{id ? 'ยังไม่มีการเปลี่ยนแปลงจากหน้านี้' : 'ยังไม่มีประวัติ'}</p>}
      {shown.map(it => (
        <div key={it.id} className="pm-log-row">
          <span className="pm-log-when">{new Date(it.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}</span>
          <span className="pm-log-who">{it.who}</span>
          <span className="pm-log-what">
            <span className="pm-chip muted">{ACTION_LABEL[it.action] ?? it.action}</span>
            {!id && it.target && (onOpen ? <button className="pm-link" onClick={() => onOpen(it.target!)}>{it.target}</button> : <b>{it.target}</b>)}
            <LogDetail it={it} />
          </span>
        </div>
      ))}
      {busy && <p className="pm-hint">กำลังโหลด…</p>}
      {more && !busy && <button className="pm-btn" onClick={() => load(items.length)}>โหลดเพิ่ม</button>}
    </div>
  )
}

/** A row's own history, fetched only when someone opens it. */
function RowHistory({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="pm-hist" onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><IcClock /> ประวัติการแก้ไขของ {id}</summary>
      {open && <LogList id={id} />}
    </details>
  )
}

// ── duplicates, side by side ────────────────────────────────────────
/**
 * Rows this one is flagged as a duplicate of. The rules put the DUP issue on
 * the later row only, so look both ways: from the earlier row the pair would
 * otherwise be invisible. A pair someone confirmed as two real purchases is
 * left out.
 */
function useDupPartners(r: CheckedRow): CheckedRow[] {
  const rows = useContext(RowsCtx)
  return useMemo(() => {
    const flag = (i: CheckedIssue) => i.code.startsWith('DUP') && !!i.other && i.state !== 'confirmed'
    const ids = new Set<string>()
    for (const i of r.issues) if (flag(i)) ids.add(i.other!)
    for (const x of rows.values()) {
      if (x.row.id !== r.row.id && x.issues.some(i => flag(i) && i.other === r.row.id)) ids.add(x.row.id)
    }
    return [...ids].map(id => rows.get(id)).filter((x): x is CheckedRow => !!x)
  }, [r, rows])
}

type Exp = CheckedRow['row']
const COMPARE: [string, (e: Exp) => string][] = [
  ['ประเภทเอกสาร', e => e.raw['Document Type'] || '—'],
  ['ร้าน', e => e.vendor || '—'],
  ['รายละเอียด', e => e.description || '—'],
  ['เลขที่เอกสาร', e => e.docNo || '—'],
  ['วันที่ในบิล', e => e.docDate || '—'],
  ['ส่งเข้าระบบ', e => thDate(e.uploaded)],
  ['ยอดจ่าย', e => baht2(e.paid)],
  ['ยอดในบิล', e => e.total != null ? baht2(e.total) : '—'],
  ['VAT', e => e.vat != null ? baht2(e.vat) : '—'],
  ['ผู้จ่าย', e => e.paidBy || '—'],
  ['โครงการ', e => e.project || '—'],
  ['หมวด', e => e.category || '—'],
  ['ไฟล์', e => e.sourceFile || 'ไม่มีไฟล์'],
]

function DupCompare({ r, partners }: { r: CheckedRow; partners: CheckedRow[] }) {
  const preview = useContext(BillCtx)
  const [pick, setPick] = useState(partners[0].row.id)
  const o = partners.find(p => p.row.id === pick) ?? partners[0]
  const pair = [r, o]
  return (
    <div className="pm-cmp">
      <div className="pm-cmp-head">
        <b>เทียบกับรายการที่น่าจะซ้ำ</b>
        {partners.length > 1 && (
          <div className="pm-seg">
            {partners.map(p => <button key={p.row.id} className={p.row.id === o.row.id ? 'on' : ''} onClick={() => setPick(p.row.id)}>{p.row.id}</button>)}
          </div>
        )}
        <span className="pm-hint" style={{ margin: 0 }}>ช่องสีส้ม = ต่างกัน</span>
      </div>
      <table className="pm-cmp-table">
        <thead><tr><th /><th>{r.row.id} <em>แถวนี้</em></th><th>{o.row.id}</th></tr></thead>
        <tbody>
          {COMPARE.map(([label, f]) => {
            const a = f(r.row), b = f(o.row)
            return <tr key={label} className={a !== b ? 'diff' : ''}><th>{label}</th><td>{a}</td><td>{b}</td></tr>
          })}
        </tbody>
      </table>
      {preview && (
        <div className="pm-cmp-bills">
          {pair.map(x => x.bill
            ? <BillViewer key={x.row.id} id={x.row.id} link={x.bill} title={`${x.row.id} · ${x.row.raw['Document Type'] || 'บิล'}`} />
            : <div key={x.row.id} className="pm-bill"><div className="pm-bill-bar"><b>{x.row.id}</b></div><p className="pm-hint" style={{ padding: 16 }}>แถวนี้ไม่มีไฟล์บิล</p></div>)}
        </div>
      )}
    </div>
  )
}

// ── editing the sheet ───────────────────────────────────────────────
/**
 * Send changed fields to the sheet. `expect` is what the page showed before
 * the edit; the script refuses if the sheet holds something else by now.
 */
async function saveRow(r: CheckedRow, set: Partial<Record<EditableField, string>>): Promise<{ ok: true } | { ok: false; error: string; conflict?: boolean }> {
  const expect: Record<string, string> = {}
  for (const k of Object.keys(set)) expect[k] = r.row.raw[k] ?? ''
  const res = await fetch('/api/admin/project-row', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: r.row.id, set, expect }),
  })
  const j = await res.json().catch(() => ({}))
  return res.ok ? { ok: true } : { ok: false, error: j.error || 'บันทึกลงชีตไม่ได้', conflict: !!j.conflict }
}

/** Who paid, one click — the field most rows are waiting on. */
function PaidByQuick({ r, onDone }: { r: CheckedRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null)
  const current = DIRECTORS.some(d => d.name === r.row.paidBy) ? r.row.paidBy : ''
  async function pick(v: string) {
    if (v === current) return
    setBusy(true); setMsg(null)
    const res = await saveRow(r, { 'Paid By': v })
    setBusy(false)
    if (!res.ok) { setMsg({ t: res.error, bad: true }); return }
    setMsg({ t: 'บันทึกลงชีตแล้ว' }); onDone()
  }
  return (
    <span className="pm-catpick">
      <span className="pm-muted">ผู้จ่าย</span>
      <select className={`pm-cat-select${!current ? ' need' : ''}`} value={current} disabled={busy} onChange={e => pick(e.target.value)}>
        <option value="">— ยังไม่ระบุ —</option>
        {DIRECTORS.map(d => <option key={d.name} value={d.name}>{d.short}</option>)}
      </select>
      {!current && r.row.paidBy && <span className="pm-hint" style={{ margin: 0 }}>ในชีต: {r.row.paidBy}</span>}
      {busy && <span className="pm-hint" style={{ margin: 0 }}>กำลังบันทึก…</span>}
      {msg && <span className={msg.bad ? 'pm-err' : 'pm-ok-line'} style={{ margin: 0 }}>{msg.t}</span>}
    </span>
  )
}

const PAY_METHODS = ['Bank Transfer', 'PromptPay', 'Cash', 'Credit Card', 'Shopee / Online']
const DOC_STATUSES = ['Complete', 'For Review', 'Need Receipt', 'Need Receipt / Agreement', 'Need Tax Invoice']

function RowEditor({ r, prefill, onClose, onSaved }: { r: CheckedRow; prefill?: Fill | null; onClose: () => void; onSaved: () => void }) {
  const initial = useMemo(() => Object.fromEntries(EDITABLE_FIELDS.map(f => [f, r.row.raw[f] ?? ''])) as Record<EditableField, string>, [r])
  // Filled from the bill: start with the AI's values in place, sheet values kept as "เดิม".
  const [v, setV] = useState(() => ({ ...initial, ...(prefill ?? {}) }) as Record<EditableField, string>)
  const fromAi = (f: EditableField) => prefill?.[f] != null && (v[f] ?? '').trim() === prefill[f]!.trim()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ t: string; conflict?: boolean } | null>(null)
  const changed = EDITABLE_FIELDS.filter(f => (v[f] ?? '').trim() !== (initial[f] ?? '').trim())
  const num = (s: string) => Number(String(s).replace(/[฿,\s]/g, ''))
  const sumOff = v['Taxable Amount'] && v['VAT'] && v['Document Total'] &&
    Math.abs(num(v['Taxable Amount']) + num(v['VAT']) - num(v['Document Total'])) > 0.05

  async function save() {
    if (!changed.length) { onClose(); return }
    setBusy(true); setErr(null)
    const res = await saveRow(r, Object.fromEntries(changed.map(f => [f, v[f].trim()])))
    setBusy(false)
    if (!res.ok) { setErr({ t: res.error, conflict: res.conflict }); return }
    onSaved()
  }
  const field = (f: EditableField) => {
    const set = (x: string) => setV(prev => ({ ...prev, [f]: x }))
    const isNum = (NUMERIC_FIELDS as readonly string[]).includes(f)
    const cls = `pm-input${(v[f] ?? '').trim() !== (initial[f] ?? '').trim() ? ' changed' : ''}${fromAi(f) ? ' ai' : ''}`
    let input: React.ReactNode
    if (f === 'Paid By') input = (
      <select className={cls} value={DIRECTORS.some(d => d.name === v[f]) ? v[f] : ''} onChange={e => set(e.target.value)}>
        <option value="">— ยังไม่ระบุ —</option>
        {DIRECTORS.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
      </select>)
    else if (f === 'Project') input = (
      <select className={cls} value={PROJECTS.includes(v[f]) ? v[f] : ''} onChange={e => set(e.target.value)}>
        <option value="">— ไม่ระบุ —</option>
        {PROJECTS.map(p => <option key={p} value={p}>{p}</option>)}
      </select>)
    else if (f === 'Notes' || f === 'Description') input = <textarea className={cls} rows={2} value={v[f]} onChange={e => set(e.target.value)} />
    else input = <input className={cls} value={v[f]} inputMode={isNum ? 'decimal' : undefined}
      list={f === 'Payment Method' ? 'pm-pay' : f === 'Document Status' ? 'pm-status' : undefined}
      placeholder={f === 'Document Date' ? 'วว/ดด/ปปปป' : undefined} onChange={e => set(e.target.value)} />
    const was = prefill?.[f] != null ? initial[f] : null
    return (
      <label key={f} className={`pm-field${f === 'Notes' || f === 'Description' || f === 'Vendor' ? ' wide' : ''}`}>
        <span>{FIELD_LABEL[f]}{fromAi(f) && <em className="pm-ai-tag">จากบิล</em>}</span>
        {input}
        {was != null && (v[f] ?? '').trim() !== (was ?? '').trim() && (
          <small className="pm-was">เดิม: {was || '(ว่าง)'} <button type="button" className="pm-link" onClick={() => set(was ?? '')}>ใช้ค่าเดิม</button></small>
        )}
      </label>
    )
  }

  return (
    <div className="pm-editor">
      <datalist id="pm-pay">{PAY_METHODS.map(x => <option key={x} value={x} />)}</datalist>
      <datalist id="pm-status">{DOC_STATUSES.map(x => <option key={x} value={x} />)}</datalist>
      <div className="pm-editor-head"><b>แก้ไข {r.row.id}</b><span className="pm-hint" style={{ margin: 0 }}>บันทึกลงแท็บ 03 Receipt Register ทันที</span></div>
      {prefill && Object.keys(prefill).length > 0 && (
        <p className="pm-ai-note">
          <IcScan /> AI กรอกจากบิลให้ {Object.keys(prefill).length} ช่อง (สีม่วง) — เทียบกับบิลข้างๆ ทีละช่อง แก้ได้ หรือกด “ใช้ค่าเดิม” แล้วกดบันทึก
          {r.read?.confidence === 'low' && <b> · AI ไม่มั่นใจบิลนี้ ตรวจให้ละเอียด</b>}
        </p>
      )}
      <div className="pm-editor-grid">{EDITABLE_FIELDS.map(field)}</div>
      {sumOff && <p className="pm-bill-warn" style={{ borderRadius: 8 }}>ยอดก่อน VAT + VAT ไม่เท่ากับยอดรวมในบิล — ตรวจตัวเลขอีกครั้ง (บันทึกได้)</p>}
      {err && <p className="pm-err">{err.t}{err.conflict && <> · <button className="pm-link" onClick={() => location.reload()}>โหลดใหม่</button></>}</p>}
      <div className="pm-detail-bar">
        <button className="pm-btn-main" disabled={busy} onClick={save}>{busy ? 'กำลังบันทึกลงชีต…' : changed.length ? `บันทึก ${changed.length} ช่อง` : 'ปิด'}</button>
        <button className="pm-btn" disabled={busy} onClick={onClose}>ยกเลิก</button>
      </div>
    </div>
  )
}

// ── bills ───────────────────────────────────────────────────────────
/** The bill's thumbnail where there is one; the payer's initial otherwise. */
function BillThumb({ r, large }: { r: CheckedRow; large?: boolean }) {
  const on = useContext(BillCtx) && !!r.bill
  const [broken, setBroken] = useState(false)
  if (on && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`pm-thumb${large ? ' lg' : ''}`} src={billSrc(r.row.id, 'thumb')} alt="" loading="lazy" onError={() => setBroken(true)} />
  }
  return <span className={`pm-recent-ic${large ? ' lg' : ''}`} style={{ background: payerColor(r.row.paidBy) + '33', color: payerColor(r.row.paidBy) }}>{firstName(r.row.paidBy).slice(0, 1)}</span>
}

/**
 * The whole bill beside the row's numbers, so a re-check is a glance across
 * rather than a trip to Drive. Fetched as a blob so a missing file shows the
 * route's reason instead of a broken image, and so the "several files share
 * this name" warning can be read off the response.
 */
/** The row's own bill, plus a tab for each duplicate merged into it. */
function BillTabs({ r }: { r: CheckedRow }) {
  const tabs = [{ id: r.row.id, label: 'บิลของแถวนี้', link: r.bill }, ...r.folded.map(f => ({ id: f.id, label: `${f.id} (รวมเข้ามา)`, link: f.bill }))]
  const [on, setOn] = useState(r.row.id)
  const t = tabs.find(x => x.id === on) ?? tabs[0]
  return (
    <div>
      {tabs.length > 1 && (
        <div className="pm-seg" style={{ marginBottom: 6 }}>
          {tabs.map(x => <button key={x.id} className={x.id === t.id ? 'on' : ''} onClick={() => setOn(x.id)}>{x.label}</button>)}
        </div>
      )}
      <BillViewer key={t.id} id={t.id} link={t.link} />
    </div>
  )
}

function BillViewer({ id, link, title }: { id: string; link: string | null; title?: string }) {
  const [st, setSt] = useState<{ url?: string; mime?: string; err?: string; matches?: number }>({})
  const [zoom, setZoom] = useState(false)
  useEffect(() => {
    let url: string | undefined
    let live = true
    fetch(billSrc(id, 'full')).then(async res => {
      if (!res.ok) { const j = await res.json().catch(() => ({})); if (live) setSt({ err: j.error || 'เปิดบิลไม่ได้' }); return }
      const blob = await res.blob()
      url = URL.createObjectURL(blob)
      if (live) setSt({ url, mime: blob.type, matches: Number(res.headers.get('X-Bill-Matches') || 1) })
    }).catch(() => live && setSt({ err: 'เปิดบิลไม่ได้' }))
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [id])

  const pdf = st.mime === 'application/pdf'
  const img = st.mime?.startsWith('image/') && !/heic|heif/.test(st.mime)
  return (
    <div className="pm-bill">
      <div className="pm-bill-bar">
        <b>{title ?? 'บิล / สลิป'}</b>
        <span>
          {img && <button className="pm-link" onClick={() => setZoom(!zoom)}>{zoom ? 'ย่อให้พอดี' : 'ซูม'}</button>}
          {st.url && <a className="pm-link" href={st.url} target="_blank" rel="noreferrer">เปิดแท็บใหม่</a>}
          {link && <a className="pm-link" href={link} target="_blank" rel="noreferrer">{/^https:\/\/mail\./.test(link) ? 'อีเมล' : 'Drive'}</a>}
        </span>
      </div>
      {(st.matches ?? 1) > 1 && <p className="pm-bill-warn">มีไฟล์ชื่อนี้ {st.matches} ไฟล์ใน Drive — เลือกไฟล์ที่วันที่ใกล้ที่สุด ตรวจว่าเป็นบิลนี้จริง</p>}
      <div className={`pm-bill-body${zoom ? ' zoom' : ''}`}>
        {!st.url && !st.err && <p className="pm-hint">กำลังโหลดบิล…</p>}
        {st.err && <p className="pm-hint">{st.err}</p>}
        {st.url && pdf && <iframe src={st.url} title={`บิล ${id}`} />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {st.url && img && <img src={st.url} alt={`บิล ${id}`} onClick={() => setZoom(!zoom)} />}
        {st.url && !pdf && !img && <p className="pm-hint">ไฟล์ชนิดนี้แสดงในหน้าไม่ได้ ({st.mime}) — กด “เปิดแท็บใหม่” หรือ Drive</p>}
      </div>
    </div>
  )
}

// ── รีเช็ค: one item at a time ───────────────────────────────────────
function Review({ data, group, setGroup, focusId, onDone }: {
  data: Data; group: Group; setGroup: (g: Group) => void; focusId: string | null; onDone: () => void
}) {
  const groups: Group[] = ['money', 'vendor', 'aifill', 'dup', 'reopened', 'cat', 'paper']
  const queue = useMemo(() => data.list.filter(r => inGroup(r, group)).sort((a, b) => b.row.paid - a.row.paid), [data, group])
  const [idx, setIdx] = useState(() => Math.max(0, queue.findIndex(r => r.row.id === focusId)))
  const i = Math.min(idx, Math.max(0, queue.length - 1))
  const r = queue[i]
  const done = data.list.filter(x => !x.issues.some(live)).length

  return (
    <div className="pm-grid pm-grid-rows">
      <section className="pm-card pm-span2">
        <div className="pm-seg">
          {groups.map(g => (
            <button key={g} className={group === g ? 'on' : ''} onClick={() => { setGroup(g); setIdx(0) }}>
              {GROUPS.find(x => x.key === g)!.label} <em>{data.list.filter(x => inGroup(x, g)).length}</em>
            </button>
          ))}
        </div>
        {!r ? <p className="pm-empty">ไม่มีรายการให้รีเช็คในกลุ่มนี้ 🎉</p> : (
          <>
            <div className="pm-progress">
              <span>{i + 1} / {queue.length}</span>
              <span className="pm-track thin"><i style={{ width: `${(i + 1) / queue.length * 100}%`, background: '#1F5C43' }} /></span>
              <span>
                <button className="pm-btn" disabled={i === 0} onClick={() => setIdx(i - 1)}>ก่อนหน้า</button>
                <button className="pm-btn" disabled={i >= queue.length - 1} onClick={() => setIdx(i + 1)}>ถัดไป</button>
              </span>
            </div>
            <div className="pm-review-head">
              <BillThumb r={r} large />
              <div>
                <p className="pm-hint" style={{ margin: 0 }}>{r.row.id} · {r.row.project} · {firstName(r.row.paidBy)} จ่าย</p>
                <h2>{r.row.vendor || '—'}</h2>
                <p className="pm-muted" style={{ margin: 0 }}>{r.row.description}</p>
              </div>
              <div className="pm-review-amt"><b>{baht2(r.row.paid)}</b><span className="pm-status"><i style={{ background: dot(r).color }} />{dot(r).label}</span></div>
            </div>
            <RowDetail r={r} onDone={onDone} />
          </>
        )}
      </section>
      <div className="pm-side">
        <section className="pm-card">
          <CardHead icon={<IcShield />} title="ความคืบหน้า" />
          <p className="pm-big">{pct(done, data.list.length)}%</p>
          <p className="pm-hint" style={{ marginTop: 0 }}>{done} จาก {data.list.length} รายการไม่มีปัญหาค้าง</p>
          <span className="pm-track"><i style={{ width: `${pct(done, data.list.length)}%`, background: '#2F8A5B' }} /></span>
        </section>
        <section className="pm-card pm-howto">
          <CardHead icon={<IcAlert />} title="ปุ่มแต่ละปุ่ม" />
          <p><b>แก้ในชีตแล้ว</b> แก้แถวในแท็บ 03 ก่อน แล้วกด ถ้ายังผิดจะกลับมาเป็น “ตีกลับ”</p>
          <p><b>ยืนยันว่าถูก</b> ต้องใส่เหตุผล ถ้าแถวถูกแก้ภายหลังจะกลับเข้าคิวเอง</p>
          <p><b>รวมบิล</b> สำหรับสลิป + ใบกำกับของการซื้อเดียวกัน เก็บแถวใบกำกับ อีกแถวยอดเป็น 0 (ไม่ลบ ยกเลิกได้) แล้วกดเมนู Regenerate All Journal Entries ในชีตเพื่อให้บัญชีไม่นับซ้ำ</p>
        </section>
      </div>
    </div>
  )
}

function IssueLine({ r, i, onDone }: { r: CheckedRow; i: CheckedIssue; onDone: () => void }) {
  const id = r.row.id
  const [merging, setMerging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')

  async function send(status: ReviewStatus, withNote?: string) {
    if (status === 'confirmed' && !withNote?.trim()) { setErr('ใส่เหตุผลก่อน'); return }
    setBusy(true); setErr('')
    const res = await fetch('/api/admin/project-review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt_id: id, issue_code: i.code, status, note: withNote ?? null }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error || 'บันทึกไม่ได้'); return }
    setAsking(false); setNote('')
    onDone()
  }

  const tone = i.state === 'confirmed' ? 'ok' : i.state === 'delete' ? 'muted' : i.code.startsWith('DUP') || i.code.startsWith('AMT') || i.state === 'reopened' ? 'bad' : money(i) ? 'warn' : 'muted'
  const stateText = { open: 'รอเช็ค', reopened: 'ตีกลับ — ยังไม่ผ่าน', confirmed: 'ยืนยันว่าถูก', delete: 'ให้ลบ (ซ้ำ)' }[i.state]

  return (
    <div className="pm-issue">
      <span className={`pm-chip ${tone}`}>{ISSUE_LABEL[i.code]}</span>
      <div className="pm-issue-body">
        <p>{i.message}</p>
        {i.code === 'VENDOR_AI' && i.suggest && <p className="pm-suggest-line">ชื่อที่ AI แนะนำ: <b>{i.suggest}</b></p>}
        <p className="pm-hint" style={{ margin: 0 }}>
          {stateText}
          {i.review && i.review.status !== 'open' && <> · {i.review.updated_by || '—'} {new Date(i.review.updated_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })}{i.review.note ? ` — “${i.review.note}”` : ''}</>}
        </p>
        {asking && (
          <div className="pm-ask">
            <input autoFocus value={note} placeholder="เช่น ซื้อ 2 ชิ้นจริง คนละออเดอร์" onChange={e => { setNote(e.target.value); setErr('') }}
              onKeyDown={e => { if (e.key === 'Enter') send('confirmed', note) }} />
            <button className="pm-btn-main" disabled={busy} onClick={() => send('confirmed', note)}>บันทึก</button>
            <button className="pm-btn" onClick={() => { setAsking(false); setErr('') }}>ยกเลิก</button>
          </div>
        )}
        {err && <p className="pm-err">{err}</p>}
        {merging && i.other && <MergeChooser r={r} otherId={i.other} onCancel={() => setMerging(false)} onDone={() => { setMerging(false); onDone() }} />}
      </div>
      {!asking && i.code === 'CAT_AI' && (
        <div className="pm-issue-act">
          {r.cat?.ai_category && r.cat.ai_category !== 'unsure' && (
            <button className="pm-btn" disabled={busy} onClick={() => setCategory(r.row.id, r.cat!.ai_category, setBusy, setErr, onDone)}>
              ใช้ “{categoryOf(r.cat.ai_category)?.label}”
            </button>
          )}
          <CategorySelect value="" onPick={k => setCategory(r.row.id, k, setBusy, setErr, onDone)} disabled={busy} placeholder="เลือกหมวด…" />
        </div>
      )}
      {!asking && i.code === 'VENDOR_AI' && live(i) && (
        <div className="pm-issue-act">
          {i.suggest && (
            <button className="pm-btn pm-btn-main" disabled={busy} onClick={async () => {
              setBusy(true); setErr('')
              const res = await saveRow(r, { Vendor: i.suggest! })
              setBusy(false)
              if (!res.ok) { setErr(res.error); return }
              onDone()
            }}>ใช้ชื่อตามบิล</button>
          )}
          <button className="pm-btn" disabled={busy} onClick={() => setAsking(true)}>ชื่อในชีตถูกแล้ว</button>
        </div>
      )}
      {!asking && i.code !== 'CAT_AI' && !(i.code === 'VENDOR_AI' && live(i)) && (
        <div className="pm-issue-act">
          {live(i) ? <>
            <button className="pm-btn" disabled={busy} onClick={() => send('fixed')}>แก้ในชีตแล้ว</button>
            <button className="pm-btn" disabled={busy} onClick={() => setAsking(true)}>ยืนยันว่าถูก</button>
            {i.code.startsWith('DUP') && i.other && <button className="pm-btn pm-btn-main" disabled={busy} onClick={() => setMerging(true)}>รวมบิล</button>}
          </> : <button className="pm-btn" disabled={busy} onClick={() => send('open')}>เปิดใหม่</button>}
        </div>
      )}
    </div>
  )
}

// ── AI อ่านบิล page ──────────────────────────────────────────────────
interface ReadRun { running: boolean; stopping: boolean; done: number; flagged: number; failed: number; remaining: number; error: string | null; startedAt: number; haiku?: boolean }

const readByHaiku = (r: CheckedRow) => /haiku/i.test(r.read?.model ?? '')
/** Mirrors the route's choice of what a Haiku re-read covers. */
function haikuTodo(r: CheckedRow, scope: 'flagged' | 'all'): boolean {
  if (!r.bill || (readByHaiku(r) && !r.readStale)) return false
  if (scope === 'all') return true
  const x = r.read
  return !x || r.readStale || !!x.error || x.verdict !== 'match' || x.confidence !== 'high' || inGroup(r, 'vendor')
}

function AiPage({ data, run, toRead, onToggle, onHaiku, openReview }: {
  data: Data; run: ReadRun; toRead: number; onToggle: () => void; onHaiku: (scope: 'flagged' | 'all') => void; openReview: (g: Group, id?: string) => void
}) {
  const haikuFlagged = data.list.filter(r => haikuTodo(r, 'flagged')).length
  const haikuAll = data.list.filter(r => haikuTodo(r, 'all')).length
  const byHaiku = data.list.filter(r => r.bill && readByHaiku(r)).length
  const withBill = data.list.filter(r => r.bill)
  const read = withBill.filter(r => r.read)
  const tally = { match: 0, spelling: 0, different: 0, unreadable: 0, error: 0 }
  for (const r of read) { if (r.read!.error) tally.error++; else if (r.read!.verdict) tally[r.read!.verdict]++ }
  const flaggedNow = data.list.filter(r => inGroup(r, 'vendor')).length
  const pctDone = withBill.length ? Math.round(read.length / withBill.length * 100) : 0
  // ~35 s per round of three bills, from the runs so far.
  const per = run.running && run.done > 0 ? (Date.now() - run.startedAt) / run.done : 12_000
  const eta = Math.ceil((toRead * per) / 60_000)
  const recent = [...read].sort((a, b) => (b.read!.read_at || '').localeCompare(a.read!.read_at || '')).slice(0, 12)
  const V: Record<string, [string, string]> = { match: ['ตรงกัน', '#22A563'], spelling: ['สะกดผิด', '#E59A1B'], different: ['ไม่ตรง', '#E04A3A'], unreadable: ['อ่านไม่ได้', '#9AA6C3'] }

  return (
    <div className="pm-grid pm-grid-rows">
      <section className="pm-card pm-span2">
        <div className="pm-ai-hero">
          <span className={`pm-kpi-tile${run.running ? ' ok' : ''}`}>{run.running ? <IcRefresh spin /> : <IcScan />}</span>
          <div>
            <h2>{run.running ? (run.stopping ? 'กำลังหยุด…' : run.haiku ? 'Haiku กำลังอ่านบิลซ้ำ' : 'AI กำลังอ่านบิล') : toRead ? `ยังไม่ได้อ่าน ${toRead} ใบ` : 'อ่านบิลครบทุกใบแล้ว'}</h2>
            <p className="pm-hint" style={{ margin: 0 }}>
              {run.running ? `รอบนี้อ่านแล้ว ${run.done} ใบ · เหลือ ${run.remaining} ใบ · ประมาณ ${eta} นาที — ไปหน้าอื่นได้ ระบบอ่านต่อให้`
                : toRead ? `ใช้เวลาประมาณ ${eta} นาที อ่านทีละ 3 ใบ กดหยุดได้ตลอด อ่านไปแล้วไม่ต้องอ่านซ้ำ`
                : 'ถ้าเปลี่ยนไฟล์บิลของแถวไหน แถวนั้นจะถูกอ่านใหม่อัตโนมัติ'}
            </p>
          </div>
          <button className={run.running ? 'pm-btn pm-btn-stop' : 'pm-btn-ai pm-btn-big'} onClick={onToggle} disabled={(!toRead && !run.running) || run.stopping}>
            {run.running ? (run.stopping ? 'กำลังหยุด…' : 'หยุดอ่าน') : 'เริ่มอ่านบิล'}
          </button>
        </div>
        <div className="pm-ai-bar">
          <span className="pm-track"><i style={{ width: `${pctDone}%`, background: '#22A563' }} /></span>
          <span>อ่านแล้ว {read.length} / {withBill.length} ใบ ({pctDone}%)</span>
        </div>
        {run.error && <p className="pm-err">{run.error}</p>}
        <div className="pm-ai-stats">
          {(['match', 'spelling', 'different', 'unreadable'] as const).map(k => (
            <div key={k}><b style={{ color: V[k][1] }}>{tally[k]}</b><span>{V[k][0]}</span></div>
          ))}
          <div><b style={{ color: '#9AA6C3' }}>{tally.error}</b><span>ดึง/อ่านไฟล์ไม่ได้</span></div>
        </div>
        <CardHead icon={<IcList />} title="อ่านล่าสุด" />
        {recent.length === 0 ? <p className="pm-empty">ยังไม่มีบิลที่อ่าน — กด “เริ่มอ่านบิล”</p> : (
          <table className="pm-recent-t pm-read-t">
            <thead><tr><th>ID</th><th>ชื่อในชีต</th><th>ชื่อในบิล</th><th>ผล</th><th /></tr></thead>
            <tbody>
              {recent.map(r => {
                const x = r.read!, v = x.error ? ['อ่านไม่ได้', '#9AA6C3'] : V[x.verdict ?? 'unreadable']
                const flagged = inGroup(r, 'vendor')
                return (
                  <tr key={r.row.id} onClick={() => openReview(flagged ? 'vendor' : 'money', r.row.id)}>
                    <td><b>{r.row.id}</b></td>
                    <td className="pm-ellipsis">{r.row.vendor || '—'}</td>
                    <td className="pm-ellipsis">{x.error ? x.error : x.vendor_on_bill || '—'}</td>
                    <td><span className="pm-pill" style={{ background: v[1] + '22', color: v[1] }}>{v[0]}</span></td>
                    <td className="pm-chev">›</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
      <div className="pm-side">
        <section className="pm-card">
          <CardHead icon={<IcTag />} title="ชื่อร้านไม่ตรงบิล" />
          <p className="pm-big" style={{ color: flaggedNow ? '#E04A3A' : '#22A563' }}>{flaggedNow}</p>
          <p className="pm-hint" style={{ marginTop: 0 }}>รายการที่ต้องให้แอดมินตรวจชื่อร้าน</p>
          <button className="pm-btn-main pm-block" onClick={() => openReview('vendor')} disabled={!flaggedNow}>ไปตรวจชื่อร้าน →</button>
        </section>
        <section className="pm-card">
          <CardHead icon={<IcSpark />} title="อ่านซ้ำด้วย Haiku" />
          <p className="pm-hint" style={{ marginTop: 0 }}>
            ให้ Claude Haiku อ่านบิลอีกรอบ — ถูกกว่ามากและเร็วกว่า ผลใหม่จะแทนผลเดิม (ถ้าไม่ชอบ กด “อ่านใหม่” ที่บิลนั้นเพื่อให้ Opus อ่านกลับ)
            {byHaiku ? ` · Haiku อ่านแล้ว ${byHaiku} ใบ` : ''}
          </p>
          <button className="pm-btn-main pm-block" disabled={run.running || !haikuFlagged} onClick={() => onHaiku('flagged')}>
            เฉพาะที่ไม่ตรง/ไม่แน่ใจ ({haikuFlagged})
          </button>
          <button className="pm-btn pm-block" style={{ marginTop: 8 }} disabled={run.running || !haikuAll} onClick={() => {
            if (confirm(`ให้ Haiku อ่านซ้ำทั้งหมด ${haikuAll} ใบ? ผลเดิมของ Opus จะถูกแทนที่`)) onHaiku('all')
          }}>
            อ่านซ้ำทุกใบ ({haikuAll})
          </button>
          {run.running && run.haiku && <p className="pm-hint">กำลังอ่าน… เหลือ {run.remaining} ใบ — กด “หยุดอ่าน” ด้านซ้ายได้</p>}
        </section>
        <section className="pm-card pm-howto">
          <CardHead icon={<IcAlert />} title="AI ตรวจอะไร" />
          <p><b>ตรงกัน</b> ร้านเดียวกัน ต่างแค่คำนำหน้า/สาขา — ไม่ต้องทำอะไร</p>
          <p><b>สะกดผิด</b> ร้านเดียวกันแต่ชื่อในชีตพิมพ์ผิด — กด “ใช้ชื่อตามบิล”</p>
          <p><b>ไม่ตรง</b> คนละร้าน หรือชีตใส่ชื่อผู้โอนแทนผู้รับเงิน</p>
          <p><b>อ่านไม่ได้</b> บิลเบลอ/ไม่มีชื่อ — เปิดบิลตรวจด้วยตา</p>
        </section>
      </div>
    </div>
  )
}

// ── what the AI read off the bill ───────────────────────────────────
function ReadSummary({ r, onDone, fillCount = 0, onFill, onReading }: {
  r: CheckedRow; onDone: () => void; fillCount?: number; onFill?: () => void; onReading?: () => void
}) {
  const [busy, setBusy] = useState<'' | 'default' | 'haiku'>('')
  const [err, setErr] = useState('')
  if (!r.bill) return null
  async function again(reader: 'default' | 'haiku') {
    setBusy(reader); setErr('')
    onReading?.()
    const res = await fetch('/api/admin/project-billread', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.row.id, reader }) })
    const j = await res.json().catch(() => ({}))
    setBusy('')
    if (!res.ok || j.warning) { setErr(j.error || j.warning || 'อ่านไม่สำเร็จ'); return }
    onDone()
  }
  const x = r.read
  const who = x?.model ? (/haiku/i.test(x.model) ? 'Haiku' : /opus/i.test(x.model) ? 'Opus' : x.model) : null
  const totalOff = x?.total != null && Math.abs(x.total - r.row.paid) > 1
  const verdict = x?.verdict ? { match: ['ตรงกัน', 'ok'], spelling: ['สะกดผิด', 'warn'], different: ['ไม่ตรง', 'bad'], unreadable: ['อ่านไม่ได้', 'muted'] }[x.verdict] : null
  return (
    <div className="pm-read">
      <div className="pm-read-head">
        <b><IcScan /> AI อ่านบิล</b>
        {x && !x.error && verdict && <span className={`pm-chip ${verdict[1]}`}>ชื่อร้าน: {verdict[0]}{x.confidence ? ` · ${{ high: 'มั่นใจ', medium: 'ค่อนข้างมั่นใจ', low: 'ไม่มั่นใจ' }[x.confidence]}` : ''}</span>}
        {who && <span className="pm-hint" style={{ margin: 0 }}>อ่านโดย {who}</span>}
        <span className="pm-read-acts">
          <button className="pm-read-btn opus" disabled={!!busy} onClick={() => again('default')} title="ให้ Claude Opus อ่านบิลนี้ใหม่ — แม่นกว่า เหมาะกับบิลเบลอ/ลายมือ">
            {busy === 'default' ? <IcRefresh spin /> : <IcScan />}{busy === 'default' ? 'กำลังอ่าน…' : x ? 'AI อ่านใหม่' : 'AI อ่านบิลนี้'}
          </button>
          <button className="pm-read-btn haiku" disabled={!!busy} onClick={() => again('haiku')} title="ให้ Claude Haiku อ่านบิลนี้ — ถูกและเร็วกว่า">
            {busy === 'haiku' ? <IcRefresh spin /> : <IcSpark />}{busy === 'haiku' ? 'Haiku กำลังอ่าน…' : 'Haiku อ่านซ้ำ'}
          </button>
        </span>
      </div>
      {!x && <p className="pm-hint" style={{ margin: 0 }}>ยังไม่ได้อ่าน</p>}
      {x?.error && <p className="pm-err" style={{ margin: 0 }}>อ่านไม่ได้: {x.error}</p>}
      {x && !x.error && (
        <dl>
          <dt>ชื่อในบิล</dt><dd>{x.vendor_on_bill || '—'}{x.vendor_tax_id ? ` · ${x.vendor_tax_id}` : ''}</dd>
          <dt>ชนิด</dt><dd>{KIND_LABEL[x.kind ?? ''] ?? x.kind ?? '—'}</dd>
          <dt>เลขที่ / วันที่</dt><dd>{x.document_no || '—'} · {x.document_date ? thDate(x.document_date) : '—'}</dd>
          <dt>ยอดในบิล</dt><dd className={totalOff ? 'pm-off' : ''}>{x.total != null ? baht2(x.total) : '—'}{totalOff ? ` (ชีต ${baht2(r.row.paid)})` : ''}</dd>
        </dl>
      )}
      {x && !x.error && onFill && (fillCount > 0
        ? <button className="pm-btn-main pm-fill-btn" onClick={onFill}><IcEdit />กรอกจากบิล ({fillCount} ช่อง) แล้วตรวจ</button>
        : <p className="pm-hint" style={{ margin: '6px 0 0' }}>ข้อมูลในชีตตรงกับที่ AI อ่านจากบิลแล้ว</p>)}
      {err && <p className="pm-err">{err}</p>}
    </div>
  )
}

// ── merging duplicates ──────────────────────────────────────────────
/**
 * Pick which of the pair to keep — the one with the tax invoice, by default —
 * and fold the other into it. Nothing is deleted: the folded row stays in the
 * sheet with Paid Amount 0 and its old values in Notes, ready to undo.
 */
function MergeChooser({ r, otherId, onCancel, onDone }: { r: CheckedRow; otherId: string; onCancel: () => void; onDone: () => void }) {
  const rows = useContext(RowsCtx)
  const o = rows.get(otherId)
  const [keep, setKeep] = useState(() => (o && preferKeep(r.row, o.row) === 'b' ? otherId : r.row.id))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!o) return <p className="pm-err">ไม่พบ {otherId} — อาจถูกรวมไปแล้ว รีเฟรชหน้า</p>
  const pair = [r, o]
  const kept = pair.find(x => x.row.id === keep)!, folded = pair.find(x => x.row.id !== keep)!
  async function go() {
    setBusy(true); setErr('')
    const res = await fetch('/api/admin/project-merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keep, merge: folded.row.id }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error || 'รวมไม่สำเร็จ'); return }
    if (j.warning) alert(j.warning)
    onDone()
  }
  return (
    <div className="pm-merge">
      <p style={{ margin: '0 0 6px' }}><b>เก็บแถวไหน?</b> <span className="pm-hint" style={{ margin: 0 }}>เลือกแถวที่มีใบกำกับภาษี อีกแถวจะถูกรวมเข้ามา (ไม่ลบ)</span></p>
      {pair.map(x => (
        <label key={x.row.id} className={`pm-merge-opt${keep === x.row.id ? ' on' : ''}`}>
          <input type="radio" name={`keep-${r.row.id}`} checked={keep === x.row.id} onChange={() => setKeep(x.row.id)} />
          <span><b>{x.row.id}</b> · {x.row.raw['Document Type'] || '—'} · {x.row.vendor || '—'} · {baht2(x.row.paid)}<em>{x.row.docDate} · {x.row.sourceFile || 'ไม่มีไฟล์'}</em></span>
        </label>
      ))}
      <p className="pm-hint">เก็บ <b>{kept.row.id}</b> · รวม <b>{folded.row.id}</b> เข้าไป → {folded.row.id} ยอดจ่ายเป็น 0 (ยอดเดิมเก็บในหมายเหตุ) และบิลของ {folded.row.id} จะดูได้ในแท็บของ {kept.row.id}</p>
      {err && <p className="pm-err">{err}</p>}
      <div className="pm-detail-bar">
        <button className="pm-btn-main" disabled={busy} onClick={go}>{busy ? 'กำลังรวม…' : `รวม ${folded.row.id} เข้า ${kept.row.id}`}</button>
        <button className="pm-btn" disabled={busy} onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  )
}

function FoldedLine({ f, onDone }: { f: FoldedRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function undo() {
    if (!confirm(`ยกเลิกการรวม ${f.id}? แถวนี้จะกลับมานับยอดตามเดิม`)) return
    setBusy(true); setErr('')
    const res = await fetch('/api/admin/project-merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ undo: f.id }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error || 'ยกเลิกไม่สำเร็จ'); return }
    if (j.warning) alert(j.warning)
    onDone()
  }
  return (
    <p className="pm-folded">
      <span className="pm-chip muted">รวมเข้ามา</span> <b>{f.id}</b> · {f.vendor || '—'} · เดิม {f.paid || '0'} บาท · {f.sourceFile || 'ไม่มีไฟล์'}
      <button className="pm-link" disabled={busy} onClick={undo}>{busy ? 'กำลังยกเลิก…' : 'ยกเลิกการรวม'}</button>
      {err && <span className="pm-err"> {err}</span>}
    </p>
  )
}

// ── categories ──────────────────────────────────────────────────────
async function setCategory(id: string, category: string | null, setBusy: (b: boolean) => void, setErr: (e: string) => void, onDone: () => void) {
  setBusy(true); setErr('')
  const res = await fetch('/api/admin/project-category', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ receipt_id: id, category }),
  })
  const j = await res.json().catch(() => ({}))
  setBusy(false)
  if (!res.ok) { setErr(j.error || 'บันทึกไม่ได้'); return }
  onDone()
}

function CategorySelect({ value, onPick, disabled, placeholder }: { value: string; onPick: (k: string) => void; disabled?: boolean; placeholder: string }) {
  return (
    <select className="pm-cat-select" value={value} disabled={disabled} onChange={e => e.target.value && onPick(e.target.value)}>
      <option value="">{placeholder}</option>
      {CATEGORIES.map(c => <option key={c.key} value={c.key} title={c.hint}>{c.label}</option>)}
    </select>
  )
}

function CatChip({ r }: { r: CheckedRow }) {
  const c = categoryOf(r.category)
  if (c) return <span className="pm-cat-chip" title={r.cat?.final_category ? `เลือกโดย ${r.cat.decided_by ?? 'แอดมิน'}` : `AI: ${r.cat?.ai_reason ?? ''}`}><i style={{ background: c.color }} />{c.label}{!r.cat?.final_category && <em>AI</em>}</span>
  if (catOpen(r)) return <span className="pm-cat-chip unsure"><IcSpark />ไม่แน่ใจ</span>
  return <span className="pm-cat-chip none">ยังไม่จัด</span>
}

function CategoryPicker({ r, onDone }: { r: CheckedRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ai = r.cat?.ai_category ? (r.cat.ai_category === 'unsure' ? 'ไม่แน่ใจ' : categoryOf(r.cat.ai_category)?.label) : null
  const conf = { high: 'มั่นใจ', medium: 'ค่อนข้างมั่นใจ', low: 'ไม่ค่อยมั่นใจ' }[r.cat?.ai_confidence ?? 'low']
  return (
    <div className="pm-catpick">
      <span className="pm-muted">หมวด</span>
      <CategorySelect value={r.cat?.final_category ?? r.category ?? ''} onPick={k => setCategory(r.row.id, k, setBusy, setErr, onDone)} disabled={busy} placeholder="— เลือกหมวด —" />
      {ai && <span className="pm-hint" style={{ margin: 0 }}>AI: {ai} ({conf}){r.cat?.ai_reason ? ` — ${r.cat.ai_reason}` : ''}</span>}
      {r.cat?.final_category && <button className="pm-link" disabled={busy} onClick={() => setCategory(r.row.id, null, setBusy, setErr, onDone)}>ใช้ตาม AI</button>}
      {err && <span className="pm-err">{err}</span>}
    </div>
  )
}

/** Donut of spend by category, legend beside it. Clicking a slice filters the list. */
function CategoryDonut({ list, onPick }: { list: CheckedRow[]; onPick: (k: string) => void }) {
  const [hover, setHover] = useState<string | null>(null)
  const parts = CATEGORIES.map(c => ({ key: c.key, label: c.label, color: c.color, amt: list.filter(r => r.category === c.key).reduce((a, r) => a + r.row.paid, 0) }))
    .filter(x => x.amt > 0).sort((a, b) => b.amt - a.amt)
  const none = list.filter(r => !r.category).reduce((a, r) => a + r.row.paid, 0)
  if (none > 0) parts.push({ key: '_none', label: 'ยังไม่มีหมวด', color: '#D3D1C7', amt: none })
  const total = parts.reduce((a, x) => a + x.amt, 0)
  if (!total) return <p className="pm-hint">ยังไม่ได้จัดหมวด — กด “AI จัดหมวด” ที่แถบซ้าย</p>
  const R = 70, C = 2 * Math.PI * R
  let off = 0
  const h = parts.find(p => p.key === hover)
  return (
    <div className="pm-donut">
      <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="ยอดตามหมวด">
        {parts.map(p => {
          const len = p.amt / total * C
          const el = <circle key={p.key} cx="90" cy="90" r={R} fill="none" stroke={p.color} strokeWidth={hover === p.key ? 30 : 24}
            strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 90 90)"
            style={{ cursor: 'pointer', transition: 'stroke-width .15s' }} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)} onClick={() => onPick(p.key)} />
          off += len
          return el
        })}
        <text x="90" y="84" textAnchor="middle" className="pm-donut-k">{h ? h.label.slice(0, 14) : 'รวม'}</text>
        <text x="90" y="104" textAnchor="middle" className="pm-donut-v">{short(h ? h.amt : total)}</text>
      </svg>
      <ul>
        {parts.map(p => (
          <li key={p.key} onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)} onClick={() => onPick(p.key)} className={hover === p.key ? 'on' : ''}>
            <i style={{ background: p.color }} /><span>{p.label}</span><em>{pct(p.amt, total)}%</em>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The last bills to reach the register, like the GAS dashboard's table. */
function RecentTable({ list, onOpen }: { list: CheckedRow[]; onOpen: (id: string) => void }) {
  const rows = [...list].sort((a, b) => Number(b.row.id.slice(1)) - Number(a.row.id.slice(1))).slice(0, 8)
  return (
    <table className="pm-recent-t">
      <thead><tr><th>ID</th><th>วันที่</th><th>ผู้ขาย</th><th>ผู้จ่าย</th><th className="r">ยอด</th><th>สถานะ</th><th /></tr></thead>
      <tbody>
        {rows.map(r => {
          const d = dot(r)
          return (
            <tr key={r.row.id} onClick={() => onOpen(r.row.id)}>
              <td><b>{r.row.id}</b></td>
              <td>{r.row.docDate}</td>
              <td className="pm-ellipsis">{r.row.vendor || '—'}</td>
              <td>{firstName(r.row.paidBy)}</td>
              <td className="r pm-num"><b>{baht2(r.row.paid)}</b></td>
              <td><span className="pm-pill" style={{ background: d.color + '22', color: d.color }}>{d.label}</span></td>
              <td className="pm-chev">›</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function CategoryBreakdown({ list, onPick }: { list: CheckedRow[]; onPick: (k: string) => void }) {
  const total = list.reduce((a, r) => a + r.row.paid, 0)
  const by = CATEGORIES.map(c => {
    const rs = list.filter(r => r.category === c.key)
    return { c, amt: rs.reduce((a, r) => a + r.row.paid, 0), n: rs.length }
  }).filter(x => x.n).sort((a, b) => b.amt - a.amt)
  const none = list.filter(r => !r.category)
  if (!by.length) return <p className="pm-hint">ยังไม่ได้จัดหมวด — กด “AI จัดหมวด” ด้านบน</p>
  return (
    <div>
      {by.map(({ c, amt, n }) => (
        <button key={c.key} className="pm-cat pm-cat-btn" onClick={() => onPick(c.key)} title={`${c.treatment} · ${c.hint}`}>
          <span><b><i style={{ background: c.color }} />{c.label}</b><em>{baht(amt)} · {n} รายการ · {pct(amt, total)}%</em></span>
          <span className="pm-track thin"><i style={{ width: `${amt / total * 100}%`, background: c.color }} /></span>
        </button>
      ))}
      {none.length > 0 && (
        <button className="pm-cat pm-cat-btn" onClick={() => onPick('_none')}>
          <span><b><i style={{ background: '#D3D1C7' }} />ยังไม่มีหมวด</b><em>{baht(none.reduce((a, r) => a + r.row.paid, 0))} · {none.length} รายการ</em></span>
        </button>
      )}
    </div>
  )
}

// ── small parts ─────────────────────────────────────────────────────
function SideItem({ on, onClick, icon, children, badge, disabled }: { on?: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode; badge?: number; disabled?: boolean }) {
  return (
    <button className={`pm-sb-item${on ? ' on' : ''}`} onClick={onClick} disabled={disabled}>
      {icon}<span>{children}</span>{!!badge && <em>{badge}</em>}
    </button>
  )
}
function Tab({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return <button className={`pm-tab${on ? ' on' : ''}`} onClick={onClick}>{icon}{children}</button>
}
function CardHead({ icon, title, right }: { icon: React.ReactNode; title: string; right?: React.ReactNode }) {
  return <div className="pm-card-head"><span className="pm-ic">{icon}</span><h3>{title}</h3>{right && <span className="pm-card-r">{right}</span>}</div>
}
function Kpi({ icon, label, value, chip, chipTone, note }: { icon: React.ReactNode; label: string; value: string; chip: string; chipTone?: 'ok' | 'warn' | 'bad'; note?: string }) {
  return (
    <div className="pm-card pm-kpi">
      <span className={`pm-kpi-tile ${chipTone ?? 'navy'}`}>{icon}</span>
      <div className="pm-kpi-body">
        <p>{label}</p>
        <b>{value}</b>
        <div><span className={`pm-chip ${chipTone ?? 'muted'}`}>{chip}</span>{note && <em>{note}</em>}</div>
      </div>
    </div>
  )
}
function AttnRow({ icon, title, sub, status, tone, onClick }: { icon: React.ReactNode; title: string; sub: string; status: string; tone: 'ok' | 'warn' | 'bad' | 'muted'; onClick: () => void }) {
  return (
    <button className="pm-attn" onClick={onClick}>
      <span className="pm-ic">{icon}</span>
      <span className="pm-attn-main"><b>{title}</b><em>{sub}</em></span>
      <span className={`pm-dot-label ${tone}`}><i />{status}</span>
    </button>
  )
}

// Line icons, 16px, stroke = currentColor.
const Svg = ({ d, spin }: { d: string; spin?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={spin ? 'pm-spin' : undefined} aria-hidden="true"><path d={d} /></svg>
)
const IcGrid = () => <Svg d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
const IcList = () => <Svg d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
const IcCheck = () => <Svg d="M9 12l2 2 4-4M12 3a9 9 0 100 18 9 9 0 000-18z" />
const IcSheet = () => <Svg d="M4 4h16v16H4zM4 10h16M10 4v16" />
const IcSearch = () => <Svg d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5" />
const IcRefresh = ({ spin }: { spin?: boolean }) => <Svg spin={spin} d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7" />
const IcWallet = () => <Svg d="M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2" />
const IcShield = () => <Svg d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" />
const IcClock = () => <Svg d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2" />
const IcCopy = () => <Svg d="M9 9h11v11H9zM5 15H4V4h11v1" />
const IcBars = () => <Svg d="M5 20V10M10 20V4M15 20v-7M20 20v-4" />
const IcAlert = () => <Svg d="M12 3l9 16H3zM12 10v4M12 17h.01" />
const IcTag = () => <Svg d="M3 12V3h9l9 9-9 9zM7.5 7.5h.01" />
const IcUndo = () => <Svg d="M9 14l-5-5 5-5M4 9h11a5 5 0 010 10h-3" />
const IcFile = () => <Svg d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6" />
const IcUsers = () => <Svg d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 11a3 3 0 000-6M22 21a6 6 0 00-4-5.6" />
const IcSpark = () => <Svg d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
const IcEdit = () => <Svg d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
const IcCalendar = () => <Svg d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
const IcBuilding = () => <Svg d="M4 21V5l8-3v19M12 21V9l8 3v9M2 21h20M7 8h2M7 12h2M7 16h2M15 14h2M15 18h2" />
const IcScan = () => <Svg d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M7 9h10M7 12h10M7 15h6" />
const IcPie = () => <Svg d="M12 3v9h9a9 9 0 11-9-9zM15 3.5A9 9 0 0120.5 9H15z" />

const CSS = `
@font-face{font-family:"LINE Seed Sans TH";src:url(/fonts/line-seed/LINESeedSansTH_W_Rg.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url(/fonts/line-seed/LINESeedSansTH_W_Bd.woff2) format("woff2");font-weight:500 700;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url(/fonts/line-seed/LINESeedSansTH_W_XBd.woff2) format("woff2");font-weight:800 900;font-display:swap}
.pm{--bg:#F1F4F9;--card:#fff;--line:#E4E9F2;--ink:#1B2A4A;--muted:#6B7690;--soft:#F4F6FB;--accent:#1F3A6E;--accent-soft:#E8EEF8;--ok:#22A563;--warn:#E59A1B;--bad:#E04A3A;--navy:#1B2A4A;
 min-height:100vh;background:var(--bg);color:var(--ink);font-size:var(--fs-body);padding:16px 20px 32px}
.pm *{box-sizing:border-box}
.pm,.pm input,.pm select,.pm textarea{font-family:"LINE Seed Sans TH",var(--ff-sans)}
.pm button{font:inherit;color:inherit}
.pm-top{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:8px 10px 8px 14px;margin:0 auto 14px;max-width:1320px;flex-wrap:wrap}
.pm-brand{display:flex;align-items:center;gap:8px;font-size:var(--fs-heading);white-space:nowrap}
.pm-logo{width:28px;height:28px;border-radius:8px;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:700;font-size:var(--fs-small)}
.pm-nav{display:flex;gap:2px;background:var(--soft);border-radius:999px;padding:3px;flex-wrap:wrap}
.pm-tab{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;border-radius:999px;padding:7px 14px;cursor:pointer;font-size:var(--fs-small);color:var(--ink);text-decoration:none;white-space:nowrap}
.pm-tab:hover{background:#fff}
.pm-tab.on{background:var(--accent);color:#fff}
.pm-badge{background:var(--bad);color:#fff;border-radius:999px;font-size:var(--fs-micro);padding:1px 6px;margin-left:2px}
.pm-tab.on .pm-badge{background:#fff;color:var(--accent)}
.pm-top-r{display:flex;align-items:center;gap:8px;margin-left:auto}
.pm-search{display:flex;align-items:center;gap:6px;background:var(--soft);border-radius:999px;padding:0 12px;color:var(--muted)}
.pm-search input{border:0;background:transparent;outline:none;font:inherit;font-size:16px;padding:7px 0;width:170px;color:var(--ink)}
.pm-icon-btn{width:34px;height:34px;border-radius:999px;border:1px solid var(--line);background:#fff;display:grid;place-items:center;cursor:pointer}
.pm-avatar{width:34px;height:34px;border-radius:999px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:var(--fs-small);font-weight:600}
.pm-spin{animation:pmspin 1s linear infinite}@keyframes pmspin{to{transform:rotate(360deg)}}
.pm-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;max-width:1320px;margin:0 auto}
.pm-grid-rows{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.pm-kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.pm-span2{grid-column:span 2}
.pm-grid-rows .pm-span2{grid-column:span 1}
.pm-side{display:flex;flex-direction:column;gap:14px;min-width:0}
.pm-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px 18px;min-width:0}
.pm-error{max-width:1320px;margin:0 auto 14px;color:var(--bad);background:#FCEDEA;border-color:#F3D3CC}
.pm-card-head{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.pm-card-head h3{font-size:var(--fs-heading);font-weight:600;margin:0}
.pm-card-r{margin-left:auto;display:flex;align-items:center;gap:8px}
.pm-ic{width:30px;height:30px;border-radius:9px;border:1px solid var(--line);display:grid;place-items:center;color:var(--muted);flex-shrink:0}
.pm-ic.sm{width:24px;height:24px;border-radius:7px}
.pm-kpi-label{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-small)}
.pm-kpi>b{display:block;font-size:var(--fs-display-sm);font-weight:600;margin:12px 0 8px;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.pm-kpi em{font-style:normal;color:var(--muted);font-size:var(--fs-caption);margin-left:8px}
.pm-chip{display:inline-block;font-size:var(--fs-caption);padding:2px 8px;border-radius:6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.pm-chip.ok{background:#E3F2E9;color:#22663F}.pm-chip.warn{background:#FBF0D9;color:#86590F}.pm-chip.bad{background:#FBE6E1;color:#9E2F1E}.pm-chip.muted{background:var(--soft);color:var(--muted)}
.pm-pill-sel{font-size:var(--fs-caption);border:1px solid var(--line);border-radius:999px;padding:4px 10px;color:var(--muted)}
.pm-legend{display:inline-flex;align-items:center;gap:12px;font-size:var(--fs-caption);color:var(--muted);flex-wrap:wrap}
.pm-legend i,.pm-legend-row i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px}
.pm-legend-row{display:flex;gap:14px;font-size:var(--fs-caption);color:var(--muted);margin-bottom:10px}
.pm-chart{display:grid;grid-template-columns:44px 1fr;height:260px}
.pm-axis{display:flex;flex-direction:column;justify-content:space-between;font-size:var(--fs-micro);color:var(--muted);padding-bottom:22px;transform:translateY(6px)}
.pm-plot{position:relative;display:flex;align-items:stretch;gap:10px}
.pm-gridline{position:absolute;left:0;right:0;border-top:1px dashed var(--line)}
.pm-col{position:relative;flex:1;height:100%;padding-bottom:22px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;cursor:default;transition:opacity .15s}
.pm-col.dim{opacity:.35}
.pm-stack{width:min(52px,80%);display:flex;flex-direction:column-reverse;gap:2px;border-radius:6px;overflow:hidden;min-height:2px}
.pm-stack i{display:block;min-height:2px}
.pm-col-label{position:absolute;bottom:0;font-size:var(--fs-caption);color:var(--muted)}
.pm-tip{position:absolute;bottom:60%;left:calc(50% + 34px);z-index:3;background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-width:190px;box-shadow:0 8px 24px rgba(20,40,30,.12);display:flex;flex-direction:column;gap:5px;font-size:var(--fs-small)}
.pm-col:nth-last-child(-n+3) .pm-tip{left:auto;right:calc(50% + 34px)}
.pm-tip b{font-size:var(--fs-caption);color:var(--muted);font-weight:500}
.pm-tip span{display:flex;align-items:center;gap:6px}
.pm-tip span i{width:8px;height:8px;border-radius:2px}
.pm-tip em{font-style:normal;margin-left:auto;font-variant-numeric:tabular-nums}
.pm-tip-total{border-top:1px solid var(--line);padding-top:5px;font-weight:600}
.pm-hint{font-size:var(--fs-caption);color:var(--muted);margin:10px 0 0}
.pm-suggest{background:var(--accent-soft);border-radius:14px;padding:12px 14px;margin-bottom:8px}
.pm-suggest-top{display:flex;justify-content:space-between;font-size:var(--fs-caption);color:var(--accent);margin-bottom:6px;gap:8px}
.pm-tag-warn{background:#FBF0D9;color:#86590F;border-radius:6px;padding:1px 8px}
.pm-suggest b{display:block;font-size:var(--fs-body)}
.pm-suggest p{margin:4px 0 10px;font-size:var(--fs-small);color:#3E5247}
.pm-suggest-act{display:flex;gap:8px}
.pm-btn,.pm-btn-main{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 14px;font-size:var(--fs-small);cursor:pointer;text-decoration:none;white-space:nowrap}
.pm-btn{border:1px solid var(--line);background:#fff;color:var(--ink)}
.pm-btn:hover{border-color:#C9D2CC}
.pm-btn:disabled,.pm-btn-main:disabled{opacity:.5;cursor:default}
.pm-btn-main{border:0;background:var(--accent);color:#fff}
.pm-btn-main:hover{background:#174A35}
.pm-btn-bad{color:var(--bad)}
.pm-block{width:100%;justify-content:center;margin-top:12px;padding:9px}
.pm-link{border:0;background:none;color:var(--accent);cursor:pointer;font-size:var(--fs-small)}
.pm-attn{display:flex;align-items:center;gap:12px;width:100%;border:0;border-top:1px solid var(--line);background:none;padding:10px 0;text-align:left;cursor:pointer}
.pm-attn:hover .pm-attn-main b{color:var(--accent)}
.pm-attn-main{display:flex;flex-direction:column;min-width:0;flex:1}
.pm-attn-main em,.pm-recent-main em,.pm-cell-main em,.pm-need em,.pm-cat em,.pm-budget-num em{font-style:normal;font-size:var(--fs-caption);color:var(--muted)}
.pm-dot-label{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-caption);white-space:nowrap}
.pm-dot-label i{width:7px;height:7px;border-radius:50%}
.pm-dot-label.ok i{background:var(--ok)}.pm-dot-label.warn i{background:#E0A43A}.pm-dot-label.bad i{background:var(--bad)}.pm-dot-label.muted i{background:#A9B0AC}
.pm-budget{display:flex;flex-direction:column;gap:6px}
.pm-budget-row{display:grid;grid-template-columns:110px minmax(0,1fr) 220px 52px;align-items:center;gap:14px;border:0;background:none;padding:8px 0;cursor:pointer;text-align:left}
.pm-budget-row:hover .pm-budget-name{color:var(--accent)}
.pm-budget-name{display:flex;align-items:center;gap:8px}
.pm-budget-name i{width:10px;height:10px;border-radius:3px}
.pm-budget-num{text-align:right;font-variant-numeric:tabular-nums;font-size:var(--fs-small)}
.pm-track{display:flex;height:8px;border-radius:999px;background:var(--soft);overflow:hidden}
.pm-track.thin{height:6px}
.pm-track i{display:block;height:100%}
.pm-recent{display:flex;align-items:center;gap:12px;width:100%;border:0;border-top:1px solid var(--line);background:none;padding:10px 0;text-align:left;cursor:pointer}
.pm-recent:first-of-type{border-top:0}
.pm-recent-ic{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;font-size:var(--fs-small);font-weight:600;flex-shrink:0}
.pm-recent-ic.lg{width:44px;height:44px;border-radius:13px;font-size:var(--fs-heading)}
.pm-recent-main{display:flex;flex-direction:column;min-width:0;flex:1}
.pm-recent-main b,.pm-cell-main b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-recent-amt{display:flex;flex-direction:column;align-items:flex-end;font-variant-numeric:tabular-nums}
.pm-recent-amt em{font-style:normal;font-size:var(--fs-caption);color:var(--muted);display:flex;align-items:center;gap:5px}
.pm-recent-amt i,.pm-status i{width:7px;height:7px;border-radius:50%;display:inline-block}
.pm-seg{display:inline-flex;flex-wrap:wrap;gap:2px;background:var(--soft);border-radius:12px;padding:3px;margin-bottom:12px}
.pm-seg button{border:0;background:transparent;border-radius:9px;padding:6px 12px;cursor:pointer;font-size:var(--fs-small)}
.pm-seg button em{font-style:normal;color:var(--muted);margin-left:3px}
.pm-seg button.on{background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.06);color:var(--accent)}
.pm-filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.pm-filters select{font:inherit;font-size:16px;border:1px solid var(--line);border-radius:999px;padding:5px 12px;background:#fff;color:var(--ink)}
.pm-count{margin-left:auto;font-size:var(--fs-caption);color:var(--muted)}
.pm-table{border-top:1px solid var(--line)}
.pm-tr{display:grid;grid-template-columns:minmax(0,2.4fr) minmax(0,1.4fr) 110px 110px 80px 14px;gap:12px;align-items:center;width:100%;border:0;border-bottom:1px solid var(--line);background:none;padding:10px 4px;text-align:left;cursor:pointer}
.pm-tr:hover{background:#FAFBFA}
.pm-th{cursor:default;font-size:var(--fs-caption);color:var(--muted);background:var(--soft) !important;border-radius:8px;border:0;margin:8px 0 2px}
.pm-tr .r,.pm-th .r{text-align:right}
.pm-tr-wrap.open{background:#FAFBFA;border-radius:12px}
.pm-cell-main{display:flex;align-items:center;gap:10px;min-width:0}
.pm-cell-main>span:last-child{display:flex;flex-direction:column;min-width:0}
.pm-cell-main em{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-muted{color:var(--muted);font-size:var(--fs-small)}
.pm-num{font-variant-numeric:tabular-nums}
.pm-status{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-small);white-space:nowrap}
.pm-chev{color:var(--muted)}
.pm-pager{display:flex;justify-content:space-between;align-items:center;margin-top:12px;font-size:var(--fs-caption);color:var(--muted)}
.pm-pager span:last-child{display:flex;gap:6px}
.pm-empty{text-align:center;color:var(--muted);padding:28px 0}
.pm-detail{padding:4px 12px 14px 46px}
.pm-detail dl{display:grid;grid-template-columns:repeat(3,auto minmax(0,1fr));gap:4px 10px;margin:4px 0 8px;font-size:var(--fs-small)}
.pm-detail dt{color:var(--muted)}.pm-detail dd{margin:0;overflow-wrap:anywhere}
.pm-ok-line{color:var(--ok);font-size:var(--fs-small)}
.pm-issue{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:12px;align-items:start;border-top:1px dashed var(--line);margin-top:10px;padding-top:10px}
.pm-issue .pm-chip{text-align:center}
.pm-issue-body p{margin:0 0 2px}
.pm-issue-act{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.pm-ask{display:flex;gap:6px;margin-top:8px}
.pm-ask input{flex:1;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:999px;padding:6px 12px}
.pm-err{color:var(--bad);font-size:var(--fs-caption)}
.pm-need{display:flex;justify-content:space-between;align-items:center;gap:10px;border-top:1px solid var(--line);padding:9px 0}
.pm-need:first-of-type{border-top:0}
.pm-need span{display:flex;flex-direction:column}
.pm-big{font-size:var(--fs-display-sm);font-weight:600;margin:0 0 4px;font-variant-numeric:tabular-nums}
.pm-cat{display:flex;flex-direction:column;gap:5px;margin-top:12px}
.pm-cat>span:first-child{display:flex;justify-content:space-between;gap:8px;font-size:var(--fs-small)}
.pm-progress{display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;font-size:var(--fs-small);color:var(--muted);margin-bottom:16px}
.pm-progress>span:last-child{display:flex;gap:6px}
.pm-review-head{display:flex;gap:14px;align-items:flex-start;margin-bottom:6px}
.pm-review-head h2{font-size:var(--fs-title);margin:2px 0;font-weight:600}
.pm-review-amt{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:4px}
.pm-review-amt b{font-size:var(--fs-display-sm);font-variant-numeric:tabular-nums}
.pm-howto p{font-size:var(--fs-small);color:var(--muted);margin:0 0 8px}
.pm-howto b{color:var(--ink)}
.pm-ai-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid #CFCBF2;background:#F1F0FD;color:#4B43A8;border-radius:999px;padding:7px 12px;font-size:var(--fs-small);cursor:pointer;white-space:nowrap}
.pm-ai-btn:disabled{opacity:.6;cursor:default}
.pm-banner{max-width:1320px;margin:0 auto 14px;display:flex;align-items:center;gap:8px;background:#F1F0FD;border-color:#DCD9F7;color:#3C3489;font-size:var(--fs-small)}
.pm-banner.bad{background:#FCEDEA;border-color:#F3D3CC;color:var(--bad)}
.pm-cat-chip{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-caption);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.pm-cat-chip i{width:8px;height:8px;border-radius:2px;flex-shrink:0}
.pm-cat-chip em{font-style:normal;font-size:var(--fs-micro);color:#7F77DD;border:1px solid #DCD9F7;border-radius:4px;padding:0 3px}
.pm-cat-chip.unsure{color:#4B43A8;background:#F1F0FD;border-radius:6px;padding:2px 6px}
.pm-cat-chip.none{color:var(--muted)}
.pm-cat-btn{width:100%;border:0;background:none;padding:0;text-align:left;cursor:pointer}
.pm-cat-btn:hover b{color:var(--accent)}
.pm-cat b i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px}
.pm-detail.with-bill{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
.pm-detail.with-bill dl{grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr)}
.pm-detail.with-bill .pm-issue{grid-template-columns:minmax(0,1fr)}
.pm-detail.with-bill .pm-issue .pm-chip{justify-self:start}
.pm-detail.with-bill .pm-issue-act{justify-content:flex-start}
.pm-detail-main{min-width:0}
.pm-log-row{display:grid;grid-template-columns:130px 140px minmax(0,1fr);gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:var(--fs-small);align-items:baseline}
.pm-log-when{color:var(--muted);font-variant-numeric:tabular-nums}
.pm-log-who{font-weight:600;overflow-wrap:anywhere}
.pm-log-what{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline;min-width:0}
.pm-log-changes{display:flex;flex-direction:column;gap:2px;flex-basis:100%}
.pm-log-changes s{color:#A33A2A;text-decoration-color:#A33A2A80}
.pm-log-changes ins{color:#1F5C43;text-decoration:none;font-weight:600}
.pm-hist{margin-top:12px;border-top:1px solid var(--line);padding-top:8px;font-size:var(--fs-small)}
.pm-hist summary{cursor:pointer;color:var(--muted);display:flex;align-items:center;gap:6px}
.pm-hist .pm-log-row{grid-template-columns:110px 110px minmax(0,1fr)}
@media (max-width:720px){.pm-log-row,.pm-hist .pm-log-row{grid-template-columns:minmax(0,1fr)}}
.pm-detail.with-cmp{display:flex;flex-direction:column;gap:14px}
.pm-detail.with-cmp .pm-issue{grid-template-columns:auto minmax(0,1fr) auto}
.pm-cmp{border:1px solid var(--line);border-radius:14px;padding:10px 12px;background:#fff}
.pm-cmp-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px;font-size:var(--fs-small)}
.pm-cmp-head .pm-seg{margin:0}
.pm-cmp-table{width:100%;border-collapse:collapse;font-size:var(--fs-small);table-layout:fixed}
.pm-cmp-table th,.pm-cmp-table td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}
.pm-cmp-table thead th{font-weight:600}
.pm-cmp-table thead em{font-style:normal;font-weight:400;color:var(--muted);font-size:var(--fs-caption)}
.pm-cmp-table tbody th{width:110px;color:var(--muted);font-weight:400}
.pm-cmp-table tr.diff td{background:#FBF0D9;color:#86590F}
.pm-cmp-bills{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-top:12px}
@media (max-width:900px){.pm-cmp-bills{grid-template-columns:minmax(0,1fr)}.pm-cmp-table tbody th{width:80px}}
.pm-thumb{width:32px;height:32px;border-radius:8px;object-fit:cover;border:1px solid var(--line);flex-shrink:0;background:var(--soft)}
.pm-thumb.lg{width:56px;height:56px;border-radius:12px}
.pm-bill{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--soft)}
.pm-bill-bar{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:#fff;border-bottom:1px solid var(--line);font-size:var(--fs-small)}
.pm-bill-bar span{display:flex;gap:10px}
.pm-bill-warn{margin:0;padding:6px 12px;background:#FBF0D9;color:#86590F;font-size:var(--fs-caption)}
.pm-bill-body{height:480px;overflow:auto;display:flex;justify-content:center;align-items:flex-start}
.pm-bill-body>p{padding:16px}
.pm-bill-body img{max-width:100%;max-height:100%;object-fit:contain;cursor:zoom-in}
.pm-bill-body.zoom{align-items:flex-start;justify-content:flex-start}
.pm-bill-body.zoom img{max-width:none;max-height:none;width:auto;cursor:zoom-out}
.pm-bill-body iframe{width:100%;height:100%;border:0;background:#fff}
@media (max-width:900px){.pm-detail.with-bill{grid-template-columns:minmax(0,1fr)}.pm-bill-body{height:380px}}
.pm-editor{display:flex;flex-direction:column;gap:10px}
.pm-editor-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
.pm-editor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px}
.pm-field{display:flex;flex-direction:column;gap:3px;font-size:var(--fs-caption);color:var(--muted);min-width:0}
.pm-field.wide{grid-column:1/-1}
.pm-input{font:inherit;font-size:16px;color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:6px 10px;background:#fff;width:100%;min-width:0}
textarea.pm-input{resize:vertical}
.pm-input.changed{border-color:#E0A43A;background:#FFFBF2}
.pm-input.ai{border-color:#7F77DD;background:#F4F3FE}
.pm-ai-tag{font-style:normal;margin-left:6px;font-size:var(--fs-caption);color:#534AB7;background:#EEEDFE;border-radius:999px;padding:0 7px}
.pm-was{font-size:var(--fs-caption);color:var(--muted);display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.pm-ai-note{display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap;margin:0 0 10px;padding:8px 10px;border-radius:10px;background:#F4F3FE;color:#3C3489;font-size:var(--fs-small)}
.pm-fill-btn{margin-top:8px}
.pm-cat-select.need{border-color:#E0A43A;background:#FFFBF2}
@media (max-width:640px){.pm-editor-grid{grid-template-columns:minmax(0,1fr)}}
.pm-merge{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:8px;background:#fff}
.pm-merge-opt{display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:var(--fs-small)}
.pm-merge-opt.on{background:var(--accent-soft)}
.pm-merge-opt em{display:block;font-style:normal;color:var(--muted);font-size:var(--fs-caption)}
.pm-merged-list{margin-top:12px;border-top:1px solid var(--line);padding-top:10px;font-size:var(--fs-small)}
.pm-merged-list summary{cursor:pointer;display:flex;gap:8px;align-items:baseline}
.pm-merged-row{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px dashed var(--line)}
.pm-folded{font-size:var(--fs-small);margin:6px 0;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.pm-detail-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0}
.pm-catpick{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pm-cat-select{font:inherit;font-size:16px;border:1px solid var(--line);border-radius:999px;padding:4px 10px;background:#fff;color:var(--ink);max-width:240px}
.pm-foot{max-width:1320px;margin:14px auto 0;font-size:var(--fs-caption);color:var(--muted);text-align:center}
@media (max-width:1100px){.pm-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.pm-grid{grid-template-columns:minmax(0,1fr)}.pm-span2{grid-column:auto}.pm-budget-row{grid-template-columns:90px minmax(0,1fr) 52px}.pm-budget-num{display:none}}
@media (max-width:720px){
 .pm{padding:10px 10px 24px}
 .pm-top-r{margin-left:0;width:100%}.pm-search{flex:1}.pm-search input{width:100%}
 .pm-kpis{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}.pm-kpi>b{font-size:var(--fs-title)}
 .pm-tr{grid-template-columns:minmax(0,1fr) auto;row-gap:2px}.pm-tr>span:nth-child(2),.pm-tr>span:nth-child(5),.pm-tr>span:nth-child(6){display:none}.pm-tr>.pm-status{grid-column:2;justify-self:end}
 .pm-th{display:none}
 .pm-detail{padding:4px 4px 12px}.pm-detail dl{grid-template-columns:auto minmax(0,1fr)}
 .pm-issue{grid-template-columns:minmax(0,1fr)}.pm-issue .pm-chip{justify-self:start}.pm-issue-act{justify-content:flex-start}
 .pm-tip{left:50% !important;right:auto !important;transform:translateX(-50%);bottom:100%}
 .pm-review-head{flex-wrap:wrap}.pm-review-amt{margin-left:0;align-items:flex-start}
}
.pm-shell{display:grid;grid-template-columns:236px minmax(0,1fr);padding:0;align-items:start}
.pm-sidebar{position:sticky;top:0;height:100vh;overflow:auto;background:linear-gradient(180deg,#1B2A4A 0%,#1E3158 100%);color:#C9D2E6;display:flex;flex-direction:column;padding:20px 0 12px}
.pm-sb-brand{padding:0 20px 18px;border-bottom:1px solid rgba(255,255,255,.08);margin-bottom:6px}
.pm-sb-brand b{display:flex;align-items:center;gap:8px;color:#fff;font-size:var(--fs-title);letter-spacing:.02em}
.pm-sb-brand b svg{width:22px;height:22px}
.pm-sb-brand span{display:block;font-size:var(--fs-micro);letter-spacing:.14em;color:#9AA6C3;margin-top:4px}
.pm-sb-h{font-size:var(--fs-micro);letter-spacing:.14em;color:#8692B0;margin:16px 20px 6px;text-transform:uppercase;font-weight:600}
.pm-sb-item{display:flex;align-items:center;gap:12px;width:100%;border:0;border-left:3px solid transparent;background:none;color:#D5DCEC;padding:10px 18px;font:inherit;font-size:var(--fs-body);cursor:pointer;text-align:left;text-decoration:none}
.pm-sb-item svg{width:18px;height:18px;flex-shrink:0;opacity:.9}
.pm-sb-item span{flex:1;min-width:0}
.pm-sb-item:hover:not(:disabled){background:rgba(255,255,255,.06);color:#fff}
.pm-sb-item.on{background:rgba(255,255,255,.1);border-left-color:#2ECC71;color:#fff;font-weight:600}
.pm-sb-item:disabled{opacity:.45;cursor:default}
.pm-sb-item em{font-style:normal;background:#E04A3A;color:#fff;border-radius:999px;font-size:var(--fs-micro);padding:1px 7px;font-weight:600}
.pm-sb-foot{margin-top:auto;display:flex;align-items:center;gap:10px;padding:14px 18px 4px;border-top:1px solid rgba(255,255,255,.08);font-size:var(--fs-small);color:#C9D2E6}
.pm-sb-foot .pm-avatar{background:rgba(255,255,255,.12);color:#fff}
.pm-main{padding:22px 26px 30px;min-width:0}
.pm-page-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;max-width:1320px;margin:0 auto 18px}
.pm-page-head h1{font-size:var(--fs-display-sm);color:var(--navy);margin:0;font-weight:700}
.pm-page-head p{margin:4px 0 0;color:var(--muted);font-size:var(--fs-small)}
.pm-page-head .pm-search{background:#fff;border:1px solid var(--line)}
.pm-btn-ai{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:10px;padding:8px 14px;background:#22A563;color:#fff;font:inherit;font-size:var(--fs-small);font-weight:600;cursor:pointer;white-space:nowrap}
.pm-btn-ai:disabled{opacity:.5;cursor:default}
.pm-btn-ai:hover:not(:disabled){background:#1B8E54}
.pm-card{border-radius:14px;box-shadow:0 1px 2px rgba(27,42,74,.04)}
.pm-card-head h3{color:var(--navy)}
.pm-kpi{display:flex;align-items:center;gap:16px}
.pm-kpi-tile{width:54px;height:54px;border-radius:13px;display:grid;place-items:center;color:#fff;flex-shrink:0;background:#1F3A6E}
.pm-kpi-tile svg{width:26px;height:26px}
.pm-kpi-tile.ok{background:#22A563}.pm-kpi-tile.warn{background:#F39C12}.pm-kpi-tile.bad{background:#E04A3A}
.pm-kpi-body{min-width:0}
.pm-kpi-body p{margin:0;color:var(--muted);font-size:var(--fs-small)}
.pm-kpi-body b{display:block;font-size:var(--fs-display-sm);font-weight:700;color:var(--navy);margin:2px 0 6px;font-variant-numeric:tabular-nums}
.pm-kpi-body em{font-style:normal;color:var(--muted);font-size:var(--fs-caption);margin-left:8px}
.pm-span3{grid-column:1/-1}
.pm-donut{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.pm-donut svg{flex-shrink:0}
.pm-donut-k{font-size:11px;fill:#6B7690}
.pm-donut-v{font-size:17px;font-weight:700;fill:#1B2A4A}
.pm-donut ul{list-style:none;margin:0;padding:0;flex:1;min-width:160px;display:grid;gap:3px;font-size:var(--fs-caption)}
.pm-donut li{display:flex;align-items:center;gap:8px;cursor:pointer;padding:2px 4px;border-radius:6px}
.pm-donut li.on{background:var(--soft)}
.pm-donut li i{width:12px;height:8px;border-radius:2px;flex-shrink:0}
.pm-donut li span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-donut li em{font-style:normal;color:var(--muted)}
.pm-recent-t{width:100%;border-collapse:collapse;font-size:var(--fs-small)}
.pm-recent-t th{text-align:left;font-weight:600;color:var(--navy);padding:10px 12px;border-bottom:1px solid var(--line);background:var(--soft)}
.pm-recent-t td{padding:11px 12px;border-bottom:1px solid var(--line)}
.pm-recent-t tr{cursor:pointer}
.pm-recent-t tbody tr:hover{background:#FAFBFE}
.pm-recent-t .r{text-align:right}
.pm-ellipsis{max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-pill{display:inline-block;font-size:var(--fs-caption);border-radius:999px;padding:2px 10px;font-weight:600;white-space:nowrap}
.pm-read{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0;background:#FAFBFE}
.pm-read-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px}
.pm-read-head b{display:inline-flex;align-items:center;gap:6px;color:var(--navy);font-size:var(--fs-small)}
.pm-read-acts{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
.pm-read-btn{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:6px 14px;border-radius:999px;font:inherit;font-size:var(--fs-small);font-weight:600;cursor:pointer;border:1px solid transparent;white-space:nowrap}
.pm-read-btn svg{width:16px;height:16px}
.pm-read-btn.opus{background:var(--navy);color:#fff}
.pm-read-btn.opus:hover:not(:disabled){background:#162D58}
.pm-read-btn.haiku{background:#EEEDFE;color:#3C3489;border-color:#CECBF6}
.pm-read-btn.haiku:hover:not(:disabled){background:#E2E0FC;border-color:#AFA9EC}
.pm-read-btn:disabled{opacity:.6;cursor:wait}
.pm-read dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin:0;font-size:var(--fs-small)}
.pm-read dt{color:var(--muted)}.pm-read dd{margin:0;overflow-wrap:anywhere}
.pm-off{color:var(--bad);font-weight:600}
.pm-suggest-line{font-size:var(--fs-small);color:var(--navy)}
@media (max-width:900px){
 .pm-shell{grid-template-columns:minmax(0,1fr)}
 .pm-sidebar{position:static;height:auto;flex-direction:row;overflow-x:auto;padding:8px;gap:4px;align-items:center}
 .pm-sb-brand,.pm-sb-h,.pm-sb-foot{display:none}
 .pm-sb-item{width:auto;border-left:0;border-radius:999px;padding:8px 12px;white-space:nowrap;font-size:var(--fs-small)}
 .pm-sb-item.on{background:rgba(255,255,255,.16)}
 .pm-main{padding:14px 12px 24px}
 .pm-kpi{flex-direction:column;align-items:flex-start;gap:8px}
 .pm-kpi-tile{width:38px;height:38px;border-radius:10px}.pm-kpi-tile svg{width:20px;height:20px}
 .pm-kpi-body b{font-size:var(--fs-title)}
 .pm-kpi-body em{display:block;margin:4px 0 0}
 .pm-recent-t th:nth-child(4),.pm-recent-t td:nth-child(4),.pm-recent-t th:nth-child(2),.pm-recent-t td:nth-child(2){display:none}
}
.pm .pm-btn-main{color:#fff}.pm .pm-btn-main:hover{background:#162D58}
.pm .pm-btn-ai{color:#fff}
.pm .pm-sb-item{color:#D5DCEC}.pm .pm-sb-item.on,.pm .pm-sb-item:hover:not(:disabled){color:#fff}
.pm-grid{align-items:start}
.pm-dates{gap:8px;font-size:var(--fs-small);color:var(--muted)}
.pm-dates svg{width:16px;height:16px;color:var(--muted)}
.pm-dates label{display:inline-flex;align-items:center;gap:6px}
.pm-dates input[type=date]{font:inherit;font-size:16px;border:1px solid var(--line);border-radius:999px;padding:4px 10px;background:#fff;color:var(--ink)}
.pm-chip-btn{font:inherit;font-size:var(--fs-caption);border:1px solid var(--line);background:#fff;border-radius:999px;padding:4px 10px;cursor:pointer;color:var(--ink)}
.pm-chip-btn:hover{border-color:var(--accent);color:var(--accent)}
.pm-filters select{max-width:190px;min-width:0}
.pm-dates input[type=date]{width:150px;padding:4px 8px}
.pm-dates select{max-width:170px}
.pm-dates .pm-count{flex-basis:100%;text-align:right;margin-top:-2px}
.pm-ai-hero{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.pm-ai-hero>div{flex:1;min-width:220px}
.pm-ai-hero h2{margin:0 0 4px;font-size:var(--fs-title);color:var(--navy)}
.pm-btn-big{padding:12px 22px;font-size:var(--fs-body)}
.pm .pm-btn-stop{border-color:#E04A3A;color:#E04A3A;padding:10px 18px;font-weight:600}
.pm-ai-bar{display:flex;align-items:center;gap:12px;margin:16px 0 10px;font-size:var(--fs-small);color:var(--muted)}
.pm-ai-bar .pm-track{flex:1;height:10px}
.pm-ai-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:6px 0 18px}
.pm-ai-stats div{background:var(--soft);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column}
.pm-ai-stats b{font-size:var(--fs-display-sm);font-variant-numeric:tabular-nums}
.pm-ai-stats span{font-size:var(--fs-caption);color:var(--muted)}
@media (max-width:720px){.pm-ai-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pm-recent-t td:first-child,.pm-recent-t th:first-child{white-space:nowrap;width:1%}
.pm-col-label{white-space:nowrap}
.pm-ai-note svg{flex:none;margin-top:2px}
/* ── phones: checked at 320 and 375 px wide ── */
@media (max-width:720px){
 .pm-recent-t{table-layout:fixed}
 .pm-recent-t th,.pm-recent-t td{padding:10px 6px}
 .pm-recent-t th:first-child,.pm-recent-t td:first-child{width:50px}
 .pm-recent-t th:nth-child(5),.pm-recent-t td:nth-child(5){width:84px}
 /* latest bills: ID · shop · amount · › — the status is one tap away */
 .pm-recent-t th:nth-child(6),.pm-recent-t td:nth-child(6){display:none}
 .pm-recent-t th:nth-child(5),.pm-recent-t td:nth-child(5){width:80px}
 .pm-recent-t th:nth-child(7),.pm-recent-t td:nth-child(7){width:14px;padding-left:0}
 .pm-recent-t .pm-ellipsis{max-width:none}
 .pm-recent-t .pm-pill{padding:2px 8px}
 .pm-chart{grid-template-columns:40px minmax(0,1fr);height:220px}
 .pm-axis{font-size:11px;white-space:nowrap}
 .pm-col-label{font-size:11px;letter-spacing:-.02em}
 .pm-card-head{flex-wrap:wrap;row-gap:6px}
 .pm-card-head h3{flex:1;min-width:0}
 .pm-card-r:has(.pm-legend){flex-basis:100%;margin-left:0}
 .pm-card-r .pm-legend{gap:10px}
 .pm-attn{gap:10px}
 .pm-dot-label{font-size:var(--fs-caption)}
 .pm-filters{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
 .pm-filters select{max-width:none;width:100%}
 .pm-filters.pm-dates{display:flex;flex-wrap:wrap}
 .pm-dates>svg{display:none}
 .pm-dates select{max-width:none;width:100%}
 .pm-dates label{flex:1 1 100%;min-width:0;white-space:nowrap;display:grid;grid-template-columns:48px minmax(0,1fr);gap:8px}
 .pm-dates input[type=date]{width:100%;min-width:0}
 .pm-count{flex-basis:100%;text-align:right}
 .pm-read-acts{margin-left:0;flex-basis:100%;gap:8px}
 .pm-read-btn{flex:1 1 0;justify-content:center;min-height:40px}
 .pm-detail.with-cmp .pm-issue{grid-template-columns:minmax(0,1fr)}
 .pm-editor-head{flex-wrap:wrap;gap:2px 10px}
 .pm-sb-item em{font-size:11px}
 /* the AI page's table has its own columns: ID · sheet · bill · result · › */
 .pm-read-t th:nth-child(4),.pm-read-t td:nth-child(4){display:table-cell;width:78px}
 .pm-read-t th:nth-child(2),.pm-read-t td:nth-child(2){display:none}
 .pm-read-t th:nth-child(5),.pm-read-t td:nth-child(5){width:14px;padding-left:0}
 .pm-read-t th:nth-child(6),.pm-read-t td:nth-child(6){width:auto}
}
`
