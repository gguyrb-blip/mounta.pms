'use client'
import { openFileAfter } from '@/lib/open-file'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import { useModal } from '@/lib/use-modal'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import AttachmentsPanel from '@/components/attachments-panel'
import { AdminTopbar, useAdminProperty } from '../admin-shell'
import { EXPENSE_CATEGORIES, EXPENSE_LABEL, EXPENSE_PER_BOOKING } from '@/lib/expense-categories'
import BankReconcile from '@/components/bank-reconcile'
import PayoutImport from '@/components/payout-import'
import { otaBrand } from '@/lib/ota-brand'

const CATS = EXPENSE_CATEGORIES
/** Not enterable — computed from each booking's gross-to-net gap. */
const DERIVED_CATS = [
  { key: 'commission',  label: 'ค่าคอมมิชชั่น OTA',            colour: '#003580' },
  { key: 'payment_fee', label: 'ค่าธรรมเนียมรับชำระเงิน + VAT', colour: '#7C3AED' },
]
const CAT_LABEL = EXPENSE_LABEL
const CAT_PERBOOKING = EXPENSE_PER_BOOKING
// Directors who may front cash for an expense before the bank account is opened.
const DIRECTORS = [
  { key: 'naphatphon', name: 'ณพัฒน์ภณ' },
  { key: 'phuwanate', name: 'ภูวเนตร' },
  { key: 'chanyada', name: 'ชัญญฎา' },
]
const DIRECTOR_NAME: Record<string, string> = Object.fromEntries(DIRECTORS.map(d => [d.key, d.name]))
const paidByLabel = (v?: string | null) => (!v || v === 'bank') ? 'บัญชีบริษัท' : (DIRECTOR_NAME[v] ?? v)
// Monthly CSV reports for the accounting firm (one file each).
const EXPORTS = [
  { key: 'revenue', label: 'รายได้', desc: 'รายการจอง · ยอดเต็ม/Net/รับจริง' },
  { key: 'expenses', label: 'ค่าใช้จ่าย', desc: 'หมวด · ผู้จ่าย · ผู้ขาย · บิล' },
  { key: 'cashflow', label: 'เดินบัญชีธนาคาร', desc: 'เงินเข้า/ออก/คงเหลือ' },
  { key: 'receivables', label: 'ลูกหนี้ค้างรับ', desc: 'OTA/ลูกค้าค้างโอน' },
  { key: 'director', label: 'ค้างจ่ายกรรมการ', desc: 'เงินสำรองจ่าย' },
  { key: 'pnl', label: 'สรุป P&L', desc: 'accrual + cash' },
]
// Channel names and colours come from lib/ota-brand, the palette every screen
// shares. 'other' is this page's own bucket for anything unattributed.
const src = (s: string): { l: string; c: string } => {
  if (s === 'other') return { l: 'Other', c: '#64748B' }
  const b = otaBrand(s)
  return { l: b.label, c: b.color }
}
// City Ledger receivable sub-state, from payment_status:
//  paid_online = guest already paid the channel, awaiting our collection
//  pending     = customer hasn't paid us yet (direct / walk-in)
const isPaidOnline = (ps: string) => ps === 'paid_online'
const THB = (n: number) => '฿' + Math.round(n).toLocaleString('en-US')
const THB2 = (n: number) => '฿' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const fmtMonth = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const fmtMonthShort = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short' })
const addMonths = (ym: string, n: number) => { const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7) }

interface Booking { id: string; booking_ref: string; ota_res?: string | null; guest: string; source: string; check_in: string; check_out: string; total: number; net: number | null; paid: number; payment_status: string; cost: number; profit: number }
interface Ledger { total: number; by_source: { source: string; count: number; amount: number }[]; bookings: { id: string; booking_ref: string; ota_res?: string | null; guest: string; source: string; payment_status: string; status?: string; check_in: string; check_out: string; owed: number }[] }
interface Acc {
  totals: { income_accrual: number; income_cash: number; commission_accrual: number; commission_cash: number; expense: number; expense_operating: number; expense_central: number; expense_direct: number; profit_accrual: number; profit_cash: number }
  income_by_source: { source: string; accrual: number; cash: number; count: number }[]
  expense_by_category: Record<string, number>
  revenue_by_category: { key: string; accrual: number; cash: number }[]
  metrics: { adr: number; revpar: number; occupancy: number; room_nights: number; accommodation_revenue: number; days_in_month: number; sold_nights: number; comp_nights: number; comp_value: number }
  bookings: Booking[]
  trend: { month: string; income: number; incomeCash: number; expense: number; profit: number; profitCash: number }[]
  city_ledger: Ledger
}
const REV_CAT_LABEL: Record<string, string> = { room_rate: 'Room Rate', extra_bed: 'Extra Bed', extra_person: 'Extra Person', early_checkin: 'Early check-in', late_checkout: 'Late check-out', cleaning: 'Cleaning fee', reserved_parking: 'Reserved Parking Fee', damage: 'Damage Charge', misc: 'Miscellaneous' }
interface Expense { id: string; date: string; category: string; amount: number; vendor: string | null; note: string | null; booking_id: string | null; receipt_url: string | null; paid_by?: string | null; property_id?: string | null; file_count?: number; bookings?: { booking_ref: string } | null }
interface CashMove { date: string; kind: 'payout' | 'expense' | 'manual'; label: string; sub: string | null; inAmt: number; outAmt: number; balance: number; id: string; booking_id: string | null; deletable: boolean }
interface CashFlow { opening: number; closing: number; balanceToday: number; cashOnHand?: number; bankToday?: number; inTotal: number; outTotal: number; entries: CashMove[]; director_payable: { director: string; amount: number }[] }
interface Acct { name: string; amount: number }
interface Financials {
  pnl: { period: { income: number; byCat: Record<string, number>; expense: number; net: number }; ytd: { income: number; expense: number; net: number } }
  balanceSheet: { assets: Acct[]; assetsTotal: number; liabilities: Acct[]; liabilitiesTotal: number; equity: Acct[]; equityTotal: number; balanced: boolean }
  trialBalance: { rows: { name: string; dr: number; cr: number }[]; drTotal: number; crTotal: number }
}

