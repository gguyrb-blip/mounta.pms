'use client'
import { isStandalone, openInNewTab } from '@/lib/open-file'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import React, { useEffect, useState, useCallback } from 'react'
import { LikelySame, type SameAs } from '@/components/likely-same'
import { DEFAULT_CHECK_IN_TIME } from '@/lib/stay-times'
import NationalityPicker from '@/components/NationalityPicker'
import { OtaPill, OtaBadge } from '@/lib/ota-brand'
import { handledBySasani } from '@/lib/sasani-mark'
import { SasaniTag } from '@/components/sasani-tag'
import { SPECIAL_REQUESTS, RequestTags } from '@/lib/special-requests'
import { VehicleTag, cleanPlates } from '@/lib/vehicle'
import CashierModal from '@/components/cashier-modal'
import { BookingTaxInvoices, OPEN_TAX_INVOICE } from '@/components/booking-tax-invoices'
import { ActionSheet, ActionGroup, ActionRow, SheetIcon } from '@/components/action-sheet'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { AdminTopbar } from '../../admin-shell'
import { RateBreakdownEditor } from '@/components/rate-breakdown-editor'
import { ExtraFeesEditor, type ExtraFee, defaultExtraFees, normalizeFee } from '@/components/extra-fees-editor'
import { APP_URL } from '@/lib/app-url'
import { roomLabel } from '@/lib/room-label'
import { buildHatyaiWhatsappMessages, buildThungsaoWhatsappMessages, waLink } from '@/lib/whatsapp-templates'
import { BrandLoader } from '@/components/brand-loader'
import { BOOKING_REF_PREFIX } from '@/lib/brand'

interface Booking {
  id: string
  booking_ref: string
  booked_at: string | null
  check_in_date: string
  check_out_date: string
  rate_lines?: { date: string; rate: number }[] | null
  extra_fees?: { type?: string; label?: string; amount: number; note?: string }[] | null
  cancellation_reason?: 'CXL' | 'CXU' | null
  cancellation_notes?: string | null
  cancelled_at?: string | null
  nights: number
  // When the guest actually arrived and left, which is not the same fact as the
  // dates they booked — the check-in window opens the day before arrival, so
  // the two legitimately disagree and the page has to say so.
  actual_check_in_at?: string | null
  actual_check_out_at?: string | null
  num_guests: number
  room_type: string | null
  bed_id: string | null
  total_amount: number
  net_amount?: number | null
  paid_amount: number
  payment_status: string
  booking_source: string
  status: string
  /** The language the guest chose on the check-in form (migrations 054, 066). */
  lang?: 'th' | 'en' | 'zh' | null
  ota_guest_name: string | null
  ota_reservation_number: string | null
  checkin_form_token: string | null
  checkin_form_sent_at: string | null
  checkin_form_completed_at: string | null
  door_code: string | null
  ttlock_passcode_id?: string | number | null
  door_pin_expires_at?: string | null
  internal_notes: string | null
  /** Given away rather than sold — kept out of ADR. See lib/complimentary. */
  is_complimentary?: boolean | null
  comp_reason?: string | null
  comp_value?: number | string | null
  special_requests: string[] | null
  /** Bay order: [0] is the included space, the rest were charged. */
  vehicle_plates?: string[] | null
  ical_uid: string | null
  guests?: { id: string; full_name: string; phone?: string; email?: string; nationality?: string; passport_number?: string; date_of_birth?: string; tm30_consent?: boolean }
  rooms?: { room_number: string; key_box_number?: string | null; type: string; price_per_night?: number | string | null; beds?: { id: string; bed_code: string }[] }
  properties?: { name: string; property_type: string; check_in_time?: string | null; check_out_time?: string | null }
  agent_id?: string | null
  agent_voucher_number?: string | null
  agent_commission_amount?: number | null
  agents?: {
    id: string
    name: string
    company_name?: string | null
    contact_person?: string | null
    phone?: string | null
    email?: string | null
    commission_rate?: number | null
    payment_terms?: string | null
  } | null
}

interface GuestEmail {
  id?: string
  kind: 'booking_confirmed' | 'checkin_complete' | 'booking_cancelled' | string
  to_email: string | null
  status: 'sent' | 'failed' | 'skipped' | string
  error: string | null
  sent_by: string | null
  created_at: string
  subject?: string | null
  /** The body is fetched on open, not with the list — see the API. */
  has_body?: boolean
}

const EMAIL_KIND: Record<string, string> = {
  booking_confirmed: 'ยืนยันการจอง',
  checkin_complete: 'เช็คอินสำเร็จ (รหัสเข้าพัก)',
  booking_cancelled: 'แจ้งยกเลิกการจอง',
}

const EMAIL_STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  sent:    { label: '✓ ส่งแล้ว',        bg: '#F0FDF4', fg: '#15803D' },
  failed:  { label: '✕ ส่งไม่สำเร็จ',    bg: '#FEF2F2', fg: '#B91C1C' },
  skipped: { label: '— ไม่ได้ส่ง',      bg: '#F3F4F6', fg: '#4B5563' },
}

interface PaymentSource {
  via: string
  label: string
  amount: number
  at: string | null
  ref?: string | null
  note?: string | null
}

/** A registration on an earlier booking, offered for import onto this one. */
interface PrevGuest {
  id: string
  full_name: string
  nationality: string | null
  date_of_birth: string | null
  passport_number: string | null
  gender: string | null
  has_photo: boolean
  from_ref: string
  stayed_until: string
  reason: string
  /** 0 = the stay lines up (evidence); 1+ = an identity match (a guess). */
  rank: number
}

interface PassportGuest {
  id: string
  guest_index: number
  full_name: string
  nationality: string | null
  date_of_birth: string | null
  passport_number: string | null
  gender?: string | null
  passport_photo_url: string | null
  signed_url: string | null
  phone: string | null
  email: string | null
  is_primary: boolean
}

// Every channel a booking can be keyed against — staff pick the wrong one now
// and then, and the source drives commission, P&L and the City Ledger.
const SOURCE_OPTIONS = [
  ['direct', 'Direct (website / phone)'], ['walk_in', 'Walk-in'], ['line_oa', 'LINE OA'],
  ['airbnb', 'Airbnb'], ['booking_com', 'Booking.com'], ['agoda', 'Agoda'],
  ['trip_com', 'Trip.com'], ['travel_agent', 'Travel agent'],
  ['complimentary', 'Complimentary'],
] as const
const STATUS_OPTIONS = [
  ['pending', 'Pending'], ['open_date', 'Open date (paid, no dates yet)'],
  ['confirmed', 'Confirmed'], ['checked_in', 'Checked in'],
  ['checked_out', 'Checked out'], ['no_show', 'No show'], ['cancelled', 'Cancelled'],
] as const
const PAYMENT_OPTIONS = [
  ['pending', 'Unpaid'], ['partial', 'Partial'], ['paid', 'Paid (received)'],
  ['paid_online', 'Paid online (awaiting payout)'], ['refunded', 'Refunded'],
] as const

const STATUS_COLORS: Record<string, string> = {
  pending:      '#2563EB',
  confirmed:    '#0891B2',
  checked_in:   '#16A34A',
  checked_out:  '#94A3B8',
  cancelled:    '#B91C1C',
  no_show:      '#B45309',
}
const PAYMENT_COLORS: Record<string, string> = {
  paid:        '#16A34A',
  paid_online: '#0E7490',
  partial:     '#CA8A04',
  pending:     '#B45309',
  refunded:    '#94A3B8',
}
const PAYMENT_LABELS: Record<string, string> = {
  // "received" read as a step short of paid; staff (rightly) expect to see the
  // word Paid once the money is in. paid_online keeps the distinction: the guest
  // paid the channel, the payout hasn't reached us.
  paid:        'paid',
  paid_online: 'paid online',
  partial:     'partial',
  pending:     'unpaid',
  refunded:    'refunded',
}

function fmtDate(s: string) { return new Date(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) }
function fmtMoney(n: number) { return '฿' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }) }
function fmtDateTime(s: string) { return new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }

/**
 * How far an actual arrival/departure fell from the date that was booked, in
 * whole Bangkok days. Negative is early.
 *
 * A stored instant is UTC, so the comparison has to be made on the Bangkok
 * calendar day or an 07:56 Bangkok check-in reads as the previous date.
 */
function dayOffset(instantISO: string, bookedDate: string): number {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(instantISO))
  return Math.round(
    (new Date(day + 'T00:00:00Z').getTime() - new Date(bookedDate + 'T00:00:00Z').getTime()) / 86_400_000,
  )
}
const offsetNote = (n: number) =>
  n === 0 ? null : n < 0 ? `ก่อนกำหนด ${-n} วัน` : `หลังกำหนด ${n} วัน`

function generateLinesFromTotal(ci: string, co: string, total: number) {
  const ciT = new Date(ci + 'T00:00:00Z').getTime()
  const coT = new Date(co + 'T00:00:00Z').getTime()
  const n = Math.max(1, Math.round((coT - ciT) / 86_400_000))
  const per = Math.round((total / n) * 100) / 100
  const lines: { date: string; rate: number }[] = []
  for (let i = 0; i < n; i++) {
    lines.push({ date: new Date(ciT + i * 86_400_000).toISOString().slice(0, 10), rate: per })
  }
  return lines
}

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [toast, setToast] = useState('')
  // A returning guest picked in Guest information: the record to link this
  // booking to on Save, and their latest registration card to copy over.
  const [linkGuest, setLinkGuest] = useState<{ id: string; name: string; registrationId: string | null } | null>(null)
  const [edit, setEdit] = useState({
    booking_ref: '',
    full_name: '', phone: '', email: '', nationality: '', passport_number: '',
    ota_guest_name: '', ota_reservation_number: '', num_guests: 1, door_code: '', internal_notes: '', vehicle_plates: '',
    special_requests: [] as string[],
    booked_at: '', check_in_date: '', check_out_date: '',
    paid_amount: '',
    booking_source: '', status: '', payment_status: '',
    agent_id: '', agent_voucher_number: '', agent_commission_amount: '',
    is_complimentary: false,
  })
  const [agents, setAgents] = useState<{ id: string; name: string; commission_rate: number }[]>([])
  const [paySources, setPaySources] = useState<PaymentSource[]>([])
  // What the guest pressed on their own stay pass, newest first per kind.
  const [notices, setNotices] = useState<{ kind: string; at: string }[]>([])
  const [emails, setEmails] = useState<GuestEmail[]>([])
  // The body of one email, fetched when a row is opened. `html` is empty for
  // anything sent before migration 069 — the dialog says so rather than
  // showing a blank sheet and letting the reader wonder.
  const [preview, setPreview] = useState<
    { subject: string | null; html: string; kind: string; to: string | null; at: string } | null>(null)
  const [previewBusy, setPreviewBusy] = useState<string | null>(null)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [passportGuests, setPassportGuests] = useState<PassportGuest[]>([])
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  // Moved after the guest was told their bed, and not told about the move yet.
  // From the server on every load, so the pop-up comes back each time the page
  // is opened until it is dealt with; "later" only quiets it for this visit.
  const [moveNotice, setMoveNotice] = useState<MoveNotice | null>(null)
  const [moveNoticeLater, setMoveNoticeLater] = useState(false)
  const [moveNoticeBusy, setMoveNoticeBusy] = useState(false)
  // The Cashier opens over this page rather than replacing it — taking a
  // payment should not cost you the booking you were reading.
  const [cashierOpen, setCashierOpen] = useState(false)
  // Which action sheet is open in the header, and the language its documents
  // and emails go out in.
  const [sheet, setSheet] = useState<null | 'docs' | 'more'>(null)
  const [docLang, setDocLang] = useState<'th' | 'en'>('th')
  // Thai guests get Thai documents by default; everyone else English. Staff
  // can still switch before sending.
  const guestNat = booking?.guests?.nationality ?? ''
  useEffect(() => {
    if (guestNat) setDocLang(/^(th|tha|thai|ไทย)/i.test(guestNat.trim()) ? 'th' : 'en')
  }, [guestNat])
  // Unread guest chat on this booking, for the badge on the chat button.
  const [chatUnread, setChatUnread] = useState(0)
  useEffect(() => {
    if (!params.id) return
    fetch(`/api/admin/chat?count=1&booking_id=${encodeURIComponent(params.id)}`)
      .then(r => (r.ok ? r.json() : null)).then(d => setChatUnread(d?.unread ?? 0)).catch(() => null)
  }, [params.id])
  const [rateLines, setRateLines] = useState<{ date: string; rate: number }[]>([])
  const [extraFees, setExtraFees] = useState<ExtraFee[]>([])
  const [channelRate, setChannelRate] = useState<number>(0)

  // What a given-away night was worth. A comp is keyed at ฿0, so the price it
  // was booked at tells us nothing — fall back to the ROOM's own rate, which
  // is what we actually gave up. The channel price is the last resort: at
  // Thungsao it is one number for a property that sells a dorm bed and two
  // private rooms at different rates.
  const isComp = edit.booking_source === 'complimentary'
  const compSuggestion = Math.round(
    Number(booking?.total_amount) > 0
      ? Number(booking?.total_amount)
      : (Number(booking?.rooms?.price_per_night) || channelRate || 0) * (Number(booking?.nights) || 0))
  const [genningCode, setGenningCode] = useState(false)
  const [genMsg, setGenMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // Optional manual validity window for the TTLock code (early arrival / late
  // checkout). Empty = follow the property's check-in/check-out times.
  const [codeStart, setCodeStart] = useState('')
  const [codeEnd, setCodeEnd] = useState('')

  // Generate a real TTLock keypad passcode for the stay and save it to door_code.
  // Sends the window shown in the two date-time inputs (prefilled with the
  // property's check-in/out times) so what staff see is what gets programmed.
  // customCode set → program those exact digits on the lock (needs the lock
  // reachable over the air); otherwise the lock picks the code itself.
  async function genDoorCode(startLocal: string, endLocal: string, customCode?: string, force = false) {
    setGenningCode(true); setGenMsg(null)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/door-code`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start: startLocal, end: endLocal, ...(customCode ? { custom_code: customCode } : {}), ...(force ? { force: true } : {}) }),
      })
      const j = await r.json()
      // The lock would not give up the previous passcode. Issuing anyway leaves
      // it on the door with nothing left to find it by, so that is a decision
      // rather than a retry — asked here, and recorded in the activity log.
      if (!r.ok && j.code === 'OLD_PASSCODE_STUCK' && !force) {
        setGenningCode(false)
        if (confirm(
          `${j.error}\n\n`
          + 'ออกรหัสใหม่ต่อไปเลยไหม?\n\n'
          + 'ถ้าออกต่อ รหัสเดิมจะค้างอยู่บนล็อกและระบบจะตามลบให้ไม่ได้อีก '
          + 'ต้องเข้าไปลบเองในแอป TTLock',
        )) {
          await genDoorCode(startLocal, endLocal, customCode, true)
        }
        return
      }
      if (!r.ok) { setGenMsg({ ok: false, text: j.error ?? 'สร้างรหัสไม่สำเร็จ' }); return }
      setEdit(prev => ({ ...prev, door_code: j.door_code }))
      load()
      const fmt = (iso?: string) => iso
        ? new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '—'
      // Say plainly when the press covered the rest of the party, so nobody
      // repeats it on every bed of a five-unit reservation.
      const also = Array.isArray(j.also_updated) && j.also_updated.length
        ? ` · อัปเดตให้การจองอื่นในกลุ่มด้วย ${j.also_updated.length} รายการ (${j.also_updated.join(', ')})`
        : ''
      setGenMsg({ ok: true, text: `✅ ${customCode ? 'ตั้งรหัส' : 'สร้างรหัส'} ${j.door_code} บนล็อกแล้ว · ใช้ได้ ${fmt(j.starts_at)} → ${fmt(j.expires_at)}${also}` })
    } catch {
      setGenMsg({ ok: false, text: 'เชื่อมต่อไม่สำเร็จ' })
    } finally {
      setGenningCode(false)
    }
  }

  // Only fetched when the booking is (or is being changed to) an agent booking.
  useEffect(() => {
    if (edit.booking_source !== 'travel_agent' || agents.length) return
    fetch('/api/admin/agents?active_only=1').then(r => r.json())
      .then(d => setAgents(d.agents ?? [])).catch(() => {})
  }, [edit.booking_source, agents.length])

  const loadPassports = useCallback(async () => {
    const res = await fetch(`/api/admin/bookings/${params.id}/passports`)
    const { guests } = await res.json()
    setPassportGuests(guests ?? [])
  }, [params.id])

  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  async function openEmail(m: GuestEmail) {
    if (!m.id) return
    setPreviewBusy(m.id)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/emails/${m.id}`)
      const j = await r.json()
      if (!r.ok) { alert(j.error ?? 'เปิดไม่สำเร็จ'); return }
      setPreview({
        subject: j.email.subject ?? null,
        html: j.email.html ?? '',
        kind: j.email.kind,
        to: j.email.to_email ?? null,
        at: j.email.created_at,
      })
    } catch { alert('เชื่อมต่อไม่สำเร็จ') }
    finally { setPreviewBusy(null) }
  }

  const load = useCallback(async () => {
    setLoading(true)
    const res = await fetch(`/api/admin/bookings/${params.id}`)
    const { booking, payment_sources, emails: mails, guest_notices, move_notice } = await res.json()
    setMoveNotice(move_notice ?? null)
    setPaySources(Array.isArray(payment_sources) ? payment_sources : [])
    setNotices(Array.isArray(guest_notices) ? guest_notices : [])
    setEmails(Array.isArray(mails) ? mails : [])
    if (booking) {
      setBooking(booking)
      setEdit({
        booking_ref: booking.booking_ref ?? '',
        full_name: booking.guests?.full_name ?? '',
        phone: booking.guests?.phone ?? '',
        email: booking.guests?.email ?? '',
        nationality: booking.guests?.nationality ?? '',
        passport_number: booking.guests?.passport_number ?? '',
        ota_guest_name: booking.ota_guest_name ?? '',
        ota_reservation_number: booking.ota_reservation_number ?? '',
        num_guests: booking.num_guests ?? 1,
        door_code: booking.door_code ?? '',
        internal_notes: booking.internal_notes ?? '',
        // Shown as one line; split again on save.
        vehicle_plates: cleanPlates(booking.vehicle_plates).join(', '),
        special_requests: booking.special_requests ?? [],
        booked_at: booking.booked_at ?? '',
        check_in_date: booking.check_in_date ?? '',
        check_out_date: booking.check_out_date ?? '',
        paid_amount:  String(booking.paid_amount  ?? ''),
        booking_source: booking.booking_source ?? '',
        status: booking.status ?? '',
        payment_status: booking.payment_status ?? '',
        agent_id: booking.agent_id ?? '',
        agent_voucher_number: booking.agent_voucher_number ?? '',
        agent_commission_amount: booking.agent_commission_amount != null ? String(booking.agent_commission_amount) : '',
        is_complimentary: !!booking.is_complimentary,
      })
      if (booking.checkin_form_token) {
        setShareUrl(`${APP_URL}/checkin-form/${booking.checkin_form_token}`)
      }
      setPassToken(booking.checkin_form_token ?? null)

      // Initialize rate lines (use existing or evenly distribute total)
      const lines = Array.isArray(booking.rate_lines) && booking.rate_lines.length > 0
        ? booking.rate_lines.map((r: { date: string; rate: number }) => ({ date: r.date, rate: Number(r.rate) || 0 }))
        : generateLinesFromTotal(booking.check_in_date, booking.check_out_date, Number(booking.total_amount) || 0)
      setRateLines(lines)

      // Initialize extra fees (use existing, or defaults for the source)
      const fees: ExtraFee[] = Array.isArray(booking.extra_fees) && booking.extra_fees.length > 0
        ? booking.extra_fees.map(normalizeFee)
        : defaultExtraFees(booking.booking_source)
      setExtraFees(fees)

      // Fetch channel rate (for ± indicator)
      if (booking.properties && booking.booking_source) {
        const propRes = await fetch(`/api/admin/properties?property_id=${(booking as { property_id?: string }).property_id ?? ''}`)
        const { property } = await propRes.json()
        const cp = (property?.channel_prices ?? {}) as Record<string, number>
        const rate = cp[booking.booking_source] != null ? Number(cp[booking.booking_source]) : Number(property?.base_price_per_night ?? 0)
        setChannelRate(rate)
      }
    }
    setLoading(false)
  }, [params.id])

  useEffect(() => { load() }, [load])
  useEffect(() => { loadPassports() }, [loadPassports])

  // Resync rate_lines when dates are edited (keep existing custom rates where possible)
  useEffect(() => {
    if (!edit.check_in_date || !edit.check_out_date) return
    const ci = new Date(edit.check_in_date + 'T00:00:00Z').getTime()
    const co = new Date(edit.check_out_date + 'T00:00:00Z').getTime()
    const n = Math.max(0, Math.round((co - ci) / 86_400_000))
    if (n === 0) return
    setRateLines(prev => {
      const next: { date: string; rate: number }[] = []
      const fallbackRate = channelRate || (prev[0]?.rate ?? 0)
      for (let i = 0; i < n; i++) {
        const d = new Date(ci + i * 86_400_000).toISOString().slice(0, 10)
        const existing = prev.find(r => r.date === d)
        next.push({ date: d, rate: existing ? existing.rate : fallbackRate })
      }
      return next
    })
  }, [edit.check_in_date, edit.check_out_date, channelRate])

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  async function save() {
    setSaving(true)
    // booking_ref is deliberately absent: it is the booking's identity, shown
    // and never edited. The guards that used to live here checked a field the
    // form can no longer change.
    const r = await fetch(`/api/admin/bookings/${params.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ota_reservation_number: edit.ota_reservation_number?.trim() || null,
        ota_guest_name: edit.ota_guest_name,
        num_guests: edit.num_guests,
        door_code: edit.door_code?.trim() || null,
        internal_notes: edit.internal_notes,
        vehicle_plates: edit.vehicle_plates.split(',').map(v => v.trim()).filter(Boolean),
        special_requests: edit.special_requests,
        booked_at: edit.booked_at || null,
        check_in_date: edit.check_in_date,
        check_out_date: edit.check_out_date,
        rate_lines: rateLines,
        extra_fees: extraFees,
        paid_amount:  edit.paid_amount  === '' ? null : Number(edit.paid_amount),
        // Keyed against the wrong channel / marked unpaid by mistake — all of
        // it is correctable here rather than only through the action buttons.
        booking_source: edit.booking_source || undefined,
        status: edit.status || undefined,
        payment_status: edit.payment_status || undefined,
        ...(edit.payment_status === 'paid' ? { settled_at: new Date().toISOString() } : {}),
        // Agent fields only mean anything on an agent booking; switching the
        // channel away clears them rather than leaving a stale commission.
        // Derived from the channel, so the two can never disagree. The value
        // is derived too — nobody should price a giveaway by hand for a figure
        // only the reports read. comp_reason is deliberately not sent: the
        // reason lives in Internal notes.
        is_complimentary: isComp,
        comp_value: isComp ? (compSuggestion || null) : null,
        agent_id: edit.booking_source === 'travel_agent' ? (edit.agent_id || null) : null,
        agent_voucher_number: edit.booking_source === 'travel_agent' ? (edit.agent_voucher_number || null) : null,
        agent_commission_amount: edit.booking_source === 'travel_agent'
          ? (edit.agent_commission_amount === '' ? null : Number(edit.agent_commission_amount))
          : null,
        guest: {
          full_name: edit.full_name, phone: edit.phone, email: edit.email,
          nationality: edit.nationality, passport_number: edit.passport_number,
        },
        ...(linkGuest ? { guest_id: linkGuest.id } : {}),
      }),
    })
    if (!r.ok) {
      const j = await r.json().catch(() => ({}))
      showToast('✗ ' + (j.error || 'Save failed'))
      setSaving(false)
      return
    }
    // Their registration card — date of birth, sex, passport photo — comes
    // with them, the way it does on the new-booking screen. Only onto a
    // booking with no card yet: one that already has a lead guest registered
    // would gain a second occupant, and that is a decision for the passport
    // block below, not a side effect of Save.
    let imported = false
    if (linkGuest?.registrationId && passportGuests.length === 0) {
      const ir = await fetch(`/api/admin/bookings/${params.id}/passports/previous`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_ids: [linkGuest.registrationId] }),
      }).catch(() => null)
      imported = !!ir?.ok
      if (ir && !ir.ok) {
        const j = await ir.json().catch(() => ({}))
        showToast('⚠ บันทึกแล้ว แต่ดึงข้อมูลพาสปอร์ตเดิมไม่สำเร็จ — ' + (j.error || ''))
      }
      await loadPassports()
    }
    setLinkGuest(null)
    await load()
    setSaving(false)
    showToast(imported ? '✓ Saved · ผูกกับแขกเดิมและดึงข้อมูลพาสปอร์ตแล้ว' : '✓ Saved')
  }

  // Phone bookings are keyed in by staff, so nothing has ever emailed the guest.
  // Same email the gateway sends: confirmed if paid, with a Pay button if not.
  // Language is chosen at send time, not taken from the booking: what the
  // guest picked while booking is a good default and a poor rule — a phone
  // booking keyed in Thai can be for someone who reads only English, and the
  // person who took the call is the one who knows.
  async function sendConfirmEmail(lang: 'th' | 'en') {
    if (!booking) return
    const current = edit.email.trim() || booking.guests?.email || ''
    const to = current || (prompt('อีเมลผู้เข้าพัก (จะบันทึกไว้ให้ด้วย)') ?? '').trim()
    if (!to) return
    if (!confirm(`ส่งอีเมลยืนยันการจอง ${booking.booking_ref} (${lang === 'en' ? 'อังกฤษ' : 'ไทย'})\nไปที่ ${to} ?`)) return
    setSendingEmail(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/confirm-email`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: to, lang }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'ส่งอีเมลไม่สำเร็จ')); return }
      showToast(`✓ ส่งอีเมล (${j.lang === 'en' ? 'อังกฤษ' : 'ไทย'}) ไปที่ ${j.to} แล้ว${j.pdf ? ' · แนบ PDF' : ' · ⚠ ไม่ได้แนบ PDF'}${j.payLink ? ' · แนบปุ่มชำระเงิน' : ''}`)
      await load()
    } catch {
      showToast('✗ เชื่อมต่อไม่สำเร็จ')
    } finally { setSendingEmail(false) }
  }

  // The folio PDF to the guest: every charge and payment, and what is left.
  async function sendFolioEmail(lang: 'th' | 'en') {
    if (!booking) return
    const current = edit.email.trim() || booking.guests?.email || ''
    const to = current || (prompt('อีเมลผู้เข้าพัก (จะบันทึกไว้ให้ด้วย)') ?? '').trim()
    if (!to) return
    if (!confirm(`ส่งใบ Folio ${booking.booking_ref} (${lang === 'en' ? 'อังกฤษ' : 'ไทย'})\nไปที่ ${to} ?`)) return
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/folio-email`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: to, lang }),
      })
      const j = await r.json().catch(() => ({}))
      showToast(r.ok ? `✓ ส่งใบ Folio ไปที่ ${j.to} แล้ว` : '✗ ' + (j.error || 'ส่งไม่สำเร็จ'))
      if (r.ok) await load()
    } catch { showToast('✗ เชื่อมต่อไม่สำเร็จ') }
  }

  // The email that carries the codes — door code, key boxes, Wi-Fi, stay pass.
  // It used to leave only through the guest's own self check-in, at the single
  // moment that completed, so a stay begun any other way ended with the codes
  // in the system and the guest never told them.
  //
  // This sends; it does not check anyone in. The booking's status, its door
  // code and its bed all stay exactly as they are.
  const [sendingCheckin, setSendingCheckin] = useState(false)
  async function sendCheckinEmail(lang: 'th' | 'en', opts: { confirmed?: boolean } = {}) {
    if (!booking) return
    const current = edit.email.trim() || booking.guests?.email || ''
    const to = current || (prompt('อีเมลผู้เข้าพัก (จะบันทึกไว้ให้ด้วย)') ?? '').trim()
    if (!to) return
    if (!opts.confirmed && !confirm(
      `ส่งอีเมลเช็คอิน (รหัสประตู · กล่องกุญแจ · Wi-Fi · Stay Pass)\n` +
      `${booking.booking_ref} · ${lang === 'en' ? 'อังกฤษ' : 'ไทย'}\nไปที่ ${to} ?\n\n` +
      `หมายเหตุ: ไม่ได้เป็นการเช็คอินให้ลูกค้า — ส่งข้อมูลที่มีอยู่แล้วเท่านั้น`
    )) return
    setSendingCheckin(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/checkin-email`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: to, lang }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'ส่งอีเมลไม่สำเร็จ')); return }
      showToast(`✓ ส่งอีเมลเช็คอินไปที่ ${j.to} แล้ว · กล่องกุญแจ ${j.boxes} รายการ${j.doorCode ? ' · มีรหัสประตู' : ''}`)
      await load()
    } catch {
      showToast('✗ เชื่อมต่อไม่สำเร็จ')
    } finally { setSendingCheckin(false) }
  }

  const [undoing, setUndoing] = useState(false)
  const [undoingOut, setUndoingOut] = useState(false)
  const [noShowing, setNoShowing] = useState(false)

  // A no-show is not a cancellation: the night was held and is usually still
  // charged, so the money stays exactly as it was keyed and only access is
  // taken back.
  async function markNoShow() {
    if (!booking) return
    if (!confirm(
      `ทำเครื่องหมาย No show สำหรับ ${booking.booking_ref}?\n\n` +
      '• สถานะเปลี่ยนเป็น No show\n' +
      `• ยอดเงินคงไว้ตามที่คีย์ไว้ (${fmtMoney(booking.total_amount)} · รับแล้ว ${fmtMoney(booking.paid_amount)})\n` +
      '• รหัสประตูจะถูกยกเลิก และปล่อยเตียงคืน\n\n' +
      'ใช้เมื่อคีย์เงินและปิดรอบวันเรียบร้อยแล้ว'
    )) return
    setNoShowing(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/no-show`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'บันทึกไม่สำเร็จ')); return }
      showToast(j.codeStillLive
        ? '⚠ บันทึก No show แล้ว แต่ลบรหัสออกจากล็อกไม่สำเร็จ — กรุณาลบในแอป TTLock'
        : '✓ บันทึกเป็น No show แล้ว · ยอดเงินคงเดิม')
      await load()
    } catch { showToast('✗ เชื่อมต่อไม่สำเร็จ') } finally { setNoShowing(false) }
  }
  // The guest missed the first night but is still coming. Nothing about the
  // booking's STATUS changes — the arrival simply moves to tomorrow, which
  // releases the missed night and keeps every other one. The confirm leads
  // with the two facts staff would otherwise have to take on trust: the money
  // stays, and the door code keeps working.
  const [noShowNighting, setNoShowNighting] = useState(false)
  async function markNoShowFirstNight() {
    if (!booking) return
    const missed = booking.check_in_date
    const next = new Date(Date.parse(`${missed}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    if (!confirm(
      `No show เฉพาะคืนแรกของ ${booking.booking_ref}?\n\n` +
      `• คืน ${missed} = ไม่มาพัก → ห้องคืนนั้นกลับมาขายได้\n` +
      `• วันเข้าพักเลื่อนเป็น ${next} → ห้องยังถูกจองไว้ให้จนถึง ${booking.check_out_date}\n` +
      `• ยอดเงินคงเดิม (${fmtMoney(booking.total_amount)} · รับแล้ว ${fmtMoney(booking.paid_amount)})\n` +
      '• รหัสประตูยังใช้ได้ เพราะยังรอผู้เข้าพักอยู่\n\n' +
      'ใช้เมื่อผู้เข้าพักแจ้งว่ามาสาย — ถ้าไม่มาทั้งทริป ให้กด "👻 No show" แทน'
    )) return
    setNoShowNighting(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/no-show-night`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'บันทึกไม่สำเร็จ')); return }
      showToast(`✓ บันทึก No show คืน ${j.missed_night} แล้ว · เข้าพัก ${j.check_in_date} → ${j.check_out_date} (${j.nights} คืน) · ยอดเงินคงเดิม`)
      await load()
    } catch { showToast('✗ เชื่อมต่อไม่สำเร็จ') } finally { setNoShowNighting(false) }
  }

  // Mis-click recovery. The confirm spells out the door-code consequence,
  // because that is the part staff would not think of.
  async function undoCheckin() {
    if (!booking) return
    if (!confirm(
      `ยกเลิกการเช็คอินของ ${booking.booking_ref}?\n\n` +
      '• สถานะจะกลับเป็น Confirmed\n' +
      '• รหัสประตูจะถูกยกเลิกออกจากล็อก (ลูกค้าจะเข้าไม่ได้)\n' +
      '• ข้อมูลผู้เข้าพัก/พาสปอร์ต/ลายเซ็น จะยังอยู่ครบ\n\n' +
      'ถ้าลูกค้าจะเช็คอินจริง ให้กด 🔑 TTLock ออกรหัสใหม่ได้เลย'
    )) return
    setUndoing(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/undo-checkin`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'ยกเลิกไม่สำเร็จ')); return }
      showToast(j.codeStillLive
        ? '⚠ ยกเลิกเช็คอินแล้ว แต่ลบรหัสออกจากล็อกไม่สำเร็จ — รหัสเดิมอาจยังใช้เปิดได้ กรุณาลบในแอป TTLock'
        : '✓ ยกเลิกการเช็คอินแล้ว · รหัสประตูถูกยกเลิก')
      await load()
    } catch {
      showToast('✗ เชื่อมต่อไม่สำเร็จ')
    } finally { setUndoing(false) }
  }

  // The same mis-click on the way out. Nothing was taken away at check-out —
  // the door code still works until the booked date — so the confirm only has
  // to say what comes back.
  async function undoCheckout() {
    if (!booking) return
    if (!confirm(
      `ยกเลิกการเช็คเอาต์ของ ${booking.booking_ref}?\n\n` +
      '• สถานะจะกลับเป็น Checked in\n' +
      '• รหัสประตูเดิมยังใช้ได้ถึงวันเช็คเอาต์ตามการจอง'
    )) return
    setUndoingOut(true)
    try {
      const r = await fetch(`/api/admin/bookings/${params.id}/undo-checkout`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error || 'ยกเลิกไม่สำเร็จ')); return }
      showToast('✓ ยกเลิกการเช็คเอาต์แล้ว · กลับเป็น Checked in')
      await load()
    } catch {
      showToast('✗ เชื่อมต่อไม่สำเร็จ')
    } finally { setUndoingOut(false) }
  }

  async function generateFormLink() {
    setGenerating(true)
    const res = await fetch(`/api/admin/bookings/${params.id}/send-form`, { method: 'POST' })
    const { url } = await res.json()
    setShareUrl(url)
    setGenerating(false)
    await load()
    showToast('✓ Check-in form link generated')
  }

  async function copyLink() {
    if (!shareUrl) return
    await navigator.clipboard.writeText(shareUrl)
    showToast('✓ Link copied')
  }

  async function copyText(url: string, what: string) {
    await navigator.clipboard.writeText(url)
    showToast(`✓ ${what} copied`)
  }

  // Cancelling is easy and wrong often enough — the guest calls back, the OTA
  // reinstates, someone cancelled the wrong line. Restoring is its own action
  // rather than a status edit, because the unit may have been resold since.
  const [restoring, setRestoring] = useState(false)
  const [makingPass, setMakingPass] = useState(false)
  // The booking's own token, kept in state so a freshly created link shows
  // immediately instead of after a reload.
  const [passToken, setPassToken] = useState<string | null>(null)

  // Bookings checked in before the token was minted automatically have none, so
  // the desk can create one here. Safe to press twice: an existing token is
  // returned unchanged, and the link the guest already holds keeps working.
  async function makeStayPass() {
    setMakingPass(true)
    try {
      const r = await fetch(`/api/admin/bookings/${booking!.id}/stay-pass`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { showToast('✗ ' + (j.error ?? 'สร้างลิงก์ไม่สำเร็จ')); return }
      setPassToken(j.token)
      showToast('✓ Stay Pass link ready')
    } catch {
      showToast('✗ เชื่อมต่อไม่สำเร็จ')
    } finally { setMakingPass(false) }
  }

  async function restoreBooking() {
    if (!confirm('กู้คืนการจองนี้กลับเป็น Confirmed?')) return
    setRestoring(true)
    try {
      const r = await fetch(`/api/admin/bookings/${booking!.id}/restore`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { alert(j.error ?? 'กู้คืนไม่สำเร็จ'); return }
      if (j.note) alert('✓ ' + j.note)
      await load()
    } catch {
      alert('เชื่อมต่อไม่สำเร็จ')
    } finally { setRestoring(false) }
  }

  async function setStatus(status: string) {
    if (!confirm(`Mark as ${status.replace('_',' ')}?`)) return
    const r = await fetch(`/api/admin/bookings/${params.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      showToast('✗ ' + (j.error || 'อัปเดตสถานะไม่สำเร็จ'))
      // Folio not settled → take them to the Cashier to settle the balance.
      if (j.code === 'FOLIO_UNSETTLED' && booking) setCashierOpen(true)
      // Nothing to collect yet — the room charge itself is missing, and the
      // place that fixes it is the daily close, not the Cashier.
      if (j.code === 'FOLIO_UNPOSTED') router.push('/admin/night-audit')
      // The fix is on this page: take them to the empty field rather than
      // leaving them to find it.
      if (j.code === 'PHONE_REQUIRED') {
        const el = document.getElementById('guest-phone') as HTMLInputElement | null
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setTimeout(() => el?.focus(), 350)
      }
      return
    }
    await load()
    showToast('✓ Status updated')
  }

  // Set payment status directly — works on any booking, incl. past / checked-out.
  // "paid" = money collected into our bank; does not create a Cash Flow payout
  // (use City Ledger for that). For back-filling / quick fixes.
  async function setPayment(payment_status: 'paid' | 'paid_online' | 'pending') {
    if (!booking) return
    const r = await fetch(`/api/admin/bookings/${params.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payment_status,
        settled_at: payment_status === 'paid' ? new Date().toISOString() : null,
      }),
    })
    if (!r.ok) {
      const j = await r.json().catch(() => ({}))
      showToast('✗ ' + (j.error || 'อัปเดตไม่สำเร็จ — รัน migration 026 (paid_online) แล้วหรือยัง?'))
      return
    }
    await load()
    showToast(payment_status === 'paid' ? '✓ บันทึกว่ารับเงินเข้าบัญชีแล้ว' : '✓ กลับเป็นค้างรับ')
  }

  const [cancelOpen, setCancelOpen] = useState(false)
  const [refundOpen, setRefundOpen] = useState(false)
  async function confirmCancel(reason: 'CXL' | 'CXU', notes: string) {
    const r = await fetch(`/api/admin/bookings/${params.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, notes: notes || null }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      showToast('✗ ' + (j.error || 'Cancel failed'))
      return
    }
    setCancelOpen(false)
    showToast(`✓ Cancelled (${reason})${j.emailed ? ' · guest emailed' : ''}`)
    await load()
  }

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  async function confirmDelete() {
    setDeleting(true)
    const r = await fetch(`/api/admin/bookings/${params.id}/delete`, { method: 'POST' })
    if (!r.ok) {
      const j = await r.json().catch(() => ({}))
      setDeleting(false)
      showToast('✗ ' + (j.error || 'ลบไม่สำเร็จ'))
      return
    }
    router.push('/admin/bookings')
  }

  if (loading) return (
    <>
      <AdminTopbar title="Booking" />
      <div className="admin-content"><BrandLoader label="กำลังโหลดการจอง…" /></div>
    </>
  )
  if (!booking) return (
    <>
      <AdminTopbar title="Booking" />
      <div className="admin-content"><div style={{ padding: 60, textAlign: 'center', color: '#B91C1C' }}>Booking not found</div></div>
    </>
  )

  const formStatus = booking.checkin_form_completed_at ? 'completed' : booking.checkin_form_sent_at ? 'sent' : 'not_sent'
  const isOTA = booking.booking_source !== 'direct' && booking.booking_source !== 'walk_in'

  // The stay pass reads the booking fresh on every visit, so the link a guest
  // already has shows the CURRENT door code, key box and bed. That makes it the
  // right thing to resend when someone forgets their code — better than reading
  // digits over the phone, and it keeps working if the code is re-issued after.
  //
  const isThungsao = /thungsao/i.test(booking.properties?.name || '')
  // The booking's own token first — state only carries one just created, and
  // reading state alone would show "create a link" for every booking that
  // already has one.
  const stayToken = booking.checkin_form_token ?? passToken
  // ONE page per property, and they are not the same page.
  //
  // Hat Yai's is the check-in form's own completed screen: door code, lockbox
  // code, and the twelve-section house guide. Thungsao's is /stay/pass: a bed,
  // a key box, a locker and the hostel's rules. Sending a Hat Yai guest the
  // hostel pass was sending them the half of the information that is not about
  // a house. Both are reached with the same token, so what changes is the path.
  const passUrl = stayToken
    ? `${APP_URL}${isThungsao ? '/stay/pass' : '/checkin-form'}/${stayToken}`
    : null

  // Thungsao checks in through /stay, not through /checkin-form.
  //
  // The two flows end in different places: /stay finishes on the hostel's own
  // screen — door code, key box, Wi-Fi, locker steps — while /checkin-form ends
  // on the whole-house page, with the wrong instructions, the wrong support
  // number and no key box at all. Handing a Thungsao guest the form link sends
  // them down the Hat Yai path.
  //
  // No token is involved: /api/stay/find is scoped to the Thungsao property and
  // ?ref= only prefills the booking number, so the link works as soon as the
  // reservation exists and never needs regenerating.
  const selfCheckinUrl = `${APP_URL}/stay?ref=${encodeURIComponent(booking.booking_ref)}`
  const balance = Number(booking.total_amount) - Number(booking.paid_amount)

  return (
    <>
      <AdminTopbar title={booking.booking_ref} />

      {/* The email that was actually sent, over the page rather than pushed
          into it: a 5 KB letter unfolding inside a list moves everything below
          it, and the reader is comparing this against what a guest is telling
          them on the phone — they want it big and then gone. */}
      {preview && (
        <div
          onClick={() => setPreview(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 200, padding: 20,
            background: 'rgba(40,28,22,.55)', backdropFilter: 'blur(2px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 640, maxHeight: '92vh',
              display: 'flex', flexDirection: 'column',
              background: 'var(--mt-card)', borderRadius: 16,
              border: '1px solid var(--mt-line)', overflow: 'hidden',
              boxShadow: '0 24px 60px -20px rgba(40,28,22,.5)',
            }}>
            <div style={{
              display: 'flex', alignItems: 'flex-start', gap: 12,
              padding: '14px 16px', borderBottom: '1px solid var(--mt-line)',
            }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 'var(--fs-body)', fontWeight: 700, lineHeight: 1.4 }}>
                  {preview.subject ?? (EMAIL_KIND[preview.kind] ?? preview.kind)}
                </div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 3 }}>
                  ถึง {preview.to ?? '—'} · {new Date(preview.at).toLocaleString('th-TH', {
                    timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit',
                  })}
                </div>
              </div>
              <button onClick={() => setPreview(null)} aria-label="ปิด"
                style={{
                  border: '1px solid var(--mt-line)', background: 'var(--mt-bg-2)',
                  borderRadius: 8, width: 30, height: 30, cursor: 'pointer',
                  fontSize: 'var(--fs-body)', lineHeight: 1, color: 'var(--mt-muted)', flexShrink: 0,
                }}>×</button>
            </div>

            {preview.html ? (
              /* Sandboxed, and served from srcdoc rather than a URL: the stored
                 markup is ours, but an admin page is the wrong place to run
                 any of it. */
              <iframe
                title="อีเมลที่ส่ง" sandbox="" srcDoc={preview.html}
                style={{ flex: 1, width: '100%', minHeight: 420, border: 0, background: '#fff' }} />
            ) : (
              <div style={{ padding: '28px 22px', fontSize: 'var(--fs-small)', lineHeight: 1.8, color: 'var(--mt-muted)' }}>
                อีเมลฉบับนี้ส่งออกไปก่อนที่ระบบจะเริ่มเก็บเนื้อหา จึงไม่มีตัวจดหมายให้เปิดดู
                <br />
                <span style={{ fontSize: 'var(--fs-caption)' }}>
                  ระบบเริ่มเก็บตั้งแต่ 5 ก.ย. 69 — ฉบับที่ส่งหลังจากนั้นจะเปิดอ่านได้ที่นี่
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="admin-content">

        {/* Back link */}
        <div style={{ marginBottom: 14 }}>
          <Link href="/admin/bookings" style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', textDecoration: 'none' }}>
            ← All bookings
          </Link>
        </div>

        {/* Header with status pills + title + actions */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 22 }}>
          {/* flex-basis 260px (not 0) so the action buttons drop to their own
              line on a phone. With basis 0 this column shrank to nothing and
              break-all rendered the booking ref one letter per line. */}
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <Pill color={STATUS_COLORS[booking.status]} label={booking.status.replace('_', ' ')} />
              <OtaPill source={booking.booking_source} />
              {/* Booked or checked in by Sasani — read from the stamp she
                  leaves in the internal notes (lib/sasani-mark). */}
              {handledBySasani(booking.internal_notes) && <SasaniTag full />}
              <RequestTags requests={booking.special_requests} full size={12} gap={6} />
              {/* Whether this booking has a car at all, before anyone scrolls.
                  Spelled out here because the header has the room for it and
                  the plate is what somebody at the gate is holding. */}
              <VehicleTag plates={booking.vehicle_plates} full size={12} />
              <Pill color={PAYMENT_COLORS[booking.payment_status]} label={PAYMENT_LABELS[booking.payment_status] ?? booking.payment_status} />
            </div>
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 9, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', margin: 0, marginBottom: 6, overflowWrap: 'anywhere' }}>
              <OtaBadge source={booking.booking_source} size={26} />
              {booking.booking_ref}
            </h1>
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.5 }}>
              {booking.properties?.name}<br />
              {fmtDate(booking.check_in_date)} → {fmtDate(booking.check_out_date)} · <strong>{booking.nights} nights</strong> · {booking.num_guests} guest{booking.num_guests > 1 ? 's' : ''}
            </div>
            {/* Which bed, and the way to change it, without scrolling to the
                summary card near the bottom of the page. */}
            <div style={{ marginTop: 10 }}>
              <RoomBedTag booking={booking} onMove={() => setMoveOpen(true)} compact />
            </div>
          </div>

          {/* The everyday buttons stay in view; everything else lives in two
              sheets — documents & emails, and the rarely-needed undo / cancel /
              delete — so the header is not a wall of fifteen buttons. */}
          {/* One even row: the status step for today first (full width on a
              phone), then Cashier, chat, documents and the rest. */}
          <div className={`bk-acts${['pending', 'confirmed', 'checked_in'].includes(booking.status) ? '' : ' nopri'}`}>
            {booking.status === 'pending' && (
              <button className="mt-btn bk-pri" style={{ background: '#16A34A', color: '#fff' }} onClick={() => setStatus('confirmed')}>
                ✓ ยืนยันการจอง
              </button>
            )}
            {booking.status === 'confirmed' && (
              <button className="mt-btn bk-pri" onClick={() => setStatus('checked_in')}>Check in</button>
            )}
            {booking.status === 'checked_in' && (
              <button className="mt-btn bk-pri" onClick={() => setStatus('checked_out')}>Check out</button>
            )}
            <button className="bk-sec" onClick={() => setCashierOpen(true)} title="เปิดโฟลิโอ / รับชำระ — เปิดซ้อนบนหน้านี้">
              <SheetIcon name="cash" size={17} /> Cashier
            </button>
            {/* Straight into this guest's chat thread, with what they have
                written that nobody has read yet. */}
            <button className="bk-sec" onClick={() => router.push(`/admin/chat?b=${booking.id}`)}
              title="แชทกับลูกค้า — เปิดได้ตั้งแต่วันเช็คอินถึงวันเช็คเอาต์">
              <SheetIcon name="chat" size={17} /> แชท
              {chatUnread > 0 && <span className="bk-badge">{chatUnread}</span>}
            </button>
            <button className="bk-sec" onClick={() => setSheet('docs')}>
              <SheetIcon name="doc" size={17} /> เอกสารและอีเมล
            </button>
            <button className="bk-sec" onClick={() => setSheet('more')} aria-label="การจัดการอื่น ๆ">
              <SheetIcon name="more" size={17} /> อื่น ๆ
            </button>
          </div>

          {sheet === 'docs' && (
            <ActionSheet title={`เอกสารและอีเมล · ${booking.booking_ref}`} onClose={() => setSheet(null)}>
              {/* One language for everything below, instead of every action twice. */}
              <div className="action-seg" role="group" aria-label="ภาษา">
                <button type="button" aria-pressed={docLang === 'th'} onClick={() => setDocLang('th')}>ภาษาไทย</button>
                <button type="button" aria-pressed={docLang === 'en'} onClick={() => setDocLang('en')}>English</button>
              </div>
              <ActionGroup label="ใบยืนยันการจอง">
                <ActionRow icon={<SheetIcon name="doc" />} label="ดูใบยืนยัน PDF" sub="เปิดในแท็บใหม่"
                  href={`/api/admin/bookings/${params.id}/confirmation-pdf?lang=${docLang}`} newTab />
                <ActionRow icon={<SheetIcon name="download" />} label="ดาวน์โหลด PDF"
                  href={`/api/admin/bookings/${params.id}/confirmation-pdf?lang=${docLang}&download=1`} download />
                {booking.status !== 'cancelled' && (
                  <ActionRow icon={<SheetIcon name="mail" />} label={sendingEmail ? 'กำลังส่ง…' : 'ส่งอีเมลยืนยัน + แนบ PDF'}
                    sub="ถ้ายังไม่ชำระ อีเมลจะมีปุ่มชำระเงินให้ด้วย" disabled={sendingEmail}
                    onClick={() => { setSheet(null); sendConfirmEmail(docLang) }} />
                )}
              </ActionGroup>
              <ActionGroup label="ใบแจ้งยอด (Folio)">
                <ActionRow icon={<SheetIcon name="doc" />} label="ดูใบ Folio PDF" sub="ค่าใช้จ่าย · การชำระ · ยอดคงเหลือ"
                  href={`/api/admin/bookings/${params.id}/folio-pdf?lang=${docLang}`} newTab />
                <ActionRow icon={<SheetIcon name="download" />} label="ดาวน์โหลดใบ Folio"
                  href={`/api/admin/bookings/${params.id}/folio-pdf?lang=${docLang}&download=1`} download />
                <ActionRow icon={<SheetIcon name="mail" />} label="ส่งใบ Folio ทางอีเมล" sub="แนบ PDF ไปกับอีเมลถึงลูกค้า"
                  onClick={() => { setSheet(null); sendFolioEmail(docLang) }} />
              </ActionGroup>
              <ActionGroup label="ใบกำกับภาษี">
                <ActionRow icon={<SheetIcon name="doc" />} label="ออกใบกำกับภาษี" sub="ดึงรายการจาก folio ของการจองนี้"
                  onClick={() => { setSheet(null); window.dispatchEvent(new Event(OPEN_TAX_INVOICE)) }} />
              </ActionGroup>
              <ActionGroup label="เช็คอิน">
                {booking.status !== 'cancelled' && (
                  <ActionRow icon={<SheetIcon name="key" />} label={sendingCheckin ? 'กำลังส่ง…' : 'ส่งอีเมลเช็คอิน'}
                    sub="รหัสประตู · กล่องกุญแจ · Wi-Fi · Stay Pass (ไม่ได้เช็คอินให้)" disabled={sendingCheckin}
                    onClick={() => { setSheet(null); sendCheckinEmail(docLang) }} />
                )}
                {/* บัตรทะเบียนผู้พัก, in the shape an officer asks for. */}
                <ActionRow icon={<SheetIcon name="card" />} label="บัตร ร.ร.3" sub="บัตรทะเบียนผู้พัก — พิมพ์ได้"
                  onClick={() => router.push(`/admin/bookings/${booking.id}/rr3`)} />
              </ActionGroup>
            </ActionSheet>
          )}

          {sheet === 'more' && (
            <ActionSheet title={`การจัดการ · ${booking.booking_ref}`} onClose={() => setSheet(null)}>
              {(booking.status === 'checked_in' || booking.status === 'checked_out'
                || (booking.status !== 'cancelled' && booking.payment_status === 'paid')) && (
                <ActionGroup label="แก้ไขที่กดผิด">
                  {booking.status === 'checked_in' && (
                    <ActionRow icon={<SheetIcon name="undo" />} label={undoing ? 'กำลังยกเลิก…' : 'ยกเลิกเช็คอิน'} disabled={undoing}
                      sub="ย้อนกลับเป็น Confirmed และยกเลิกรหัสประตู"
                      onClick={() => { setSheet(null); undoCheckin() }} />
                  )}
                  {booking.status === 'checked_out' && (
                    <ActionRow icon={<SheetIcon name="undo" />} label={undoingOut ? 'กำลังยกเลิก…' : 'ยกเลิกเช็คเอาต์'} disabled={undoingOut}
                      sub="ย้อนกลับเป็น Checked in"
                      onClick={() => { setSheet(null); undoCheckout() }} />
                  )}
                  {booking.status !== 'cancelled' && booking.payment_status === 'paid' && (
                    <ActionRow icon={<SheetIcon name="undo" />} label="ยกเลิกรับเงิน" sub="กลับเป็นค้างรับ"
                      onClick={() => { setSheet(null); setPayment(isOTA ? 'paid_online' : 'pending') }} />
                  )}
                </ActionGroup>
              )}
              {(booking.status === 'confirmed' || booking.status === 'pending') && (
                <ActionGroup label="ลูกค้าไม่มา">
                  <ActionRow icon={<SheetIcon name="user-x" />} label={noShowing ? 'กำลังบันทึก…' : 'No show'} disabled={noShowing}
                    sub="เก็บยอดเงินไว้ ยกเลิกรหัสประตู และปล่อยเตียง"
                    onClick={() => { setSheet(null); markNoShow() }} />
                  {/* Only where it is actually the right move: the arrival
                      night is over, nobody checked in, and there is another
                      night left to keep. */}
                  {booking.status === 'confirmed'
                    && booking.check_in_date < new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
                    && new Date(Date.parse(`${booking.check_in_date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) < booking.check_out_date && (
                    <ActionRow icon={<SheetIcon name="moon" />} label={noShowNighting ? 'กำลังบันทึก…' : 'No show คืนแรก'} disabled={noShowNighting}
                      sub="เลื่อนวันเข้าพัก 1 คืน เก็บห้องและรหัสประตูไว้"
                      onClick={() => { setSheet(null); markNoShowFirstNight() }} />
                  )}
                </ActionGroup>
              )}
              <ActionGroup label="ยกเลิก / ลบ">
                {['paid', 'paid_online', 'partial'].includes(booking.payment_status) && (
                  <ActionRow icon={<SheetIcon name="refund" />} label="คืนเงิน" sub="เลือกวิธีคืน ระบบยกเลิกการจองและบันทึกบัญชีให้"
                    onClick={() => { setSheet(null); setRefundOpen(true) }} />
                )}
                {booking.status !== 'cancelled' && booking.status !== 'checked_out' && (
                  <ActionRow icon={<SheetIcon name="x" />} label="ยกเลิกการจอง (Cancel)"
                    onClick={() => { setSheet(null); setCancelOpen(true) }} />
                )}
                <ActionRow icon={<SheetIcon name="trash" />} label="ลบการจองถาวร" danger
                  onClick={() => { setSheet(null); setDeleteOpen(true) }} />
              </ActionGroup>
            </ActionSheet>
          )}
        </div>

        {/* The guest said they had gone. Deliberately loud, and deliberately
            above the money: the pass no longer checks anyone out, so this is
            the only thing standing between "guest left" and a stay nobody
            closed. It stays until the status moves off checked_in. */}
        {booking.status === 'checked_in' && notices.some(n => n.kind === 'checkout') && (
          <div style={{
            background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 12,
            padding: '13px 16px', marginBottom: 16, fontSize: 'var(--fs-small)', color: '#1E40AF', lineHeight: 1.65,
          }}>
            <b>🔔 ลูกค้าแจ้งเช็คเอาต์แล้ว</b>
            {' · '}{fmtDateTime(notices.find(n => n.kind === 'checkout')!.at)}
            <div style={{ marginTop: 5, color: '#1E3A8A' }}>
              ลูกค้ากดแจ้งจากบัตรเข้าพักว่าออกแล้วและคืนกุญแจเข้ากล่องแล้ว —
              ระบบ<b>ยังไม่ได้เช็คเอาต์ให้</b> กรุณาตรวจกล่องกุญแจ เก็บห้อง
              โพสต์ค่าใช้จ่ายที่ยังไม่ได้ลง และรับยอดให้ครบ ก่อนกดเช็คเอาต์
            </div>
          </div>
        )}

        {/* Housekeeping the guest asked for, which the desk may also be chasing. */}
        {notices.filter(n => n.kind !== 'checkout').length > 0 && (
          <div style={{
            background: 'var(--mt-bg-2, #EEF2F7)', border: '1px solid var(--mt-line)', borderRadius: 10,
            padding: '9px 13px', marginBottom: 16, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.6,
          }}>
            {notices.filter(n => n.kind !== 'checkout').map(n => (
              <div key={n.kind}>
                {n.kind === 'cleaning' ? '🧹 ขอทำความสะอาดห้อง' : n.kind === 'towels' ? '🛁 ขอเปลี่ยนผ้าเช็ดตัว' : n.kind}
                {' · '}{fmtDateTime(n.at)}
              </div>
            ))}
          </div>
        )}

        {/* No-show banner — money kept, which is the part staff must see. */}
        {booking.status === 'no_show' && (
          <div style={{
            background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 12,
            padding: '12px 16px', marginBottom: 16, fontSize: 'var(--fs-small)', color: '#92400E', lineHeight: 1.6,
          }}>
            <b>👻 No show</b> — ผู้เข้าพักไม่มาตามกำหนด · ยอดเงินคงไว้ตามที่คีย์ไว้
            ({fmtMoney(booking.total_amount)} · รับแล้ว {fmtMoney(booking.paid_amount)})
            {booking.cancelled_at && <> · บันทึกเมื่อ {fmtDateTime(booking.cancelled_at)}</>}
            {booking.cancellation_notes && <div style={{ marginTop: 4 }}>{booking.cancellation_notes}</div>}
            <div style={{ marginTop: 8 }}>
              <button style={btnGhost} onClick={restoreBooking} disabled={restoring}
                title="ผู้เข้าพักมาแล้ว / กดผิด — กู้คืนกลับเป็น Confirmed">
                {restoring ? '⏳ กำลังกู้คืน…' : '↩ กู้คืนการจอง'}
              </button>
            </div>
          </div>
        )}

        {/* Cancellation banner */}
        {booking.status === 'cancelled' && (
          <div style={{
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            borderRadius: 10,
            padding: '12px 16px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
          }}>
            <div style={{
              padding: '4px 10px',
              background: booking.cancellation_reason === 'CXL' ? '#CA8A04' : '#0891B2',
              color: '#fff',
              borderRadius: 6,
              fontSize: 'var(--fs-caption)',
              fontFamily: 'var(--ff-mono)',
              fontWeight: 700,
              flexShrink: 0,
            }}>
              {booking.cancellation_reason ?? 'CANCELLED'}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color: '#B91C1C' }}>
                {booking.cancellation_reason === 'CXL'
                  ? 'Cancelled by Hotel'
                  : booking.cancellation_reason === 'CXU'
                  ? 'Cancelled by Guest'
                  : 'Cancelled'}
                {booking.cancelled_at && (
                  <span style={{ color: 'var(--mt-muted)', fontWeight: 400, marginLeft: 8 }}>
                    · {fmtDateTime(booking.cancelled_at)}
                  </span>
                )}
              </div>
              {booking.cancellation_notes && (
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', marginTop: 4, whiteSpace: 'pre-wrap' }}>
                  {booking.cancellation_notes}
                </div>
              )}
              {/* Restoring lives on the banner rather than among the action
                  buttons: this is the only thing left to decide about a
                  cancelled booking, and it belongs beside the cancellation it
                  undoes. */}
              <div style={{ marginTop: 9 }}>
                <button style={btnGhost} onClick={restoreBooking} disabled={restoring}
                  title="ลูกค้าติดต่อกลับมา / กดผิด — กู้คืนกลับเป็น Confirmed (ระบบจะเช็คก่อนว่ายูนิตยังว่าง)">
                  {restoring ? '⏳ กำลังกู้คืน…' : '↩ กู้คืนการจอง'}
                </button>
                <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginLeft: 10 }}>
                  รหัสประตูถูกยกเลิกไปแล้ว ต้องออกใหม่หลังกู้คืน
                </span>
              </div>
            </div>
          </div>
        )}

        {/* MAIN LAYOUT — 2 columns with proper breakpoints */}
        <div className="booking-detail-grid">

          {/* LEFT — Editable info */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Reservation number — shown, never edited.
                It is the booking's identity: the folio, the guest's check-in
                link and every email already sent hang off it. It used to be a
                text input, and SANN00172 spent a month carrying a Trip.com
                number because pasting one in was a single keystroke away. */}
            <Card>
              <CardHeader title="Reservation number" />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{
                  fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-title)', fontWeight: 700,
                  letterSpacing: '.04em', color: 'var(--mt-ink)',
                }}>{booking.booking_ref}</span>
                <button type="button"
                  onClick={() => { navigator.clipboard?.writeText(booking.booking_ref); showToast('คัดลอกแล้ว') }}
                  style={{ background: 'none', border: '1px solid var(--mt-line)', borderRadius: 7, cursor: 'pointer', fontSize: 'var(--fs-caption)', padding: '4px 10px', color: 'var(--mt-muted)', fontFamily: 'inherit' }}>
                  คัดลอก
                </button>
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 8, lineHeight: 1.6 }}>
                🔒 เลขจองภายใน รันอัตโนมัติและ<b>แก้ไม่ได้</b> — folio ลิงก์เช็คอิน และอีเมลที่ส่งไปแล้วอ้างอิงเลขนี้อยู่
                <br />เลขของ OTA (Trip.com / Agoda / Booking.com) ใส่ในช่อง <b>“OTA Reservation No.”</b> ด้านล่าง
              </div>
            </Card>

            {/* OTA reservation number (editable) */}
            <Card>
              <CardHeader title="OTA Reservation No." />
              <input
                type="text"
                value={edit.ota_reservation_number}
                onChange={e => setEdit({ ...edit, ota_reservation_number: e.target.value })}
                placeholder="e.g. HMABC123 / 1234567890"
                style={{ ...input, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-body)', letterSpacing: '.03em' }}
              />
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 6, lineHeight: 1.5 }}>
                รหัสยืนยัน/เลขจองของ OTA นั้น ๆ (Airbnb, Booking.com, Agoda, Trip.com) — ใช้กระทบยอด payout / ค้นหาแขก
              </div>
              {/* Directly under the reservation number, because that number is
                  exactly what failed to hold this party together: Trip.com
                  gave one family two of them. */}
              <PartyBlock bookingId={params.id as string} />
            </Card>

            {/* Channel, stay status, payment status (all editable) */}
            <Card>
              <CardHeader title="Channel & status" />
              <FormGrid cols="1fr 1fr">
                <FormRow label="Booking channel">
                  <select style={input} value={edit.booking_source}
                    onChange={e => setEdit({ ...edit, booking_source: e.target.value })}>
                    {SOURCE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </FormRow>
                <FormRow label="Stay status">
                  <select style={input} value={edit.status}
                    onChange={e => setEdit({ ...edit, status: e.target.value })}>
                    {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </FormRow>
              </FormGrid>

              {/* Picking Complimentary as the channel is the whole control.
                  The room was given away, not sold — it still occupies the
                  room (Occupancy counts it) but it never sold a night, so it
                  leaves the ADR denominator. See lib/complimentary. */}
              {isComp && (
                <div style={{
                  marginTop: 12, padding: '10px 12px', borderRadius: 10,
                  background: '#F5EDFC', border: '1px solid #E2CFF5',
                  fontSize: 'var(--fs-caption)', lineHeight: 1.7, color: 'var(--mt-ink)',
                }}>
                  Counts in Occupancy, not in ADR — the room was used but never sold.
                  Value given away <b>{fmtMoney(compSuggestion)}</b>, from this room&apos;s normal
                  rate, recorded automatically.
                  <br />Put the reason in <b>Internal notes</b> below.
                </div>
              )}

              {edit.booking_source === 'travel_agent' && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--mt-line)' }}>
                  <FormGrid cols="1fr 1fr">
                    <FormRow label="Travel agent">
                      <select style={input} value={edit.agent_id}
                        onChange={e => {
                          const a = agents.find(x => x.id === e.target.value)
                          const total = Number(booking?.total_amount) || 0
                          setEdit(prev => ({
                            ...prev, agent_id: e.target.value,
                            // Suggest the agent's rate; staff can still overwrite it.
                            agent_commission_amount: a && !prev.agent_commission_amount
                              ? String(Math.round(total * Number(a.commission_rate ?? 0) / 100))
                              : prev.agent_commission_amount,
                          }))
                        }}>
                        <option value="">— select agent —</option>
                        {agents.map(a => <option key={a.id} value={a.id}>{a.name} ({Number(a.commission_rate ?? 0).toFixed(1)}%)</option>)}
                      </select>
                    </FormRow>
                    <FormRow label="Voucher no.">
                      <input style={input} value={edit.agent_voucher_number}
                        onChange={e => setEdit({ ...edit, agent_voucher_number: e.target.value })} />
                    </FormRow>
                    <FormRow label="Commission (฿)">
                      <input type="number" style={{ ...input, fontFamily: 'var(--ff-mono)' }} value={edit.agent_commission_amount}
                        onChange={e => setEdit({ ...edit, agent_commission_amount: e.target.value })} />
                    </FormRow>
                  </FormGrid>
                </div>
              )}
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 8, lineHeight: 1.5 }}>
                💡 คีย์ช่องทางผิดก็แก้ได้ที่นี่ — ช่องทางมีผลกับค่าคอมมิชชั่น, P&L และ City Ledger · กด Save changes ด้านล่างเพื่อบันทึก
              </div>
            </Card>

            {/* Dates & schedule (editable) */}
            <Card>
              <CardHeader title="Dates & schedule" />
              {(() => {
                const ba = edit.booked_at ? new Date(edit.booked_at + 'T00:00:00Z').getTime() : null
                const ci = edit.check_in_date ? new Date(edit.check_in_date + 'T00:00:00Z').getTime() : null
                const co = edit.check_out_date ? new Date(edit.check_out_date + 'T00:00:00Z').getTime() : null
                const nights = (ci && co) ? Math.max(0, Math.round((co - ci) / 86_400_000)) : 0
                const window = (ba && ci) ? Math.round((ci - ba) / 86_400_000) : null
                return (
                  <>
                    <FormGrid cols="1fr 1fr 1fr">
                      <FormRow label="Booked on">
                        <input type="date" style={input} value={edit.booked_at}
                          max={edit.check_in_date || undefined}
                          onChange={e => setEdit({ ...edit, booked_at: e.target.value })} />
                      </FormRow>
                      <FormRow label="Check-in">
                        <input type="date" style={input} value={edit.check_in_date}
                          onChange={e => setEdit({ ...edit, check_in_date: e.target.value })} />
                      </FormRow>
                      <FormRow label="Check-out">
                        <input type="date" style={input} value={edit.check_out_date}
                          min={edit.check_in_date || undefined}
                          onChange={e => setEdit({ ...edit, check_out_date: e.target.value })} />
                      </FormRow>
                    </FormGrid>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 12,
                      marginTop: 12,
                      paddingTop: 12,
                      borderTop: '1px solid var(--mt-line)',
                    }}>
                      <Indicator
                        label="Book window"
                        value={window == null
                          ? '—'
                          : window < 0 ? '⚠ Negative'
                          : window === 0 ? 'Same day'
                          : window === 1 ? '1 day ahead'
                          : `${window} days ahead`}
                        tone={window != null && window < 0 ? 'warning' : undefined}
                      />
                      <Indicator
                        label="Length of stay"
                        value={nights === 0 ? '—' : `${nights} ${nights === 1 ? 'night' : 'nights'}`}
                      />
                    </div>
                  </>
                )
              })()}
            </Card>

            {/* Check-in form panel */}
            <Card>
              <CardHeader
                title={isThungsao ? 'Online check-in' : 'Check-in form'}
                right={
                  formStatus === 'completed' ? <span style={{ color: '#16A34A', fontSize: 'var(--fs-caption)' }}>✓ Completed {booking.checkin_form_completed_at && fmtDateTime(booking.checkin_form_completed_at)}</span>
                  : formStatus === 'sent' ? <span style={{ color: '#CA8A04', fontSize: 'var(--fs-caption)' }}>⋯ Sent {booking.checkin_form_sent_at && fmtDateTime(booking.checkin_form_sent_at)} · awaiting guest</span>
                  : <span style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)' }}>Not yet generated</span>
                }
              />

              {isThungsao ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      value={selfCheckinUrl} readOnly
                      style={{ ...input, flex: 1, minWidth: 240, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}
                      onFocus={e => e.currentTarget.select()}
                    />
                    <button className="mt-btn" style={{ whiteSpace: 'nowrap' }}
                      onClick={() => copyText(selfCheckinUrl, 'Check-in link')}>Copy link</button>
                    <a className="mt-btn secondary" href={selfCheckinUrl} target="_blank" rel="noreferrer"
                      style={{ whiteSpace: 'nowrap', textDecoration: 'none' }}>Open</a>
                  </div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.55 }}>
                    เช็คอินออนไลน์ของทุ่งเสา — ส่งทาง LINE / WhatsApp ได้เลย เลขการจองเติมให้แล้ว
                    ลูกค้าแค่กรอกพาสปอร์ตและเซ็น จบแล้วจะเห็น
                    <b>รหัสประตู · กล่องกุญแจ · Wi-Fi · ขั้นตอนล็อกเกอร์</b> ทันที
                    <br />ลิงก์นี้ใช้ได้ตลอด ไม่หมดอายุ ไม่ต้องกดสร้างใหม่
                  </div>
                </div>
              ) : shareUrl ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      value={shareUrl} readOnly
                      style={{ ...input, flex: 1, minWidth: 240, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}
                      onFocus={e => e.currentTarget.select()}
                    />
                    <button className="mt-btn" onClick={copyLink} style={{ whiteSpace: 'nowrap' }}>Copy link</button>
                  </div>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
                    Send via Airbnb chat / LINE / WhatsApp. The guest can fill in passport details, sign, and accept TM-30 from any device.
                  </div>
                  <button style={btnGhost} onClick={generateFormLink} disabled={generating}>
                    {generating ? 'Generating…' : '↻ Regenerate link (invalidates old)'}
                  </button>
                </div>
              ) : (
                <button className="mt-btn" onClick={generateFormLink} disabled={generating}>
                  {generating ? 'Generating…' : '✉ Generate check-in form link'}
                </button>
              )}

              {/* The same token, the other page. The check-in form is what the
                  guest needs BEFORE arriving; the pass is what they need after,
                  and it is the one the desk gets asked for — "I forgot the
                  code". Kept alongside rather than replacing the form link,
                  because the pre-arrival flow still needs its own. */}
              {/* Both properties. A pass used to be a Thungsao thing because
                  only Thungsao had online check-in — but the pass answers "I
                  forgot the code", and a Hat Yai guest whom staff checked in at
                  the desk asks that just as often, with no form link to fall
                  back on. */}
              <div style={{ marginTop: 14, paddingTop: 13, borderTop: '1px dashed var(--mt-line)' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 7, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--fs-small)', fontWeight: 700 }}>🎟 Your Stay Pass</span>
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
                      {isThungsao ? 'รหัสประตู · กล่องกุญแจ · Wi-Fi · ล็อกเกอร์' : 'รหัสประตู · รหัสกล่องกุญแจ · คู่มือบ้าน'}
                    </span>
                  </div>
                  {passUrl ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        value={passUrl} readOnly
                        style={{ ...input, flex: 1, minWidth: 240, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }}
                        onFocus={e => e.currentTarget.select()}
                      />
                      <button className="mt-btn" style={{ whiteSpace: 'nowrap' }}
                        onClick={() => copyText(passUrl, 'Stay Pass link')}>Copy link</button>
                      <a className="mt-btn secondary" href={passUrl} target="_blank" rel="noreferrer"
                        style={{ whiteSpace: 'nowrap', textDecoration: 'none' }}>Open</a>
                    </div>
                  ) : (
                    // No token: staff checked this guest in themselves, before
                    // check-in started minting one. Nothing is sent — this only
                    // creates the link so it can be copied.
                    <button className="mt-btn" onClick={makeStayPass} disabled={makingPass}>
                      {makingPass ? 'กำลังสร้าง…' : '🎟 สร้างลิงก์ Stay Pass'}
                    </button>
                  )}
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 7, lineHeight: 1.55 }}>
                    {!passUrl && <>การจองนี้ยังไม่มีลิงก์ (เช็คอินให้ลูกค้าเองโดยไม่ได้ส่งฟอร์ม) — กดปุ่มด้านบนเพื่อสร้าง<br /></>}
                    {!isThungsao && <><b>ลิงก์เดียวกับฟอร์มเช็คอินด้านบน</b> — เมื่อลูกค้าเช็คอินแล้ว
                    (กรอกฟอร์มเอง หรือเราเช็คอินให้) หน้าเดิมจะกลายเป็นบัตรเข้าพักเอง<br /></>}
                    ลูกค้าลืมรหัส — ส่งลิงก์นี้ให้ทาง LINE / WhatsApp ได้เลย
                    หน้านี้<b>อ่านค่าใหม่ทุกครั้งที่เปิด</b> ถ้าออกรหัสประตูใหม่{isThungsao && 'หรือย้ายเตียง'}
                    ลิงก์เดิมที่ลูกค้ามีอยู่จะแสดงค่าล่าสุดเอง ไม่ต้องส่งลิงก์ใหม่
                    {formStatus !== 'completed' && (
                      <><br /><span style={{ color: '#B45309' }}>
                        ⚠ ยังไม่ได้เช็คอิน — รหัสประตูจะยังไม่ขึ้นจนกว่าจะเช็คอินเสร็จ
                      </span></>
                    )}
                  </div>
              </div>
            </Card>

            {/* Passport photos for TM.30 */}
            <PassportGallery
              guests={passportGuests}
              expectedCount={booking.num_guests ?? 1}
              onView={(url) => setLightbox(url)}
              bookingRef={booking.booking_ref}
              bookingId={booking.id}
              onChanged={loadPassports}
              /* The import writes the card AND fills the blanks on the guest
                 record (syncGuestFromIdCard, server side). Reloading only the
                 cards left Guest information showing what it held before the
                 import — the passport arrived, the nationality, phone and
                 email appeared to have been dropped. They had not; the panel
                 was stale. Re-read the booking and fill in only the fields
                 still empty on screen, so anything half-typed survives. */
              onImported={async () => {
                const res = await fetch(`/api/admin/bookings/${params.id}`)
                const { booking: fresh } = await res.json().catch(() => ({ booking: null }))
                if (!fresh?.guests) return
                setBooking(fresh)
                setEdit(e => ({
                  ...e,
                  full_name: e.full_name || fresh.guests.full_name || '',
                  phone: e.phone || fresh.guests.phone || '',
                  email: e.email || fresh.guests.email || '',
                  nationality: e.nationality || fresh.guests.nationality || '',
                  passport_number: e.passport_number || fresh.guests.passport_number || '',
                }))
              }}
            />

            {/* Guest info */}
            <Card>
              <CardHeader title="Guest information" />

              {/* Pull a returning guest's contact details in, rather than
                  retyping a name the desk already has on file. This is the
                  CONTACT record — who we email and call about this booking.
                  The registration cards further down (one per occupant, with
                  passport photo and date of birth, for TM.30 and ร.ร.3) have
                  their own importer; the two overlap on four fields for the
                  lead guest, and an import down there now fills any of these
                  that are still empty. */}
              <GuestLookup onPick={(g, report) => setEdit(e => {
                const filled: string[] = []
                const kept: string[] = []
                const take = (label: string, mine: string, theirs: string | null) => {
                  if (mine.trim()) { if (theirs) kept.push(label); return mine }
                  if (theirs) { filled.push(label); return theirs }
                  return mine
                }
                const next = {
                  ...e,
                  full_name: take('ชื่อ', e.full_name, g.full_name),
                  nationality: take('สัญชาติ', e.nationality, g.nationality),
                  phone: take('โทร', e.phone, g.phone),
                  email: take('อีเมล', e.email, g.email),
                  passport_number: take('พาสปอร์ต', e.passport_number, g.passport_number),
                }
                report(filled, kept)
                setLinkGuest({ id: g.id, name: g.full_name, registrationId: g.registration?.id ?? null })
                return next
              })} />
              {linkGuest && (
                <div style={{ margin: '-8px 0 14px', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.5 }}>
                  กด Save แล้วการจองนี้จะผูกกับแขกเดิม <b style={{ color: 'var(--mt-ink)' }}>{linkGuest.name}</b>
                  {linkGuest.registrationId && passportGuests.length === 0 && ' และดึงวันเกิด เพศ รูปพาสปอร์ต จากครั้งก่อนมาให้'}
                  {' · '}<button type="button" onClick={() => setLinkGuest(null)}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--mt-terracotta)', fontFamily: 'inherit', fontSize: 'inherit' }}>ไม่ผูก</button>
                </div>
              )}

              {isOTA && (
                <FormRow label="OTA name (from Airbnb / Booking)" full>
                  <input style={input} value={edit.ota_guest_name} onChange={e => setEdit({ ...edit, ota_guest_name: e.target.value })} placeholder="e.g. John D." />
                </FormRow>
              )}

              <FormGrid>
                <FormRow label="Full name (passport)">
                  <input style={input} value={edit.full_name} onChange={e => setEdit({ ...edit, full_name: e.target.value })} />
                </FormRow>
                <FormRow label="Nationality">
                  {/* The same picker the guest uses, writing the same ICAO code.
                      A free-text box gave us "MYS", "Malaysia", "MALAYSIA" and
                      "Malaysian" for one country — four spellings that never
                      group in a report and never match a TM-30 row. */}
                  <NationalityPicker style={input} value={edit.nationality}
                    onChange={code => setEdit({ ...edit, nationality: code })} />
                </FormRow>
                <FormRow label="Phone">
                  {/* Named so a refused check-in can bring the desk straight
                      here — the field is halfway down a long page and "enter a
                      phone number first" is not much help without it. */}
                  <input id="guest-phone" style={input} value={edit.phone} onChange={e => setEdit({ ...edit, phone: e.target.value })} />
                </FormRow>
                <FormRow label="Email">
                  <input style={input} value={edit.email} onChange={e => setEdit({ ...edit, email: e.target.value })} />
                </FormRow>
                <FormRow label="Passport / ID number">
                  <input style={input} value={edit.passport_number} onChange={e => setEdit({ ...edit, passport_number: e.target.value })} />
                </FormRow>
                <FormRow label="Number of guests">
                  <input type="number" min={1} style={input} value={edit.num_guests} onChange={e => setEdit({ ...edit, num_guests: parseInt(e.target.value) || 1 })} />
                </FormRow>
              </FormGrid>
            </Card>

            {/* Payment + Rate breakdown (editable) */}
            <Card>
              <CardHeader
                title="Payment · rate breakdown"
                right={channelRate > 0 ? (
                  <button
                    onClick={() => setRateLines(rateLines.map(r => ({ ...r, rate: channelRate })))}
                    style={{
                      padding: '4px 10px', fontSize: 'var(--fs-caption)', background: 'none',
                      border: '1px solid var(--mt-line)', borderRadius: 6, cursor: 'pointer',
                      color: 'var(--mt-muted)',
                    }}>
                    ↻ Reset to channel rate ฿{channelRate.toLocaleString()}
                  </button>
                ) : undefined}
              />

              <RateBreakdownEditor
                rateLines={rateLines}
                channelRate={channelRate}
                onChange={setRateLines}
              />

              <div style={{ marginTop: 12 }}>
                <ExtraFeesEditor fees={extraFees} onChange={setExtraFees} />
              </div>

              {(() => {
                const rl = rateLines.reduce((s, r) => s + (Number(r.rate) || 0), 0)
                const ef = extraFees.reduce((s, f) => s + (Number(f.amount) || 0), 0)
                const gt = rl + ef
                if (gt === 0) return null
                return (
                  <div style={{
                    marginTop: 12,
                    padding: '12px 16px',
                    background: 'var(--mt-ink)',
                    color: '#fff',
                    borderRadius: 10,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                  }}>
                    <div>
                      <div style={{ fontSize: 'var(--fs-caption)', opacity: .7, textTransform: 'uppercase', letterSpacing: '.06em' }}>Grand total</div>
                      <div style={{ fontSize: 'var(--fs-caption)', opacity: .6, marginTop: 2 }}>
                        Rooms ฿{rl.toLocaleString()}
                        {ef > 0 && ` + Fees ฿${ef.toLocaleString()}`}
                      </div>
                    </div>
                    <div style={{ fontSize: 'var(--fs-title)', fontWeight: 700, fontFamily: 'var(--ff-mono)' }}>
                      ฿{gt.toLocaleString()}
                    </div>
                  </div>
                )
              })()}

              <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
                <FormRow label="Paid online amount (฿)">
                  <input type="number" style={{ ...input, fontFamily: 'var(--ff-mono)' }} value={edit.paid_amount}
                    onChange={e => setEdit({ ...edit, paid_amount: e.target.value })} />
                </FormRow>
                <FormRow label="Payment status">
                  <select style={input} value={edit.payment_status}
                    onChange={e => setEdit({ ...edit, payment_status: e.target.value })}>
                    {PAYMENT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </FormRow>
                <FormRow label="Balance">
                  <div style={{
                    padding: '9px 12px',
                    border: '1px solid var(--mt-line)',
                    borderRadius: 8,
                    fontSize: 'var(--fs-small)',
                    background: 'var(--mt-bg-2)',
                    fontFamily: 'var(--ff-mono)',
                    textAlign: 'right',
                  }}>
                    {(() => {
                      const t = rateLines.reduce((s, r) => s + (Number(r.rate) || 0), 0)
                          + extraFees.reduce((s, f) => s + (Number(f.amount) || 0), 0)
                      const p = Number(edit.paid_amount) || 0
                      const bal = t - p
                      if (bal === 0) return <span style={{ color: '#16A34A' }}>✓ Paid in full</span>
                      if (bal < 0)   return <span style={{ color: '#0891B2' }}>Overpaid: {fmtMoney(-bal)}</span>
                      return <span style={{ color: '#CA8A04' }}>Outstanding: {fmtMoney(bal)}</span>
                    })()}
                  </div>
                </FormRow>
              </div>
            </Card>

            {/* Access & notes */}
            <Card>
              <CardHeader title="Access & notes" />
              <FormGrid cols="1fr 2fr">
                <FormRow label="Door code (ตั้งเองได้ · auto = 333 + 4 ตัวท้ายเบอร์)">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      style={{ ...input, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', letterSpacing: '.2em', textAlign: 'center', flex: 1, minWidth: 120 }}
                      value={edit.door_code}
                      onChange={e => setEdit({ ...edit, door_code: e.target.value })}
                      placeholder={doorFromPhone(edit.phone) || 'เช่น 4892'} />
                    {doorFromPhone(edit.phone) && edit.door_code !== doorFromPhone(edit.phone) && (
                      <button type="button" onClick={() => setEdit({ ...edit, door_code: doorFromPhone(edit.phone) })}
                        style={{ ...btnGhost, whiteSpace: 'nowrap', flexShrink: 0 }} title="ใช้รหัสอัตโนมัติจากเบอร์โทร">↺ auto</button>
                    )}
                  </div>
                  {/* Where this code stands with the lock — in BOTH directions.
                      Only the warning used to be here, so a code that was
                      safely on the lock said nothing at all, and the success
                      line after pressing 🔑 lived in `genMsg`, which is state:
                      leave the page, come back, and the only record that the
                      code had ever been programmed was gone. Staff were left
                      guessing on exactly the question the lock decides. */}
                  {booking.door_code && <TTLockStatus booking={booking} />}
                  {(() => {
                    if (!/(thungsao|hatyai)/i.test(booking.properties?.name || '')) return null
                    // Prefill from the property's check-in/out times; staff can widen
                    // the window (e.g. an early arrival) before re-issuing the code.
                    const defStart = `${booking.check_in_date}T${(booking.properties?.check_in_time ?? DEFAULT_CHECK_IN_TIME).slice(0, 5)}`
                    const defEnd = `${booking.check_out_date}T${(booking.properties?.check_out_time ?? '12:00').slice(0, 5)}`
                    const startVal = codeStart || defStart
                    const endVal = codeEnd || defEnd
                    const edited = startVal !== defStart || endVal !== defEnd
                    return (
                      <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--mt-line)' }}>
                        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 6 }}>
                          ช่วงเวลาที่รหัสใช้ได้ · ปรับได้ถ้าลูกค้ามาก่อนเวลา แล้วกด 🔑 TTLock เพื่อออกรหัสใหม่
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <input type="datetime-local" style={{ ...input, flex: 1, minWidth: 190, fontSize: 'var(--fs-caption)' }}
                            value={startVal} onChange={e => setCodeStart(e.target.value)} />
                          <span style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)' }}>→</span>
                          <input type="datetime-local" style={{ ...input, flex: 1, minWidth: 190, fontSize: 'var(--fs-caption)' }}
                            value={endVal} onChange={e => setCodeEnd(e.target.value)} />
                          {edited && (
                            <button type="button" onClick={() => { setCodeStart(''); setCodeEnd('') }}
                              style={{ ...btnGhost, whiteSpace: 'nowrap', flexShrink: 0, fontSize: 'var(--fs-caption)' }}
                              title="กลับไปใช้เวลาเช็คอิน/เช็คเอาต์ปกติ">↺ ค่าเริ่มต้น</button>
                          )}
                          <button type="button" onClick={() => genDoorCode(startVal, endVal)} disabled={genningCode}
                            style={{ ...btnGhost, whiteSpace: 'nowrap', flexShrink: 0, borderColor: 'var(--mt-terracotta)', color: 'var(--mt-terracotta)', fontWeight: 600 }}
                            title="ออกรหัสจริงบนล็อก TTLock (ล็อกสุ่มรหัสให้) · กดซ้ำ = ยกเลิกรหัสเดิมแล้วออกใหม่">
                            {genningCode ? '⏳ กำลังสร้าง…' : '🔑 TTLock'}
                          </button>
                          {/* The lock has WiFi, so the code in the box above can
                              be pushed to it as-is — no walking to the door. */}
                          <button type="button" onClick={() => genDoorCode(startVal, endVal, edit.door_code)}
                            disabled={genningCode || edit.door_code.replace(/\D/g, '').length < 4}
                            style={{ ...btnGhost, whiteSpace: 'nowrap', flexShrink: 0, fontWeight: 600 }}
                            title="ตั้งรหัสที่พิมพ์ไว้ในช่องด้านบนลงบนล็อกจริง (4–9 หลัก) — ใช้เมื่ออยากกำหนดเลขเอง เช่น 4 ตัวท้ายเบอร์ลูกค้า">
                            📲 ตั้งรหัสนี้บนล็อก
                          </button>
                        </div>
                        {genMsg ? (
                          <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.5, marginTop: 7, whiteSpace: 'pre-wrap', color: genMsg.ok ? '#15803D' : '#B91C1C' }}>{genMsg.text}</div>
                        ) : (
                          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 5 }}>
                            ระบบจะปัดเป็นชั่วโมงเต็มโดยอัตโนมัติ (ข้อกำหนดของ TTLock)
                          </div>
                        )}
                      </div>
                    )
                  })()}
                </FormRow>
                {/* Normally these arrive from the guest's own check-in form.
                    This is for the ones that never go through it — a walk-in,
                    or somebody who phones the desk and reads out a plate.
                    One line, commas between cars, because that is how it gets
                    said down a phone; the order is the bay order, so the first
                    one is the car in the space that comes with the stay. */}
                <FormRow label="Vehicle plates (first = included space, comma separated)">
                  <input style={input} value={edit.vehicle_plates}
                    onChange={e => setEdit({ ...edit, vehicle_plates: e.target.value })}
                    placeholder="กข 1234 สงขลา, ฮล 8899 กรุงเทพมหานคร" />
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 5 }}>
                    เว้นว่าง = ไม่ได้นำรถมา · คันแรกคือคันที่ใช้ที่จอดที่มีให้ คันถัดไปคือที่จอดเพิ่ม
                  </div>
                </FormRow>
                <FormRow label="Internal notes (not shown to guest)">
                  <textarea rows={3} style={{ ...input, resize: 'vertical', fontFamily: 'inherit' }} value={edit.internal_notes} onChange={e => setEdit({ ...edit, internal_notes: e.target.value })} />
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em', marginTop: 14, marginBottom: 6 }}>Special requests</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    {SPECIAL_REQUESTS.map(r => {
                      const on = edit.special_requests.includes(r.key)
                      return (
                        <button key={r.key} type="button" title={r.who}
                          onClick={() => setEdit({ ...edit, special_requests: on
                            ? edit.special_requests.filter(x => x !== r.key)
                            : [...edit.special_requests, r.key] })}
                          style={{
                            padding: '7px 13px', borderRadius: 999, cursor: 'pointer',
                            fontSize: 'var(--fs-caption)', fontWeight: 700, fontFamily: 'inherit',
                            background: on ? r.color : 'var(--mt-card)',
                            color: on ? '#fff' : 'var(--mt-muted)',
                            border: `1px solid ${on ? r.color : 'var(--mt-line)'}`,
                          }}>
                          {on ? '✓ ' : ''}{r.label}
                        </button>
                      )
                    })}
                  </div>
                </FormRow>
              </FormGrid>
            </Card>

            {/* What the guest has actually been sent. A failed send is the row
                worth having: without it, "no email" and "email refused" look
                identical from this screen. */}
            <Card>
              <CardHeader title="📧 อีเมลที่ส่งถึงลูกค้า" />
              {emails.length === 0 ? (
                <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>
                  ยังไม่มีอีเมลที่ส่งออกสำหรับการจองนี้
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* The whole row opens the email. A separate link under it
                      asked the reader to find a second target for the thing the
                      row is already about — and rows with nothing stored stay
                      clickable on purpose, because "why can I open that one and
                      not this one" is a worse question than a dialog that says
                      plainly that the body was never kept. */}
                  {emails.map((m, i) => {
                    const st = EMAIL_STATUS[m.status] ?? EMAIL_STATUS.skipped
                    const busy = previewBusy === (m.id ?? '')
                    return (
                      <button
                        key={m.id ?? i}
                        onClick={() => m.id && openEmail(m)}
                        disabled={!m.id || busy}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                          width: '100%', textAlign: 'left', font: 'inherit',
                          padding: '9px 12px', borderRadius: 10, background: 'var(--mt-bg-2)',
                          border: '1px solid var(--mt-line)',
                          cursor: m.id ? 'pointer' : 'default',
                          opacity: busy ? 0.6 : 1,
                        }}>
                        <span style={{
                          fontSize: 'var(--fs-caption)', fontWeight: 700, padding: '3px 9px', borderRadius: 999,
                          background: st.bg, color: st.fg, whiteSpace: 'nowrap',
                        }}>{st.label}</span>
                        <span style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{EMAIL_KIND[m.kind] ?? m.kind}</span>
                        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{m.to_email ?? '—'}</span>
                        <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', whiteSpace: 'nowrap' }}>
                          {new Date(m.created_at).toLocaleString('th-TH', {
                            timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short',
                            hour: '2-digit', minute: '2-digit',
                          })}
                          {m.sent_by ? ` · ${m.sent_by}` : ' · ระบบส่งอัตโนมัติ'}
                        </span>
                        {/* An eye, not two words. At the end of a row of grey
                            metadata a coloured phrase reads as more metadata;
                            a round outlined icon is the one thing on the line
                            that looks pressable. A span, not a button — one
                            cannot nest inside the other, and the row is what
                            takes the click. */}
                        <span
                          title="ดูอีเมลที่ส่ง"
                          style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: 30, height: 30, borderRadius: 999, flexShrink: 0,
                            border: '1px solid var(--mt-terracotta)',
                            background: busy ? 'var(--mt-terracotta)' : 'var(--mt-card)',
                            color: busy ? '#fff' : 'var(--mt-terracotta)',
                          }}>
                          {busy ? (
                            <span style={{ fontSize: 'var(--fs-body)', lineHeight: 1 }}>…</span>
                          ) : (
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
                              stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M1.8 12S5.6 5 12 5s10.2 7 10.2 7-3.8 7-10.2 7S1.8 12 1.8 12Z" />
                              <circle cx="12" cy="12" r="2.9" />
                            </svg>
                          )}
                        </span>
                        {m.error && (
                          <div style={{ flexBasis: '100%', fontSize: 'var(--fs-caption)', color: '#B91C1C' }}>{m.error}</div>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </Card>

            {/* WhatsApp guest scripts — no API connected; copy + paste into your own
                WhatsApp app and send manually. Hatyai-only (the scripts are branded). */}
            {/hatyai/i.test(booking.properties?.name || '') && (
              <Card>
                <CardHeader title="📱 WhatsApp messages" />
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 12, marginTop: -6 }}>
                  ยังไม่ได้เชื่อม WhatsApp API — กด Copy แล้วไปวางส่งในแอป WhatsApp ของคุณเอง
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {buildHatyaiWhatsappMessages({
                    guestName: booking.guests?.full_name,
                    checkinLink: shareUrl,
                    bookingSource: booking.booking_source,
                    stayPassUrl: passUrl,
                    // Written by the check-in form itself, so the Stay Pass
                    // message goes out in the language the guest just chose.
                    lang: booking.lang,
                  }).map(m => {
                    const link = waLink(booking.guests?.phone, m.text)
                    return (
                    <div key={m.key} style={{ border: '1px solid var(--mt-line)', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{m.label}</div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button type="button" style={{ ...btnGhost, whiteSpace: 'nowrap' }}
                            onClick={() => { navigator.clipboard.writeText(m.text); showToast('✓ คัดลอกข้อความแล้ว — ไปวางใน WhatsApp') }}>
                            📋 Copy
                          </button>
                          {link ? (
                            <a href={link} target="_blank" rel="noopener noreferrer"
                              style={{ ...btnGhost, whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', background: '#25D366', color: '#fff', borderColor: '#25D366' }}>
                              💬 Open
                            </a>
                          ) : (
                            <span title="ไม่มีเบอร์โทรของแขกในระบบ"
                              style={{ ...btnGhost, whiteSpace: 'nowrap', opacity: .45, cursor: 'not-allowed' }}>
                              💬 Open
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', whiteSpace: 'pre-wrap', maxHeight: 90, overflow: 'auto', lineHeight: 1.5 }}>
                        {m.text}
                      </div>
                    </div>
                    )
                  })}
                </div>
              </Card>
            )}

            {/* The same copy-and-send card for the hostel. A different building
                and a different kind of stay, so the script differs: Hat Yai is a
                whole house whose guest leaves it empty, Thung Sao is a dorm
                where the bed is numbered and shared with strangers. */}
            {isThungsao && (
              <Card>
                <CardHeader title="📱 WhatsApp messages" />
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 12, marginTop: -6 }}>
                  ยังไม่ได้เชื่อม WhatsApp API — กด Copy แล้วไปวางส่งในแอป WhatsApp ของคุณเอง
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {buildThungsaoWhatsappMessages({
                    guestName: booking.guests?.full_name,
                    bedLabel: booking.bed_id
                      ? booking.rooms?.beds?.find(b => b.id === booking.bed_id)?.bed_code ?? null
                      : booking.rooms?.room_number ?? null,
                    // The key box is numbered after the bed — that is the rule
                    // the boxes are physically labelled by.
                    keyBoxNumber: booking.bed_id
                      ? booking.rooms?.beds?.find(b => b.id === booking.bed_id)?.bed_code ?? null
                      : booking.rooms?.room_number ?? null,
                    stayPassUrl: passUrl,
                    checkOutDate: booking.check_out_date,
                    checkOutTime: booking.properties?.check_out_time ?? null,
                  }).map(m => {
                    const link = waLink(booking.guests?.phone, m.text)
                    return (
                    <div key={m.key} style={{ border: '1px solid var(--mt-line)', borderRadius: 10, padding: '10px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>{m.label}</div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button type="button" style={{ ...btnGhost, whiteSpace: 'nowrap' }}
                            onClick={() => { navigator.clipboard.writeText(m.text); showToast('✓ คัดลอกข้อความแล้ว — ไปวางใน WhatsApp') }}>
                            📋 Copy
                          </button>
                          {link ? (
                            <a href={link} target="_blank" rel="noopener noreferrer"
                              style={{ ...btnGhost, whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', background: '#25D366', color: '#fff', borderColor: '#25D366' }}>
                              💬 Open
                            </a>
                          ) : (
                            <span title="ไม่มีเบอร์โทรของแขกในระบบ"
                              style={{ ...btnGhost, whiteSpace: 'nowrap', opacity: .45, cursor: 'not-allowed' }}>
                              💬 Open
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', whiteSpace: 'pre-wrap', maxHeight: 90, overflow: 'auto', lineHeight: 1.5 }}>
                        {m.text}
                      </div>
                    </div>
                    )
                  })}
                </div>
              </Card>
            )}

            <button className="mt-btn" onClick={save} disabled={saving} style={{ alignSelf: 'flex-start', minWidth: 140 }}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>

          {/* RIGHT — Summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Card>
              <CardHeader title="Stay summary" />
              {booking.booked_at && (
                <SummaryRow label="Booked on" value={fmtDate(booking.booked_at)} />
              )}
              <SummaryRow label="Check-in"  value={fmtDate(booking.check_in_date)} />
              {/* The moment the guest actually arrived. Shown whenever we have
                  it, because "booked for the 16th" and "let themselves in on the
                  15th" are both true and only one of them used to be on screen —
                  which made a guest notice timestamped before the booked arrival
                  look like corrupt data rather than an early check-in. */}
              {booking.actual_check_in_at && (
                <SummaryRow label="เช็คอินจริง" mono
                  tone={dayOffset(booking.actual_check_in_at, booking.check_in_date) !== 0 ? 'warning' : undefined}
                  value={<>
                    {fmtDateTime(booking.actual_check_in_at)}
                    {offsetNote(dayOffset(booking.actual_check_in_at, booking.check_in_date)) && (
                      <span style={{ marginLeft: 7, fontSize: 'var(--fs-caption)', fontWeight: 600, color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                        {offsetNote(dayOffset(booking.actual_check_in_at, booking.check_in_date))}
                      </span>
                    )}
                  </>} />
              )}
              <SummaryRow label="Check-out" value={fmtDate(booking.check_out_date)} />
              {booking.actual_check_out_at && (
                <SummaryRow label="เช็คเอาต์จริง" mono
                  tone={dayOffset(booking.actual_check_out_at, booking.check_out_date) !== 0 ? 'warning' : undefined}
                  value={<>
                    {fmtDateTime(booking.actual_check_out_at)}
                    {offsetNote(dayOffset(booking.actual_check_out_at, booking.check_out_date)) && (
                      <span style={{ marginLeft: 7, fontSize: 'var(--fs-caption)', fontWeight: 600, color: '#B45309', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>
                        {offsetNote(dayOffset(booking.actual_check_out_at, booking.check_out_date))}
                      </span>
                    )}
                  </>} />
              )}
              <SummaryRow label="Nights"    value={String(booking.nights ?? '—')} mono />
              {booking.booked_at && (() => {
                const ba = new Date(booking.booked_at + 'T00:00:00Z').getTime()
                const ci = new Date(booking.check_in_date + 'T00:00:00Z').getTime()
                const w = Math.round((ci - ba) / 86_400_000)
                return <SummaryRow label="Book window" value={w === 0 ? 'Same day' : `${w} days ahead`} mono />
              })()}
              <SummaryRow label="Guests"    value={String(booking.num_guests)} mono />
              {/* The one line staff came to this page to read. The same tag
                  is in the header now — see RoomBedTag — so nobody has to
                  scroll here to find out which bunk, or to move it. */}
              <SummaryRow label={booking.bed_id ? 'Room / bed' : 'Room'}
                value={<RoomBedTag booking={booking} onMove={() => setMoveOpen(true)} />} mono />
              <SummaryRow label="Type"      value={(booking.room_type ?? booking.rooms?.type ?? '—').replace('_', ' ')} />
              {/* Bay order: the first plate is the car in the space that comes
                  with the stay, the rest were paid for. What was charged is in
                  the notes, because that is a sentence, not a field. */}
              <SummaryRow label="Vehicles" last mono
                value={(() => {
                  const plates = cleanPlates(booking.vehicle_plates)
                  if (!plates.length) return '—'
                  return (
                    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 2, alignItems: 'flex-end' }}>
                      {plates.map((p, i) => (
                        <span key={i}>
                          {p}
                          <span style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', marginInlineStart: 6 }}>
                            {i === 0 ? 'included' : 'extra'}
                          </span>
                        </span>
                      ))}
                    </span>
                  )
                })()} />
            </Card>

            <Card>
              <CardHeader title="Payment" />
              <SummaryRow label="Total"    value={fmtMoney(booking.total_amount)} mono large />
              <SummaryRow label="Received" value={fmtMoney(booking.paid_amount)} mono large />
              {balance > 0 && (
                <SummaryRow label="Balance" value={fmtMoney(balance)} mono large tone="warning" />
              )}
              <SummaryRow label="Status"  value={PAYMENT_LABELS[booking.payment_status] ?? booking.payment_status} mono last />

              {/* "paid" on its own doesn't say how. Beam links, cash and bank
                  transfers all land here so staff can see it at a glance. */}
              {paySources.length > 0 && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--mt-line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>Paid via</div>
                  {paySources.map((ps, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, padding: '9px 11px', background: 'var(--mt-bg-2)', borderRadius: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {ps.via === 'beam' && <span style={{ fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '1px 6px', borderRadius: 5, background: '#0E7490', color: '#fff', letterSpacing: '.04em' }}>ONLINE</span>}
                          {ps.label}
                        </div>
                        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', marginTop: 3, wordBreak: 'break-all' }}>
                          {ps.at ? fmtDateTime(ps.at) : '—'}{ps.ref ? ` · ${ps.ref}` : ''}{ps.note ? ` · ${ps.note}` : ''}
                        </div>
                      </div>
                      <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-small)', flexShrink: 0 }}>{fmtMoney(ps.amount)}</div>
                    </div>
                  ))}
                </div>
              )}

              <button className="mt-btn" style={{ width: '100%', marginTop: 12, background: 'var(--mt-terracotta)', color: '#fff', border: 'none' }}
                onClick={() => setCashierOpen(true)}>
                🧾 รับชำระ / ตัดจ่ายที่ Cashier
              </button>
            </Card>

            <BookingTaxInvoices bookingId={params.id as string}
              wrap={content => <Card><CardHeader title="ใบกำกับภาษี" />{content}</Card>} />


            {/* Travel Agent panel — only show when TA booking */}
            {booking.agents && (
              <Card>
                <CardHeader title="Travel agent" />
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontWeight: 600, fontSize: 'var(--fs-body)' }}>{booking.agents.name}</div>
                  {booking.agents.company_name && <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{booking.agents.company_name}</div>}
                </div>
                {booking.agents.contact_person && (
                  <SummaryRow label="Contact" value={booking.agents.contact_person} />
                )}
                {booking.agents.phone && (
                  <SummaryRow label="Phone" value={booking.agents.phone} mono />
                )}
                {booking.agents.email && (
                  <SummaryRow label="Email" value={booking.agents.email} mono />
                )}
                <SummaryRow label="Voucher" value={booking.agent_voucher_number ?? '—'} mono />
                <SummaryRow label="Commission rate" value={`${Number(booking.agents.commission_rate ?? 0).toFixed(1)}%`} mono />
                {booking.agent_commission_amount != null && (
                  <SummaryRow label="Commission" value={fmtMoney(Number(booking.agent_commission_amount))} mono />
                )}
                {booking.agent_commission_amount != null && (
                  <SummaryRow label="Net to hotel"
                    value={fmtMoney(Number(booking.total_amount) - Number(booking.agent_commission_amount))}
                    mono large />
                )}
                <SummaryRow label="Payment terms" value={booking.agents.payment_terms ?? '—'} last />
              </Card>
            )}

            {booking.ical_uid && (
              <Card>
                <CardHeader title="iCal source" />
                <div style={{ fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', color: 'var(--mt-muted)', wordBreak: 'break-all', lineHeight: 1.5 }}>
                  {booking.ical_uid}
                </div>
              </Card>
            )}
          </div>
        </div>

        {toast && (
          <div style={{
            position: 'fixed', bottom: 20, right: 20, padding: '10px 16px',
            background: 'var(--mt-ink)', color: '#fff', borderRadius: 8, fontSize: 'var(--fs-small)',
            boxShadow: '0 4px 14px rgba(0,0,0,.15)', zIndex: 60,
          }}>{toast}</div>
        )}

        {/* Cancel modal */}
        {cancelOpen && (
          <CancelBookingModal
            bookingRef={booking.booking_ref}
            onClose={() => setCancelOpen(false)}
            onConfirm={confirmCancel}
          />
        )}

        {refundOpen && (
          <RefundModal bookingId={booking.id} bookingRef={booking.booking_ref}
            cancelled={booking.status === 'cancelled'}
            stayed={booking.status === 'checked_in' || booking.status === 'checked_out'}
            onClose={() => setRefundOpen(false)}
            onDone={async (msg) => { setRefundOpen(false); showToast(msg); await load() }} />
        )}

        {/* Delete confirmation (2-step, prevents misclicks) */}
        {deleteOpen && (
          <div className="mt-dialog"
            onClick={() => !deleting && setDeleteOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          >
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 24, maxWidth: 420, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
              <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--mt-ink)', marginBottom: 10 }}>ลบการจองถาวร?</div>
              <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', lineHeight: 1.6, marginBottom: 8 }}>
                กำลังจะลบ <b style={{ color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)' }}>{booking.booking_ref}</b> ออกจากระบบอย่างถาวร — ข้อมูลแขก / รูป passport / การชำระเงิน จะถูกลบไปด้วย และ <b>กู้คืนไม่ได้</b>
              </div>
              <div style={{ fontSize: 'var(--fs-small)', color: '#B91C1C', marginBottom: 18 }}>ถ้าแค่อยากยกเลิกการจอง ให้ใช้ปุ่ม Cancel แทน</div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button style={btnGhost} onClick={() => setDeleteOpen(false)} disabled={deleting}>ยกเลิก</button>
                <button style={{ ...btnDanger, background: '#B91C1C', color: '#fff', border: 'none', opacity: deleting ? 0.6 : 1 }} onClick={confirmDelete} disabled={deleting}>
                  {deleting ? 'กำลังลบ…' : 'ลบถาวร'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Lightbox for passport viewing */}
        {lightbox && (
          <div onClick={() => setLightbox(null)} style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 100,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40, cursor: 'zoom-out',
          }}>
            <img src={lightbox} alt="Passport" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 8, boxShadow: '0 30px 60px rgba(0,0,0,.5)' }} />
            <button onClick={(e) => { e.stopPropagation(); setLightbox(null) }} style={{
              position: 'absolute', top: 20, right: 20, width: 40, height: 40, borderRadius: '50%',
              background: 'rgba(255,255,255,.15)', color: '#fff', border: 'none', fontSize: 'var(--fs-title)', cursor: 'pointer',
            }}>×</button>
          </div>
        )}

        {moveOpen && (
          <MoveRoomModal bookingId={booking.id}
            onClose={() => setMoveOpen(false)}
            onMoved={(msg) => { setMoveOpen(false); setToast(msg); setMoveNoticeLater(false); void load() }} />
        )}

        {moveNotice && !moveNoticeLater && !moveOpen && (
          <MoveNoticePopup notice={moveNotice} busy={moveNoticeBusy || sendingCheckin}
            onEmail={async (lang) => {
              await sendCheckinEmail(lang, { confirmed: true })
            }}
            onToldOtherwise={async () => {
              setMoveNoticeBusy(true)
              try {
                const r = await fetch(`/api/admin/bookings/${booking.id}/move-notified`, { method: 'POST' })
                if (!r.ok) { showToast('✗ บันทึกไม่สำเร็จ'); return }
                showToast('✓ บันทึกแล้วว่าแจ้งลูกค้าเรื่องย้ายห้อง/เตียงแล้ว')
                await load()
              } finally { setMoveNoticeBusy(false) }
            }}
            onLater={() => setMoveNoticeLater(true)} />
        )}

        {/* The same folio the Cashier page shows — the component is shared, so
            a charge means one thing wherever it is taken. Reloading on change
            is what keeps the Payment card behind it honest: settling a balance
            moves payment_status, and this page is still on screen to show it. */}
        {cashierOpen && (
          <CashierModal bookingId={booking.id}
            onClose={() => setCashierOpen(false)}
            onChanged={() => void load()} />
        )}
      </div>

      {/* Responsive grid CSS */}
      <style jsx>{`
        :global(.booking-detail-grid) {
          display: grid;
          grid-template-columns: minmax(0, 1.4fr) minmax(280px, 1fr);
          gap: 20px;
        }
        @media (max-width: 1100px) {
          :global(.booking-detail-grid) {
            /* minmax(0, 1fr), not 1fr: a plain 1fr is minmax(auto, 1fr) and the
               column inflates to its content's min-content width — here 548px
               inside a 375px screen, pushing every card off the right edge. */
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>
    </>
  )
}

// ─── Reusable bits ────────────────────────────────────────────────────

/**
 * Which bed, or which door — and the button that changes it.
 *
 * This used to live only in the summary card, roughly two thousand pixels
 * down the page. It is the thing reception looks up most often ("which bunk
 * is this one in?") and the thing they most often need to change at the desk,
 * so it now sits in the header too, next to the reference.
 *
 * `room_number` holds whatever was typed for the OTA listing — "Double Room
 * with Private Bathroom" — while the number staff and housekeeping actually
 * say out loud lives in `key_box_number`, because that is what the key boxes
 * are labelled with. Either is accepted; the prose name drops to the caption
 * when there is a number to lead with.
 */
function RoomBedTag({ booking, onMove, compact }: {
  booking: Booking
  onMove: () => void
  /** Header variant: left-aligned, smaller figure, sits under the ref. */
  compact?: boolean
}) {
  const room = booking.rooms?.room_number ?? '—'
  const bedCode = booking.bed_id ? booking.rooms?.beds?.find(b => b.id === booking.bed_id)?.bed_code ?? null : null
  const roomNum = booking.rooms?.key_box_number?.trim()
    || (/^\d+[A-Za-z]?$/.test(room) ? room : null)
  const big = bedCode ?? roomNum
  const caption = bedCode ? room : (roomNum && roomNum !== room ? room : null)

  const eyebrow: React.CSSProperties = {
    fontFamily: 'var(--ff-sans)', fontSize: 'var(--fs-caption)', fontWeight: 700,
    letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--mt-muted)',
  }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
      justifyContent: compact ? 'flex-start' : 'flex-end',
    }}>
      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: compact ? 'flex-start' : 'flex-end', gap: 2 }}>
        {big ? (
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6 }}>
            <span style={eyebrow}>{bedCode ? 'เตียง' : 'ห้อง'}</span>
            <span style={{
              fontSize: compact ? 'var(--fs-display-sm)' : 'var(--fs-display-md)',
              fontWeight: 800, lineHeight: 1, letterSpacing: '.01em', color: 'var(--mt-terracotta)',
            }}>{big}</span>
          </span>
        ) : (
          <span style={{ fontFamily: 'var(--ff-sans)', fontSize: 'var(--fs-heading)', fontWeight: 700, lineHeight: 1.25, color: 'var(--mt-terracotta)' }}>{roomLabel(room, 'th')}</span>
        )}
        {caption && (
          <span style={{ fontFamily: 'var(--ff-sans)', fontSize: 'var(--fs-caption)', fontWeight: 400, color: 'var(--mt-muted)', lineHeight: 1.35 }}>{caption}</span>
        )}
      </span>
      <button onClick={onMove}
        title={bedCode ? 'ย้ายเตียง' : 'ย้ายห้อง'}
        style={{ background: 'none', border: '1px solid var(--mt-line)', borderRadius: 7, cursor: 'pointer', fontSize: 'var(--fs-caption)', padding: '3px 8px', color: 'var(--mt-terracotta)', fontFamily: 'inherit', flexShrink: 0 }}>
        {bedCode ? 'เปลี่ยนเตียง' : 'เปลี่ยนห้อง'}
      </button>
    </span>
  )
}

interface LookupGuest {
  id: string
  full_name: string
  phone: string | null
  email: string | null
  nationality: string | null
  passport_number: string | null
  is_vip?: boolean
  stays: number
  lastStay: string | null
  registration?: { id: string; full_name: string | null; has_photo: boolean } | null
  sameAs?: SameAs[]
}

/**
 * Find a guest already on file and copy their contact details onto this
 * booking.
 *
 * /api/admin/guests/search matches name, phone, email and passport number,
 * and fills blanks on the guest record from their newest registration card —
 * so a guest whose nationality was only ever captured at check-in still comes
 * back with it. It was built for the new-booking screen and nothing else used
 * it; the desk needed the same thing here, on a booking that already exists.
 *
 * Picking never overwrites: whatever is already on the booking wins, so this
 * fills the gaps on a half-complete OTA booking without losing the email the
 * channel supplied and sends confirmations to. The line underneath says which
 * fields were taken and which were left alone, because a pick that silently
 * changed nothing would read as broken.
 */
function GuestLookup({ onPick }: {
  /** `report` says which fields were filled and which were left as typed. */
  onPick: (g: LookupGuest, report: (filled: string[], kept: string[]) => void) => void
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<LookupGuest[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const needle = q.trim()
    if (needle.length < 2) { setHits(null); setBusy(false); return }
    setBusy(true)
    // Debounced: the desk types a whole surname, and one request per keystroke
    // searches the whole book eight times for nothing.
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/guests/search?q=${encodeURIComponent(needle)}`)
        const j = await r.json()
        setHits(j.guests ?? [])
      } catch { setHits([]) } finally { setBusy(false) }
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div style={{ marginBottom: 16 }}>
      <input
        style={{ ...input, width: '100%' }}
        value={q}
        onChange={e => setQ(e.target.value)}
        placeholder="🔍 ค้นแขกเดิม — ชื่อ / โทร / อีเมล / เลขพาสปอร์ต"
      />
      {q.trim().length >= 2 && (
        <div style={{ marginTop: 6, border: '1px solid var(--mt-line)', borderRadius: 9, background: 'var(--mt-bg)', maxHeight: 260, overflowY: 'auto' }}>
          {busy && !hits ? (
            <div style={{ padding: '10px 12px', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>กำลังค้น…</div>
          ) : !hits?.length ? (
            <div style={{ padding: '10px 12px', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>ไม่พบแขกที่ตรงกับ “{q.trim()}”</div>
          ) : hits.map(g => (
            <button key={g.id} type="button"
              onClick={() => {
                onPick(g, (filled, kept) => setNote(
                  filled.length
                    ? `เติมแล้ว: ${filled.join(', ')}${kept.length ? ` · ไม่ทับของเดิม: ${kept.join(', ')}` : ''}`
                    : `ไม่มีช่องว่างให้เติม — ของเดิมถูกเก็บไว้ทั้งหมด${kept.length ? ` (${kept.join(', ')})` : ''}`,
                ))
                setQ(''); setHits(null)
              }}
              style={{
                display: 'block', width: '100%', textAlign: 'left', background: 'none',
                border: 'none', borderBottom: '1px solid var(--mt-line)', cursor: 'pointer',
                padding: '9px 12px', fontFamily: 'inherit', color: 'var(--mt-ink)',
              }}>
              <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>
                {g.full_name}{g.is_vip && <span style={{ marginLeft: 6, fontSize: 'var(--fs-micro)', color: 'var(--mt-terracotta)' }}>VIP</span>}
              </div>
              <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2 }}>
                {[g.phone, g.email, g.nationality].filter(Boolean).join(' · ') || 'ไม่มีข้อมูลติดต่อ'}
              </div>
              <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', marginTop: 2 }}>
                {g.stays > 0 ? `เคยพัก ${g.stays} ครั้ง${g.lastStay ? ` · ล่าสุด ${g.lastStay}` : ''}` : 'ยังไม่เคยเข้าพัก'}
              </div>
              <LikelySame sameAs={g.sameAs} />
            </button>
          ))}
        </div>
      )}
      {note && (
        <div style={{ marginTop: 6, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.5 }}>
          {note} · <button type="button" onClick={() => setNote(null)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--mt-terracotta)', fontFamily: 'inherit', fontSize: 'inherit' }}>ปิด</button>
        </div>
      )}
    </div>
  )
}

/**
 * Where the door code stands with the lock, as a fact that survives a reload.
 *
 * Three states, and the page used to show only one of them:
 *
 *   on the lock      ttlock_passcode_id is set. The lock is the authority here
 *                    and the id is the receipt — it is also what staff search
 *                    for in the TTLock app, so it is printed rather than
 *                    merely implied.
 *   expired          programmed, but its window has closed. The passcode no
 *                    longer opens anything, which looks identical to "never
 *                    set" when a guest rings up, so it gets its own line.
 *   not on the lock  a code typed by a human, or left behind by an issue that
 *                    failed. The guest has digits that open nothing.
 *
 * Before this, success lived in `genMsg` — component state, wiped on
 * navigation — so the only lasting signal was the warning. A code that WAS
 * programmed produced silence, which reads the same as not having looked.
 */
/**
 * TTLock's own record number for the passcode — what we quote back to delete
 * it from the lock at check-out. It was printed as "passcode #130066034" right
 * under the door code, and read as a second code that disagreed with the
 * first. It opens nothing, so it says what it is and that it is not the code.
 */
function TtlockRef({ id }: { id: string | number | null | undefined }) {
  if (id == null || id === '') return null
  return (
    <span style={{ display: 'block', marginTop: 4, opacity: .7, fontSize: 'var(--fs-caption)' }}>
      เลขอ้างอิงในระบบ TTLock <span style={{ fontFamily: 'var(--ff-mono)' }}>#{String(id)}</span> · ไม่ใช่รหัสประตู
    </span>
  )
}

function TTLockStatus({ booking }: { booking: Booking }) {
  const onLock = !!booking.ttlock_passcode_id
  const expiresAt = booking.door_pin_expires_at ? new Date(booking.door_pin_expires_at) : null
  const expired = onLock && !!expiresAt && expiresAt.getTime() < Date.now()

  const box = (bg: string, border: string, fg: string, children: React.ReactNode) => (
    <div style={{
      marginTop: 8, padding: '9px 11px', borderRadius: 8, background: bg, border: `1px solid ${border}`,
      fontSize: 'var(--fs-caption)', color: fg, lineHeight: 1.6,
    }}>{children}</div>
  )
  const until = expiresAt
    ? expiresAt.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
    : null

  if (!onLock) {
    return box('#FFFBEB', '#FDE68A', '#92400E', <>
      ⚠ รหัสนี้ <b>ยังไม่ได้อยู่บนล็อก TTLock</b> — ต้องตั้ง Custom Passcode ในแอป TTLock เอง (ต้องอยู่ใกล้ล็อก) หรือกด 🔑 TTLock ด้านล่างเพื่อให้ระบบออกรหัสใหม่ (รหัสจะเปลี่ยน · ต้องแจ้งลูกค้า)
    </>)
  }
  if (expired) {
    return box('#FEF2F2', '#FECACA', '#B91C1C', <>
      ⛔ รหัสนี้ <b>หมดอายุแล้ว</b>{until ? ` เมื่อ ${until} น.` : ''} — เคยตั้งบนล็อกไว้แล้วแต่ใช้เปิดไม่ได้อีก ถ้าลูกค้าต่อคืนหรือกลับเข้าห้อง ต้องขยายช่วงเวลาด้านล่างแล้วกด 🔑 TTLock ใหม่
      <TtlockRef id={booking.ttlock_passcode_id} />
    </>)
  }
  return box('#F0FDF4', '#BBF7D0', '#15803D', <>
    ✓ รหัสนี้ <b>ตั้งบนล็อก TTLock เรียบร้อยแล้ว</b>{until ? ` · ใช้ได้ถึง ${until} น.` : ''}
    <TtlockRef id={booking.ttlock_passcode_id} />
  </>)
}

/**
 * Who is travelling with this booking, and the desk's override on it.
 *
 * Reading the party is cheap and the answer is often "nobody", so this loads
 * itself and renders nothing at all when the booking is alone and no migration
 * is missing — a line saying "not in a group" on nine bookings out of ten is
 * noise on a page that already has plenty.
 *
 * It distinguishes a party the RULE guessed from one STAFF set, because only
 * one of those is safe to trust without looking: the guess pairs on an OTA
 * name and a night, which is right far more often than not, and wrong loudly
 * when it is wrong. Someone who can see which it is can correct it.
 */
function PartyBlock({ bookingId }: { bookingId: string }) {
  type Member = { id: string; ref: string; guest: string | null; is_me: boolean; status: string }
  const [members, setMembers] = useState<Member[]>([])
  const [source, setSource] = useState<'staff' | 'auto' | 'alone' | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const [linking, setLinking] = useState(false)
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/bookings/${bookingId}/party`)
    if (r.status === 503) { setNeedsMigration(true); return }
    const j = await r.json().catch(() => ({}))
    if (r.ok) { setMembers(j.members ?? []); setSource(j.source ?? null) }
  }, [bookingId])
  useEffect(() => { load() }, [load])

  async function act(method: 'POST' | 'DELETE', body?: unknown) {
    setBusy(true); setMsg(null)
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/party`, {
        method, headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setMsg(j.error ?? 'ไม่สำเร็จ'); return }
      setMembers(j.members ?? []); setSource(j.source ?? null)
      setRef(''); setLinking(false)
    } catch { setMsg('เชื่อมต่อไม่สำเร็จ') } finally { setBusy(false) }
  }

  if (needsMigration) return null
  const others = members.filter(m => !m.is_me)
  if (!others.length && !linking) {
    return (
      <div style={{ marginTop: 10 }}>
        <button type="button" onClick={() => setLinking(true)} style={{ ...btnGhost, fontSize: 'var(--fs-caption)' }}>
          + จับเป็นกลุ่มเดียวกับการจองอื่น
        </button>
      </div>
    )
  }

  return (
    <div style={{
      marginTop: 10, padding: '10px 12px', borderRadius: 10,
      background: 'var(--mt-bg-2)', border: '1px solid var(--mt-line)',
    }}>
      {!!others.length && (<>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 6 }}>
          👥 มาด้วยกัน {members.length} การจอง{' '}
          {source === 'staff'
            ? <b style={{ color: 'var(--mt-ink)' }}>· เจ้าหน้าที่กำหนดเอง</b>
            : <span>· ระบบจับให้จากชื่อ/เลขการจอง</span>}
        </div>
        <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.8 }}>
          {others.map(m => (
            <div key={m.id}>
              <a href={`/admin/bookings/${m.id}`} style={{ fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{m.ref}</a>
              {m.guest ? ` · ${m.guest}` : ''}
            </div>
          ))}
        </div>
        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', marginTop: 6, lineHeight: 1.6 }}>
          บัตรเข้าพักของแขกจะแสดงรหัสกล่องกุญแจของทุกห้องในกลุ่มนี้
        </div>
      </>)}

      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: others.length ? 9 : 0 }}>
        {linking ? (<>
          <input value={ref} onChange={e => setRef(e.target.value)} placeholder={`${BOOKING_REF_PREFIX}00821`}
            style={{ ...input, flex: 1, minWidth: 130, fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-caption)' }} />
          <button type="button" disabled={busy || !ref.trim()} onClick={() => act('POST', { ref })}
            style={{ ...btnGhost, fontSize: 'var(--fs-caption)', fontWeight: 600 }}>
            {busy ? '…' : 'เพิ่มเข้ากลุ่ม'}
          </button>
          <button type="button" onClick={() => { setLinking(false); setRef(''); setMsg(null) }}
            style={{ ...btnGhost, fontSize: 'var(--fs-caption)' }}>ยกเลิก</button>
        </>) : (<>
          <button type="button" onClick={() => setLinking(true)} style={{ ...btnGhost, fontSize: 'var(--fs-caption)' }}>
            + เพิ่มการจอง
          </button>
          {!!others.length && (
            <button type="button" disabled={busy} onClick={() => act('DELETE')}
              style={{ ...btnGhost, fontSize: 'var(--fs-caption)', color: 'var(--mt-terracotta)' }}
              title="เอาการจองนี้ออกจากกลุ่ม และกันไม่ให้ระบบจับกลับเข้าไปอีก">
              แยกออกจากกลุ่ม
            </button>
          )}
        </>)}
      </div>
      {msg && <div style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C', marginTop: 6 }}>{msg}</div>}
    </div>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="admin-card" style={{ padding: 20 }}>{children}</div>
}

function CardHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
      <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{title}</div>
      {right && <div style={{ flexShrink: 0 }}>{right}</div>}
    </div>
  )
}

function FormGrid({ children, cols = '1fr 1fr' }: { children: React.ReactNode; cols?: string }) {
  return <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: cols, gap: 14 }}>{children}</div>
}

function FormRow({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, gridColumn: full ? '1 / -1' : undefined, marginBottom: full ? 14 : 0 }}>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</span>
      {children}
    </div>
  )
}