export default function AccountingPage() {
  const { activeId, activeProperty, properties } = useAdminProperty()

  /**
   * Can an expense at this property belong to ONE booking?
   *
   * Only where the property IS the booking. Hat Yai sells the whole house to
   * one party, so its laundry bill is that party's laundry. A hostel sells
   * beds: twelve stays share the same wash on any given night, and pinning the
   * cost to whichever booking staff happened to pick makes that stay look
   * unprofitable and the other eleven look better than they were.
   */
  const canLinkBooking = (propId: string | null | undefined) =>
    properties.find(p => p.id === propId)?.property_type === 'house'

  /**
   * A booking link needs BOTH: a property where one stay owns the whole place,
   * and a cost that one stay actually caused. A monthly laundry bill fails the
   * second test even at Hat Yai — it covers whoever happened to stay that month.
   */
  const canLinkHere = (propId: string | null | undefined, cat: string) =>
    canLinkBooking(propId) && !!CAT_PERBOOKING[cat]
  const [tab, setTab] = useState<'pnl' | 'ledger' | 'cashflow' | 'reconcile' | 'export' | 'financials'>('pnl')
  // Branch filter: 'all' = whole company (one bank account), or a property id to
  // see that branch's own P&L (revenue via bookings + expenses tagged per branch).
  const [branch, setBranch] = useState<string>('all')
  const branchQS = branch !== 'all' ? `&property_id=${branch}` : ''
  const shortName = (id?: string | null) => {
    const p = properties.find(x => x.id === id)
    return p ? p.name.replace('SANN ', '').split(' - ')[0] : null
  }
  const [finView, setFinView] = useState<'pnl' | 'bs' | 'tb'>('pnl')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [data, setData] = useState<Acc | null>(null)
  const [cf, setCf] = useState<CashFlow | null>(null)
  const [fin, setFin] = useState<Financials | null>(null)
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2500) }

  // add-expense form
  const [exDate, setExDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [exCat, setExCat] = useState('water')
  const [exAmt, setExAmt] = useState('')
  const [exNote, setExNote] = useState('')
  const [exBooking, setExBooking] = useState('')
  const [exPaidBy, setExPaidBy] = useState('bank')
  const [exProp, setExProp] = useState('') // property the expense belongs to ('' = follow branch/active)
  // One transaction routinely has several papers behind it — the transfer slip
  // proving it was paid, the shop's receipt, a tax invoice issued later. Each is
  // labelled, because "which document is this" is the accountant's first
  // question and the filename is how they will be asked it.
  const [exFiles, setExFiles] = useState<{ file: File; kind: string }[]>([])
  const [adding, setAdding] = useState(false)
  // inline edit of an existing expense
  const [editExpId, setEditExpId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<{ date: string; category: string; amount: string; booking_id: string; paid_by: string; note: string; property_id: string }>({ date: '', category: 'water', amount: '', booking_id: '', paid_by: 'bank', note: '', property_id: '' })
  // confirm guards for editing / deleting an expense
  const [confirmSave, setConfirmSave] = useState(false)
  // Which row's documents are open. One panel serves both revenue (booking) and
  // expense rows — a transaction can need a slip AND a receipt AND a tax invoice.
  const [docsFor, setDocsFor] = useState<{ type: 'expense' | 'booking'; id: string; title: string; sub?: string } | null>(null)
  const [docCounts, setDocCounts] = useState<Record<string, number>>({})
  /**
   * Which expenses the list shows, by whether they have a document.
   *
   * 'missing_all' drops the month bound as well. Chasing a missing bill is not a
   * task about September — it is about everything still undocumented, and asking
   * someone to step back through six months one at a time is how the oldest ones
   * stay missing forever.
   */
  const [docFilter, setDocFilter] = useState<'' | 'missing' | 'has' | 'missing_all'>('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [delExp, setDelExp] = useState<Expense | null>(null)
  const [delReason, setDelReason] = useState('')
  const [deleting, setDeleting] = useState(false)
  // Escape and scroll lock for the two confirm dialogs below. Both refuse to
  // close while their request is in flight, same as the backdrop does.
  const saveDialog = useModal(confirmSave, () => { if (!savingEdit) setConfirmSave(false) })
  const delDialog = useModal(!!delExp, () => { if (!deleting) setDelExp(null) })

  // Where to scroll after a bank row hands its details to a form.
  const expenseFormRef = React.useRef<HTMLDivElement>(null)
  const cashFormRef = React.useRef<HTMLDivElement>(null)

  /**
   * A bank movement handed over by the reconcile screen, through the URL.
   *
   * It opens here in its own tab so the list of eighteen stays put behind it.
   * Only the two facts nobody should retype are carried — the date and the
   * amount — plus the bank's own wording as the note. Which branch a ฿9,000
   * transfer belongs to and what it was for are decisions, and they stay with
   * the person.
   *
   * Out is an expense; in is not. Money arriving is a receipt, and keying it as
   * a negative expense files it under the wrong report, so it lands in the Cash
   * Flow entry instead.
   */
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const date = q.get('key_date'), amount = Number(q.get('key_amount'))
    if (!date || !Number.isFinite(amount) || !amount) return
    const note = q.get('key_note') ?? ''
    if (amount < 0) {
      setExDate(date); setExAmt(String(Math.abs(amount))); setExNote(note)
      setExPaidBy('bank')   // it left the company account by definition
      setTab('pnl')
      flash('เติมวันที่ ยอด และหมายเหตุให้แล้ว — เลือกสาขาและหมวดค่าใช้จ่ายด้วยครับ')
      setTimeout(() => expenseFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
    } else {
      setCfDate(date); setCfDir('in'); setCfAmt(String(amount)); setCfLabel(note)
      setTab('cashflow')
      flash('เติมวันที่ ยอด และรายการให้แล้ว — ตรวจแล้วกดบันทึกได้เลย')
      setTimeout(() => cashFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
    }
    // Read once. Left in place, a refresh would silently refill a form the
    // person may have already emptied on purpose.
    window.history.replaceState({}, '', window.location.pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // cash-flow manual entry
  const [cfDate, setCfDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [cfDir, setCfDir] = useState<'in' | 'out'>('in')
  const [cfAmt, setCfAmt] = useState('')
  const [cfLabel, setCfLabel] = useState('')
  const [cfDirector, setCfDirector] = useState('')
  const [cfAdding, setCfAdding] = useState(false)
  // Carrying the till to the bank — see lib/cash-on-hand.
  const [depOpen, setDepOpen] = useState(false)
  const [depDate, setDepDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [depAmt, setDepAmt] = useState('')
  const [depNote, setDepNote] = useState('')
  const [depSaving, setDepSaving] = useState(false)

  // settlement
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [filterSrc, setFilterSrc] = useState('')
  const [filterStay, setFilterStay] = useState<'' | 'past' | 'future'>('')
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [payAmt, setPayAmt] = useState('')
  const [payRef, setPayRef] = useState('')
  const [settling, setSettling] = useState(false)
  // Collapsed by default: most visits to this tab are to look at what is owed,
  // not to bank a file. Open it and the manual picker below still works.
  const [importOpen, setImportOpen] = useState(false)

  const monthBounds = useMemo(() => {
    const start = `${month}-01`
    const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0))
    return { start, end: d.toISOString().slice(0, 10) }
  }, [month])

  const load = useCallback(async () => {
    if (!activeId) return
    setLoading(true)
    try {
      // Accounting is company-wide by default (one company, one bank account) and
      // does NOT follow the sidebar property switcher — the branch filter on this
      // page controls per-branch views instead.
      // Only the expense list follows the "ทุกเดือน" filter. Revenue, cash flow
      // and the P&L stay on the chosen month — they are this month's statement.
      const expenseQS = docFilter === 'missing_all'
        ? `?all=1${branchQS}`
        : `?from=${monthBounds.start}&to=${monthBounds.end}${branchQS}`
      const [a, e, c, f] = await Promise.all([
        fetch(`/api/admin/accounting?month=${month}${branchQS}`).then(r => r.json()),
        fetch(`/api/admin/expenses${expenseQS}`).then(r => r.json()),
        fetch(`/api/admin/cashflow?month=${month}${branchQS}`).then(r => r.json()),
        fetch(`/api/admin/accounting/financials?month=${month}${branchQS}`).then(r => r.json()),
      ])
      if (!a.error) setData(a)
      if (!c.error) setCf(c)
      if (!f.error) setFin(f)
      const rows: Expense[] = e.expenses ?? []
      setExpenses(rows)
      // The API already counts each row's documents; seed the 📎 badges from it
      // so they carry a number without anyone opening a panel first. Attaching a
      // file overwrites its own entry, so live edits still win.
      setDocCounts(c0 => ({
        ...c0,
        ...Object.fromEntries(rows.map(r => [`expense:${r.id}`, r.file_count ?? 0])),
      }))
    } finally { setLoading(false) }
  }, [activeId, month, monthBounds, branchQS, docFilter])

  useEffect(() => { load() }, [load])

  // How many documents a row has. The panel's live count wins over the one that
  // came with the list, so a file attached just now is reflected immediately.
  const docsOn = useCallback(
    (e: Expense) => docCounts[`expense:${e.id}`] ?? e.file_count ?? 0,
    [docCounts],
  )
  const missingDocs = useMemo(() => expenses.filter(e => docsOn(e) === 0), [expenses, docsOn])
  const missingBaht = useMemo(() => missingDocs.reduce((s, e) => s + (Number(e.amount) || 0), 0), [missingDocs])
  const shownExpenses = useMemo(() => {
    if (docFilter === 'has') return expenses.filter(e => docsOn(e) > 0)
    if (docFilter) return missingDocs
    return expenses
  }, [expenses, docFilter, missingDocs, docsOn])

  async function addExpense() {
    const amount = Number(exAmt)
    if (!(amount > 0)) return flash('กรอกจำนวนเงิน')
    setAdding(true)
    try {
      // The expense is written FIRST, then its documents. It used to be the
      // other way round, which meant a rejected expense left its upload in the
      // bucket belonging to nothing — three such files had piled up before
      // anyone noticed. It also gives each file a name built from the
      // transaction it belongs to, which needs the transaction to exist.
      const r = await fetch('/api/admin/expenses', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: exProp || (branch !== 'all' ? branch : activeId), date: exDate, category: exCat, amount, note: exNote || null, booking_id: exBooking || null, paid_by: exPaidBy }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error')

      // Through the SAME door the documents panel uses. The form used to post
      // to /expenses/receipt, which writes expenses.receipt_url — a column the
      // panel does not read — so a bill attached while keying the entry was
      // stored and then invisible. Twenty-six expenses were in that state.
      const expenseId = j.expense?.id
      const failed: string[] = []
      for (const { file, kind } of exFiles) {
        const blob = await shrinkForUpload(file)
        if (tooBig(blob)) { failed.push(file.name); continue }
        const fd = new FormData()
        fd.append('file', blob, file.name); fd.append('entity_type', 'expense')
        fd.append('entity_id', expenseId); fd.append('kind', kind)
        const ur = await fetch('/api/admin/attachments', { method: 'POST', body: fd })
        if (!ur.ok) failed.push(file.name)
      }
      // Said plainly rather than swallowed: the expense saved, so the entry is
      // not lost, but a document the user believed was attached is not there.
      if (failed.length) throw new Error(`บันทึกรายการแล้ว แต่แนบไฟล์ไม่สำเร็จ: ${failed.join(', ')} — เปิดรายการแล้วแนบใหม่`)
      setExAmt(''); setExNote(''); setExBooking(''); setExPaidBy('bank'); setExFiles([]); flash('บันทึกรายจ่ายแล้ว'); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setAdding(false) }
  }
  async function confirmDelete() {
    if (!delExp || !delReason.trim()) return
    setDeleting(true)
    try {
      const r = await fetch(`/api/admin/expenses?id=${delExp.id}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: delReason.trim() }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'ลบไม่สำเร็จ')
      setDelExp(null); flash('ลบรายจ่ายแล้ว'); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setDeleting(false) }
  }
  function startEditExpense(e: Expense) {
    setEditExpId(e.id)
    setEditDraft({ date: e.date, category: e.category, amount: String(e.amount), booking_id: e.booking_id || '', paid_by: e.paid_by || 'bank', note: e.note || '', property_id: e.property_id || '' })
  }
  async function saveExpense() {
    if (!editExpId) return
    const amount = Number(editDraft.amount)
    if (!(amount > 0)) return flash('กรอกจำนวนเงิน')
    setSavingEdit(true)
    try {
      const r = await fetch('/api/admin/expenses', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editExpId, date: editDraft.date, category: editDraft.category, amount, booking_id: editDraft.booking_id || null, paid_by: editDraft.paid_by, note: editDraft.note || null, property_id: editDraft.property_id || null }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error')
      setEditExpId(null); setConfirmSave(false); flash('แก้ไขรายจ่ายแล้ว'); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setSavingEdit(false) }
  }
  async function addDeposit() {
    const amount = Number(depAmt)
    if (!(amount > 0)) return flash('กรอกจำนวนเงินที่ฝาก')
    setDepSaving(true)
    try {
      const r = await fetch('/api/admin/cashflow', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deposit: true, property_id: branch !== 'all' ? branch : activeId, date: depDate, amount, note: depNote || null }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error')
      setDepOpen(false); setDepAmt(''); setDepNote(''); flash('บันทึกนำเงินสดฝากธนาคารแล้ว'); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setDepSaving(false) }
  }
  async function addCash() {
    const amount = Number(cfAmt)
    if (!(amount > 0)) return flash('กรอกจำนวนเงิน')
    setCfAdding(true)
    try {
      const r = await fetch('/api/admin/cashflow', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ property_id: branch !== 'all' ? branch : activeId, date: cfDate, direction: cfDir, amount, label: cfLabel || null, director: cfDir === 'out' && cfDirector ? cfDirector : null }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error')
      setCfAmt(''); setCfLabel(''); setCfDirector(''); flash('บันทึกรายการแล้ว'); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setCfAdding(false) }
  }
  /** Correct the date money reached the bank. Moves one Cash Flow row; the
   *  booking, its payout link and its net all stay exactly as they are. */
  async function movePayout(id: string, current: string, label: string) {
    const next = window.prompt(
      `แก้วันที่เงินเข้าบัญชี\n${label}\n\nรูปแบบ YYYY-MM-DD (เช่น 2026-08-31)`, current)
    if (!next || next === current) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) { alert('รูปแบบวันที่ไม่ถูกต้อง — ต้องเป็น YYYY-MM-DD'); return }
    const r = await fetch(`/api/admin/payouts/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payout_date: next }),
    })
    const j = await r.json()
    if (!r.ok) { alert(j.error ?? 'แก้ไม่สำเร็จ'); return }
    await load()
  }

  /** Undo the receive: the payout row goes and the bookings return to the City
   *  Ledger as still owed. Spelled out in the confirm, because it is a reversal
   *  rather than a correction. */
  async function undoPayout(id: string, date: string, label: string, amount: number) {
    if (!window.confirm(
      `ยกเลิกการรับเงินเข้าบัญชี?\n\n${label}\nวันที่ ${date} · ${THB(amount)}\n\n`
      + '• รายการนี้จะหายจาก Cash Flow\n'
      + '• การจองที่เกี่ยวข้องจะกลับไปอยู่ใน City Ledger ว่ายังไม่ได้รับเงิน\n'
      + '• ยอดสุทธิ (net) ที่บันทึกไว้จะไม่ถูกลบ\n\n'
      + 'ใช้เมื่อกดรับเงินผิดใบ — ถ้าแค่วันที่ผิด ให้กด 📅 แก้วันที่แทน')) return
    const r = await fetch(`/api/admin/payouts/${id}`, { method: 'DELETE' })
    const j = await r.json()
    if (!r.ok) { alert(j.error ?? 'ยกเลิกไม่สำเร็จ'); return }
    alert(`ยกเลิกแล้ว — ${(j.booking_refs ?? []).join(', ') || 'ไม่มีการจองผูกอยู่'} กลับไปอยู่ใน City Ledger`)
    await load()
  }

  async function delCash(id: string) {
    await fetch(`/api/admin/cashflow?id=${id}`, { method: 'DELETE' }); load()
  }
  async function viewReceipt(path: string) {
    const ok = await openFileAfter(fetch(`/api/admin/expenses/receipt?path=${encodeURIComponent(path)}`).then(r => r.json()).then(j => j.url))
    if (!ok) flash('เปิดบิลไม่สำเร็จ')
  }
  async function saveNet(id: string, value: string) {
    await fetch('/api/admin/accounting', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ booking_id: id, net_amount: value === '' ? null : Number(value) }),
    })
    flash('บันทึก Net แล้ว'); load()
  }

  // ── City Ledger selection ──
  const todayStr = new Date().toISOString().slice(0, 10)
  const ledgerRows = useMemo(() => {
    let rows = data?.city_ledger.bookings ?? []
    if (filterSrc) rows = rows.filter(b => b.source === filterSrc)
    if (filterStay === 'past') rows = rows.filter(b => b.check_out < todayStr)
    if (filterStay === 'future') rows = rows.filter(b => b.check_out >= todayStr)
    return rows
  }, [data, filterSrc, filterStay, todayStr])
  const selectedRows = useMemo(() => (data?.city_ledger.bookings ?? []).filter(b => sel.has(b.id)), [data, sel])
  const selectedSum = selectedRows.reduce((s, b) => s + b.owed, 0)
  const selectedSrc = selectedRows.length && selectedRows.every(b => b.source === selectedRows[0].source) ? selectedRows[0].source : ''
  const ledgerPaidOnline = (data?.city_ledger.bookings ?? []).filter(b => isPaidOnline(b.payment_status)).reduce((s, b) => s + b.owed, 0)
  const ledgerUnpaid = (data?.city_ledger.total ?? 0) - ledgerPaidOnline
  const toggle = (id: string) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectAllVisible = () => setSel(s => {
    const n = new Set(s); const all = ledgerRows.every(b => n.has(b.id))
    ledgerRows.forEach(b => all ? n.delete(b.id) : n.add(b.id)); return n
  })
  useEffect(() => { setPayAmt(selectedSum ? String(selectedSum) : '') }, [selectedSum])

  async function settle() {
    if (!sel.size) return flash('เลือกการจองที่เงินเข้าบัญชีแล้ว')
    const amount = Number(payAmt)
    if (!(amount > 0)) return flash('กรอกจำนวนเงินที่เข้าบัญชี')
    setSettling(true)
    try {
      const r = await fetch('/api/admin/accounting', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settle: { property_id: branch !== 'all' ? branch : activeId, source: selectedSrc || null, payout_date: payDate, amount, reference: payRef || null, booking_ids: [...sel] } }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'error')
      setSel(new Set()); setPayRef(''); flash(`รับเงินเข้าบัญชีแล้ว ${j.settled} รายการ`); load()
    } catch (err) { flash(err instanceof Error ? err.message : 'error') } finally { setSettling(false) }
  }

  const t = data?.totals
  const maxTrend = Math.max(1, ...(data?.trend ?? []).map(x => Math.max(x.incomeCash, x.expense)))
  const card: React.CSSProperties = { background: 'var(--sann-card)', border: '1px solid var(--sann-line)', borderRadius: 14, padding: 20 }
  const lbl: React.CSSProperties = { fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--sann-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }
  const inp: React.CSSProperties = { border: '1px solid var(--sann-line)', borderRadius: 8, padding: '8px 10px', fontSize: 'var(--fs-small)', background: '#fff' }
  const tabBtn = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px', borderRadius: 9, fontSize: 'var(--fs-body)', fontWeight: 700, cursor: 'pointer', border: '1px solid var(--sann-line)',
    background: active ? 'var(--sann-ink)' : '#fff', color: active ? '#fff' : 'var(--sann-ink)',
  })

  return (
    <>
      <AdminTopbar title="Accounting" />
      <div className="admin-content">
        <div className="admin-page-header">
          <div>
            <h1>Accounting · P&amp;L</h1>
            <div className="sub">
              รายได้สุทธิ − รายจ่าย = กำไร · {branch === 'all'
                ? <b>ทุกสาขารวมกัน (บริษัทเดียว · บัญชีเดียว)</b>
                : <b>เฉพาะสาขา {shortName(branch)}</b>}
            </div>
            {/* Branch filter */}
            <div style={{ display: 'inline-flex', border: '1px solid var(--sann-line)', borderRadius: 9, overflow: 'hidden', marginTop: 10 }}>
              {[{ id: 'all', label: 'รวมทุกสาขา' }, ...properties.map(p => ({ id: p.id, label: p.name.replace('SANN ', '').split(' - ')[0] }))].map(o => (
                <button key={o.id} onClick={() => setBranch(o.id)} style={{
                  padding: '6px 14px', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', border: 'none',
                  background: branch === o.id ? 'var(--sann-ink)' : 'transparent',
                  color: branch === o.id ? '#fff' : 'var(--sann-muted)',
                }}>{o.label}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="sann-btn secondary" onClick={() => setMonth(m => addMonths(m, -1))}>‹</button>
            <div style={{ minWidth: 130, textAlign: 'center', fontWeight: 700 }}>{fmtMonth(month)}</div>
            <button className="sann-btn secondary" onClick={() => setMonth(m => addMonths(m, 1))}>›</button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <button style={tabBtn(tab === 'pnl')} onClick={() => setTab('pnl')}>P&amp;L งบกำไรขาดทุน</button>
          <button style={tabBtn(tab === 'ledger')} onClick={() => setTab('ledger')}>
            City Ledger · ค้างรับ{data && data.city_ledger.total > 0 ? ` (${THB(data.city_ledger.total)})` : ''}
          </button>
          <button style={tabBtn(tab === 'cashflow')} onClick={() => setTab('cashflow')}>
            Cash Flow · บัญชีธนาคาร{cf ? ` (${THB(cf.bankToday ?? cf.balanceToday)})` : ''}
          </button>
          <button style={tabBtn(tab === 'reconcile')} onClick={() => setTab('reconcile')}>
            🏦 ชนยอด Statement
          </button>
          <button style={tabBtn(tab === 'financials')} onClick={() => setTab('financials')}>
            📊 งบการเงิน
          </button>
          <button style={tabBtn(tab === 'export')} onClick={() => setTab('export')}>
            📤 ส่งสำนักงานบัญชี
          </button>
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginBottom: 18, lineHeight: 1.5 }}>
          {tab === 'pnl' && '💡 กำไร/ขาดทุนแบบเงินสด — นับรายได้ที่ “รับเงินเข้าจริง” แล้ว − รายจ่ายเดือนนี้'}
          {tab === 'ledger' && '💡 เงินที่ยังไม่เข้าบัญชี — รอ OTA โอนตามรอบ / รอลูกค้าโอน · กด “รับเงินเข้าบัญชี” เมื่อเงินเข้าแล้ว'}
          {tab === 'cashflow' && '💡 สมุดบัญชีธนาคาร — เงินเข้า (รับชำระ) − เงินออก (รายจ่าย) · ยอดคงเหลือควรตรงกับ statement จริง'}
          {tab === 'reconcile' && '💡 ชนยอดกับ statement ธนาคารจริง — อัปโหลด statement (PDF หรือ CSV) แล้วระบบจะบอกว่ารายการไหนธนาคารมีแต่เรายังไม่ได้ลง และรายการไหนเราลงไว้แต่เงินยังไม่เข้า'}
          {tab === 'export' && '💡 ส่งข้อมูลให้สำนักงานบัญชี — เชื่อม Google Sheet สด (แนะนำ พร้อมลิงก์บิล) หรือดาวน์โหลด CSV แยกไฟล์ (เลือกเดือนด้านบนก่อน)'}
          {tab === 'financials' && '💡 งบการเงินเชิงบริหาร (ลงบัญชีอัตโนมัติจาก transaction) — งบทดลอง / กำไรขาดทุน / งบดุล'}
        </div>

        {loading && !data && <div style={{ color: 'var(--sann-muted)' }}>Loading…</div>}

        {/* ════════════════ P&L TAB ════════════════ */}
        {t && tab === 'pnl' && (
          <>
            {/* P&L statement — cash basis (money actually received − expenses) */}
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0 10px', alignItems: 'baseline', maxWidth: 540 }}>
                <div style={{ fontSize: 'var(--fs-body)', paddingTop: 4 }}>รายได้ · เงินเข้าจริงเดือนนี้</div>
                <div style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', paddingTop: 4, color: '#16A34A' }}>{THB2(t.income_cash)}</div>

                <div style={{ fontSize: 'var(--fs-body)', padding: '8px 0 12px', borderBottom: '1px solid var(--sann-line)' }}>รายจ่ายเดือนนี้</div>
                <div style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', color: '#B91C1C', padding: '8px 0 12px', borderBottom: '1px solid var(--sann-line)' }}>−{THB2(t.expense)}</div>

                <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, paddingTop: 12 }}>กำไรสุทธิ (เงินสด)</div>
                <div style={{ textAlign: 'right', fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', paddingTop: 12, color: t.profit_cash >= 0 ? '#16A34A' : '#B91C1C' }}>{THB2(t.profit_cash)}</div>

                <div />
                <div style={{ textAlign: 'right', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>margin {t.income_cash > 0 ? Math.round((t.profit_cash / t.income_cash) * 100) : 0}%</div>
              </div>
              {/* Accrual + receivable shown only as a secondary reference */}
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--sann-line)', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
                <span>ตามจอง (Accrual): <b style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>{THB(t.income_accrual)}</b></span>
                {data!.city_ledger.total > 0 && <span>ค้างรับ (ยังไม่เข้าบัญชี): <b style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-terracotta)' }}>{THB(data!.city_ledger.total)}</b> → ดูแท็บ City Ledger</span>}
              </div>
            </div>

            {/* Operation metrics (accrual — by this month's stays) */}
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={lbl}>Operation metrics · จากการเข้าพักเดือนนี้</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: 10, marginTop: 12 }}>
                {[
                  { l: 'ADR', v: THB(data!.metrics.adr), s: `จาก ${data!.metrics.sold_nights} คืนที่ขายได้` },
                  { l: 'RevPAR', v: THB(data!.metrics.revpar), s: 'รายได้/คืนที่เปิดขาย' },
                  { l: 'Occupancy', v: data!.metrics.occupancy + '%', s: `${data!.metrics.room_nights}/${data!.metrics.days_in_month} คืน` },
                  { l: 'รายได้ค่าที่พัก', v: THB(data!.metrics.accommodation_revenue), s: 'Room + Bed + Person' },
                  // Only when there were any — a permanent "0 คืน" tile is noise.
                  ...(data!.metrics.comp_nights > 0
                    ? [{ l: '🎁 ห้องแลก', v: data!.metrics.comp_nights + ' คืน',
                         s: `มูลค่า ${THB(data!.metrics.comp_value)} · ไม่นับใน ADR` }]
                    : []),
                ].map(m => (
                  <div key={m.l} style={{ border: '1px solid var(--sann-line)', borderRadius: 10, padding: '10px 12px' }}>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{m.l}</div>
                    <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, fontFamily: 'var(--ff-mono)', marginTop: 2, color: 'var(--sann-ink)' }}>{m.v}</div>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginTop: 2 }}>{m.s}</div>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10 }}>ADR/RevPAR คิดจาก Room Rate + Extra Bed + Extra Person (ไม่รวม cleaning/อื่น ๆ) · 1 หลัง</div>
            </div>

            {/* Trend */}
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={lbl}>6-month trend · เงินเข้าจริง vs รายจ่าย</div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 120, marginTop: 16 }}>
                {data!.trend.map(m => (
                  <div key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 80, width: '100%', justifyContent: 'center' }}>
                      <div title={`เงินเข้าจริง ${THB(m.incomeCash)}`} style={{ width: '34%', height: `${Math.max((m.incomeCash / maxTrend) * 80, 2)}px`, background: '#5C7A4F', borderRadius: '3px 3px 0 0' }} />
                      <div title={`รายจ่าย ${THB(m.expense)}`} style={{ width: '34%', height: `${Math.max((m.expense / maxTrend) * 80, 2)}px`, background: '#C68F3E', borderRadius: '3px 3px 0 0' }} />
                    </div>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{fmtMonthShort(m.month)}</div>
                    <div style={{ fontSize: 'var(--fs-micro)', fontWeight: 700, color: m.profitCash >= 0 ? '#16A34A' : '#B91C1C' }}>{m.profitCash >= 0 ? '+' : ''}{Math.round(m.profitCash / 1000)}k</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 14, marginTop: 10, fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                <span><span style={{ display: 'inline-block', width: 9, height: 9, background: '#5C7A4F', borderRadius: 2, marginRight: 5 }} />เงินเข้าจริง</span>
                <span><span style={{ display: 'inline-block', width: 9, height: 9, background: '#C68F3E', borderRadius: 2, marginRight: 5 }} />รายจ่าย</span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginBottom: 16 }}>
              {/* Revenue by category */}
              <div style={card}>
                <div style={lbl}>รายได้ตามหมวด (รับแล้ว)</div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {data!.revenue_by_category.filter(r => r.cash > 0 || r.accrual > 0).length === 0 && <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>ยังไม่มีรายได้เดือนนี้</div>}
                  {data!.revenue_by_category.filter(r => r.cash > 0 || r.accrual > 0).map(r => {
                    const pct = data!.totals.income_cash > 0 ? (r.cash / data!.totals.income_cash) * 100 : 0
                    const isAdr = r.key === 'room_rate' || r.key === 'extra_bed' || r.key === 'extra_person'
                    return (
                      <div key={r.key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)', marginBottom: 3 }}>
                          <span>{REV_CAT_LABEL[r.key] ?? r.key}{isAdr && <span style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginLeft: 6 }}>ADR</span>}</span>
                          <span style={{ fontFamily: 'var(--ff-mono)', color: r.cash > 0 ? 'var(--sann-ink)' : 'var(--sann-muted)' }}>{THB(r.cash)}</span>
                        </div>
                        <div style={{ height: 6, background: 'var(--sann-line)', borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: isAdr ? '#5C7A4F' : 'var(--sann-terracotta)' }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Income by source */}
              <div style={card}>
                <div style={lbl}>รายได้ตามช่องทาง</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)', marginTop: 12 }}>
                  <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'left' }}>
                    <th style={{ padding: '4px 0' }}>ช่องทาง</th><th style={{ textAlign: 'center' }}>จอง</th><th style={{ textAlign: 'right' }}>รับแล้ว</th><th style={{ textAlign: 'right', fontWeight: 400 }}>ตามจอง</th>
                  </tr></thead>
                  <tbody>
                    {data!.income_by_source.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--sann-muted)', padding: '8px 0' }}>ยังไม่มีรายได้เดือนนี้</td></tr>}
                    {data!.income_by_source.map(s => (
                      <tr key={s.source} style={{ borderTop: '1px solid var(--sann-line)' }}>
                        <td style={{ padding: '7px 0' }}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, background: src(s.source).c, marginRight: 7 }} />{src(s.source).l}</td>
                        <td style={{ textAlign: 'center', color: 'var(--sann-muted)' }}>{s.count}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 700, color: s.cash > 0 ? '#16A34A' : 'var(--sann-muted)' }}>{THB(s.cash)}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>{THB(s.accrual)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Expenses by category */}
              <div style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={lbl}>รายจ่ายตามหมวด</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>กลาง {THB(t.expense_central)} · ต่อบุ๊กกิ้ง {THB(t.expense_direct)}</div>
                </div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {CATS.map(c => {
                    const v = data!.expense_by_category[c.key] || 0
                    const pct = t.expense > 0 ? (v / t.expense) * 100 : 0
                    // "ต่อบุ๊กกิ้ง" is a claim about how a cost CAN be recorded,
                    // and at a hostel it cannot — the tag would promise a split
                    // that is never available on this branch.
                    const perBooking = c.perBooking &&
                      (branch === 'all' || canLinkBooking(branch))
                    return (
                      <div key={c.key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)', marginBottom: 3 }}>
                          <span>{c.label}{perBooking && <span style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginLeft: 6 }}>ต่อบุ๊กกิ้ง</span>}</span><span style={{ fontFamily: 'var(--ff-mono)', color: v > 0 ? 'var(--sann-ink)' : 'var(--sann-muted)' }}>{THB(v)}</span>
                        </div>
                        <div style={{ height: 6, background: 'var(--sann-line)', borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: perBooking ? '#5C7A4F' : 'var(--sann-terracotta)' }} />
                        </div>
                      </div>
                    )
                  })}
                  {/* Derived from the bookings rather than keyed in, so they are
                      not in CATS above — but they are real money out and belong
                      in the same list. Written as a loop: the hardcoded
                      commission row meant payment_fee could never appear here,
                      however much of it there was. */}
                  {DERIVED_CATS.map(({ key, label, colour }) => {
                    const v = data!.expense_by_category[key] || 0
                    if (v <= 0) return null
                    return (
                      <div key={key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-small)', marginBottom: 3 }}>
                          <span>{label} <span style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)', marginLeft: 6 }}>ยอดเต็ม − Net</span></span>
                          <span style={{ fontFamily: 'var(--ff-mono)', color: 'var(--sann-ink)' }}>{THB(v)}</span>
                        </div>
                        <div style={{ height: 6, background: 'var(--sann-line)', borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{ width: `${t.expense > 0 ? (v / t.expense) * 100 : 0}%`, height: '100%', background: colour }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Add + list expenses */}
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={lbl}>บันทึกรายจ่าย</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>ค่าซักผ้าเคลียร์บิลรายเดือน จึงเป็นค่าใช้จ่ายกลางทั้ง 2 สาขา · ค่าทำความสะอาด = เลือกผูกกับการจองได้
                <b> เฉพาะหาดใหญ่</b> (ขายทั้งหลัง 1 การจอง) — ทุ่งเสาขายรายเตียง ค่าใช้จ่ายก้อนเดียวใช้ร่วมกันหลายการจอง จึงลงเป็นค่าใช้จ่ายกลางอย่างเดียว</div>
              <div ref={expenseFormRef} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '12px 0' }}>
                <select value={exProp || (branch !== 'all' ? branch : activeId ?? '')}
                  onChange={e => { setExProp(e.target.value); if (!canLinkBooking(e.target.value)) setExBooking('') }}
                  style={{ ...inp, width: 150 }} title="รายจ่ายนี้เป็นของสาขาไหน">
                  {properties.map(p => (
                    <option key={p.id} value={p.id}>{p.name.replace('SANN ', '').split(' - ')[0]}</option>
                  ))}
                </select>
                <input type="date" value={exDate} onChange={e => setExDate(e.target.value)} style={{ ...inp, width: 150 }} />
                <select value={exCat} onChange={e => { setExCat(e.target.value); if (!CAT_PERBOOKING[e.target.value]) setExBooking('') }} style={{ ...inp, width: 170 }}>
                  {CATS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
                <input type="number" value={exAmt} onChange={e => setExAmt(e.target.value)} placeholder="จำนวนเงิน ฿" style={{ ...inp, width: 130 }} />
                {canLinkHere(exProp || (branch !== 'all' ? branch : activeId), exCat) ? (
                  <select value={exBooking} onChange={e => setExBooking(e.target.value)} style={{ ...inp, width: 220, color: exBooking ? 'var(--sann-ink)' : 'var(--sann-muted)' }} title="ผูกกับการจอง (ถ้ามี)">
                    <option value="">— ค่าใช้จ่ายกลาง (ไม่ผูกการจอง) —</option>
                    {/* โชว์ทุกใบ · การจองที่ผูกค่าใช้จ่ายแล้ว (cost > 0) ติดป้าย "ผูกแล้ว" */}
                    {(data?.bookings ?? []).map(b => <option key={b.id} value={b.id}>{b.booking_ref} · {b.guest} · {fmtDay(b.check_out)}{b.cost > 0 ? ' · ✓ ผูกแล้ว' : ''}</option>)}
                  </select>
                ) : (
                  <span style={{ ...inp, width: 220, color: 'var(--sann-muted)', display: 'inline-flex', alignItems: 'center', fontSize: 'var(--fs-caption)' }}
                    title={canLinkBooking(exProp || (branch !== 'all' ? branch : activeId))
                      ? 'หมวดนี้เคลียร์บิลรวม ใช้ร่วมกันหลายการจอง จึงลงเป็นค่าใช้จ่ายกลางเท่านั้น'
                      : 'Hostel ขายรายเตียง หลายการจองใช้ค่าใช้จ่ายก้อนเดียวกัน จึงลงเป็นค่าใช้จ่ายกลางเท่านั้น'}>
                    ค่าใช้จ่ายกลาง{canLinkBooking(exProp || (branch !== 'all' ? branch : activeId)) ? '' : ' (Hostel)'}
                  </span>
                )}
                <select value={exPaidBy} onChange={e => setExPaidBy(e.target.value)} style={{ ...inp, width: 175, color: exPaidBy !== 'bank' ? '#7C3AED' : 'var(--sann-muted)' }} title="ใครเป็นคนจ่าย">
                  <option value="bank">🏦 บัญชีบริษัท</option>
                  {DIRECTORS.map(d => <option key={d.key} value={d.key}>👤 {d.name} สำรองจ่าย</option>)}
                </select>
                <input value={exNote} onChange={e => setExNote(e.target.value)} placeholder="หมายเหตุ (ถ้ามี)" style={{ ...inp, flex: 1, minWidth: 150 }} />
                <label style={{ ...inp, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, color: exFiles.length ? 'var(--sann-ink)' : 'var(--sann-muted)', whiteSpace: 'nowrap' }} title="แนบสลิป / ใบเสร็จ / ใบกำกับภาษี — เลือกได้หลายไฟล์">
                  📎 {exFiles.length ? `แนบแล้ว ${exFiles.length} ไฟล์` : 'แนบเอกสาร'}
                  <input type="file" multiple accept="image/*,application/pdf" style={{ display: 'none' }}
                    onChange={e => {
                      const picked = Array.from(e.target.files ?? [])
                      // Default every new file to "receipt"; the row below lets
                      // it be relabelled, which is the part that reaches the
                      // accountant in the filename.
                      setExFiles(prev => [...prev, ...picked.map(file => ({ file, kind: 'receipt' }))])
                      e.target.value = ''   // so the same file can be picked again after removing it
                    }} />
                </label>
                <button className="sann-btn" onClick={addExpense} disabled={adding}>{adding ? '…' : '+ เพิ่ม'}</button>
              </div>
              {/* One row per document, each with what it IS. The label is not
                  decoration — it goes into the stored filename, which is how
                  the accounting firm tells a transfer slip from a tax invoice
                  in a folder of sixty files. */}
              {exFiles.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '2px 0 10px' }}>
                  {exFiles.map((f, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--fs-caption)', background: '#FBF7F0', border: '1px solid var(--sann-line)', borderRadius: 8, padding: '6px 10px' }}>
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        📄 {f.file.name}
                      </span>
                      <select value={f.kind}
                        onChange={e => setExFiles(prev => prev.map((x, n) => n === i ? { ...x, kind: e.target.value } : x))}
                        style={{ ...inp, width: 150, padding: '4px 6px', fontSize: 'var(--fs-caption)' }}>
                        <option value="slip">สลิปโอนเงิน</option>
                        <option value="receipt">ใบเสร็จ</option>
                        <option value="tax_invoice">ใบกำกับภาษี</option>
                        <option value="other">อื่น ๆ</option>
                      </select>
                      <button onClick={() => setExFiles(prev => prev.filter((_, n) => n !== i))}
                        title="เอาไฟล์นี้ออก" aria-label="เอาไฟล์นี้ออก"
                        className="admin-row-action">✕</button>
                    </div>
                  ))}
                </div>
              )}
              {/* Bill chase — find what has no document and attach it now. */}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--sann-line)' }}>
                <select value={docFilter} onChange={ev => setDocFilter(ev.target.value as typeof docFilter)}
                  style={{ ...inp, width: 250, color: docFilter ? '#B45309' : 'var(--sann-muted)', fontWeight: docFilter ? 600 : 400 }}
                  title="กรองตามเอกสารแนบ">
                  <option value="">📋 ทุกรายการ (เดือนนี้)</option>
                  <option value="missing">⚠ ยังไม่มีเอกสาร — เดือนนี้</option>
                  <option value="missing_all">⚠ ยังไม่มีเอกสาร — ทุกเดือน</option>
                  <option value="has">📎 มีเอกสารแล้ว — เดือนนี้</option>
                </select>
                {missingDocs.length > 0 ? (
                  <span style={{ fontSize: 'var(--fs-caption)', color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: '6px 11px', whiteSpace: 'nowrap' }}>
                    ยังไม่มีเอกสาร <b>{missingDocs.length}</b> รายการ · <b style={{ fontFamily: 'var(--ff-mono)' }}>{THB(missingBaht)}</b>
                  </span>
                ) : expenses.length > 0 && (
                  <span style={{ fontSize: 'var(--fs-caption)', color: '#067647', background: '#ECFDF3', border: '1px solid #A7F3D0', borderRadius: 8, padding: '6px 11px' }}>
                    ✓ มีเอกสารครบทุกรายการ
                  </span>
                )}
                {docFilter === 'missing_all' && (
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                    แสดงทุกเดือนย้อนหลัง — ไม่ใช่เฉพาะ {month} · ตัวเลขอื่นบนหน้านี้ยังเป็นของเดือนที่เลือก
                  </span>
                )}
              </div>

              {shownExpenses.length === 0 && docFilter !== '' && (
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', padding: '16px 0' }}>
                  ไม่มีรายการตรงกับตัวกรองนี้
                </div>
              )}
              {/* --inset, not plain --cards: this table shares its container
                  with the add-expense form above, which still needs the card's
                  padding, so it opts out of the padding strip. See admin.css. */}
              {shownExpenses.length > 0 && (
                <table className="admin-table--cards admin-table--inset" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                  <tbody>
                    {shownExpenses.map(e => editExpId === e.id ? (
                      <tr key={e.id} style={{ borderTop: '1px solid var(--sann-line)', background: '#FBF7F0' }}>
                        <td style={{ padding: '6px 4px 6px 0' }} data-label="วันที่">
                          <input type="date" value={editDraft.date} onChange={ev => setEditDraft({ ...editDraft, date: ev.target.value })} style={{ ...inp, width: 130, padding: '5px 7px' }} />
                        </td>
                        <td style={{ padding: '6px 4px' }} data-label="หมวด">
                          <select value={editDraft.category}
                            onChange={ev => setEditDraft({
                              ...editDraft,
                              category: ev.target.value,
                              booking_id: CAT_PERBOOKING[ev.target.value] ? editDraft.booking_id : '',
                            })}
                            style={{ ...inp, width: 150, padding: '5px 7px' }}>
                            {CATS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                          </select>
                          {properties.length > 1 && (
                            <select value={editDraft.property_id}
                              onChange={ev => setEditDraft({
                                ...editDraft,
                                property_id: ev.target.value,
                                // A hostel cannot carry a booking link, so moving
                                // an expense there drops it rather than saving a
                                // link the API would reject.
                                booking_id: canLinkHere(ev.target.value, editDraft.category) ? editDraft.booking_id : '',
                              })}
                              style={{ ...inp, width: 150, padding: '5px 7px', marginTop: 4 }} title="สาขา">
                              {properties.map(p => <option key={p.id} value={p.id}>{p.name.replace('SANN ', '').split(' - ')[0]}</option>)}
                            </select>
                          )}
                        </td>
                        <td style={{ padding: '6px 4px' }} data-label="การจอง">
                          {canLinkHere(editDraft.property_id, editDraft.category) ? (
                            <select value={editDraft.booking_id} onChange={ev => setEditDraft({ ...editDraft, booking_id: ev.target.value })} style={{ ...inp, width: 160, padding: '5px 7px' }}>
                              <option value="">— ส่วนกลาง —</option>
                              {(data?.bookings ?? []).map(b => <option key={b.id} value={b.id}>{b.booking_ref} · {b.guest}</option>)}
                            </select>
                          ) : (
                            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>— ส่วนกลาง —</span>
                          )}
                        </td>
                        <td style={{ padding: '6px 4px' }} data-label="หมายเหตุ">
                          <input value={editDraft.note} onChange={ev => setEditDraft({ ...editDraft, note: ev.target.value })} placeholder="หมายเหตุ" style={{ ...inp, width: '100%', minWidth: 80, padding: '5px 7px' }} />
                        </td>
                        <td style={{ padding: '6px 4px' }} data-label="ผู้จ่าย">
                          <select value={editDraft.paid_by} onChange={ev => setEditDraft({ ...editDraft, paid_by: ev.target.value })} style={{ ...inp, width: 140, padding: '5px 7px' }} title="ใครเป็นคนจ่าย">
                            <option value="bank">🏦 บริษัท</option>
                            {DIRECTORS.map(d => <option key={d.key} value={d.key}>👤 {d.name}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '6px 0', textAlign: 'right' }} data-label="จำนวน">
                          <input type="number" value={editDraft.amount} onChange={ev => setEditDraft({ ...editDraft, amount: ev.target.value })} style={{ ...inp, width: 90, textAlign: 'right', fontFamily: 'var(--ff-mono)', padding: '5px 7px' }} />
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap', width: 56 }} data-label="">
                          <button onClick={() => setConfirmSave(true)} title="บันทึก" style={{ border: 'none', background: 'none', color: '#16A34A', cursor: 'pointer', fontSize: 16 }}>✓</button>
                          <button onClick={() => setEditExpId(null)} title="ยกเลิก" aria-label="ยกเลิกการแก้ไข" className="admin-row-action muted">✕</button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={e.id} style={{ borderTop: '1px solid var(--sann-line)' }}>
                        {/* The year matters once the list spans months. */}
                        <td style={{ padding: '8px 0', whiteSpace: 'nowrap', color: 'var(--sann-muted)', width: 70 }} data-label="วันที่">
                          {fmtDay(e.date)}{docFilter === 'missing_all' ? ` ${e.date.slice(2, 4)}` : ''}
                        </td>
                        <td style={{ padding: '8px 0' }} data-label="">
                          {CAT_LABEL[e.category] ?? e.category}
                          {branch === 'all' && shortName(e.property_id) && (
                            <span style={{ marginLeft: 6, fontSize: 'var(--fs-micro)', fontWeight: 600, color: 'var(--sann-muted)', background: 'var(--sann-bg-2)', border: '1px solid var(--sann-line)', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                              {shortName(e.property_id)}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '8px 0' }} data-label="การจอง">
                          {e.booking_id
                            ? <Link href={`/admin/bookings/${e.booking_id}`} title="เปิดการจอง" style={{ fontSize: 'var(--fs-caption)', padding: '2px 7px', borderRadius: 6, background: '#5C7A4F1A', color: '#3F6B2F', fontWeight: 600, fontFamily: 'var(--ff-mono)', textDecoration: 'none' }}>{e.bookings?.booking_ref ?? 'การจอง'}</Link>
                            : <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ส่วนกลาง</span>}
                        </td>
                        <td style={{ padding: '8px 0', color: 'var(--sann-muted)' }} data-label="หมายเหตุ">
                          {e.paid_by && e.paid_by !== 'bank' && <span title="กรรมการสำรองจ่าย" style={{ fontSize: 'var(--fs-caption)', padding: '2px 7px', borderRadius: 6, background: '#7C3AED1A', color: '#7C3AED', fontWeight: 600, marginRight: 6, whiteSpace: 'nowrap' }}>👤 {paidByLabel(e.paid_by)} สำรอง</span>}
                          {e.note}
                        </td>
                        <td style={{ padding: '8px 0', textAlign: 'center', width: 50 }} data-label="เอกสาร">
                          {/* Counted from document_attachments, not the legacy
                              receipt_url, so "no documents" here means it. */}
                          <button onClick={() => setDocsFor({ type: 'expense', id: e.id, title: CAT_LABEL[e.category] ?? e.category, sub: THB(e.amount) })}
                            title={docsOn(e) ? `เอกสารแนบ ${docsOn(e)} ไฟล์` : 'ยังไม่มีเอกสาร — คลิกเพื่อแนบสลิป / ใบเสร็จ / ใบกำกับภาษี'}
                            style={{
                              border: docsOn(e) ? '1px solid var(--sann-line)' : '1px dashed #F59E0B',
                              background: docsOn(e) ? '#fff' : '#FFFBEB',
                              color: docsOn(e) ? 'inherit' : '#B45309',
                              borderRadius: 7, cursor: 'pointer', padding: '3px 8px', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap',
                            }}>
                            📎{docsOn(e) ? ` ${docsOn(e)}` : ''}
                          </button>
                        </td>
                        <td style={{ padding: '8px 0', textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 600 }} data-label="จำนวน">{THB(e.amount)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap', width: 56 }} data-label="">
                          <button onClick={() => startEditExpense(e)} title="แก้ไข" style={{ border: 'none', background: 'none', color: 'var(--sann-muted)', cursor: 'pointer', fontSize: 14 }}>✎</button>
                          <button onClick={() => { setDelExp(e); setDelReason('') }} title="ลบ" aria-label="ลบรายจ่ายนี้" className="admin-row-action">✕</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Net income editor */}
            <div style={card}>
              <div style={lbl}>รายได้รายบุ๊กกิ้ง · Net หลังหัก commission − ต้นทุน = กำไร</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3, marginBottom: 12 }}>เว้น Net ว่าง = ใช้ยอดเต็ม · ใส่ยอดสุทธิหลังหัก commission OTA (ยังไม่เกี่ยวกับเงินเข้าบัญชี — ดู City Ledger) · ต้นทุน = ค่าซักผ้า/ทำความสะอาดที่ผูกบุ๊กกิ้งนี้</div>
              {data!.bookings.length === 0 ? <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-small)' }}>ไม่มีบุ๊กกิ้งเช็กเอาต์เดือนนี้</div> : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="admin-table--xwide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                    <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'left' }}>
                      <th style={{ padding: '4px 8px 8px 0' }}>เลขจอง</th><th>แขก</th><th>เช็กเอาต์</th><th>ช่องทาง</th><th style={{ textAlign: 'right' }}>ยอดเต็ม</th><th style={{ textAlign: 'right' }}>Net หลังหัก comm.</th><th style={{ textAlign: 'right' }}>ต้นทุน</th><th style={{ textAlign: 'right' }}>กำไร</th><th style={{ textAlign: 'center', width: 54 }}>เอกสาร</th>
                    </tr></thead>
                    <tbody>
                      {data!.bookings.map(b => (
                        <tr key={b.id} style={{ borderTop: '1px solid var(--sann-line)' }}>
                          <td style={{ padding: '7px 8px 7px 0', fontFamily: 'var(--ff-mono)', whiteSpace: 'nowrap' }}>
                            <Link href={`/admin/bookings/${b.id}`} title="เปิดการจอง" style={{ color: 'var(--sann-terracotta)', textDecoration: 'none', borderBottom: '1px dotted var(--sann-terracotta)' }}>{b.booking_ref}</Link>
                            {b.ota_res && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }} title="OTA Reservation No.">OTA: {b.ota_res}</div>}
                          </td>
                          <td>{b.guest}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(b.check_out)}</td>
                          <td><span style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: src(b.source).c + '1A', color: src(b.source).c, fontWeight: 600 }}>{src(b.source).l}</span></td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: 'var(--sann-muted)' }}>{THB2(b.total)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <input type="number" defaultValue={b.net ?? ''} placeholder={String(b.total)}
                              onBlur={e => { if (e.target.value !== String(b.net ?? '')) saveNet(b.id, e.target.value) }}
                              style={{ ...inp, width: 100, textAlign: 'right', fontFamily: 'var(--ff-mono)' }} />
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: b.cost > 0 ? '#B91C1C' : 'var(--sann-muted)' }}>{b.cost > 0 ? '−' + THB(b.cost) : '—'}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 700, color: b.profit >= 0 ? '#16A34A' : '#B91C1C' }}>{THB(b.profit)}</td>
                          <td style={{ textAlign: 'center' }}>
                            <button onClick={() => setDocsFor({ type: 'booking', id: b.id, title: b.booking_ref, sub: b.guest })}
                              title="เอกสารแนบ (สลิป / ใบเสร็จ / ใบกำกับภาษี)"
                              style={{ border: '1px solid var(--sann-line)', background: '#fff', borderRadius: 7, cursor: 'pointer', padding: '3px 8px', fontSize: 'var(--fs-caption)', whiteSpace: 'nowrap' }}>
                              📎{docCounts[`booking:${b.id}`] ? ` ${docCounts[`booking:${b.id}`]}` : ''}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Edit confirm */}
            {confirmSave && (
              <div {...saveDialog} aria-label="ยืนยันการแก้ไขรายจ่าย" onClick={() => !savingEdit && setConfirmSave(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                <div onClick={ev => ev.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 22, maxWidth: 420, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
                  <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--sann-ink)', marginBottom: 8 }}>ยืนยันการแก้ไขรายจ่าย?</div>
                  <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 12 }}>{CAT_LABEL[editDraft.category] ?? editDraft.category} · {THB(Number(editDraft.amount) || 0)} · {editDraft.date}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', marginBottom: 4 }}>หมายเหตุ (ถ้ามี)</div>
                  <textarea value={editDraft.note} onChange={ev => setEditDraft({ ...editDraft, note: ev.target.value })} rows={2} placeholder="หมายเหตุ" style={{ ...inp, width: '100%', resize: 'vertical', marginBottom: 16, fontFamily: 'inherit' }} />
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    <button onClick={() => setConfirmSave(false)} disabled={savingEdit} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: '#fff', cursor: 'pointer', fontSize: 'var(--fs-small)', color: 'var(--sann-ink)' }}>ยกเลิก</button>
                    <button className="sann-btn" onClick={saveExpense} disabled={savingEdit}>{savingEdit ? 'กำลังบันทึก…' : 'ยืนยันแก้ไข'}</button>
                  </div>
                </div>
              </div>
            )}

            {/* Delete confirm (note required) */}
            {delExp && (
              <div {...delDialog} aria-label="ยืนยันการลบรายจ่าย" onClick={() => !deleting && setDelExp(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                <div onClick={ev => ev.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 22, maxWidth: 420, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
                  <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--sann-ink)', marginBottom: 8 }}>ยืนยันการลบรายจ่าย?</div>
                  <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)', marginBottom: 12 }}>{CAT_LABEL[delExp.category] ?? delExp.category} · {THB(delExp.amount)} · {fmtDay(delExp.date)}{delExp.note ? ' · ' + delExp.note : ''}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', marginBottom: 4 }}>หมายเหตุ / เหตุผลที่ลบ <span style={{ color: '#B91C1C' }}>*</span></div>
                  <textarea value={delReason} onChange={ev => setDelReason(ev.target.value)} rows={2} placeholder="เช่น คีย์ซ้ำ / ใส่ผิด" style={{ ...inp, width: '100%', resize: 'vertical', marginBottom: 12, fontFamily: 'inherit' }} />
                  <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginBottom: 16 }}>ลบแล้วกู้คืนไม่ได้</div>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    <button onClick={() => setDelExp(null)} disabled={deleting} style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid var(--sann-line)', background: '#fff', cursor: 'pointer', fontSize: 'var(--fs-small)', color: 'var(--sann-ink)' }}>ยกเลิก</button>
                    <button onClick={confirmDelete} disabled={deleting || !delReason.trim()} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#B91C1C', color: '#fff', cursor: 'pointer', fontSize: 'var(--fs-small)', fontWeight: 600, opacity: (deleting || !delReason.trim()) ? 0.5 : 1 }}>{deleting ? 'กำลังลบ…' : 'ยืนยันลบ'}</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ════════════════ CITY LEDGER TAB ════════════════ */}
        {data && tab === 'ledger' && (
          <>
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={lbl}>ยอดค้างรับทั้งหมด · ทุกช่องทาง</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>เงินที่ยังไม่เข้าบัญชีบริษัท</div>
                  <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display)', color: 'var(--sann-terracotta)', marginTop: 4 }}>{THB2(data.city_ledger.total)}</div>
                  <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 'var(--fs-caption)', flexWrap: 'wrap' }}>
                    <span style={{ color: '#0E7490' }}>💳 Paid online · รอรับเข้าบัญชี <b style={{ fontFamily: 'var(--ff-mono)' }}>{THB2(ledgerPaidOnline)}</b></span>
                    <span style={{ color: '#B45309' }}>🟡 รอลูกค้าโอน <b style={{ fontFamily: 'var(--ff-mono)' }}>{THB2(ledgerUnpaid)}</b></span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                  {data.city_ledger.by_source.map(s => (
                    <div key={s.source} style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 'var(--fs-caption)', color: src(s.source).c, fontWeight: 700 }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: src(s.source).c, marginRight: 6 }} />{src(s.source).l}</div>
                      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)' }}>{THB2(s.amount)}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>{s.count} จอง</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ── Import a channel's own payout file ─────────────────── */}
            <div style={{ ...card, marginBottom: 16, padding: importOpen ? undefined : '12px 16px' }}>
              <button onClick={() => setImportOpen(v => !v)} style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit',
              }}>
                <span style={{ fontSize: 18 }}>📥</span>
                <span style={{ flex: 1 }}>
                  <span style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>นำเข้าไฟล์ Payout — รับเงินเข้าบัญชีอัตโนมัติ</span>
                  <span style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>
                    Booking.com (PDF) · Trip.com (XLS) · Beam (CSV) — จับคู่ให้เอง พร้อมเช็กรายการซ้ำ
                  </span>
                </span>
                <span style={{ color: 'var(--sann-terracotta)', fontSize: 'var(--fs-small)' }}>{importOpen ? '▾ ซ่อน' : '▸ เปิด'}</span>
              </button>
              {importOpen && (
                <div style={{ marginTop: 16 }}>
                  <PayoutImport onSettled={load} />
                </div>
              )}
            </div>

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={lbl}>หรือเลือกการจองเองที่เงินเข้าบัญชีแล้ว → รับเงินเข้าบัญชี</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <select value={filterStay} onChange={e => setFilterStay(e.target.value as '' | 'past' | 'future')} style={{ ...inp, width: 170 }}>
                    <option value="">ทุกการจอง</option>
                    <option value="past">เช็กเอาต์แล้ว (รอเก็บเงิน)</option>
                    <option value="future">ยังไม่เช็กเอาต์</option>
                  </select>
                  <select value={filterSrc} onChange={e => setFilterSrc(e.target.value)} style={{ ...inp, width: 150 }}>
                    <option value="">ทุกช่องทาง</option>
                    {data.city_ledger.by_source.map(s => <option key={s.source} value={s.source}>{src(s.source).l}</option>)}
                  </select>
                </div>
              </div>

              {ledgerRows.length === 0 ? (
                <div style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-body)', padding: '24px 0', textAlign: 'center' }}>🎉 ไม่มียอดค้างรับ — เงินเข้าครบแล้ว</div>
              ) : (
                <div style={{ overflowX: 'auto', marginTop: 12 }}>
                  <table className="admin-table--xwide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                    <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'left' }}>
                      <th style={{ width: 30 }}><input type="checkbox" checked={ledgerRows.length > 0 && ledgerRows.every(b => sel.has(b.id))} onChange={selectAllVisible} /></th>
                      <th>เลขจอง</th><th>แขก</th><th>ช่องทาง</th><th>สถานะ</th><th>เช็กอิน</th><th>เช็กเอาต์</th><th style={{ textAlign: 'right' }}>ค้างรับ</th>
                    </tr></thead>
                    <tbody>
                      {ledgerRows.map(b => (
                        <tr key={b.id} style={{ borderTop: '1px solid var(--sann-line)', background: sel.has(b.id) ? '#FBF1EA' : undefined }}>
                          <td><input type="checkbox" checked={sel.has(b.id)} onChange={() => toggle(b.id)} /></td>
                          <td style={{ padding: '8px 8px 8px 0', fontFamily: 'var(--ff-mono)', whiteSpace: 'nowrap' }}>
                            <Link href={`/admin/bookings/${b.id}`} title="เปิดการจอง" style={{ color: 'var(--sann-terracotta)', textDecoration: 'none', borderBottom: '1px dotted var(--sann-terracotta)' }}>{b.booking_ref}</Link>
                            {b.ota_res && <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }} title="OTA Reservation No.">OTA: {b.ota_res}</div>}
                          </td>
                          <td>
                            {b.guest}
                            {/* A no-show is still a debt, but staff should see
                                they are chasing a stay nobody turned up for. */}
                            {b.status === 'no_show' && (
                              <span title="ผู้เข้าพักไม่มา — ยังมียอดค้างรับ" style={{ marginLeft: 6, fontSize: 'var(--fs-micro)', padding: '1px 6px', borderRadius: 5, background: '#FEF3C7', color: '#92400E', fontWeight: 700, whiteSpace: 'nowrap' }}>👻 No show</span>
                            )}
                          </td>
                          <td><span style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: src(b.source).c + '1A', color: src(b.source).c, fontWeight: 600 }}>{src(b.source).l}</span></td>
                          <td>
                            {isPaidOnline(b.payment_status)
                              ? <span title="ลูกค้าจ่ายช่องทางออนไลน์แล้ว · รอรับเข้าบัญชี" style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: '#0E74901A', color: '#0E7490', fontWeight: 600, whiteSpace: 'nowrap' }}>💳 Paid online</span>
                              : <span title="ลูกค้ายังไม่ได้โอนเข้าบัญชี" style={{ fontSize: 'var(--fs-caption)', padding: '2px 8px', borderRadius: 6, background: '#B453091A', color: '#B45309', fontWeight: 600, whiteSpace: 'nowrap' }}>🟡 รอลูกค้าโอน</span>}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--sann-muted)' }}>{fmtDay(b.check_in)}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(b.check_out)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{THB2(b.owed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Settle bar — appears when rows selected */}
            {sel.size > 0 && (
              <div style={{ ...card, marginTop: 16, borderColor: 'var(--sann-terracotta)', background: 'var(--sann-bg-2, #FAEEE1)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
                  <div style={{ fontWeight: 700 }}>รับเงินเข้าบัญชี {sel.size} รายการ{selectedSrc ? ` · ${src(selectedSrc).l}` : ''}</div>
                  <div style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-muted)' }}>รวมค้างรับ <span style={{ fontFamily: 'var(--ff-mono)', fontWeight: 700, color: 'var(--sann-ink)' }}>{THB2(selectedSum)}</span></div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>วันที่เงินเข้า
                    <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} style={{ ...inp, marginLeft: 6, width: 150 }} />
                  </label>
                  <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ยอดเข้าบัญชีจริง
                    <input type="number" value={payAmt} onChange={e => setPayAmt(e.target.value)} placeholder="฿" style={{ ...inp, marginLeft: 6, width: 130, fontFamily: 'var(--ff-mono)' }} />
                  </label>
                  <input value={payRef} onChange={e => setPayRef(e.target.value)} placeholder="อ้างอิง / เลขที่โอน (ถ้ามี)" style={{ ...inp, flex: 1, minWidth: 160 }} />
                  <button className="sann-btn" onClick={settle} disabled={settling} style={{ background: 'var(--sann-terracotta)' }}>{settling ? '…' : '✓ รับเงินเข้าบัญชี'}</button>
                  <button className="sann-btn secondary" onClick={() => setSel(new Set())}>ยกเลิก</button>
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 8 }}>ระบบจะบันทึกเป็น “เงินเข้าบัญชีแล้ว” → นับเป็นรายได้ในงบ P&amp;L + เข้า Cash Flow ตามวันที่เงินเข้า</div>
              </div>
            )}
          </>
        )}

        {/* ════════════════ CASH FLOW TAB ════════════════ */}
        {cf && tab === 'cashflow' && (
          <>
            <div style={{ ...card, marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
                <div>
                  <div style={lbl}>ยอดคงเหลือในบัญชีธนาคาร (วันนี้)</div>
                  <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display)', marginTop: 4, color: (cf.bankToday ?? cf.balanceToday) >= 0 ? '#16A34A' : '#B91C1C' }}>{THB2(cf.bankToday ?? cf.balanceToday)}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ควรตรงกับยอดใน statement ธนาคาร</div>
                  {/* Cash taken at the desk is in the books but not in the
                      bank until someone deposits it. */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
                    <span style={{ fontSize: 'var(--fs-small)', color: 'var(--sann-ink)' }}>
                      เงินสดในมือ <b style={{ fontFamily: 'var(--ff-mono)', color: (cf.cashOnHand ?? 0) > 0 ? '#B45309' : 'var(--sann-muted)' }}>{THB2(cf.cashOnHand ?? 0)}</b>
                    </span>
                    <button className="sann-btn secondary" style={{ padding: '5px 12px', fontSize: 'var(--fs-caption)' }}
                      onClick={() => { setDepAmt((cf.cashOnHand ?? 0) > 0 ? String(cf.cashOnHand) : ''); setDepOpen(o => !o) }}>
                      🏦 นำเงินสดฝากธนาคาร
                    </button>
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>รวมเงินสด + ธนาคาร {THB2(cf.balanceToday)}</span>
                  </div>
                  {depOpen && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10, padding: 10, borderRadius: 10, background: 'var(--sann-bg-2)' }}>
                      <input type="date" value={depDate} onChange={e => setDepDate(e.target.value)} style={{ ...inp, width: 150 }} title="วันที่ฝากเงิน (ตาม slip ธนาคาร)" />
                      <input type="number" value={depAmt} onChange={e => setDepAmt(e.target.value)} placeholder="จำนวนเงิน ฿" style={{ ...inp, width: 130 }} />
                      <input value={depNote} onChange={e => setDepNote(e.target.value)} placeholder="หมายเหตุ เช่น เลข slip / การจองที่รวมอยู่" style={{ ...inp, flex: 1, minWidth: 180 }} />
                      <button className="sann-btn" onClick={addDeposit} disabled={depSaving}>{depSaving ? '…' : 'บันทึกการฝาก'}</button>
                      <div style={{ flexBasis: '100%', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
                        ย้ายเงินจากเงินสดในมือเข้าบัญชีธนาคาร ยอดรวมไม่เปลี่ยน ไม่นับเป็นรายได้ซ้ำ · ลงวันที่ตาม slip ฝากเงิน
                      </div>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', textAlign: 'right' }}>
                  <div><div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ยอดยกมา</div><div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)' }}>{THB2(cf.opening)}</div></div>
                  <div><div style={{ fontSize: 'var(--fs-caption)', color: '#16A34A' }}>เงินเข้าเดือนนี้</div><div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', color: '#16A34A' }}>+{THB2(cf.inTotal)}</div></div>
                  <div><div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C' }}>เงินออกเดือนนี้</div><div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', color: '#B91C1C' }}>−{THB2(cf.outTotal)}</div></div>
                  <div><div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>ยอดปลายเดือน</div><div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 700 }}>{THB2(cf.closing)}</div></div>
                </div>
              </div>
            </div>

            {cf.director_payable.length > 0 && (
              <div style={{ ...card, marginBottom: 16, borderColor: '#7C3AED55' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={lbl}>ค้างจ่ายกรรมการ (สำรองจ่าย)</div>
                    <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 2 }}>ยอดที่บริษัทต้องคืนกรรมการ — เวลาคืนเงินใช้ฟอร์มล่าง: เงินออก (−) + เลือกกรรมการ</div>
                  </div>
                  <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-sm)', color: '#7C3AED' }}>{THB2(cf.director_payable.reduce((s, d) => s + d.amount, 0))}</div>
                </div>
                <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 12 }}>
                  {cf.director_payable.map(d => (
                    <div key={d.director}>
                      <div style={{ fontSize: 'var(--fs-caption)', color: '#7C3AED', fontWeight: 700 }}>👤 {paidByLabel(d.director)}</div>
                      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)' }}>{THB2(d.amount)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ ...card, marginBottom: 16 }}>
              <div style={lbl}>ปรับยอด / รายการธนาคาร</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>ใช้สำหรับ “ยอดยกมา”, ค่าธรรมเนียมธนาคาร, เจ้าของถอน/เติมเงิน, คืนเงินกรรมการ — เพื่อให้ยอดชนกับ statement · (รับชำระจาก City Ledger + รายจ่าย จะเข้ามาเองอัตโนมัติ)</div>
              <div ref={cashFormRef} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
                <input type="date" value={cfDate} onChange={e => setCfDate(e.target.value)} style={{ ...inp, width: 150 }} />
                <select value={cfDir} onChange={e => setCfDir(e.target.value as 'in' | 'out')} style={{ ...inp, width: 130 }}>
                  <option value="in">เงินเข้า (+)</option>
                  <option value="out">เงินออก (−)</option>
                </select>
                <input type="number" value={cfAmt} onChange={e => setCfAmt(e.target.value)} placeholder="จำนวนเงิน ฿" style={{ ...inp, width: 130 }} />
                {cfDir === 'out' && (
                  <select value={cfDirector} onChange={e => setCfDirector(e.target.value)} style={{ ...inp, width: 185, color: cfDirector ? '#7C3AED' : 'var(--sann-muted)' }} title="ถ้าเป็นการคืนเงินกรรมการ">
                    <option value="">— ไม่ใช่การคืนกรรมการ —</option>
                    {DIRECTORS.map(d => <option key={d.key} value={d.key}>↩ คืนเงิน {d.name}</option>)}
                  </select>
                )}
                <input value={cfLabel} onChange={e => setCfLabel(e.target.value)} placeholder="รายการ เช่น ยอดยกมา / ค่าธรรมเนียม / คืนกรรมการ" style={{ ...inp, flex: 1, minWidth: 160 }} />
                <button className="sann-btn" onClick={addCash} disabled={cfAdding}>{cfAdding ? '…' : '+ เพิ่ม'}</button>
              </div>
            </div>

            <div style={card}>
              <div style={lbl}>เดินบัญชี (statement) · {fmtMonth(month)}</div>
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table className="admin-table--wide" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)' }}>
                  <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'left' }}>
                    <th style={{ padding: '4px 0' }}>วันที่</th><th>รายการ</th><th style={{ textAlign: 'right' }}>เข้า</th><th style={{ textAlign: 'right' }}>ออก</th><th style={{ textAlign: 'right' }} title="รวมเงินสดในมือ">คงเหลือ (รวมเงินสด)</th><th style={{ width: 30 }}></th>
                  </tr></thead>
                  <tbody>
                    <tr style={{ color: 'var(--sann-muted)' }}><td style={{ padding: '7px 0' }} colSpan={4}>ยอดยกมาต้นเดือน</td><td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(cf.opening)}</td><td></td></tr>
                    {cf.entries.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--sann-muted)', padding: '10px 0' }}>ไม่มีรายการเดือนนี้</td></tr>}
                    {cf.entries.map((m, i) => (
                      <tr key={m.kind + m.id + i} style={{ borderTop: '1px solid var(--sann-line)' }}>
                        <td style={{ padding: '7px 0', whiteSpace: 'nowrap', color: 'var(--sann-muted)' }}>{fmtDay(m.date)}</td>
                        <td>
                          {m.booking_id ? <Link href={`/admin/bookings/${m.booking_id}`} style={{ color: 'var(--sann-ink)', textDecoration: 'none', borderBottom: '1px dotted var(--sann-muted)' }}>{m.label}</Link> : m.label}
                          {m.sub && <span style={{ color: 'var(--sann-muted)', marginLeft: 6, fontSize: 'var(--fs-caption)' }}>{m.sub}</span>}
                          <span style={{ marginLeft: 8, fontSize: 'var(--fs-micro)', color: 'var(--sann-muted)' }}>{m.kind === 'payout' ? 'รับชำระ' : m.kind === 'expense' ? 'รายจ่าย' : 'ปรับมือ'}</span>
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#16A34A' }}>{m.inAmt ? '+' + THB2(m.inAmt) : ''}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#B91C1C' }}>{m.outAmt ? '−' + THB2(m.outAmt) : ''}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{THB2(m.balance)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {m.deletable && <button onClick={() => delCash(m.id)} title="ลบ" aria-label="ลบรายการเงินสดนี้" className="admin-row-action">✕</button>}
                          {/* A payout files by the statement date, which is not
                              the day the button was pressed — so a date one day
                              out is the ordinary mistake, and it used to need a
                              developer. Editing the date is separate from
                              undoing the receive because they differ in weight:
                              one moves a row, the other puts the money back in
                              the City Ledger as still owed. */}
                          {m.kind === 'payout' && (
                            <>
                              <button onClick={() => movePayout(m.id, m.date, m.label)} title="แก้วันที่เงินเข้า"
                                style={{ border: 'none', background: 'none', color: 'var(--sann-muted)', cursor: 'pointer', fontSize: 13 }}>📅</button>
                              <button onClick={() => undoPayout(m.id, m.date, m.label, m.inAmt)} title="ยกเลิกการรับเงิน"
                                style={{ border: 'none', background: 'none', color: '#B91C1C', cursor: 'pointer', fontSize: 13 }}>↩</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: '2px solid var(--sann-line)', fontWeight: 700 }}><td style={{ padding: '7px 0' }} colSpan={4}>ยอดปลายเดือน</td><td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(cf.closing)}</td><td></td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* ════════════════ FINANCIALS TAB ════════════════ */}
        {fin && tab === 'financials' && (
          <>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              {([['pnl', 'กำไรขาดทุน'], ['bs', 'งบดุล'], ['tb', 'งบทดลอง']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setFinView(k)} style={{ padding: '7px 14px', borderRadius: 8, fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer', border: '1px solid var(--sann-line)', background: finView === k ? 'var(--sann-terracotta)' : '#fff', color: finView === k ? '#fff' : 'var(--sann-ink)' }}>{l}</button>
              ))}
            </div>

            {finView === 'pnl' && (
              <div style={card}>
                <div style={lbl}>งบกำไรขาดทุน (P&amp;L)</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)', marginTop: 12 }}>
                  <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)', textAlign: 'right' }}>
                    <th style={{ textAlign: 'left', padding: '4px 0' }}>รายการ</th><th>{fmtMonth(month)}</th><th>YTD</th>
                  </tr></thead>
                  <tbody>
                    <tr style={{ borderTop: '1px solid var(--sann-line)' }}>
                      <td style={{ padding: '7px 0' }}>รายได้ค่าห้อง</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#16A34A' }}>{THB2(fin.pnl.period.income)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#16A34A' }}>{THB2(fin.pnl.ytd.income)}</td>
                    </tr>
                    <tr><td colSpan={3} style={{ padding: '8px 0 2px', fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>หัก ค่าใช้จ่าย</td></tr>
                    {Object.entries(fin.pnl.period.byCat).map(([k, v]) => (
                      <tr key={k}><td style={{ padding: '4px 0 4px 14px', color: 'var(--sann-muted)' }}>{CAT_LABEL[k] ?? k}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(v)}</td><td /></tr>
                    ))}
                    <tr style={{ borderTop: '1px solid var(--sann-line)' }}>
                      <td style={{ padding: '7px 0' }}>รวมรายจ่าย</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#B91C1C' }}>−{THB2(fin.pnl.period.expense)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)', color: '#B91C1C' }}>−{THB2(fin.pnl.ytd.expense)}</td>
                    </tr>
                    <tr style={{ borderTop: '2px solid var(--sann-line)', fontWeight: 700 }}>
                      <td style={{ padding: '9px 0' }}>กำไร (ขาดทุน) สุทธิ</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)', color: fin.pnl.period.net >= 0 ? '#16A34A' : '#B91C1C' }}>{THB2(fin.pnl.period.net)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-heading)', color: fin.pnl.ytd.net >= 0 ? '#16A34A' : '#B91C1C' }}>{THB2(fin.pnl.ytd.net)}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10 }}>เกณฑ์คงค้าง (accrual) · รับรู้รายได้เมื่อเช็กเอาต์</div>
              </div>
            )}

            {finView === 'bs' && (
              <div style={card}>
                <div style={lbl}>งบดุล (Balance Sheet) · ณ วันนี้</div>
                {(() => {
                  const section = (title: string, rows: Acct[], total: number, totalLabel: string) => (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)', marginTop: 14 }}>
                      <tbody>
                        <tr><td colSpan={2} style={{ fontWeight: 700, paddingBottom: 4 }}>{title}</td></tr>
                        {rows.map(a => (
                          <tr key={a.name} style={{ borderTop: '1px solid var(--sann-line)' }}>
                            <td style={{ padding: '6px 0 6px 14px', color: 'var(--sann-muted)' }}>{a.name}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(a.amount)}</td>
                          </tr>
                        ))}
                        <tr style={{ borderTop: '1px solid var(--sann-line)', fontWeight: 700 }}>
                          <td style={{ padding: '7px 0' }}>{totalLabel}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(total)}</td>
                        </tr>
                      </tbody>
                    </table>
                  )
                  return (<>
                    {section('สินทรัพย์', fin.balanceSheet.assets, fin.balanceSheet.assetsTotal, 'รวมสินทรัพย์')}
                    {section('หนี้สิน', fin.balanceSheet.liabilities, fin.balanceSheet.liabilitiesTotal, 'รวมหนี้สิน')}
                    {section('ส่วนของเจ้าของ', fin.balanceSheet.equity, fin.balanceSheet.equityTotal, 'รวมส่วนของเจ้าของ')}
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTop: '2px solid var(--sann-line)', fontWeight: 700 }}>
                      <span>รวมหนี้สินและส่วนของเจ้าของ</span>
                      <span style={{ fontFamily: 'var(--ff-mono)' }}>{THB2(fin.balanceSheet.liabilitiesTotal + fin.balanceSheet.equityTotal)}</span>
                    </div>
                    <div style={{ fontSize: 'var(--fs-caption)', marginTop: 8, color: fin.balanceSheet.balanced ? '#16A34A' : '#B91C1C' }}>
                      {fin.balanceSheet.balanced ? '✓ สินทรัพย์ = หนี้สิน + ส่วนของเจ้าของ (สมดุล)' : '⚠ ไม่สมดุล — ตรวจสอบข้อมูล'}
                    </div>
                  </>)
                })()}
              </div>
            )}

            {finView === 'tb' && (
              <div style={card}>
                <div style={lbl}>งบทดลอง (Trial Balance) · ณ วันนี้</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-small)', marginTop: 12 }}>
                  <thead><tr style={{ color: 'var(--sann-muted)', fontSize: 'var(--fs-caption)' }}>
                    <th style={{ textAlign: 'left', padding: '4px 0' }}>บัญชี</th><th style={{ textAlign: 'right' }}>เดบิต</th><th style={{ textAlign: 'right' }}>เครดิต</th>
                  </tr></thead>
                  <tbody>
                    {fin.trialBalance.rows.map(r => (
                      <tr key={r.name} style={{ borderTop: '1px solid var(--sann-line)' }}>
                        <td style={{ padding: '6px 0' }}>{r.name}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{r.dr ? THB2(r.dr) : ''}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{r.cr ? THB2(r.cr) : ''}</td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: '2px solid var(--sann-line)', fontWeight: 700 }}>
                      <td style={{ padding: '8px 0' }}>รวม</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(fin.trialBalance.drTotal)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--ff-mono)' }}>{THB2(fin.trialBalance.crTotal)}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ fontSize: 'var(--fs-caption)', marginTop: 8, color: Math.abs(fin.trialBalance.drTotal - fin.trialBalance.crTotal) < 0.5 ? '#16A34A' : '#B91C1C' }}>
                  {Math.abs(fin.trialBalance.drTotal - fin.trialBalance.crTotal) < 0.5 ? '✓ เดบิต = เครดิต (สมดุล)' : '⚠ ไม่สมดุล'}
                </div>
              </div>
            )}
          </>
        )}

        {/* ════════════════ EXPORT TAB ════════════════ */}
        {tab === 'reconcile' && <BankReconcile />}

        {tab === 'export' && (
          <div style={card}>
            {/* Google Sheet live-sync — the recommended way to hand data to the accountant */}
            <div style={{ border: '1px solid #B7DFC4', background: '#F0FDF4', borderRadius: 12, padding: 16, marginBottom: 18 }}>
              <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', color: '#15803D' }}>🟢 Google Sheet สด (แนะนำสำหรับส่งสำนักงานบัญชี)</div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)', marginTop: 6, lineHeight: 1.6 }}>
                เชื่อม Google Sheet ให้ดึงข้อมูลทุกรายงานเข้าแท็บอัตโนมัติทุกเดือน · <b>ในแท็บ “ค่าใช้จ่าย” มีลิงก์บิล/ใบเสร็จให้กดเปิดดูได้เลย</b> (ลิงก์ถาวร ไม่หมดอายุ) · แชร์ชีตให้สำนักงานบัญชีได้ทันที
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 10, lineHeight: 1.7 }}>
                <b>ตั้งครั้งเดียว:</b> 1) สร้าง Google Sheet ใหม่ 2) เมนู Extensions → Apps Script วางสคริปต์จากไฟล์ <code>docs/accounting-google-sheet.gs</code> 3) ตั้ง <code>BACKUP_TOKEN</code> ใน Vercel ให้ตรงกับในสคริปต์ 4) กดเมนู “📊 SANN บัญชี → ดึงข้อมูล” หรือ “ตั้งดึงอัตโนมัติทุกต้นเดือน”
              </div>
            </div>

            {/* One self-contained file: CSVs + the bill scans themselves. The
                firm can archive it as-is, no links to click and nothing that
                stops working if our server is down. */}
            <a href={`/api/admin/accounting/package?month=${month}${branchQS}`} target="_blank" rel="noreferrer"
              style={{ display: 'block', border: '1px solid var(--sann-terracotta)', background: '#FDF3EE', borderRadius: 12, padding: 16, marginBottom: 18, textDecoration: 'none', color: 'var(--sann-ink)' }}>
              <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', color: 'var(--sann-terracotta)' }}>📦 โหลดทั้งเดือนเป็นไฟล์เดียว (.zip) — แนบบิลตัวจริงมาด้วย</div>
              <div style={{ fontSize: 'var(--fs-caption)', marginTop: 6, lineHeight: 1.6 }}>
                ได้ CSV ครบทั้ง 6 รายงาน + โฟลเดอร์ <code>bills/</code> ที่มีไฟล์บิล/ใบเสร็จตัวจริง ·
                ในไฟล์ค่าใช้จ่ายมีคอลัมน์บอกว่าแต่ละรายการคือบิลไฟล์ไหน · ส่งต่อสำนักงานบัญชีได้เลย
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', marginTop: 8, fontWeight: 600 }}>
                ⬇ ดาวน์โหลด SANN-accounting-{month}.zip
              </div>
            </a>

            <div style={lbl}>หรือดาวน์โหลด CSV แยกไฟล์ · {fmtMonth(month)}</div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 4, marginBottom: 16 }}>ดาวน์โหลด CSV แยกไฟล์ส่งสำนักงานบัญชี (ภาษาไทย เปิดใน Excel ได้) · เลือกเดือนด้านบนก่อนโหลด · ยังไม่จด VAT จึงไม่มีภาษีซื้อ/ขาย</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
              {EXPORTS.map(r => (
                <a key={r.key} href={`/api/admin/accounting/export?month=${month}&report=${r.key}${branchQS}`} target="_blank" rel="noreferrer"
                  style={{ display: 'block', border: '1px solid var(--sann-line)', borderRadius: 12, padding: '14px 16px', textDecoration: 'none', color: 'var(--sann-ink)', background: '#fff' }}>
                  <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)' }}>📄 {r.label}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 3 }}>{r.desc}</div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-terracotta)', marginTop: 8, fontWeight: 600 }}>⬇ ดาวน์โหลด CSV</div>
                </a>
              ))}
            </div>
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)', marginTop: 16 }}>💡 รายงานรายได้/P&amp;L มีทั้งเกณฑ์คงค้าง (accrual) และเงินสด (cash) · ไฟล์ CSV ค่าใช้จ่ายก็มีลิงก์บิลเหมือนใน Google Sheet</div>
          </div>
        )}
      </div>

      {docsFor && (
        <AttachmentsPanel
          entityType={docsFor.type}
          entityId={docsFor.id}
          title={docsFor.title}
          subtitle={docsFor.sub}
          onChanged={n => setDocCounts(c => ({ ...c, [`${docsFor.type}:${docsFor.id}`]: n }))}
          onClose={() => { setDocsFor(null); load() }}
        />
      )}

      {toast && <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: '#3F2B22', color: '#fff', padding: '12px 22px', borderRadius: 10, fontSize: 'var(--fs-small)', zIndex: 50, boxShadow: '0 8px 24px rgba(0,0,0,.2)' }}>{toast}</div>}
    </>
  )
}