function SummaryRow({ label, value, mono, large, last, tone }: {
  label: string; value: React.ReactNode; mono?: boolean; large?: boolean; last?: boolean; tone?: 'warning'
}) {
  return (
    <div style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: 12,
      padding: '9px 0',
      borderBottom: last ? 'none' : '1px solid var(--mt-line)',
    }}>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', flexShrink: 0 }}>{label}</div>
      <div style={{
        fontSize: large ? 15 : 13,
        fontFamily: mono ? 'var(--ff-mono)' : 'inherit',
        fontWeight: mono || large ? 600 : 400,
        textAlign: 'right',
        wordBreak: 'break-word',
        color: tone === 'warning' ? '#CA8A04' : 'var(--mt-ink)',
      }}>
        {value}
      </div>
    </div>
  )
}

function Indicator({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'warning' }) {
  return (
    <div style={{
      padding: '10px 12px',
      borderRadius: 8,
      background: 'var(--mt-bg-2)',
      border: '1px solid var(--mt-line)',
    }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.05em' }}>
        {label}
      </div>
      <div style={{
        marginTop: 4,
        fontSize: 'var(--fs-heading)',
        fontFamily: 'var(--ff-mono)',
        fontWeight: 600,
        color: tone === 'warning' ? '#B91C1C' : 'var(--mt-ink)',
      }}>
        {value}
      </div>
    </div>
  )
}

function Pill({ color, label }: { color: string; label: string }) {
  return (
    <span style={{
      padding: '3px 9px',
      borderRadius: 6,
      background: color + '20',
      color,
      fontSize: 'var(--fs-caption)',
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '.05em',
      whiteSpace: 'nowrap',
    }}>{label}</span>
  )
}

const input: React.CSSProperties = {
  padding: '9px 12px',
  border: '1px solid var(--mt-line)',
  borderRadius: 8,
  fontSize: 'var(--fs-small)',
  background: 'var(--mt-bg)',
  color: 'var(--mt-ink)',
  width: '100%',
  boxSizing: 'border-box',
}

const btnGhost: React.CSSProperties = {
  padding: '8px 14px',
  background: 'none',
  border: '1px solid var(--mt-line)',
  borderRadius: 8,
  fontSize: 'var(--fs-small)',
  cursor: 'pointer',
  color: 'var(--mt-ink)',
}

const btnDanger: React.CSSProperties = {
  ...btnGhost,
  color: '#B91C1C',
  border: '1px solid #FCA5A5',
}

// Door code = 333 + last 4 digits of the booking phone (7 chars). Blank until a
// phone number is on file.
function doorFromPhone(phone?: string | null): string {
  const d = (phone || '').replace(/\D/g, '')
  return d.length >= 4 ? '333' + d.slice(-4) : ''
}

// ─── PassportGallery ──────────────────────────────────────────────────
function PassportGallery({
  guests, expectedCount, onView, bookingRef, bookingId, onChanged, onImported,
}: {
  guests: PassportGuest[]
  expectedCount: number
  onView: (url: string) => void
  bookingRef: string
  bookingId: string
  onChanged: () => void
  /** Fired only after an import, which also touches the guest record. */
  onImported: () => void
}) {
  const uploaded = guests.filter(g => g.signed_url).length
  const complete = uploaded >= expectedCount && expectedCount > 0

  const emptyForm = { full_name: '', gender: '', nationality: '', date_of_birth: '', passport_number: '' }
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [addErr, setAddErr] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  // Which card is open for editing, and the draft while it is.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState({ full_name: '', passport_number: '', nationality: '', date_of_birth: '', gender: '' })
  const [savingEdit, setSavingEdit] = useState(false)

  // A guest who extends gets a NEW booking, and their passport was captured on
  // the last one. Re-typing it means asking for the document again, so the
  // earlier registration is offered instead — never applied automatically: a
  // name match is a guess, and a passport number on the wrong guest is a false
  // TM.30 filing.
  const [prev, setPrev] = useState<PrevGuest[] | null>(null)
  const [prevOpen, setPrevOpen] = useState(false)
  const [prevBusy, setPrevBusy] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [prevErr, setPrevErr] = useState<string | null>(null)
  // Staff looking a guest up by name, rather than taking what the booking's own
  // details suggested. Null means no search is running and the suggestions
  // below are what is on screen.
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PrevGuest[] | null>(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    if (!prevOpen) return
    const q = query.trim()
    if (q.length < 2) { setHits(null); setSearching(false); return }
    setSearching(true)
    // Typed, not submitted — but a keystroke is not a query, so it waits for
    // the hand to stop.
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/bookings/${bookingId}/passports/previous?q=${encodeURIComponent(q)}`)
        const j = await r.json().catch(() => ({}))
        if (!r.ok) { setPrevErr(j.error ?? 'Search failed'); return }
        setHits(j.candidates ?? []); setPrevErr(null)
      } catch { setPrevErr('Could not reach the server') } finally { setSearching(false) }
    }, 350)
    return () => clearTimeout(timer)
  }, [query, prevOpen, bookingId])

  /** What the panel is showing: search results when searching, else suggestions. */
  const shown = hits ?? prev

  async function openPrevious() {
    if (prevOpen) { setPrevOpen(false); return }
    setPrevOpen(true); setPrevErr(null)
    if (prev) return
    setPrevBusy(true)
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/passports/previous`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setPrevErr(j.error ?? 'Could not look up previous stays'); return }
      setPrev(j.candidates ?? [])
    } catch { setPrevErr('Could not reach the server') } finally { setPrevBusy(false) }
  }

  async function importPicked() {
    if (!picked.size) return
    setPrevBusy(true); setPrevErr(null)
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/passports/previous`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_ids: [...picked] }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setPrevErr(j.error ?? 'Import failed'); return }
      setPicked(new Set()); setPrev(null); setPrevOpen(false)
      setQuery(''); setHits(null)
      onChanged(); onImported()
    } catch { setPrevErr('Could not reach the server') } finally { setPrevBusy(false) }
  }

  function startEdit(g: PassportGuest) {
    setEditingId(g.id)
    setDraft({
      full_name: g.full_name ?? '',
      passport_number: g.passport_number ?? '',
      nationality: g.nationality ?? '',
      date_of_birth: g.date_of_birth ?? '',
      gender: (g as { gender?: string | null }).gender ?? '',
    })
  }

  async function saveEdit(id: string) {
    if (!draft.full_name.trim()) { alert('ต้องมีชื่อ-นามสกุล'); return }
    setSavingEdit(true)
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/passports?guestId=${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { alert(data.error ?? 'บันทึกไม่สำเร็จ'); return }
      setEditingId(null)
      onChanged()
    } finally { setSavingEdit(false) }
  }

  async function saveGuest() {
    if (!form.full_name.trim()) { setAddErr('Full name is required'); return }
    setSaving(true); setAddErr(null)
    try {
      const fd = new FormData()
      fd.append('full_name', form.full_name.trim())
      if (form.gender) fd.append('gender', form.gender)
      if (form.nationality.trim()) fd.append('nationality', form.nationality.trim())
      if (form.date_of_birth) fd.append('date_of_birth', form.date_of_birth)
      if (form.passport_number.trim()) fd.append('passport_number', form.passport_number.trim())
      if (file) {
        // Vercel drops a request body over 4.5 MB before the route runs, and a
        // phone photo clears that on its own. See lib/photo-shrink.
        const blob = await shrinkForUpload(file)
        if (tooBig(blob)) { setAddErr('ไฟล์ใหญ่เกินไป (เกิน 4 MB)'); setSaving(false); return }
        fd.append('file', blob, file.name)
      }
      const res = await fetch(`/api/admin/bookings/${bookingId}/passports`, { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setAddErr(data.error ?? 'Failed to add guest'); setSaving(false); return }
      setForm(emptyForm); setFile(null); setAdding(false); setSaving(false)
      onChanged()
    } catch { setAddErr('Network error'); setSaving(false) }
  }

  async function removeGuest(id: string, name: string) {
    if (!confirm(`Remove ${name || 'this guest'} from this booking?`)) return
    setRemovingId(id)
    try {
      const res = await fetch(`/api/admin/bookings/${bookingId}/passports?guestId=${id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { alert(data.error ?? 'Failed to remove guest') }
      else onChanged()
    } finally { setRemovingId(null) }
  }

  async function downloadOne(url: string, filename: string) {
    // The installed app cannot come back from a download: open it in a tab.
    if (isStandalone()) { openInNewTab(url); return }
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = filename
      a.click()
      URL.revokeObjectURL(a.href)
    } catch { window.open(url, '_blank') }
  }

  async function downloadAll() {
    for (const g of guests) {
      if (!g.signed_url) continue
      const ext = (g.signed_url.split('?')[0].split('.').pop() ?? 'jpg').toLowerCase()
      const safeName = g.full_name.replace(/[^a-zA-Z0-9_\- ]/g, '_').trim() || `guest-${g.guest_index}`
      await downloadOne(g.signed_url, `${bookingRef}-${g.guest_index}-${safeName}.${ext}`)
      await new Promise(r => setTimeout(r, 300))
    }
  }

  return (
    <Card>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
            Passport photos · TM.30
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 4 }}>
            {uploaded} / {expectedCount} uploaded
            {complete && <span style={{ color: '#16A34A', marginLeft: 8 }}>✓ Ready for TM.30</span>}
            {!complete && expectedCount > uploaded && <span style={{ color: '#CA8A04', marginLeft: 8 }}>⋯ Missing {expectedCount - uploaded}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {uploaded > 0 && (
            <button style={btnGhost} onClick={downloadAll}>⬇ Download all</button>
          )}
          <button style={btnGhost} onClick={openPrevious}>
            {prevOpen ? '✕ Close' : '⇱ Import from a previous stay'}
          </button>
          <button style={{ ...btnGhost, borderColor: 'var(--mt-terracotta)', color: 'var(--mt-terracotta)', fontWeight: 600 }} onClick={() => { setAdding(a => !a); setAddErr(null) }}>
            {adding ? '✕ Cancel' : '➕ Add guest'}
          </button>
        </div>
      </div>

      {prevOpen && (
        <div style={{ marginBottom: 16, padding: 14, border: '1px solid var(--mt-line)', borderRadius: 10, background: 'var(--mt-bg)' }}>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10, lineHeight: 1.5 }}>
            Guests already registered on an earlier stay here — an extension, or someone who has been before.
            Tick who is staying and their passport details, photo included, are copied onto this booking.
          </div>

          {/* Search by name. The suggestions below are drawn from this booking's
              own name, phone, email and unit, and a returning guest often
              matches none of them — different channel, different spelling, or
              they stayed at the other property last time. The desk recognises
              them regardless, so it can type the name instead. */}
          <div style={{ marginBottom: 12 }}>
            <input
              style={{ ...input, width: '100%' }}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="🔍 Search past guests by name (both properties)"
            />
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 5 }}>
              {searching ? 'Searching…'
                : hits ? `${hits.length} match${hits.length === 1 ? '' : 'es'} · clear the box to go back to suggestions`
                : 'Type at least 2 letters. Leave empty to see who this booking suggests.'}
            </div>
          </div>

          {(prevBusy && !prev && !hits) || (searching && !hits) ? (
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>Looking…</div>
          ) : shown && shown.length === 0 ? (
            <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>
              {hits
                ? `No past guest named “${query.trim()}” has a saved registration. Only stays with a document number, nationality, date of birth or photo can be imported.`
                : 'Nothing to import — no earlier stay here matches this booking\u2019s unit, name, phone or email. Try searching by name above.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(shown ?? []).map(c => {
                const on = picked.has(c.id)
                return (
                  <label key={c.id} style={{
                    display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer',
                    padding: '9px 11px', borderRadius: 9, background: '#fff',
                    border: `1px solid ${on ? 'var(--mt-terracotta)' : 'var(--mt-line)'}`,
                  }}>
                    <input type="checkbox" checked={on} style={{ marginTop: 3 }} onChange={() => {
                      setPicked(p => { const n = new Set(p); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n })
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600 }}>
                        {c.full_name}
                        {c.has_photo && <span title="Passport photo will be copied too" style={{ marginLeft: 7, fontSize: 'var(--fs-caption)' }}>📷</span>}
                      </div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2 }}>
                        {[c.passport_number, c.nationality, c.date_of_birth].filter(Boolean).join(' · ') || 'no document details'}
                      </div>
                      {/* Why this person is being offered — a same-unit
                          continuation is evidence, a name match is a guess, and
                          staff should be able to tell them apart. */}
                      <div style={{ fontSize: 'var(--fs-caption)', color: c.rank === 0 ? '#047857' : 'var(--mt-muted)', marginTop: 3 }}>
                        {c.reason} · {c.from_ref} · left {c.stayed_until}
                      </div>
                    </div>
                  </label>
                )
              })}
            </div>
          )}

          {prevErr && <div style={{ marginTop: 8, color: '#B91C1C', fontSize: 'var(--fs-caption)' }}>{prevErr}</div>}

          {!!(shown?.length) && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button style={{ ...btnGhost, background: 'var(--mt-terracotta)', color: '#fff', borderColor: 'var(--mt-terracotta)', fontWeight: 600 }}
                onClick={importPicked} disabled={prevBusy || !picked.size}>
                {prevBusy ? 'Importing…' : `Import ${picked.size || ''} guest${picked.size === 1 ? '' : 's'}`.trim()}
              </button>
              <button style={btnGhost} onClick={() => { setPrevOpen(false); setPicked(new Set()); setQuery(''); setHits(null) }} disabled={prevBusy}>Cancel</button>
            </div>
          )}
        </div>
      )}

      {adding && (
        <div style={{ marginBottom: 16, padding: 14, border: '1px solid var(--mt-line)', borderRadius: 10, background: 'var(--mt-bg)' }}>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 10, lineHeight: 1.5 }}>
            Add a guest who wasn&apos;t on the original form — e.g. a child listed on a parent&apos;s Border Pass. Attach the same Border Pass page as the photo if you have it.
          </div>
          <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <input style={input} placeholder="Full name (as on document) *" value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <input style={{ ...input, fontFamily: 'var(--ff-mono)' }} placeholder="Passport / Border Pass / IC no." value={form.passport_number} onChange={e => setForm({ ...form, passport_number: e.target.value })} />
            <NationalityPicker style={input} placeholder="Nationality" value={form.nationality}
              onChange={code => setForm({ ...form, nationality: code })} />
            <select style={input} value={form.gender} onChange={e => setForm({ ...form, gender: e.target.value })}>
              <option value="">Gender —</option>
              <option value="M">Male</option>
              <option value="F">Female</option>
            </select>
            <input style={input} type="date" value={form.date_of_birth} onChange={e => setForm({ ...form, date_of_birth: e.target.value })} />
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', display: 'block', marginBottom: 4 }}>Photo (optional — e.g. the Border Pass page listing this child)</label>
              <input type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} style={{ fontSize: 'var(--fs-caption)' }} />
            </div>
          </div>
          {addErr && <div style={{ marginTop: 8, color: '#B91C1C', fontSize: 'var(--fs-caption)' }}>{addErr}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button style={{ ...btnGhost, background: 'var(--mt-terracotta)', color: '#fff', borderColor: 'var(--mt-terracotta)', fontWeight: 600 }} onClick={saveGuest} disabled={saving}>
              {saving ? 'Saving…' : 'Save guest'}
            </button>
            <button style={btnGhost} onClick={() => { setAdding(false); setForm(emptyForm); setFile(null); setAddErr(null) }} disabled={saving}>Cancel</button>
          </div>
        </div>
      )}

      {guests.length === 0 ? (
        <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', background: 'var(--mt-bg)', borderRadius: 10 }}>
          No passport photos yet. Send the check-in form link to the guest.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 }}>
          {guests.map(g => (
            <div key={g.id} style={{ position: 'relative', border: '1px solid var(--mt-line)', borderRadius: 10, overflow: 'hidden', background: 'var(--mt-bg)' }}>
              {!g.is_primary && (
                <button
                  onClick={() => removeGuest(g.id, g.full_name)}
                  disabled={removingId === g.id}
                  title="Remove this guest"
                  style={{
                    position: 'absolute', top: 6, right: 6, zIndex: 2,
                    width: 24, height: 24, borderRadius: '50%', border: 'none',
                    background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 'var(--fs-small)',
                    cursor: removingId === g.id ? 'progress' : 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
                  }}
                >{removingId === g.id ? '⏳' : '✕'}</button>
              )}
              {g.signed_url ? (
                <div
                  onClick={() => g.signed_url && onView(g.signed_url)}
                  style={{
                    width: '100%', aspectRatio: '3 / 4', cursor: 'zoom-in',
                    background: `#000 center / cover no-repeat url("${g.signed_url}")`,
                  }}
                />
              ) : (
                <div style={{ width: '100%', aspectRatio: '3 / 4', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--mt-muted)', fontSize: 'var(--fs-display-md)' }}>
                  📷
                </div>
              )}
              <div style={{ padding: '8px 10px' }}>
                {editingId === g.id ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <input autoFocus style={{ ...input, padding: '6px 8px', fontSize: 'var(--fs-caption)' }} value={draft.full_name}
                      placeholder="ชื่อ-นามสกุล" onChange={e => setDraft({ ...draft, full_name: e.target.value })} />
                    <input style={{ ...input, padding: '6px 8px', fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)' }} value={draft.passport_number}
                      placeholder="เลขพาสปอร์ต/บัตร" onChange={e => setDraft({ ...draft, passport_number: e.target.value })} />
                    <NationalityPicker style={{ ...input, padding: '6px 8px', fontSize: 'var(--fs-caption)' }} value={draft.nationality}
                      placeholder="สัญชาติ" onChange={code => setDraft({ ...draft, nationality: code })} />
                    <input type="date" style={{ ...input, padding: '6px 8px', fontSize: 'var(--fs-caption)' }} value={draft.date_of_birth}
                      onChange={e => setDraft({ ...draft, date_of_birth: e.target.value })} />
                    <select style={{ ...input, padding: '6px 8px', fontSize: 'var(--fs-caption)' }} value={draft.gender}
                      onChange={e => setDraft({ ...draft, gender: e.target.value })}>
                      <option value="">เพศ —</option>
                      <option value="M">ชาย (M)</option>
                      <option value="F">หญิง (F)</option>
                    </select>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button onClick={() => saveEdit(g.id)} disabled={savingEdit}
                        style={{ flex: 1, padding: '6px 0', borderRadius: 7, border: 'none', background: 'var(--mt-terracotta)', color: '#fff', fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                        {savingEdit ? '…' : 'บันทึก'}
                      </button>
                      <button onClick={() => setEditingId(null)} disabled={savingEdit}
                        style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--mt-line)', background: 'transparent', color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)', cursor: 'pointer', fontFamily: 'inherit' }}>
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <div style={{
                        width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
                        background: g.is_primary ? 'var(--mt-terracotta)' : 'var(--mt-muted)',
                        color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 'var(--fs-micro)', fontWeight: 700,
                      }}>{g.guest_index}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{g.full_name}</div>
                      {/* OCR reads a passport page literally and often lifts the
                          place of issue instead of the name — TM-30 is filed
                          from these rows, so they must be correctable here. */}
                      <button onClick={() => startEdit(g)} title="แก้ไขข้อมูลผู้เข้าพัก"
                        style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 'var(--fs-caption)', padding: 0, lineHeight: 1, color: 'var(--mt-muted)', flexShrink: 0 }}>✎</button>
                    </div>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', fontFamily: 'var(--ff-mono)' }}>{g.passport_number ?? '—'}</div>
                    <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)' }}>{g.nationality ?? '—'}</div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ─── Cancel booking modal (with CXL/CXU reason) ──────────────────────
function CancelBookingModal({
  bookingRef, onClose, onConfirm,
}: {
  bookingRef: string
  onClose: () => void
  onConfirm: (reason: 'CXL' | 'CXU', notes: string) => void | Promise<void>
}) {
  const [reason, setReason] = useState<'CXL' | 'CXU' | null>(null)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit() {
    if (!reason) return
    setSubmitting(true)
    try { await onConfirm(reason, notes) }
    finally { setSubmitting(false) }
  }

  return (
    <div className="mt-dialog" onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 480, background: 'var(--mt-card)',
        borderRadius: 14, padding: 26, border: '1px solid var(--mt-line)',
      }}>
        <h2 style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', color: '#B91C1C', margin: 0, marginBottom: 6 }}>
          Cancel booking
        </h2>
        <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', marginBottom: 18, fontFamily: 'var(--ff-mono)' }}>
          {bookingRef}
        </div>

        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
          Cancellation reason
        </div>

        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
          <ReasonOption
            code="CXL"
            title="CXL — Cancelled by Hotel"
            desc="No-show, overbooking, payment issue, force majeure"
            color="#CA8A04"
            selected={reason === 'CXL'}
            onSelect={() => setReason('CXL')}
          />
          <ReasonOption
            code="CXU"
            title="CXU — Cancelled by User"
            desc="Guest changed plans, illness, refund requested"
            color="#0891B2"
            selected={reason === 'CXU'}
            onSelect={() => setReason('CXU')}
          />
        </div>

        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
          Notes (optional)
        </div>
        <textarea
          rows={3}
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="e.g. Guest called to cancel due to flight cancellation"
          style={{
            width: '100%', padding: '9px 12px',
            border: '1px solid var(--mt-line)', borderRadius: 8,
            fontSize: 'var(--fs-small)', background: 'var(--mt-bg)',
            color: 'var(--mt-ink)', fontFamily: 'inherit',
            resize: 'vertical', boxSizing: 'border-box',
          }}
        />

        <div style={{
          marginTop: 14,
          padding: '10px 12px',
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          borderRadius: 8,
          fontSize: 'var(--fs-caption)',
          color: '#B91C1C',
          lineHeight: 1.5,
        }}>
          ⚠ This will mark the booking as <strong>cancelled</strong>. Status, dates, and other data are preserved for reporting.
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--mt-line)' }}>
          <button onClick={onClose} disabled={submitting} style={{
            padding: '9px 16px', background: 'none', border: '1px solid var(--mt-line)',
            borderRadius: 8, fontSize: 'var(--fs-small)', cursor: 'pointer', color: 'var(--mt-ink)',
          }}>Keep booking</button>
          <button onClick={submit} disabled={!reason || submitting} style={{
            padding: '9px 16px', background: '#B91C1C', color: '#fff',
            border: 'none', borderRadius: 8, fontSize: 'var(--fs-small)', fontWeight: 600,
            cursor: (!reason || submitting) ? 'not-allowed' : 'pointer',
            opacity: (!reason || submitting) ? .5 : 1,
          }}>
            {submitting ? 'Cancelling…' : `Confirm cancel${reason ? ` (${reason})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}

function ReasonOption({
  code, title, desc, color, selected, onSelect,
}: {
  code: 'CXL' | 'CXU'
  title: string
  desc: string
  color: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        textAlign: 'left',
        padding: '12px 14px',
        background: selected ? color + '15' : 'var(--mt-bg)',
        border: '2px solid ' + (selected ? color : 'var(--mt-line)'),
        borderRadius: 10,
        cursor: 'pointer',
        fontFamily: 'inherit',
      }}>
      <div style={{ fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)', fontWeight: 700, color }}>
        {code}
      </div>
      <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, color: 'var(--mt-ink)', marginTop: 4 }}>
        {title.split('—')[1]?.trim() ?? title}
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 4, lineHeight: 1.4 }}>
        {desc}
      </div>
    </button>
  )
}

// ── Move a booking to another room / bed ────────────────────────────────
// Staff pick from real availability for this stay's dates: a unit already taken
// is shown with the reservation holding it and cannot be selected, and nor can
// one closed on the timeline — open it there first. Closed means closed for
// every route; the server refuses it too.
interface MoveBed { id: string; bed_code: string; position: string; status: string; clash: string | null }
interface MoveUnit {
  id: string; room_number: string; type: string; capacity: number; active: boolean
  isDorm: boolean; status?: string; clash?: string | null; beds: MoveBed[]
}

const MOVE_BADGE: Record<string, { text: string; bg: string; fg: string }> = {
  free:    { text: 'ว่าง',      bg: '#DCFCE7', fg: '#166534' },
  current: { text: 'ห้องปัจจุบัน', bg: '#EEF5FF', fg: '#9A3412' },
  booked:  { text: 'ถูกจองแล้ว',  bg: '#FEE2E2', fg: '#B91C1C' },
  closed:  { text: 'ปิดห้อง',    bg: '#FEF9C3', fg: '#854D0E' },
}

function MoveRoomModal({ bookingId, onClose, onMoved }: {
  bookingId: string
  onClose: () => void
  onMoved: (msg: string) => void
}) {
  const [units, setUnits] = useState<MoveUnit[]>([])
  const [dates, setDates] = useState('')
  const [pick, setPick] = useState<{ room_id: string; bed_id: string | null } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [informed, setInformed] = useState<{ informed: boolean; checkedIn: boolean; emailedAt: string | null } | null>(null)
  const [bookingRef, setBookingRef] = useState('')
  const [askFirst, setAskFirst] = useState(false)

  useEffect(() => {
    fetch(`/api/admin/bookings/${bookingId}/move`)
      .then(r => r.json())
      .then(d => {
        if (d.error) { setErr(d.error); return }
        setUnits(d.units ?? [])
        setInformed(d.informed ?? null)
        if (d.booking) setBookingRef(d.booking.booking_ref ?? '')
        if (d.booking) setDates(`${d.booking.check_in_date} → ${d.booking.check_out_date}`)
      })
      .catch(() => setErr('โหลดข้อมูลห้องไม่สำเร็จ'))
      .finally(() => setLoading(false))
  }, [bookingId])

  // "Room · bed 107" for the warning, from what the picker already holds.
  const unitName = (roomId: string | null | undefined, bedId: string | null | undefined) => {
    const u = units.find(x => x.id === roomId)
    if (!u) return '—'
    const b = bedId ? u.beds.find(x => x.id === bedId) : null
    return b ? `${u.room_number} · เตียง ${b.bed_code}` : u.room_number
  }
  const current = (() => {
    for (const u of units) {
      const b = u.beds.find(x => x.status === 'current')
      if (b) return { room_id: u.id, bed_id: b.id as string | null, box: b.bed_code }
      if (u.status === 'current') return { room_id: u.id, bed_id: null as string | null, box: null as string | null }
    }
    return null
  })()
  const changesUnit = !!pick && (pick.bed_id ?? pick.room_id) !== (current?.bed_id ?? current?.room_id)

  async function save(confirmed = false) {
    if (!pick) return
    // The guest already holds a number — say so before the move, not after.
    if (!confirmed && changesUnit && informed?.informed) { setAskFirst(true); return }
    setAskFirst(false)
    setSaving(true); setErr('')
    try {
      const r = await fetch(`/api/admin/bookings/${bookingId}/move`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pick),
      })
      const j = await r.json()
      if (!r.ok) { setErr(j.error ?? 'ย้ายห้องไม่สำเร็จ'); return }
      onMoved('ย้ายห้องเรียบร้อย')
    } catch {
      setErr('เชื่อมต่อไม่สำเร็จ')
    } finally { setSaving(false) }
  }

  const Badge = ({ status }: { status?: string }) => {
    const b = MOVE_BADGE[status ?? '']
    if (!b) return null
    // nowrap/shrink-0, because the room name beside it is a flex sibling that
    // takes what it wants: "ว่าง" was coming out ten pixels wide, split as
    // "ว่า / ง", and "ห้องปัจจุบัน" over two lines.
    return <span style={{ background: b.bg, color: b.fg, borderRadius: 6, fontSize: 'var(--fs-micro)', fontWeight: 700, padding: '2px 7px', whiteSpace: 'nowrap', flexShrink: 0 }}>{b.text}</span>
  }

  return (
    <div className="mt-dialog" onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 100,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: 'var(--mt-bg)', borderRadius: 14, width: '100%', maxWidth: 520,
        maxHeight: '86vh', overflow: 'auto', padding: 22,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 'var(--fs-heading)' }}>เปลี่ยนห้องพัก</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 'var(--fs-title)', cursor: 'pointer', color: 'var(--mt-muted)', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14 }}>
          สถานะห้องคำนวณจากวันที่เข้าพักของการจองนี้{dates && ` · ${dates}`}
        </div>

        {err && <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 8, padding: '9px 12px', fontSize: 'var(--fs-caption)', marginBottom: 12 }}>{err}</div>}

        {loading ? (
          <div style={{ padding: '24px 0' }}><BrandLoader /></div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {units.map(u => {
              const selectedRoom = pick?.room_id === u.id
              if (u.isDorm) {
                return (
                  <div key={u.id} style={{ border: '1px solid var(--mt-line)', borderRadius: 10, padding: '11px 13px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 9 }}>
                      <span style={{ fontWeight: 600, fontSize: 'var(--fs-small)' }}>{u.room_number}</span>
                      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>เลือกเตียง</span>
                      {!u.active && <span style={{ fontSize: 'var(--fs-caption)', color: '#B91C1C' }}>· ปิดใช้งาน</span>}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {u.beds.map(b => {
                        const disabled = b.status === 'booked' || b.status === 'closed'
                        const on = selectedRoom && pick?.bed_id === b.id
                        return (
                          <button key={b.id} disabled={disabled}
                            title={b.clash ? `ถูกจองโดย ${b.clash}` : b.status === 'closed' ? 'ปิดห้องไว้ — เปิดในตาราง Timeline ก่อน' : ''}
                            onClick={() => setPick({ room_id: u.id, bed_id: b.id })}
                            style={{
                              minWidth: 46, padding: '6px 9px', borderRadius: 8, fontSize: 'var(--fs-caption)', fontFamily: 'var(--ff-mono)',
                              cursor: disabled ? 'not-allowed' : 'pointer',
                              border: on ? '1.5px solid var(--mt-terracotta)' : '1px solid var(--mt-line)',
                              background: on ? '#EEF5FF' : b.status === 'booked' ? '#FEE2E2' : b.status === 'closed' ? '#FEF9C3' : '#fff',
                              color: b.status === 'booked' ? '#B91C1C' : b.status === 'closed' ? '#854D0E' : 'var(--mt-ink)',
                              opacity: disabled ? .65 : 1,
                            }}>
                            {b.bed_code}{b.status === 'current' ? ' ●' : ''}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              }
              const disabled = u.status === 'booked' || u.status === 'closed'
              const on = selectedRoom && !pick?.bed_id
              return (
                <button key={u.id} disabled={disabled}
                  onClick={() => setPick({ room_id: u.id, bed_id: null })}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                    textAlign: 'left', padding: '11px 13px', borderRadius: 10, fontFamily: 'inherit',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    border: on ? '1.5px solid var(--mt-terracotta)' : '1px solid var(--mt-line)',
                    background: on ? '#EEF5FF' : '#fff', opacity: disabled ? .7 : 1,
                  }}>
                  <span>
                    <span style={{ fontWeight: 600, fontSize: 'var(--fs-small)', color: 'var(--mt-ink)' }}>{u.room_number}</span>
                    <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginLeft: 8 }}>
                      พักได้ {u.capacity}{!u.active && ' · ปิดใช้งาน'}
                      {u.clash && ` · ${u.clash}`}
                    </span>
                  </span>
                  <Badge status={u.status} />
                </button>
              )
            })}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--mt-line)' }}>
          <button className="mt-btn dark" disabled={!pick || saving} onClick={() => save()}>
            {saving ? 'กำลังย้าย…' : '✓ ย้ายห้อง'}
          </button>
          <button className="mt-btn secondary" onClick={onClose} disabled={saving}>ยกเลิก</button>
        </div>
      </div>

      {askFirst && pick && informed && (
        <div className="mt-dialog" onClick={e => { e.stopPropagation(); setAskFirst(false) }} style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 110,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            background: 'var(--mt-bg)', borderRadius: 14, width: '100%', maxWidth: 440, padding: 22,
            border: '2px solid #E0A33B', boxShadow: '0 12px 40px rgba(0,0,0,.25)',
          }}>
            <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 10 }}>⚠ ลูกค้าได้รับเลขห้อง/เตียงไปแล้ว</div>
            <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.7, color: 'var(--mt-ink)' }}>
              <div style={{ fontFamily: 'var(--ff-mono)', fontWeight: 600 }}>{bookingRef}</div>
              <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)' }}>
                {[informed.checkedIn ? 'เช็คอินแล้ว' : null,
                  informed.emailedAt ? `ส่งอีเมลเช็คอินเมื่อ ${new Date(informed.emailedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : null,
                ].filter(Boolean).join(' · ')}
              </div>
              <div style={{ margin: '12px 0', fontSize: 'var(--fs-body)', fontWeight: 700 }}>
                {unitName(current?.room_id, current?.bed_id)} → {unitName(pick.room_id, pick.bed_id)}
              </div>
              ถ้าย้าย ต้องแจ้งลูกค้าด้วย ไม่อย่างนั้นลูกค้าจะไปนอนห้อง/เตียงเดิม
              {current?.box && <> และอย่าลืมให้คืนกุญแจกล่อง <b>{current.box}</b></>}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 18, justifyContent: 'flex-end' }}>
              <button className="mt-btn secondary" onClick={() => setAskFirst(false)}>ยกเลิก</button>
              <button className="mt-btn dark" onClick={() => save(true)} disabled={saving}>
                {saving ? 'กำลังย้าย…' : 'ย้ายห้อง/เตียง'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface MoveNotice { bookingId: string; bookingRef: string | null; at: string; from: string; to: string; oldBox: string | null }

/**
 * "Tell the guest now" — after a move of a guest who already holds a bed
 * number. It opens straight after the move, and again every time this booking
 * is opened, until a check-in email goes out after the move or someone records
 * that the guest was told another way. SANN00674 slept in the bed their email
 * named because nothing asked.
 */
function MoveNoticePopup({ notice, busy, onEmail, onToldOtherwise, onLater }: {
  notice: MoveNotice
  busy: boolean
  onEmail: (lang: 'th' | 'en') => void | Promise<void>
  onToldOtherwise: () => void | Promise<void>
  onLater: () => void
}) {
  const at = new Date(notice.at).toLocaleString('th-TH',
    { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const big: React.CSSProperties = { width: '100%', justifyContent: 'center', padding: '11px 14px' }
  return (
    <div className="mt-dialog" style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 120,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    }}>
      <div style={{
        background: 'var(--mt-bg)', borderRadius: 14, width: '100%', maxWidth: 440, padding: 22,
        border: '2px solid #B91C1C', boxShadow: '0 12px 40px rgba(0,0,0,.25)',
      }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 6 }}>
          ย้ายห้อง/เตียงแล้ว — แจ้งลูกค้าตอนนี้เลย
        </div>
        <div style={{ fontSize: 'var(--fs-small)', lineHeight: 1.7 }}>
          <div style={{ fontWeight: 700, margin: '6px 0' }}>{notice.from} → {notice.to}</div>
          <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-caption)' }}>
            {notice.bookingRef} · ย้ายเมื่อ {at} · ลูกค้ายังถือเลขเดิมอยู่
            {notice.oldBox && ` · อย่าลืมให้คืนกุญแจกล่อง ${notice.oldBox}`}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
          <button className="mt-btn dark" style={big} disabled={busy} onClick={() => onEmail('th')}>🔑 ส่งอีเมลเช็คอิน (ไทย)</button>
          <button className="mt-btn dark" style={big} disabled={busy} onClick={() => onEmail('en')}>🔑 Check-in email (EN)</button>
          <button className="mt-btn secondary" style={big} disabled={busy} onClick={() => onToldOtherwise()}>แจ้งทาง LINE / โทรแล้ว</button>
        </div>
        <div style={{ textAlign: 'right', marginTop: 12 }}>
          <button onClick={onLater} disabled={busy} style={{
            background: 'none', border: 'none', cursor: 'pointer', color: 'var(--mt-muted)',
            fontFamily: 'inherit', fontSize: 'var(--fs-caption)', textDecoration: 'underline',
          }}>ไว้ทีหลัง</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Give the money back. The question that matters is HOW, because each way
 * leaves a different trail in the books — see /api/admin/bookings/[id]/refund.
 * A full refund ends the stay, so a booking that is not yet cancelled is
 * cancelled in the same step, through the ordinary cancel (door code revoked,
 * guest told). A partial one leaves a sale standing: either the stay goes on,
 * or it ends with a kept fee, which is booked as a no-show.
 */
function RefundModal({ bookingId, bookingRef, cancelled, stayed, onClose, onDone }: {
  bookingId: string; bookingRef: string; cancelled: boolean; stayed: boolean
  onClose: () => void; onDone: (msg: string) => void | Promise<void>
}) {
  type Info = { paid: number; beam: boolean; beam_payout_received: boolean; can_void: boolean }
  const [info, setInfo] = useState<Info | null>(null)
  const [method, setMethod] = useState<'beam_void' | 'bank_transfer' | 'cash' | null>(null)
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()))
  const [note, setNote] = useState('')
  const [reason, setReason] = useState<'CXL' | 'CXU'>('CXU')
  const [amountTxt, setAmountTxt] = useState('')
  const [after, setAfter] = useState<'stay' | 'cancel_fee'>('stay')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/admin/bookings/${bookingId}/refund`).then(r => r.json()).then(j => {
      if (j.error) { setErr(j.error); return }
      setInfo(j); setMethod(j.can_void ? null : 'bank_transfer'); setAmountTxt(String(j.paid))
    }).catch(() => setErr('โหลดข้อมูลไม่สำเร็จ'))
  }, [bookingId])

  const amount = Math.round((Number(amountTxt) || 0) * 100) / 100
  const partial = !!info && amount > 0 && amount < info.paid - 0.005
  const kept = info ? Math.round((info.paid - amount) * 100) / 100 : 0
  const amountOk = !!info && amount > 0 && amount <= info.paid + 0.005
  useEffect(() => { if (partial && method === 'beam_void') setMethod('bank_transfer') }, [partial, method])

  async function submit() {
    if (!method || !info || !amountOk) return
    setBusy(true); setErr(null)
    const r = await fetch(`/api/admin/bookings/${bookingId}/refund`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, amount, date, note: note || null }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setBusy(false); setErr(j.error || 'คืนเงินไม่สำเร็จ'); return }
    if (j.partial) {
      let tail = ' · การจองยังอยู่ ยอดขายลดเหลือ ฿' + Number(j.kept).toLocaleString()
      if (after === 'cancel_fee' && !cancelled && !stayed) {
        const n = await fetch(`/api/admin/bookings/${bookingId}/no-show`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: `ยกเลิก เก็บค่ายกเลิก ฿${Number(j.kept).toLocaleString()} · คืนเงิน ฿${Number(j.amount).toLocaleString()}${note ? ' · ' + note : ''}` }),
        })
        tail = n.ok ? ` · ยกเลิกแบบเก็บค่ายกเลิก ฿${Number(j.kept).toLocaleString()} (บันทึกเป็น No show) · ปล่อยห้องและยกเลิกรหัสประตูแล้ว`
                    : ' · ⚠ บันทึกการยกเลิกไม่สำเร็จ กด No show เองอีกครั้ง'
      }
      await onDone(`✓ คืนเงินบางส่วน ฿${Number(j.amount).toLocaleString()}${tail}`)
      return
    }
    let cancelMsg = ''
    if (!cancelled) {
      const how = method === 'beam_void' ? 'Void บน Beam' : method === 'cash' ? 'คืนเป็นเงินสด' : 'โอนคืนจากบัญชีบริษัท'
      const c = await fetch(`/api/admin/bookings/${bookingId}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, notes: [`คืนเงิน ฿${info.paid.toLocaleString()} · ${how}`, note].filter(Boolean).join(' · ') }),
      })
      const cj = await c.json().catch(() => ({}))
      cancelMsg = c.ok ? ` · ยกเลิกการจองแล้ว${cj.emailed ? ' · แจ้งลูกค้าทางอีเมล' : ''}` : ' · ⚠ ยกเลิกการจองไม่สำเร็จ กด Cancel อีกครั้ง'
    }
    await onDone(`✓ บันทึกคืนเงิน ฿${Number(j.amount).toLocaleString()}${cancelMsg}`
      + (j.beam_payout_pending ? ' · Beam จะยังโอนเงินเข้ามา: กด "รับเงินเข้าบัญชี" ตามปกติเมื่อเงินเข้า' : ''))
  }

  const opt = (key: 'beam_void' | 'bank_transfer' | 'cash', title: string, desc: string, disabled = false, why = '') => (
    <button type="button" disabled={disabled} onClick={() => setMethod(key)} style={{
      textAlign: 'left', padding: '12px 14px', borderRadius: 12, cursor: disabled ? 'not-allowed' : 'pointer', font: 'inherit',
      border: `1.5px solid ${method === key ? 'var(--mt-terracotta)' : 'var(--mt-line)'}`,
      background: method === key ? 'var(--mt-bg-2)' : '#fff', opacity: disabled ? .5 : 1,
    }}>
      <div style={{ fontWeight: 700, fontSize: 'var(--fs-body)', color: 'var(--mt-ink)' }}>{title}</div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 3, lineHeight: 1.5 }}>{disabled && why ? why : desc}</div>
    </button>
  )

  return (
    <div className="mt-dialog" onClick={() => !busy && onClose()} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 22, maxWidth: 480, width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, color: 'var(--mt-ink)' }}>คืนเงิน · <span style={{ fontFamily: 'var(--ff-mono)' }}>{bookingRef}</span></div>
        {!info && !err && <div style={{ color: 'var(--mt-muted)', marginTop: 12 }}>กำลังโหลด…</div>}
        {info && (
          <>
            <div style={{ fontSize: 'var(--fs-body)', color: 'var(--mt-muted)', margin: '6px 0 16px' }}>
              ลูกค้าชำระมา <b style={{ color: 'var(--mt-ink)', fontFamily: 'var(--ff-mono)' }}>฿{info.paid.toLocaleString()}</b>
              {info.beam && <> · ชำระผ่าน Beam{info.beam_payout_received ? ' (Beam โอนเข้าบัญชีแล้ว)' : ' (Beam ยังไม่โอนเข้าบัญชี)'}</>}
            </div>
            <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14 }}>จำนวนเงินที่คืน (฿)
              <input type="number" inputMode="decimal" min={0} max={info.paid} step="0.01" value={amountTxt}
                onChange={e => setAmountTxt(e.target.value)} style={{ ...input, marginTop: 4, fontFamily: 'var(--ff-mono)' }} />
              <span style={{ display: 'block', marginTop: 4 }}>
                {!amountOk ? <span style={{ color: '#B91C1C' }}>ใส่จำนวนระหว่าง 0 ถึง ฿{info.paid.toLocaleString()}</span>
                  : partial ? <>คืนบางส่วน · เก็บไว้ <b style={{ color: 'var(--mt-ink)' }}>฿{kept.toLocaleString()}</b> เป็นรายได้</>
                  : 'คืนเต็มจำนวน · การจองจะถูกยกเลิก'}
              </span>
            </label>
            {partial && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>หลังคืนเงิน การจองนี้…</div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {([
                    ['stay', 'ยังเข้าพัก / เข้าพักแล้ว', `ลดราคา ชดเชย หรือพักสั้นลง — การจองอยู่ต่อ ยอดขายเหลือ ฿${kept.toLocaleString()}`, false],
                    ['cancel_fee', 'ยกเลิก และเก็บค่ายกเลิก', stayed || cancelled
                      ? 'ใช้ไม่ได้ — ' + (cancelled ? 'การจองถูกยกเลิกไปแล้ว' : 'ลูกค้าเช็คอินแล้ว')
                      : `เก็บ ฿${kept.toLocaleString()} เป็นรายได้ ปล่อยห้อง ยกเลิกรหัสประตู · ระบบบันทึกเป็น No show (ไม่มีการเข้าพัก แต่เก็บเงิน)`, stayed || cancelled],
                  ] as const).map(([k, t, d, off]) => (
                    <button key={k} type="button" disabled={off} onClick={() => setAfter(k)} style={{
                      textAlign: 'left', padding: '10px 14px', borderRadius: 12, font: 'inherit', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? .5 : 1,
                      border: `1.5px solid ${after === k ? 'var(--mt-terracotta)' : 'var(--mt-line)'}`, background: after === k ? 'var(--mt-bg-2)' : '#fff',
                    }}>
                      <div style={{ fontWeight: 700, fontSize: 'var(--fs-small)', color: 'var(--mt-ink)' }}>{t}</div>
                      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 2, lineHeight: 1.5 }}>{d}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>คืนเงินยังไง?</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {info.beam && opt('beam_void', 'Void บน Beam',
                'ยกเลิกรายการในหน้า Beam ก่อนเงินเข้าบัญชี — ไม่มีเงินเข้าออก ไม่เกิด Transaction และไม่เสียค่าธรรมเนียม',
                !info.can_void || partial, partial ? 'Void ได้ทั้งรายการเท่านั้น — คืนบางส่วนให้โอนจากบัญชีบริษัทหรือเงินสด' : 'Beam โอนเงินของการจองนี้เข้าบัญชีแล้ว Void ไม่ได้ — ให้โอนคืนจากบัญชีบริษัท')}
              {opt('bank_transfer', 'โอนคืนจากบัญชีบริษัท',
                info.beam && !info.beam_payout_received
                  ? 'บันทึกเงินออกใน Cash Flow · Beam ยังจะโอนเงิน (หักค่าธรรมเนียม) เข้ามาตามปกติ กด "รับเงินเข้าบัญชี" เมื่อเงินเข้า ส่วนต่างระบบบันทึกเป็นค่าธรรมเนียมให้'
                  : 'บันทึกเงินออกใน Cash Flow ผูกกับการจองนี้')}
              {opt('cash', 'คืนเป็นเงินสด', 'บันทึกเงินออกใน Cash Flow ผูกกับการจองนี้')}
            </div>
            {method && method !== 'beam_void' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>วันที่คืนเงิน
                  <input type="date" style={{ ...input, marginTop: 4 }} value={date} onChange={e => setDate(e.target.value)} />
                </label>
                {!cancelled && !partial && (
                  <label style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>เหตุผลที่ยกเลิก
                    <select style={{ ...input, marginTop: 4 }} value={reason} onChange={e => setReason(e.target.value as 'CXL' | 'CXU')}>
                      <option value="CXU">CXU — ลูกค้ายกเลิก</option>
                      <option value="CXL">CXL — โรงแรมยกเลิก</option>
                    </select>
                  </label>
                )}
              </div>
            )}
            {method === 'beam_void' && !cancelled && (
              <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 14 }}>เหตุผลที่ยกเลิก
                <select style={{ ...input, marginTop: 4 }} value={reason} onChange={e => setReason(e.target.value as 'CXL' | 'CXU')}>
                  <option value="CXU">CXU — ลูกค้ายกเลิก</option>
                  <option value="CXL">CXL — โรงแรมยกเลิก</option>
                </select>
              </label>
            )}
            {method && (
              <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 10 }}>หมายเหตุ
                <input style={{ ...input, marginTop: 4 }} value={note} onChange={e => setNote(e.target.value)}
                  placeholder="เช่น ลูกค้าเป็นผู้หญิง จองห้องรวมผู้ชาย · เลขอ้างอิงการโอน" />
              </label>
            )}
            {!cancelled && method && !partial && (
              <div style={{ fontSize: 'var(--fs-caption)', color: '#B45309', marginTop: 12 }}>
                การจองจะถูกยกเลิกด้วย — ยกเลิกรหัสประตู ปล่อยห้อง และส่งอีเมลแจ้งลูกค้า (ถ้ามีอีเมล)
              </div>
            )}
          </>
        )}
        {err && <div style={{ color: '#B91C1C', fontSize: 'var(--fs-small)', marginTop: 12 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
          <button style={btnGhost} onClick={onClose} disabled={busy}>ปิด</button>
          <button style={{ ...btnDanger, background: '#B91C1C', color: '#fff', border: 'none', opacity: busy || !method ? 0.6 : 1 }}
            onClick={submit} disabled={busy || !method || !info || !amountOk}>
            {busy ? 'กำลังบันทึก…' : info && amountOk ? `ยืนยันคืนเงิน ฿${amount.toLocaleString()}` : 'ยืนยัน'}
          </button>
        </div>
      </div>
    </div>
  )
}
