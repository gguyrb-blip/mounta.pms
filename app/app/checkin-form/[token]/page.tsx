'use client'
import React, { useEffect, useRef, useState, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { resolveNationality } from '@/lib/tm30/nationalities'
import { shrinkForUpload, tooBig } from '@/lib/photo-shrink'
import NationalityPicker from '@/components/NationalityPicker'

// ─── Language ─────────────────────────────────────────────────────────
//
// The form was written in English and read by guests who mostly are not. Thai
// sits alongside it rather than replacing it: Hat Yai takes Malaysian and
// Singaporean guests all week and Thai families at the weekend, and neither
// group should be reading the other's language to find the door code.
//
// English stays the default because that is what the OTAs send and what the
// house guide was written in. The choice is remembered, so a guest who switches
// once does not switch on every screen.
//
// `t` for strings, `tx` for copy that carries markup — a rule with a bold time
// in the middle of it cannot be a plain string without losing the bold.
type Lang = 'en' | 'th'
import { HatyaiGuideSection, EXTRA_PARKING_THB } from '@/lib/hatyai-guide'
import { DoorGuide } from '@/components/door-guide'
import { StayChat } from '@/components/stay-chat'
import { IdScanCard, IdScanOverlay, IdScanStatus, idScanGotSomething } from '@/components/id-scan'
import { BRAND_NAME, HOTEL_CONTACT_LINE, HOTEL_INSTAGRAM, HOTEL_LINE, HOTEL_PHONE, HOTEL_WA_LINK, PAYMENT_QR_URL } from '@/lib/brand'
import {
  AlertIcon, CameraIcon, CarIcon, ChatIcon, CheckCircleIcon, CheckIcon, ClockIcon, FamilyIcon, HomeIcon,
  InfoIcon, KeyIcon, KeypadIcon, LockIcon, NoSmokingIcon, PaperclipIcon, ParkingIcon, PawIcon, PhoneIcon,
  PlusIcon, SirenIcon, SmileIcon, SparkleIcon, SpinnerIcon, UsersIcon, VolumeIcon,
} from '@/components/line-icons'

/**
 * Each property's own wordmark — the drawn SANN with its name under it, the one
 * on the signs and the website — cropped from the website's files and served
 * from here, so the form does not hang on another domain for its first image.
 * A property without one keeps the typed SANN.
 */
const PROPERTY_LOGO: { match: RegExp; src: string; w: number; h: number }[] = []
function propertyLogo(name?: string | null) {
  return PROPERTY_LOGO.find(l => l.match.test(name ?? '')) ?? null
}

const LangCtx = React.createContext<Lang>('en')
function useT() {
  const lang = React.useContext(LangCtx)
  return {
    lang,
    t: (en: string, th: string) => (lang === 'th' ? th : en),
    tx: (en: React.ReactNode, th: React.ReactNode) => (lang === 'th' ? th : en),
  }
}

const LANG_KEY = 'mt_checkin_lang'


function LangToggle({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div style={{ display: 'inline-flex', border: '1px solid var(--mt-line)', borderRadius: 999, overflow: 'hidden', background: '#fff' }}>
      {(['en', 'th'] as const).map(l => (
        <button key={l} type="button" onClick={() => onChange(l)}
          style={{
            padding: '5px 14px', fontSize: 'var(--fs-caption)', fontWeight: 600, cursor: 'pointer', border: 'none',
            fontFamily: 'inherit',
            background: lang === l ? 'var(--mt-terracotta)' : 'transparent',
            color: lang === l ? '#fff' : 'var(--mt-muted)',
          }}>
          {l === 'en' ? 'EN' : 'ไทย'}
        </button>
      ))}
    </div>
  )
}

const OTA_SOURCES = ['airbnb', 'booking_com', 'agoda', 'trip_com', 'line_oa']
// What to show the guest as their reservation number: the OTA's own code for OTA
// bookings (what they see on Airbnb/Booking), otherwise our SANN##### number.
const guestRef = (b: { booking_source?: string | null; ota_reservation_number?: string | null; booking_ref: string }) =>
  (b.booking_source && OTA_SOURCES.includes(b.booking_source) && b.ota_reservation_number) ? b.ota_reservation_number : b.booking_ref

interface BookingForGuest {
  id: string
  booking_ref: string
  ota_reservation_number?: string | null
  booking_source?: string | null
  check_in_date: string
  check_out_date: string
  nights: number
  num_guests: number
  checkin_form_completed_at: string | null
  ota_guest_name: string | null
  status: string
  door_code?: string | null
  guest_address?: string | null
  guest_occupation?: string | null
  arriving_from?: string | null
  going_to?: string | null
  guests?: {
    full_name?: string
    phone?: string
    email?: string
    gender?: string
    nationality?: string
    passport_number?: string
    date_of_birth?: string
    tm30_consent?: boolean
  }
  properties?: { name: string; address: string; phone: string; lockbox_code?: string | null }
}

interface GuestForm {
  full_name: string
  gender: string                  // 'M' | 'F' | ''  (required for TM30)
  nationality: string             // ICAO code from the picker
  date_of_birth: string
  passport_number: string
  passport_path: string | null    // storage path returned by upload API
  uploading: boolean
  upload_error: string | null
  scanning: boolean               // AI is reading the uploaded photo
  ai_filled: boolean              // AI auto-filled at least one field
  scan_failed: boolean            // AI finished and read nothing usable — tell the guest to type
  document_type: string | null    // 'passport' | 'id_card' | 'other' — from AI, to enforce passport-only for foreigners
  /** The photo as picked, shown back on this phone only — never sent anywhere
   *  (the submit names its fields). The scan runs over it, like on /stay. */
  preview: string | null
}

function newGuest(): GuestForm {
  return { full_name: '', gender: '', nationality: '', date_of_birth: '', passport_number: '', passport_path: null, uploading: false, upload_error: null, scanning: false, ai_filled: false, scan_failed: false, document_type: null, preview: null }
}

// Non-Thai guests must travel on a passport or a Border Pass (TM-30). Returns true
// when we have positive AI evidence the uploaded doc is neither (e.g. a plain ID
// card) for a foreign national. A Malaysian Border Pass is accepted.
function foreignNonPassport(g: GuestForm): boolean {
  return !!g.nationality && g.nationality !== 'THA'
    && !!g.document_type && g.document_type !== 'passport' && g.document_type !== 'border_pass'
}

/**
 * The stay dates, in the language the guest is reading.
 *
 * A Thai page that says "Saturday, 19 September 2026" has switched everything
 * except the one line a guest reads twice — and Thai dates carry the Buddhist
 * year, so this is not a cosmetic difference.
 */
function fmtDate(s: string, lang: Lang = 'en') {
  return new Date(s).toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export default function CheckinFormPage() {
  const { token } = useParams<{ token: string }>()
  const [booking, setBooking] = useState<BookingForGuest | null>(null)
  const [lang, setLang] = useState<Lang>('en')
  // Restored after mount, never during render: the server has no localStorage,
  // and reading it while rendering makes the first paint disagree with itself.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY)
      if (saved === 'th' || saved === 'en') setLang(saved)
    } catch { /* private window — English is a fine answer */ }
  }, [])
  const pickLang = (l: Lang) => {
    setLang(l)
    try { localStorage.setItem(LANG_KEY, l) } catch { /* nothing to do */ }
  }
  const t = (en: string, th: string) => (lang === 'th' ? th : en)
  const tx = (en: React.ReactNode, th: React.ReactNode) => (lang === 'th' ? th : en)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  /** What stopped the last submit, shown above the button. */
  const [formErr, setFormErr] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [doorCode, setDoorCode] = useState<string | null>(null)

  // Primary guest contact info (only first guest fills these)
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [tm30Consent, setTm30Consent] = useState(false)
  // ร.ร.4 register details (Hotel Act), asked once on the lead guest's page.
  const [stay, setStay] = useState({ guest_address: '', guest_occupation: '', arriving_from: '', going_to: '' })
  const [numGuests, setNumGuests] = useState(1)
  const [guests, setGuests] = useState<GuestForm[]>([newGuest()])
  // Children/dependents the AI found on a scanned Border Pass, offered as an
  // "add them all" prompt so the guardian doesn't retype each one.
  const [pendingDeps, setPendingDeps] = useState<{
    items: { full_name: string | null; document_number: string | null; gender: 'M' | 'F' | null; date_of_birth: string | null }[]
    nationality: string
    photoPath: string
  } | null>(null)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [drawing, setDrawing] = useState(false)
  const [hasSignature, setHasSignature] = useState(false)
  // Airbnb guests sign nothing after booking (Airbnb house rules policy, Nov
  // 2026): no signature, no "I accept the rules" — only the registration
  // Thai law requires, which is what the TM-30 consent below covers.
  const isAirbnb = booking?.booking_source === 'airbnb'
  const [ocrEnabled, setOcrEnabled] = useState(false) // AI passport reader available (env-gated on server)

  // Parking. ONE reserved space comes with the house — its key hangs behind the
  // fridge — so what is sold here is only the EXTRA cars, at
  // EXTRA_PARKING_THB per car per night. It used to be the other way round
  // (no space at all, one rentable at ฿100/day), which is why the field is
  // "extra cars" rather than "cars".
  //
  // The guest picks one of three things rather than answering "do you want
  // parking?" — a question they cannot answer correctly, because one space is
  // already theirs. Everything else falls out of the choice: what is charged,
  // how many plates, whether there is anything to pay at all.
  //
  // A plate is taken for EVERY car, the free one too. The spaces are a 200 m
  // walk from the house and look alike; without a plate, a car in the wrong
  // space is just a car nobody can name.
  const [parkingChoice, setParkingChoice] = useState<'none' | 'one' | 'extra'>('none')
  const [extraCars, setExtraCars] = useState(1)
  const [parkingPlates, setParkingPlates] = useState<string[]>([])
  const [parkingDays, setParkingDays] = useState(1)
  const [parkingSlipPath, setParkingSlipPath] = useState<string | null>(null)
  const [parkingUploading, setParkingUploading] = useState(false)
  const [parkingTransferTime, setParkingTransferTime] = useState('')
  const parkingSlipRef = useRef<HTMLInputElement>(null)

  const carCount = parkingChoice === 'none' ? 0 : parkingChoice === 'one' ? 1 : 1 + extraCars
  const wantParking = parkingChoice === 'extra'
  const chargedCars = wantParking ? extraCars : 0
  const parkingTotal = EXTRA_PARKING_THB * chargedCars * Math.max(1, parkingDays)

  // One plate box per car, keeping what is already typed. Derived from the
  // choice rather than set alongside it, so the two cannot disagree.
  useEffect(() => {
    setParkingPlates(p => (p.length === carCount ? p : Array.from({ length: carCount }, (_, i) => p[i] ?? '')))
  }, [carCount])

  useEffect(() => {
    fetch(`/api/checkin-form/${token}`)
      .then(r => r.json())
      .then(({ booking, error, ocr_enabled }) => {
        if (error) { setError(error); return }
        setBooking(booking)
        setOcrEnabled(!!ocr_enabled)
        if (booking?.nights) setParkingDays(booking.nights)
        if (booking?.guests) {
          const g = newGuest()
          g.full_name = booking.guests.full_name ?? ''
          g.gender = booking.guests.gender ?? ''
          g.nationality = resolveNationality(booking.guests.nationality)
          g.date_of_birth = booking.guests.date_of_birth ?? ''
          g.passport_number = booking.guests.passport_number ?? ''
          setGuests([g])
          setPhone(booking.guests.phone ?? '')
          setEmail(booking.guests.email ?? '')
          setTm30Consent(booking.guests.tm30_consent ?? false)
        }
        if (booking) setStay({ guest_address: booking.guest_address ?? '', guest_occupation: booking.guest_occupation ?? '', arriving_from: booking.arriving_from ?? '', going_to: booking.going_to ?? '' })
        const n = booking?.num_guests ?? 1
        setNumGuests(n)
        // Already in the house? Then this link is their pass, not a form.
        //
        // Hat Yai is meant to have ONE link, and it has to hold up in the case
        // it was built for: staff checking a guest in at the desk, where the
        // form is never submitted here at all. Keyed on the booking's status
        // rather than the form's timestamp, the same link serves the guest who
        // filled it in themselves and the guest who never saw it.
        const inHouse = booking?.status === 'checked_in' || booking?.status === 'checked_out'
        if (booking?.checkin_form_completed_at || inHouse) setSubmitted(true)
        if (booking?.door_code) setDoorCode(booking.door_code)
      })
      .catch(() => setError('Network error'))
      .finally(() => setLoading(false))
  }, [token])

  // Sync guests array length with numGuests
  useEffect(() => {
    setGuests(prev => {
      if (numGuests === prev.length) return prev
      if (numGuests > prev.length) {
        return [...prev, ...Array(numGuests - prev.length).fill(0).map(newGuest)]
      }
      return prev.slice(0, numGuests)
    })
  }, [numGuests])

  function updateGuest(i: number, patch: Partial<GuestForm>) {
    setGuests(prev => prev.map((g, idx) => idx === i ? { ...g, ...patch } : g))
  }

  /** Swap guest i's preview, letting go of the one it replaces. */
  function setPreview(i: number, url: string | null) {
    setGuests(prev => prev.map((g, idx) => {
      if (idx !== i) return g
      if (g.preview && g.preview !== url) URL.revokeObjectURL(g.preview)
      return { ...g, preview: url }
    }))
  }

  async function handleFileChange(i: number, file: File | null) {
    if (!file) return
    // The scan starts on the guest's own photo the moment it is picked: upload
    // and reading are one wait to them, and a bare "Uploading…" for several
    // seconds on a phone reads as stuck.
    setPreview(i, URL.createObjectURL(file))
    updateGuest(i, { uploading: true, upload_error: null })

    try {
      // Shrunk on the phone first. An Android camera hands over a 4–12 MB JPEG
      // and Vercel refuses a request body over 4.5 MB before the route runs —
      // so a guest on Android could not upload a passport at all, and never
      // told us: they gave up and walked to the desk. See lib/photo-shrink.
      const blob = await shrinkForUpload(file)
      if (tooBig(blob)) {
        setPreview(i, null)
        updateGuest(i, { uploading: false, upload_error: t('File too large — please take a photo instead of attaching a PDF', 'ไฟล์ใหญ่เกินไป — ลองถ่ายรูปแทนการแนบไฟล์ PDF') })
        return
      }
      const fd = new FormData()
      fd.append('file', blob, file.name)
      fd.append('guest_index', String(i + 1))

      const res = await fetch(`/api/checkin-form/${token}/upload-passport`, { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) {
        setPreview(i, null)
        updateGuest(i, { uploading: false, upload_error: data.error ?? 'Upload failed' })
        return
      }
      // Uploaded — now let AI read it and auto-fill (best-effort, never blocks).
      // Clear any prior document_type so a re-upload is re-judged from scratch.
      updateGuest(i, { uploading: false, passport_path: data.path, upload_error: null, document_type: null })
      scanPassport(i, data.path)
    } catch {
      setPreview(i, null)
      updateGuest(i, { uploading: false, upload_error: 'Network error' })
    }
  }

  // Ask the AI reader to extract fields from the just-uploaded photo and fill any
  // blanks. Runs silently: if it's off / fails, the guest just types the fields.
  async function scanPassport(i: number, path: string) {
    updateGuest(i, { scanning: true, scan_failed: false, ai_filled: false })
    try {
      const res = await fetch(`/api/checkin-form/${token}/ocr-passport`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path }),
      })
      const data = await res.json().catch(() => ({}))
      // `disabled` means the reader is switched off — nothing was attempted, so
      // nothing failed. Anything else that comes back empty is a miss.
      if (data?.disabled) { updateGuest(i, { scanning: false }); return }
      if (!data?.ok || !data.fields) { updateGuest(i, { scanning: false, scan_failed: true }); return }

      const f = data.fields as {
        full_name?: string | null; document_number?: string | null
        nationality?: string | null; gender?: string | null; date_of_birth?: string | null
        document_type?: string | null
        dependents?: { full_name: string | null; document_number: string | null; gender: 'M' | 'F' | null; date_of_birth: string | null }[]
      }
      // Overwrite with what the AI read — the passport/ID is the source of truth,
      // so this replaces any prefilled booking data (e.g. the primary guest's name)
      // or an earlier photo's read. Guest reviews & corrects below before submitting.
      setGuests(prev => prev.map((g, idx) => {
        if (idx !== i) return g
        const patch: Partial<GuestForm> = { scanning: false }
        if (f.document_type) patch.document_type = f.document_type
        let filled = false
        if (f.full_name) { patch.full_name = f.full_name; filled = true }
        if (f.document_number) { patch.passport_number = f.document_number; filled = true }
        if (f.gender === 'M' || f.gender === 'F') { patch.gender = f.gender; filled = true }
        if (f.date_of_birth) { patch.date_of_birth = f.date_of_birth; filled = true }
        if (f.nationality) {
          const code = resolveNationality(f.nationality)
          if (code) { patch.nationality = code; filled = true }
        }
        if (filled) patch.ai_filled = true
        // Read, but no name and no number: nothing the guest can check, so it
        // is reported as a miss rather than passed off as a filled form.
        if (!idScanGotSomething(f)) { patch.ai_filled = false; patch.scan_failed = true }
        return { ...g, ...patch }
      }))

      // If the document lists other people (children on a Border Pass), offer to
      // add them all rather than making the guardian retype each one.
      if (Array.isArray(f.dependents) && f.dependents.length > 0) {
        const nat = f.nationality ? resolveNationality(f.nationality) : ''
        setPendingDeps({ items: f.dependents, nationality: nat || '', photoPath: path })
      }
    } catch {
      updateGuest(i, { scanning: false, scan_failed: true })
    }
  }

  // Normalise an IC / doc number for de-duplication (strip spaces & dashes).
  const normDoc = (s: string | null | undefined) => (s || '').replace(/[\s-]/g, '').toUpperCase()

  // Append a guest card for each detected dependent (skipping any already added).
  function addDependents() {
    if (!pendingDeps) return
    const existing = new Set(guests.map(g => normDoc(g.passport_number)).filter(Boolean))
    const cards = pendingDeps.items
      .filter(d => { const ic = normDoc(d.document_number); return !ic || !existing.has(ic) })
      .map(d => {
        const g = newGuest()
        g.full_name = d.full_name || ''
        g.passport_number = d.document_number || ''
        g.gender = d.gender || ''
        g.date_of_birth = d.date_of_birth || ''
        g.nationality = pendingDeps.nationality || ''
        g.document_type = 'border_pass'
        g.passport_path = pendingDeps.photoPath   // share the same Border Pass page photo
        g.ai_filled = true
        return g
      })
    if (cards.length) {
      setGuests(prev => [...prev, ...cards])
      setNumGuests(guests.length + cards.length)
    }
    setPendingDeps(null)
  }

  // Signature canvas handlers
  const getCanvasPos = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const c = canvasRef.current
    if (!c) return null
    const rect = c.getBoundingClientRect()
    const point = 'touches' in e ? e.touches[0] : e
    return {
      x: ((point.clientX - rect.left) / rect.width) * c.width,
      y: ((point.clientY - rect.top) / rect.height) * c.height,
    }
  }, [])

  function startDraw(e: React.MouseEvent | React.TouchEvent) {
    e.preventDefault()
    const p = getCanvasPos(e); if (!p) return
    const ctx = canvasRef.current?.getContext('2d'); if (!ctx) return
    ctx.beginPath(); ctx.moveTo(p.x, p.y)
    setDrawing(true); setHasSignature(true)
  }
  function moveDraw(e: React.MouseEvent | React.TouchEvent) {
    if (!drawing) return
    e.preventDefault()
    const p = getCanvasPos(e); if (!p) return
    const ctx = canvasRef.current?.getContext('2d'); if (!ctx) return
    ctx.lineTo(p.x, p.y)
    ctx.strokeStyle = '#0D294A'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'
    ctx.stroke()
  }
  function endDraw() { setDrawing(false) }
  function clearSig() {
    const c = canvasRef.current; if (!c) return
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setHasSignature(false)
  }

  async function uploadParkingSlip(file: File | null) {
    if (!file) return
    setParkingUploading(true)
    try {
      const blob = await shrinkForUpload(file)
      if (tooBig(blob)) { alert(t('File too large — please take a photo of the slip', 'ไฟล์ใหญ่เกินไป — ลองถ่ายรูปสลิปแทน')); return }
      const fd = new FormData(); fd.append('file', blob, file.name)
      const r = await fetch('/api/public/upload-slip', { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (r.ok && j.path) setParkingSlipPath(j.path)
      else alert(j.error || t('Slip upload failed', 'อัปโหลดสลิปไม่สำเร็จ'))
    } catch { alert(t('Slip upload failed', 'อัปโหลดสลิปไม่สำเร็จ')) }
    finally { setParkingUploading(false) }
  }

  /**
   * Refuse the submission and say where.
   *
   * These checks used to call alert(). A native dialog names the problem but
   * not its location, and this form is 1,143 lines long with a row of fields
   * per guest — "Guest #3: passport number is required" left the person
   * scrolling to find which box it meant. This puts the message on the page
   * and moves the cursor into the field it is about.
   */
  function fail(msg: string, focusId?: string) {
    setFormErr(msg)
    if (!focusId) return
    // Next tick: the field may sit on a step this call has just switched to.
    setTimeout(() => {
      const el = document.getElementById(focusId)
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      // After the scroll, so focus does not fight it.
      setTimeout(() => (el as HTMLElement).focus?.({ preventScroll: true }), 320)
    }, 30)
  }

  // ── Steps ──────────────────────────────────────────────────────────────
  // 0 = the booking and how many are staying · 1…n = one guest per page ·
  // n+1 = parking, house rules, consent and signature. One guest at a time
  // because four passports on one long page is where people lose their place.
  const [step, setStep] = useState(0)
  const lastStep = guests.length + 1
  function goStep(n: number) {
    setFormErr(null)
    setStep(Math.max(0, Math.min(n, guests.length + 1)))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** What is still missing for guest i (and the contact details on guest 1). */
  function guestProblem(i: number): { msg: string; id: string } | null {
    const g = guests[i]
    if (!g) return null
    if (!g.passport_path) return { msg: t(`Guest #${i + 1}: please upload a photo of the passport or Border Pass (Thai nationals: Thai ID card)`, `ผู้เข้าพักคนที่ ${i + 1}: กรุณาอัปโหลดรูปพาสปอร์ตหรือบอร์เดอร์พาส (คนไทยใช้บัตรประชาชนได้)`), id: `guest-${i}-photo` }
    if (!g.full_name.trim()) return { msg: t(`Guest #${i + 1}: full name is required`, `ผู้เข้าพักคนที่ ${i + 1}: กรุณากรอกชื่อ-นามสกุล`), id: `guest-${i}-name` }
    if (g.gender !== 'M' && g.gender !== 'F') return { msg: t(`Guest #${i + 1}: please select gender`, `ผู้เข้าพักคนที่ ${i + 1}: กรุณาเลือกเพศ`), id: `guest-${i}-gender` }
    if (!g.nationality) return { msg: t(`Guest #${i + 1}: please select nationality`, `ผู้เข้าพักคนที่ ${i + 1}: กรุณาเลือกสัญชาติ`), id: `guest-${i}-nationality` }
    if (!g.passport_number.trim()) return { msg: t(`Guest #${i + 1}: passport / Border Pass number is required (Thai nationals: Thai ID card number)`, `ผู้เข้าพักคนที่ ${i + 1}: กรุณากรอกเลขพาสปอร์ต / บอร์เดอร์พาส (คนไทยใช้เลขบัตรประชาชนได้)`), id: `guest-${i}-passport` }
    // Thai immigration (TM-30) requires a passport or Border Pass for foreign guests.
    if (foreignNonPassport(g)) return { msg: t(`Guest #${i + 1}: foreign guests must use a passport or Border Pass — an ID card is accepted for Thai nationals only. Please photograph the passport or Border Pass.`, `ผู้เข้าพักคนที่ ${i + 1}: ชาวต่างชาติต้องใช้พาสปอร์ตหรือบอร์เดอร์พาสเท่านั้น บัตรประชาชนใช้ได้เฉพาะคนไทย กรุณาถ่ายรูปพาสปอร์ตหรือบอร์เดอร์พาส`), id: `guest-${i}-photo` }
    // Phone and email carry the door code, the arrival instructions and anything
    // that goes wrong on the day — both required, not merely offered.
    if (i === 0 && phone.replace(/\D/g, '').length < 8) return { msg: t('Please enter your phone number, with the country code', 'กรุณากรอกเบอร์โทร พร้อมรหัสประเทศ'), id: 'field-phone' }
    if (i === 0 && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return { msg: t('Please enter a valid email address', 'กรุณากรอกอีเมลให้ถูกต้อง'), id: 'field-email' }
    return null
  }
  function nextFromGuest(i: number) {
    const p = guestProblem(i)
    if (p) return fail(p.msg, p.id)
    goStep(i + 2)
  }

  async function submit() {
    setFormErr(null)
    // Validation
    if (!tm30Consent) return fail(t('Please accept the TM-30 consent at the bottom of this form', 'กรุณายอมรับเงื่อนไข TM-30 ด้านล่างแบบฟอร์ม'), 'field-tm30')
    if (!isAirbnb && !hasSignature) return fail(t('Please sign at the bottom of this form', 'กรุณาเซ็นชื่อด้านล่างแบบฟอร์ม'), 'field-signature')
    for (let i = 0; i < guests.length; i++) {
      const p = guestProblem(i)
      if (p) { setStep(i + 1); return fail(p.msg, p.id) }
    }

    // A space with no plate is a space nobody can allocate on the night, so
    // every car named gets asked for — the free one included. The slip is NOT
    // blocking: a guest who has not paid yet should still be able to check in,
    // and the hotel email says plainly whether a slip came with it.
    if (carCount > 0) {
      const blank = parkingPlates.findIndex(p => !p.trim())
      if (blank >= 0) {
        return fail(t(`Please enter the registration number for car ${blank + 1}`, `กรุณากรอกทะเบียนรถคันที่ ${blank + 1}`), `parking-plate-${blank}`)
      }
    }

    // The same document twice.
    //
    // A guest with two beds photographed their own ID card for both of them,
    // two separate photos of the one card, and the AI read it correctly each
    // time — so two units were registered to one person and the second
    // occupant reached the guest register nowhere. The head-count was right,
    // which is why nothing else here noticed. Compared on digits and letters
    // only: one card typed twice by hand comes out punctuated differently.
    const idKey = (x: string) => x.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
    for (let i = 0; i < guests.length; i++) {
      for (let j = i + 1; j < guests.length; j++) {
        if (!idKey(guests[i].passport_number) || idKey(guests[i].passport_number) !== idKey(guests[j].passport_number)) continue
        alert(t(
          `Guest #${i + 1} and Guest #${j + 1} have the same document number. Every guest must be registered with their own passport, Border Pass or ID card — please photograph each person's own document.`,
          `ผู้เข้าพักคนที่ ${i + 1} กับคนที่ ${j + 1} มีเลขเอกสารตรงกัน ผู้เข้าพักทุกท่านต้องลงทะเบียนด้วยพาสปอร์ต บอร์เดอร์พาส หรือบัตรประชาชนของตัวเอง กรุณาถ่ายเอกสารของแต่ละท่านครับ`))
        return
      }
    }

    setSubmitting(true)
    const signature = isAirbnb ? null : (canvasRef.current?.toDataURL('image/png') ?? null)
    // try/finally, because this runs on a guest's phone on hostel wifi. A
    // dropped connection, a walk out of range, a switch from wifi to 4G — any
    // of those rejects the fetch, and without this the throw escaped the
    // handler, setSubmitting(false) never ran, and the button sat on
    // "Submitting…" for as long as they were willing to wait. They then had no
    // way to tell whether their passport details had been filed or not.
    try {
      const res = await fetch(`/api/checkin-form/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone, email, tm30_consent: tm30Consent, num_guests: numGuests,
        ...stay,
        guests: guests.map((g, i) => ({
          guest_index: i + 1,
          full_name: g.full_name,
          gender: g.gender || null,
          nationality: g.nationality || null,
          date_of_birth: g.date_of_birth || null,
          passport_number: g.passport_number,
          passport_path: g.passport_path,
          is_primary: i === 0,
        })),
        signature,
        want_parking: wantParking,
        parking_cars: chargedCars,
        parking_days: wantParking ? parkingDays : 0,
        parking_amount: wantParking ? parkingTotal : 0,
        // Sent whether or not anything is charged: the free car's plate is the
        // one that tells staff who is in the included space.
        parking_plates: parkingPlates.map(p => p.trim()).filter(Boolean),
        parking_slip_path: wantParking ? parkingSlipPath : null,
        parking_transfer_time: wantParking ? (parkingTransferTime || null) : null,
      }),
    })
      if (res.ok) {
        const d = await res.json().catch(() => ({}))
        if (d.door_code) setDoorCode(String(d.door_code))
        setSubmitted(true)
      } else {
        const d = await res.json().catch(() => ({}))
        alert(d.error ?? t('Submit failed, please try again', 'ส่งข้อมูลไม่สำเร็จ กรุณาลองใหม่'))
      }
    } catch {
      // Says plainly that nothing was saved, so re-sending is safe. "Submit
      // failed" alone leaves a guest wondering whether to try again and file
      // themselves twice.
      alert(t(
        'Could not reach the server — nothing was saved. Check your connection and press submit again.',
        'ติดต่อเซิร์ฟเวอร์ไม่ได้ — ยังไม่มีข้อมูลถูกบันทึก กรุณาตรวจสอบสัญญาณแล้วกดส่งอีกครั้ง'))
    } finally {
      setSubmitting(false)
    }
  }

  // Every early return goes through the provider too. The thank-you screen
  // carries the door code and the whole house guide — the one page a guest
  // actually re-opens — and it was the one page with no way to switch language,
  // because it returns before the form is ever rendered.
  const shell = (children: React.ReactNode) => {
    // The same top row as the form once the booking says which house it is
    // (the thank-you screen); loading and a dead link have no house to show.
    const shellLogo = booking ? propertyLogo(booking.properties?.name) : null
    return (
    <LangCtx.Provider value={lang}>
      <Wrap>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: shellLogo ? 'space-between' : 'flex-end', gap: 12, padding: shellLogo ? '18px 16px 0' : '16px 16px 0' }}>
          {shellLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shellLogo.src} width={shellLogo.w} height={shellLogo.h} alt={booking?.properties?.name || `${BRAND_NAME}`}
              style={{ display: 'block', width: 104, height: 'auto' }} />
          )}
          <LangToggle lang={lang} onChange={pickLang} />
        </div>
        {children}
      </Wrap>
    </LangCtx.Provider>
    )
  }

  // AI found children on a Border Pass → offer to add them all at once.
  const depsBanner = pendingDeps ? (
        <section style={{ background: '#EEF5FF', borderRadius: 16, padding: 18, margin: '0 16px 16px', border: '1px solid #C9DDF5' }}>
          <div style={{ fontSize: 'var(--fs-body)', fontWeight: 600, marginBottom: 4, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <FamilyIcon style={{ color: 'var(--mt-terracotta)', marginTop: 1 }} />{t(`We found ${pendingDeps.items.length} more ${pendingDeps.items.length === 1 ? 'person' : 'people'} on this Border Pass`, `พบผู้เดินทางเพิ่มอีก ${pendingDeps.items.length} ท่านในบอร์เดอร์พาสใบนี้`)}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', lineHeight: 1.5, marginBottom: 10 }}>
            {pendingDeps.items.map((d, k) => (
              <div key={k}>• {d.full_name || '(no name)'}{d.date_of_birth ? ` · ${d.date_of_birth}` : ''}{d.document_number ? ` · ${d.document_number}` : ''}</div>
            ))}
            <div style={{ color: 'var(--mt-muted)', marginTop: 4 }}>{t('Adds everyone listed in that Border Pass (using the same photo) — review their details in the cards below.', 'จะเพิ่มทุกคนที่อยู่ในบอร์เดอร์พาสใบนั้น (ใช้รูปเดียวกัน) — ตรวจสอบข้อมูลแต่ละท่านในช่องด้านล่าง')}</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={addDependents}
              style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: 'var(--mt-terracotta)', color: '#fff', fontSize: 'var(--fs-small)', fontWeight: 600, cursor: 'pointer' }}>
              <PlusIcon stroke={2.2} style={{ marginRight: 6 }} />{t(`Add all ${pendingDeps.items.length}`, `เพิ่มทั้งหมด ${pendingDeps.items.length} ท่าน`)}
            </button>
            <button type="button" onClick={() => setPendingDeps(null)}
              style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid var(--mt-line)', background: '#fff', fontSize: 'var(--fs-small)', cursor: 'pointer' }}>
              {t('Not now', 'ไว้ก่อน')}
            </button>
          </div>
        </section>
  ) : null

  // Who made the booking, as the channel gave it — the guest checks this is
  // theirs before registering anyone. Calendar placeholders are not names.
  const rawBooker = booking ? (booking.guests?.full_name || booking.ota_guest_name || '') : ''
  const bookerName = /^\s*(reserved|not available|closed|blocked|guest|airbnb|booking\.?com|agoda|trip\.?com)\b/i.test(rawBooker) ? '' : rawBooker.trim()

  if (loading) return shell(<div style={{ padding: 60, textAlign: 'center' }}>{t('Loading…', 'กำลังโหลด…')}</div>)
  if (error || !booking) return shell(<Err msg={error ?? t('Booking not found', 'ไม่พบการจอง')} />)
  if (submitted) return shell(<ThankYou booking={booking} doorCode={doorCode} token={String(token)} />)
  const logo = propertyLogo(booking.properties?.name)

  return (
    <LangCtx.Provider value={lang}>
    <Wrap>
      {logo ? (
        // One row: the wordmark on the left, the language switch on the right.
        // The logo is a signature here, not a banner — the reservation card
        // under it is what the guest came to read, and it should be on the
        // first screen of a phone. The wordmark already says which house, so
        // there is no name line under it.
        <header style={{ padding: '18px 16px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo.src} width={logo.w} height={logo.h} alt={booking.properties?.name || `${BRAND_NAME}`}
            style={{ display: 'block', width: 104, height: 'auto' }} />
          <LangToggle lang={lang} onChange={pickLang} />
        </header>
      ) : (
        <header style={{ padding: '24px 20px 8px', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
            <LangToggle lang={lang} onChange={pickLang} />
          </div>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', fontStyle: 'italic', color: 'var(--mt-terracotta)' }}>
            {BRAND_NAME}
          </div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', marginTop: 2 }}>{booking.properties?.name}</div>
        </header>
      )}

      <StepDots step={step} total={lastStep + 1} />

      {step === 0 && <>
      {/* Booking summary */}
      <section style={{ background: '#fff', borderRadius: 16, padding: 18, margin: '12px 16px', border: '1px solid var(--mt-line)' }}>
        {/* Reservation # — prominent */}
        <div style={{
          background: 'var(--mt-terracotta)',
          color: '#fff',
          borderRadius: 10,
          padding: '12px 16px',
          marginBottom: 14,
          textAlign: 'center',
        }}>
          <div style={{
            fontSize: 'var(--fs-micro)',
            fontFamily: 'var(--ff-mono)',
            textTransform: 'uppercase',
            letterSpacing: '.18em',
            opacity: .85,
          }}>
            {t('Reservation #', 'หมายเลขการจอง')}
          </div>
          <div style={{
            fontFamily: 'var(--ff-mono)',
            fontSize: 'var(--fs-title)',
            fontWeight: 700,
            letterSpacing: '.04em',
            marginTop: 2,
            wordBreak: 'break-all',
          }}>
            {guestRef(booking)}
          </div>
        </div>

        <div style={{ marginTop: 8, fontSize: 'var(--fs-small)' }}>
          {bookerName && <div>{t('Booked by', 'ชื่อผู้จอง')}: <strong>{bookerName}</strong></div>}
          <div>{t('Check-in', 'เช็คอิน')}: <strong>{fmtDate(booking.check_in_date, lang)}</strong></div>
          <div>{t('Check-out', 'เช็คเอาต์')}: <strong>{fmtDate(booking.check_out_date, lang)}</strong></div>
          <div style={{ color: 'var(--mt-muted)', marginTop: 4 }}>{booking.nights} {t('nights', 'คืน')}</div>
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 10, lineHeight: 1.5, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <InfoIcon style={{ color: 'var(--mt-terracotta)', marginTop: 1 }} />{t('Please confirm this matches the reservation number on your booking confirmation.', 'กรุณาตรวจสอบว่าตรงกับหมายเลขการจองในใบยืนยันของท่าน')}
        </div>
      </section>

      {/* Number of guests selector */}
      <section style={{ background: '#fff', borderRadius: 16, padding: 18, margin: '0 16px 16px', border: '1px solid var(--mt-line)' }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginBottom: 4 }}>{t('How many guests?', 'มีผู้เข้าพักกี่ท่าน?')}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 14 }}>
          {t('Thai immigration (TM-30) requires us to register every guest staying overnight.', 'ตามกฎหมายตรวจคนเข้าเมือง (ตม.30) เราต้องลงทะเบียนผู้เข้าพักค้างคืนทุกท่าน')}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button onClick={() => setNumGuests(Math.max(1, numGuests - 1))}
            style={{ width: 38, height: 38, borderRadius: 10, border: '1px solid var(--mt-line)', background: '#fff', fontSize: 18, cursor: 'pointer' }}>−</button>
          <div style={{ flex: 1, textAlign: 'center', fontSize: 'var(--fs-title)', fontWeight: 600 }}>{numGuests}</div>
          <button onClick={() => setNumGuests(Math.min(8, numGuests + 1))}
            style={{ width: 38, height: 38, borderRadius: 10, border: '1px solid var(--mt-line)', background: '#fff', fontSize: 18, cursor: 'pointer' }}>+</button>
        </div>
      </section>

      <StepNav err={formErr} onNext={() => goStep(1)}
        nextLabel={t(`Next: register ${numGuests === 1 ? 'the guest' : `${numGuests} guests`}`, `ถัดไป: ลงทะเบียนผู้เข้าพัก ${numGuests} ท่าน`)} />
      </>}

      {/* One guest per page */}
      {step >= 1 && step <= guests.length && (() => {
        const i = step - 1
        return (
          <>
            {/* Repeated above the card: the field it names is up here, and the
                page scrolls to it — the copy by the buttons is out of view. */}
            {formErr && (
              <div aria-hidden style={{ margin: '0 16px 12px', padding: '12px 14px', borderRadius: 12, background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: 'var(--fs-small)', lineHeight: 1.55 }}>{formErr}</div>
            )}
            <GuestSection
              key={i}
              index={i}
              guest={guests[i]}
              isPrimary={i === 0}
              ocrEnabled={ocrEnabled}
              phone={phone} setPhone={setPhone}
              email={email} setEmail={setEmail}
              onChange={(patch) => updateGuest(i, patch)}
              onFile={(file) => handleFileChange(i, file)}
            />
            {i === 0 && (
              <section style={{ margin: '0 16px 16px', padding: '16px 16px 4px', background: '#fff', borderRadius: 16, border: '1px solid var(--mt-line)' }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{t('About your stay', 'ข้อมูลการเข้าพัก')}</div>
                <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.5, marginBottom: 12 }}>
                  {t('Thai hotel law asks us to keep these in the guest register. Optional.', 'กฎหมายโรงแรมกำหนดให้บันทึกในทะเบียนผู้เข้าพัก (ร.ร.4) ไม่บังคับกรอก')}
                </div>
                <FormField label={t('Home address', 'ที่อยู่ปัจจุบัน')}>
                  <textarea className="form-input" rows={2} maxLength={300} value={stay.guest_address} onChange={e => setStay(s => ({ ...s, guest_address: e.target.value }))} placeholder={t('Street, city, country', 'บ้านเลขที่ ถนน อำเภอ จังหวัด / ประเทศ')} />
                </FormField>
                <FormField label={t('Occupation', 'อาชีพ')}>
                  <input className="form-input" maxLength={100} value={stay.guest_occupation} onChange={e => setStay(s => ({ ...s, guest_occupation: e.target.value }))} />
                </FormField>
                <FormField label={t('Coming from (city or country)', 'มาจาก (อำเภอ จังหวัด หรือประเทศ)')}>
                  <input className="form-input" maxLength={120} value={stay.arriving_from} onChange={e => setStay(s => ({ ...s, arriving_from: e.target.value }))} placeholder={t('e.g. Bangkok', 'เช่น กรุงเทพฯ')} />
                </FormField>
                <FormField label={t('Going next to (city or country)', 'จะไปที่ (อำเภอ จังหวัด หรือประเทศ)')}>
                  <input className="form-input" maxLength={120} value={stay.going_to} onChange={e => setStay(s => ({ ...s, going_to: e.target.value }))} placeholder={t('e.g. Phuket', 'เช่น ภูเก็ต')} />
                </FormField>
              </section>
            )}
            {pendingDeps && pendingDeps.items.length > 0 && depsBanner}
            <StepNav err={formErr} onBack={() => goStep(step - 1)} onNext={() => nextFromGuest(i)}
              nextLabel={i + 1 < guests.length
                ? t(`Next: guest ${i + 2} of ${guests.length}`, `ถัดไป: ผู้เข้าพักคนที่ ${i + 2} จาก ${guests.length}`)
                : t('Next: confirm & finish', 'ถัดไป: ยืนยันและส่งข้อมูล')} />
          </>
        )
      })()}

      {step === lastStep && <>
      {/* ── Parking information (optional reserved-parking add-on) ── */}
      <section style={{ background: '#fff', borderRadius: 16, padding: 18, margin: '0 16px 16px', border: '1px solid var(--mt-line)' }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center' }}><CarIcon style={{ color: 'var(--mt-terracotta)' }} />{t('Parking Information', 'ข้อมูลที่จอดรถ')}</div>
        {/* Deliberately thin. Where the space is and where its key hangs are
            NOT on this page: the form opens from a link, before anyone has
            arrived or been verified. Those details live on the stay pass, which
            only exists once check-in is done. All this screen has to do is
            establish that one space comes with the stay and sell the rest. */}
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', lineHeight: 1.6 }}>
          {tx(<>Your stay includes <b>one reserved parking space</b>, free of charge. Its location and how to collect the key are on your stay pass, which you receive once check-in is complete.</>,
              <>การเข้าพักของท่านมี<b>ที่จอดรถ 1 คัน ฟรี</b> ตำแหน่งที่จอดและวิธีรับกุญแจจะแจ้งในบัตรเข้าพัก ซึ่งจะได้รับหลังเช็คอินเรียบร้อยแล้ว</>)}
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', lineHeight: 1.6, marginTop: 12, padding: 12, background: '#F4F7FB', borderRadius: 10 }}>
          {tx(<>Bringing <b>more than one car</b>? Additional reserved parking is <b>THB {EXTRA_PARKING_THB} per car per night</b>. Tick below to book and pay in advance. <SmileIcon style={{ color: 'var(--mt-terracotta)' }} /></>,
              <>มารถ<b>มากกว่า 1 คัน</b>ไหมครับ? ที่จอดสำรองเพิ่ม <b>คันละ {EXTRA_PARKING_THB} บาทต่อคืน</b> เลือกด้านล่างเพื่อจองและชำระล่วงหน้า <SmileIcon style={{ color: 'var(--mt-terracotta)' }} /></>)}
        </div>

        {/* Three choices rather than a number, because "how many cars?" asks
            the guest to work out for themselves which of them is free. */}
        <div id="field-parking" style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {([
            ['none', t('No car — I am not driving', 'ไม่มีรถจอด')],
            ['one', t('1 car — using the included space (no charge)', 'จอดฟรี 1 คัน — ใช้ที่จอดที่มีให้')],
            ['extra', t(`Book extra parking (THB ${EXTRA_PARKING_THB} / car / night)`, `จองที่จอดเพิ่ม (คันละ ${EXTRA_PARKING_THB} บาทต่อคืน)`)],
          ] as const).map(([val, label]) => (
            <label key={val} style={{
              display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: 12, borderRadius: 10,
              background: parkingChoice === val ? '#EEF5FF' : 'transparent',
              border: `1px solid ${parkingChoice === val ? '#C9DDF5' : 'var(--mt-line)'}`,
            }}>
              <input type="radio" name="parking-choice" checked={parkingChoice === val}
                onChange={() => setParkingChoice(val)}
                style={{ width: 18, height: 18, accentColor: 'var(--mt-terracotta)', flexShrink: 0 }} />
              <span style={{ fontSize: 'var(--fs-body)', fontWeight: 500 }}>{label}</span>
            </label>
          ))}
        </div>

        {parkingChoice === 'extra' && (
          <div style={{ marginTop: 14 }}>
            <label htmlFor="parking-extra-cars" style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>
              {t('How many EXTRA cars?', 'รถเพิ่มกี่คัน')}
            </label>
            <input id="parking-extra-cars" type="number" min={1} max={8} className="form-input" style={{ maxWidth: 140 }}
              value={extraCars} onChange={e => setExtraCars(Math.min(8, Math.max(1, Number(e.target.value) || 1)))} />
            <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginTop: 6 }}>
              {t('On top of the one included with your stay.', 'นอกเหนือจากคันที่มีที่จอดให้อยู่แล้ว 1 คัน')}
            </div>
          </div>
        )}

        {carCount > 0 && (
          <div style={{ marginTop: 14, borderTop: '1px solid var(--mt-line)', paddingTop: 14 }}>
            {/* A plate for every car, the free one included — asked for here
                rather than on arrival, because the person who knows the number
                is the person filling this in. */}
            <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>{t('Vehicle registration', 'ทะเบียนรถ')}</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {parkingPlates.map((plate, i) => (
                <div key={i}>
                  <div style={{ fontSize: 'var(--fs-caption)', color: i === 0 ? 'var(--mt-success, #15803D)' : 'var(--mt-terracotta)', fontWeight: 600, marginBottom: 3 }}>
                    {i === 0
                      ? t('Car 1 · included space — no charge', 'คันที่ 1 · ใช้ที่จอดที่มีให้ — ไม่มีค่าใช้จ่าย')
                      : t(`Car ${i + 1} · extra space — THB ${EXTRA_PARKING_THB} / night`, `คันที่ ${i + 1} · ที่จอดเพิ่ม — คืนละ ${EXTRA_PARKING_THB} บาท`)}
                  </div>
                  <input id={`parking-plate-${i}`} className="form-input" value={plate}
                    onChange={e => setParkingPlates(p => p.map((v, k) => (k === i ? e.target.value : v)))}
                    placeholder={t('e.g. กข 1234 สงขลา', 'เช่น กข 1234 สงขลา')} />
                </div>
              ))}
            </div>
          </div>
        )}

        {wantParking && (
          <div style={{ marginTop: 14, borderTop: '1px solid var(--mt-line)', paddingTop: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>{t('Nights', 'จำนวนคืน')}</label>
              <input type="number" min={1} className="form-input" style={{ maxWidth: 140 }} value={parkingDays} onChange={e => setParkingDays(Math.max(1, Number(e.target.value) || 1))} />
            </div>

            <div style={{ marginTop: 14, padding: 14, background: 'var(--mt-terracotta)', color: '#fff', borderRadius: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 'var(--fs-caption)', opacity: .9 }}>
                {t(`${extraCars} extra car${extraCars > 1 ? 's' : ''} × ${parkingDays} night${parkingDays > 1 ? 's' : ''} × ฿${EXTRA_PARKING_THB}`,
                   `รถเพิ่ม ${extraCars} คัน × ${parkingDays} คืน × ฿${EXTRA_PARKING_THB}`)}
              </div>
              <div style={{ fontSize: 'var(--fs-display-sm)', fontWeight: 700, marginTop: 2 }}>฿{parkingTotal.toLocaleString()}</div>
            </div>

            {/* PromptPay QR — centered */}
            <div style={{ textAlign: 'center', marginTop: 16 }}>
              <div style={{ fontSize: 'var(--fs-small)', fontWeight: 500, marginBottom: 8 }}>{t('Scan to pay via PromptPay, then attach your slip below', 'สแกนจ่ายผ่านพร้อมเพย์ แล้วแนบสลิปด้านล่าง')}</div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {PAYMENT_QR_URL && <img src={PAYMENT_QR_URL} alt="PromptPay QR" style={{ width: 220, maxWidth: '80%', borderRadius: 12, border: '1px solid var(--mt-line)', display: 'block', margin: '0 auto' }} />}
            </div>

            {/* Slip upload */}
            <div style={{ marginTop: 14 }}>
              <input ref={parkingSlipRef} type="file" accept="image/*" onChange={e => uploadParkingSlip(e.target.files?.[0] ?? null)} style={{ display: 'none' }} />
              <button type="button" onClick={() => parkingSlipRef.current?.click()} disabled={parkingUploading}
                style={{ width: '100%', padding: '14px 12px', borderRadius: 12, border: `2px dashed ${parkingSlipPath ? 'var(--mt-success, #16A34A)' : 'var(--mt-line)'}`, background: parkingSlipPath ? '#F0FDF4' : '#F4F7FB', cursor: parkingUploading ? 'progress' : 'pointer', color: parkingSlipPath ? '#15803D' : 'var(--mt-ink)', fontSize: 'var(--fs-body)', fontWeight: 500 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {parkingUploading ? <SpinnerIcon /> : parkingSlipPath ? <CheckCircleIcon /> : <PaperclipIcon />}
                  {parkingUploading ? t('Uploading…', 'กำลังอัปโหลด…') : parkingSlipPath ? t('Slip attached · tap to replace', 'แนบสลิปแล้ว · แตะเพื่อเปลี่ยน') : t('Attach transfer slip', 'แนบสลิปโอนเงิน')}
                </span>
              </button>
            </div>

            <div style={{ marginTop: 12 }}>
              <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>{t('Transfer time (if any)', 'เวลาที่โอน (ถ้ามี)')}</label>
              <input className="form-input" value={parkingTransferTime} onChange={e => setParkingTransferTime(e.target.value)} placeholder="e.g. 14:30" />
            </div>
          </div>
        )}

        {/* Parking terms — kept at the bottom to cover all of the above */}
        <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.5, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--mt-line)' }}>
          <div style={{ fontWeight: 600, marginBottom: 6, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <AlertIcon style={{ color: '#B45309', marginTop: 1 }} />{t('After parking, please close and lock the parking gate every time.', 'จอดรถเสร็จแล้ว รบกวนปิดและล็อกประตูที่จอดรถทุกครั้ง')}
          </div>
          <div style={{ color: 'var(--mt-muted)' }}>
            {t('Please take care of your belongings. The property reserves the right and is not responsible for any loss of or damage to your vehicle or belongings.', 'กรุณาดูแลทรัพย์สินของท่าน ทางที่พักขอสงวนสิทธิ์และไม่รับผิดชอบต่อความสูญหายหรือเสียหายของรถและทรัพย์สิน')}
          </div>
        </div>
      </section>

      {/* House rules + consent */}
      <section style={{ background: '#fff', borderRadius: 16, padding: 20, margin: '0 16px 16px', border: '1px solid var(--mt-line)' }}>
        <div style={{ textAlign: 'center', marginBottom: 6 }}>
          <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-title)', color: 'var(--mt-terracotta)', letterSpacing: '.05em' }}>
            {isAirbnb ? t('GOOD TO KNOW', 'ข้อมูลการเข้าพัก') : t('HOUSE RULES', 'กฎการเข้าพัก')}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontStyle: 'italic', marginTop: 2 }}>
            {t('Welcome to your home in Hat Yai', 'ยินดีต้อนรับสู่บ้านของคุณที่หาดใหญ่')}
          </div>
        </div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textAlign: 'center', lineHeight: 1.5, marginBottom: 18, paddingBottom: 14, borderBottom: '1px solid var(--mt-line)' }}>
          {isAirbnb
            ? t('Your house rules are the ones on your Airbnb listing. Below is how your stay works.', 'กฎการเข้าพักของท่านเป็นไปตามที่แสดงในประกาศบน Airbnb ด้านล่างคือข้อมูลการเข้าพัก')
            : t("We're so glad to have you with us. To make every stay comfortable for everyone, please review the guidelines below.", 'เราดีใจมากที่ได้ต้อนรับคุณ เพื่อให้ทุกคนพักอย่างสบายใจ รบกวนอ่านข้อแนะนำด้านล่างนี้ครับ')}
        </div>

        <Rule icon={<ClockIcon />} title={t('Check-in & Check-out', 'เช็คอิน & เช็คเอาต์')}>
          <div style={{ display: 'flex', gap: 16, marginBottom: 6 }}>
            <div><strong style={{ color: 'var(--mt-terracotta)' }}>15:00</strong> <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{t('check-in', 'เช็คอิน')}</span></div>
            <div><strong style={{ color: 'var(--mt-terracotta)' }}>12:00</strong> <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{t('check-out', 'เช็คเอาต์')}</span></div>
          </div>
          {t("Need early check-in or late check-out? Just let us know in advance — we'll do our best to accommodate.", 'ต้องการเช็คอินก่อนเวลา หรือเช็คเอาต์สาย? แจ้งล่วงหน้าได้เลย เราจะพยายามจัดให้ครับ')}
        </Rule>

        <Rule icon={<KeypadIcon />} title={t('Smart Lock Entry', 'ประตูล็อกอัจฉริยะ')}>
          {tx(<>
            • Your door code will be sent <strong>1 day before check-in</strong><br />
            • Please keep your code private — do not share with anyone outside your booking<br />
            • Lock the door every time you leave the house
          </>, <>
            • รหัสประตูจะส่งให้<strong>ก่อนวันเช็คอิน 1 วัน</strong><br />
            • กรุณาเก็บรหัสเป็นความลับ ไม่แชร์ให้คนนอกการจอง<br />
            • ล็อกประตูทุกครั้งที่ออกจากบ้าน
          </>)}
        </Rule>

        <Rule icon={<UsersIcon />} title={t('Number of Guests', 'จำนวนผู้เข้าพัก')}>
          {tx(<>
            Maximum capacity: <strong>8 guests · 4 bedrooms · 3 floors</strong><br />
            • Please register the actual number of guests when booking<br />
            • No additional overnight visitors outside the booking<br />
            • <AlertIcon style={WARN} /> Unregistered extra guests may incur additional charges
          </>, <>
            รับได้สูงสุด <strong>8 ท่าน · 4 ห้องนอน · 3 ชั้น</strong><br />
            • กรุณาแจ้งจำนวนผู้เข้าพักตามจริงตอนจอง<br />
            • ไม่อนุญาตให้ค้างคืนเกินจำนวนที่จองไว้<br />
            • <AlertIcon style={WARN} /> หากมีผู้เข้าพักเกินโดยไม่แจ้ง อาจมีค่าใช้จ่ายเพิ่ม
          </>)}
        </Rule>

        {/* Hat Yai is a whole house — no dormitory, no lockers — so the
            locker line that Thungsao's rules carry has nothing to point at
            here and is left off rather than promising a cupboard that is not
            in the building. */}
        <Rule icon={<LockIcon />} title={t('Valuables', 'ของมีค่า')}>
          {t('Please take responsibility for your own belongings. The property is not responsible for items that go missing.',
             'โปรดรับผิดชอบต่อทรัพย์สินของท่าน หากสูญหายทางที่พักจะไม่รับผิดชอบ')}
        </Rule>

        <Rule icon={<NoSmokingIcon />} title={t('No Smoking', 'ห้ามสูบบุหรี่')}>
          {tx(<>
            Strictly no smoking inside the house — including e-cigarettes. Smoking is permitted outside the property only.<br />
            <AlertIcon style={WARN} /> Smoke odor inside will incur a special cleaning fee.
          </>, <>
            ห้ามสูบบุหรี่ในบ้านโดยเด็ดขาด รวมถึงบุหรี่ไฟฟ้า สูบได้เฉพาะนอกตัวบ้านเท่านั้น<br />
            <AlertIcon style={WARN} /> หากมีกลิ่นบุหรี่ภายในบ้าน จะมีค่าทำความสะอาดพิเศษ
          </>)}
        </Rule>

        <Rule icon={<PawIcon />} title={t('No Pets', 'ไม่อนุญาตสัตว์เลี้ยง')}>
          {t("We're sorry, pets are not allowed on the property. This is to ensure cleanliness for all future guests.", 'ขออภัย ไม่อนุญาตให้นำสัตว์เลี้ยงเข้าพัก เพื่อความสะอาดสำหรับผู้เข้าพักท่านต่อไป')}
        </Rule>

        <Rule icon={<VolumeIcon />} title={t('Noise & Parties', 'เสียงรบกวน & งานเลี้ยง')}>
          {tx(<>
            • Quiet hours after <strong>10:00 PM</strong> — please respect our neighbors<br />
            • No large parties or events inside the house<br />
            • Normal family gatherings & dining are welcome
          </>, <>
            • งดเสียงดังหลัง <strong>22:00 น.</strong> — เพื่อไม่รบกวนเพื่อนบ้าน<br />
            • ไม่อนุญาตให้จัดปาร์ตี้หรืออีเวนต์ขนาดใหญ่ในบ้าน<br />
            • รวมญาติหรือทานข้าวกันตามปกติ ยินดีครับ
          </>)}
        </Rule>

        <Rule icon={<HomeIcon />} title={t('Care for the Home', 'ช่วยกันดูแลบ้าน')}>
          {tx(<>
            • Please treat the home as you would your own<br />
            • Bag trash &amp; place at the front of the house before check-out<br />
            • Turn off AC &amp; lights when leaving<br />
            • Report any accidental damage — we appreciate honesty
          </>, <>
            • ดูแลบ้านเหมือนบ้านของคุณเองนะครับ<br />
            • มัดถุงขยะแล้ววางไว้หน้าบ้านก่อนเช็คเอาต์<br />
            • ปิดแอร์และไฟทุกครั้งที่ออกจากบ้าน<br />
            • หากทำของเสียหายโดยไม่ตั้งใจ แจ้งได้เลย เราขอบคุณที่ตรงไปตรงมา
          </>)}
        </Rule>

        {/* Repeats the rule for a guest who scrolled past the section above.
            Like that section it says nothing about where the space is or where
            its key hangs — that is stay-pass material, after check-in. */}
        <Rule icon={<ParkingIcon />} title={t('Parking', 'ที่จอดรถ')}>
          {tx(<>
            • Your stay includes <strong>one reserved parking space</strong>, free of charge<br />
            • Extra cars: <strong>THB {EXTRA_PARKING_THB} per car per night</strong> — book it in the parking section above<br />
            • The location and the key are on your stay pass, after check-in<br />
            • Please close and lock the parking gate every time
          </>, <>
            • การเข้าพักมี<strong>ที่จอดรถ 1 คัน ฟรี</strong><br />
            • รถเพิ่ม <strong>คันละ {EXTRA_PARKING_THB} บาทต่อคืน</strong> — จองได้ที่หัวข้อที่จอดรถด้านบน<br />
            • ตำแหน่งที่จอดและกุญแจ จะแจ้งในบัตรเข้าพักหลังเช็คอิน<br />
            • รบกวนปิดและล็อกประตูที่จอดรถทุกครั้ง
          </>)}
        </Rule>

        <Rule icon={<CameraIcon />} title={t('Photography', 'ถ่ายรูป')}>
          {tx(<>
            Feel free to take photos around the house. Tag us{HOTEL_INSTAGRAM && <> <strong>{HOTEL_INSTAGRAM}</strong></>} on Instagram — we&apos;d love to see your stay!
          </>, <>
            ถ่ายรูปในบ้านได้ตามสบายครับ แท็ก{HOTEL_INSTAGRAM && <> <strong>{HOTEL_INSTAGRAM}</strong></>} บนอินสตาแกรมได้เลย เราอยากเห็นภาพการพักของคุณ!
          </>)}
        </Rule>

        <div style={{ marginTop: 16, padding: 14, background: '#F4F7FB', borderRadius: 10, textAlign: 'center' }}>
          <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 600, color: 'var(--mt-terracotta)', marginBottom: 6, display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
            <ChatIcon />{t("NEED ANYTHING? WE'RE HERE 24/7", 'ต้องการอะไร บอกได้ตลอด 24 ชม.')}
          </div>
          <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>
            {HOTEL_CONTACT_LINE}
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 14, marginTop: 18, background: '#EEF5FF', borderRadius: 10, cursor: 'pointer', border: '1px solid #C9DDF5' }}>
          <input
            id="field-tm30"
            type="checkbox"
            checked={tm30Consent}
            onChange={e => setTm30Consent(e.target.checked)}
            style={{ marginTop: 3, width: 18, height: 18, accentColor: 'var(--mt-terracotta)' }}
          />
          <span style={{ fontSize: 'var(--fs-small)', lineHeight: 1.5 }}>
            {isAirbnb
              ? t("As required by Thai law, I consent to all guests' passport or ID details and photos being submitted to Thai immigration (TM-30). *", 'ข้าพเจ้ายินยอมให้ส่งข้อมูลและรูปถ่ายพาสปอร์ตหรือบัตรประชาชนของผู้เข้าพักทุกท่านให้สำนักงานตรวจคนเข้าเมือง (ตม.30) ตามที่กฎหมายกำหนด *')
              : t("I have read and accept the house rules above. I also consent to all guests' passport details and photos being submitted to Thai immigration (TM-30 compliance). *", 'ข้าพเจ้าได้อ่านและยอมรับกฎการเข้าพักข้างต้น และยินยอมให้ส่งข้อมูลพาสปอร์ตและรูปถ่ายของผู้เข้าพักทุกท่านให้สำนักงานตรวจคนเข้าเมือง (ตม.30) *')}
          </span>
        </label>
      </section>

      {!isAirbnb && <section id="field-signature" tabIndex={-1} style={{ background: '#fff', borderRadius: 16, padding: 18, margin: '0 16px 16px', border: '1px solid var(--mt-line)' }}>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginBottom: 4 }}>{t('Signature *', 'ลายเซ็น *')}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 12 }}>{t('Sign with your finger or mouse below (primary guest only)', 'เซ็นด้วยนิ้วหรือเมาส์ด้านล่าง (เฉพาะผู้เข้าพักหลัก)')}</div>
        <canvas
          ref={canvasRef}
          width={600} height={180}
          style={{ width: '100%', height: 180, border: '1px dashed var(--mt-line)', borderRadius: 10, background: '#F4F7FB', touchAction: 'none', display: 'block' }}
          onMouseDown={startDraw} onMouseMove={moveDraw} onMouseUp={endDraw} onMouseLeave={endDraw}
          onTouchStart={startDraw} onTouchMove={moveDraw} onTouchEnd={endDraw}
        />
        <button onClick={clearSig} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, background: 'transparent', border: '1px solid var(--mt-line)', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', cursor: 'pointer' }}>
          {t('Clear signature', 'ล้างลายเซ็น')}
        </button>
      </section>}

      <div style={{ padding: '0 16px 32px' }}>
        {/* role=alert so a screen reader announces it; the cursor has already
            been moved to the field this is about. */}
        {formErr && (
          <div role="alert" style={{
            marginBottom: 12, padding: '12px 14px', borderRadius: 12,
            background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B',
            fontSize: 'var(--fs-small)', lineHeight: 1.55,
          }}>{formErr}</div>
        )}
        <button
          onClick={submit}
          disabled={submitting}
          style={{
            width: '100%', padding: 16, borderRadius: 12,
            background: submitting ? '#999' : 'var(--mt-terracotta)',
            color: '#fff', border: 'none', fontSize: 'var(--fs-heading)', fontWeight: 500,
            cursor: submitting ? 'not-allowed' : 'pointer',
            boxShadow: '0 10px 24px -10px rgba(23,116,237,.6)',
          }}
        >
          {submitting ? t('Submitting…', 'กำลังส่ง…') : t(`Submit check-in for ${numGuests} guest${numGuests !== 1 ? 's' : ''}`, `ส่งข้อมูลเช็คอิน ${numGuests} ท่าน`)}
        </button>
        <button type="button" onClick={() => goStep(step - 1)}
          style={{ width: '100%', marginTop: 10, padding: 14, borderRadius: 12, background: '#fff', border: '1px solid var(--mt-line)', fontSize: 'var(--fs-body)', color: 'var(--mt-ink)', cursor: 'pointer' }}>
          {t('Back', 'ย้อนกลับ')}
        </button>
        <div style={{ textAlign: 'center', marginTop: 14, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>
          {tx(<>Your smart-lock code will be sent <strong>1 day before check-in</strong>.<br />Need help?{HOTEL_LINE && <> LINE <strong>{HOTEL_LINE}</strong> ·</>} we&apos;re here 24/7.</>, <>รหัสประตูจะส่งให้<strong>ก่อนวันเช็คอิน 1 วัน</strong><br />ต้องการความช่วยเหลือ? LINE <strong>@245qdfzu</strong> · เราอยู่ตลอด 24 ชม.</>)}
        </div>
      </div>
      </>}

      <style jsx global>{`
        body { background: var(--mt-bg) !important; }
        .form-input {
          width: 100%; padding: 11px 14px; border-radius: 10px;
          border: 1px solid var(--mt-line); background: #fff; font-size: 15px;
          color: var(--mt-ink); outline: none; font-family: inherit;
        }
        .form-input:focus { border-color: var(--mt-terracotta); }
      `}</style>
    </Wrap>
    </LangCtx.Provider>
  )
}

// ─── Guest section ────────────────────────────────────────────────────
/**
 * The guest's own photo in the upload tile: the scan line over it while it is
 * uploaded and read, and a green badge once it is in.
 */
function ScanPhoto({ src, scanning, badge, onBroken }: { src: string; scanning?: boolean; badge?: string; onBroken: () => void }) {
  return (
    <div style={{ position: 'relative', width: '100%', height: 170, borderRadius: 9, overflow: 'hidden', background: '#EFE7DE' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" onError={onBroken} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      {scanning && <IdScanOverlay />}
      {badge && (
        <span style={{ position: 'absolute', top: 8, right: 8, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, background: '#16A34A', color: '#fff', fontSize: 'var(--fs-caption)', fontWeight: 600 }}>
          <CheckIcon stroke={2.4} />{badge}
        </span>
      )}
    </div>
  )
}

function GuestSection({
  index, guest, isPrimary, ocrEnabled, phone, setPhone, email, setEmail, onChange, onFile,
}: {
  index: number
  guest: GuestForm
  isPrimary: boolean
  ocrEnabled: boolean
  phone: string
  setPhone: (s: string) => void
  email: string
  setEmail: (s: string) => void
  onChange: (patch: Partial<GuestForm>) => void
  onFile: (file: File | null) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  // The preview is drawn unless this phone cannot (some HEIC): then the drawn card.
  const [photoBroken, setPhotoBroken] = useState(false)
  useEffect(() => { setPhotoBroken(false) }, [guest.preview])
  const showPhoto = !!guest.preview && !photoBroken
  const { t, tx, lang } = useT()

  return (
    <section style={{ background: '#fff', borderRadius: 16, padding: 18, margin: '0 16px 16px', border: '1px solid var(--mt-line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <div style={{
          width: 28, height: 28, borderRadius: '50%',
          background: 'var(--mt-terracotta)', color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 'var(--fs-small)', fontWeight: 700,
        }}>{index + 1}</div>
        <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500 }}>
          {isPrimary ? t('Primary guest', 'ผู้เข้าพักหลัก') : t(`Guest #${index + 1}`, `ผู้เข้าพักคนที่ ${index + 1}`)}
        </div>
        {isPrimary && (
          <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-micro)', padding: '3px 8px', background: '#EEF5FF', color: 'var(--mt-terracotta)', borderRadius: 20, fontWeight: 600 }}>
            {t('CONTACT', 'ผู้ติดต่อ')}
          </span>
        )}
      </div>
      <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', marginBottom: 16 }}>
        {isPrimary
          ? t("We'll send the door code to this person on arrival day.", 'เราจะส่งรหัสประตูให้ท่านนี้ในวันเข้าพัก')
          : t('Required for TM-30. Photo will be deleted after immigration submission.', 'จำเป็นสำหรับ ตม.30 · รูปจะถูกลบหลังส่งข้อมูลให้ตรวจคนเข้าเมือง')}
      </div>
      {!isPrimary && (
        <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.5, color: 'var(--mt-ink)', marginBottom: 16, padding: '10px 12px', background: '#F4F7FB', borderRadius: 10, border: '1px solid var(--mt-line)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <FamilyIcon style={{ color: 'var(--mt-terracotta)', marginTop: 1 }} /><span>{tx(<><strong>Child on a family Border Pass?</strong> Add each person here, upload the Border Pass page that lists them (the same photo is fine), and fill in their name, date of birth and IC / BC number.</>, <><strong>เด็กที่อยู่ในบอร์เดอร์พาสของครอบครัว?</strong> เพิ่มทีละคนตรงนี้ อัปโหลดหน้าบอร์เดอร์พาสที่มีชื่อเขา (ใช้รูปเดิมได้) แล้วกรอกชื่อ วันเกิด และเลข IC / BC</>)}</span>
        </div>
      )}

      {/* Passport / ID photo — do this first: AI reads it and fills the form for you.
          The id is where "please upload a photo" scrolls to.
          "ID card" is said as the THAI ID card, for Thai nationals, everywhere
          a guest reads it: a foreign guest who reads "or ID" photographs their
          own country's ID card, which cannot be filed for TM-30 — and only finds
          out after the upload, from the red box below. */}
      <div id={`guest-${index}-photo`} tabIndex={-1} style={{ marginBottom: 16, outline: 'none', scrollMarginTop: 16 }}>
        <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 8, fontFamily: 'var(--ff-mono)' }}>
          {t('Passport / Border Pass photo *', 'รูปพาสปอร์ต / บอร์เดอร์พาส *')}
        </label>
        {ocrEnabled && !guest.passport_path && !guest.scanning && !guest.uploading && (
          <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '10px 12px', background: '#EEF5FF', border: '1px solid #C9DDF5', borderRadius: 10, marginBottom: 10 }}>
            <SparkleIcon style={{ color: 'var(--mt-terracotta)', marginTop: 1 }} />
            <div style={{ fontSize: 'var(--fs-caption)', lineHeight: 1.5, color: 'var(--mt-ink)' }}>
              {tx(<><strong>Upload a photo of your passport or Border Pass and we&apos;ll fill in your details automatically.</strong> Just check they&apos;re correct before submitting.</>, <><strong>อัปโหลดรูปพาสปอร์ตหรือบอร์เดอร์พาส แล้วเราจะกรอกข้อมูลให้อัตโนมัติ</strong> ตรวจสอบความถูกต้องก่อนกดส่งนะครับ</>)}
            </div>
          </div>
        )}
        {/* accept="image/*", not a list of four MIME types.
            A named list is what a phone's picker filters its gallery by, and
            a photo it cannot classify — a HEIC the browser reports with an
            empty type, a screenshot, a scan saved from a chat app — is simply
            not offered, so the guest taps and finds their passport photo
            missing with nothing on screen explaining why. The upload route
            already decides what it will keep by extension, and OCR fails
            gracefully on anything it cannot read, so the picker has no reason
            to be the strict one. */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          // Cleared after each pick, so choosing the SAME photo again after a
          // failed upload still fires onChange.
          onChange={e => { onFile(e.target.files?.[0] ?? null); e.target.value = '' }}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={guest.uploading || guest.scanning}
          style={{
            width: '100%',
            padding: showPhoto && (guest.uploading || guest.scanning || guest.passport_path) ? 8 : '18px 12px',
            borderRadius: 12,
            border: `2px dashed ${guest.passport_path && !guest.scanning ? 'var(--mt-success, #16A34A)' : 'var(--mt-line)'}`,
            background: guest.passport_path && !guest.scanning ? '#F0FDF4' : '#F4F7FB',
            cursor: guest.uploading || guest.scanning ? 'progress' : 'pointer',
            color: guest.passport_path && !guest.scanning ? '#15803D' : 'var(--mt-ink)',
            fontSize: 'var(--fs-body)',
            fontWeight: 500,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {/* Uploading and being read: the scan runs over the guest's own photo,
              as on /stay. A phone that cannot draw the file (some HEIC) gets
              the drawn card — the words are in IdScanStatus below either way. */}
          {(guest.uploading || guest.scanning) && (
            showPhoto
              ? <ScanPhoto src={guest.preview!} scanning onBroken={() => setPhotoBroken(true)} />
              : <div style={{ width: '100%', maxWidth: 260 }}><IdScanCard height={120} /></div>
          )}
          {guest.uploading && !ocrEnabled && (
            <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 400 }}>{t('Uploading…', 'กำลังอัปโหลด…')}</span>
          )}
          {!guest.uploading && !guest.scanning && guest.passport_path && (
            showPhoto
              ? (
                <>
                  <ScanPhoto src={guest.preview!} onBroken={() => setPhotoBroken(true)}
                    badge={t('Photo uploaded', 'อัปโหลดรูปแล้ว')} />
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 400 }}>{t('Tap to replace', 'แตะเพื่อเปลี่ยนรูป')}</span>
                </>
              ) : (
                <>
                  <CheckCircleIcon size={28} />
                  {t('Photo uploaded', 'อัปโหลดรูปแล้ว')}
                  <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 400 }}>{t('Tap to replace', 'แตะเพื่อเปลี่ยนรูป')}</span>
                </>
              )
          )}
          {!guest.uploading && !guest.scanning && !guest.passport_path && (
            <>
              <CameraIcon size={30} stroke={1.5} style={{ color: 'var(--mt-terracotta)' }} />
              {t('Tap to take a photo — or choose one from your gallery', 'แตะเพื่อถ่ายรูป — หรือเลือกรูปจากคลังภาพ')}
              {/* Which document, by who is holding it — the Thai ID card is the
                  one a Thai guest has on them, and the one a foreign guest may not use. */}
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', fontWeight: 400, lineHeight: 1.55, marginTop: 2 }}>
                {tx(<>Foreign guests: <b>passport</b> or <b>Border Pass</b></>, <>ชาวต่างชาติ: <b>พาสปอร์ต</b> หรือ <b>บอร์เดอร์พาส</b></>)}
                <br />
                {tx(<>Thai nationals: <b>Thai ID card</b> or passport</>, <>คนไทย: <b>บัตรประชาชน</b> หรือพาสปอร์ต</>)}
              </span>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', fontWeight: 400 }}>{ocrEnabled ? t("we'll fill the form in for you · ", 'เราจะกรอกฟอร์มให้ · ') : ''}JPG / PNG / HEIC · {t('max 10 MB', 'ไม่เกิน 10 MB')}</span>
            </>
          )}
        </button>
        {guest.upload_error && (
          <div style={{ marginTop: 8, padding: '6px 10px', background: '#FEE2E2', color: '#991B1B', borderRadius: 6, fontSize: 'var(--fs-caption)' }}>
            {guest.upload_error}
          </div>
        )}
        {(guest.scanning || (guest.uploading && ocrEnabled)) && <IdScanStatus state="scanning" lang={lang} style={{ marginTop: 10 }} />}
        {guest.ai_filled && !guest.scanning && !foreignNonPassport(guest) && <IdScanStatus state="filled" lang={lang} style={{ marginTop: 10 }} />}
        {guest.scan_failed && !guest.scanning && <IdScanStatus state="failed" lang={lang} style={{ marginTop: 10 }} />}
        {!guest.scanning && foreignNonPassport(guest) && (
          <div style={{ marginTop: 8, padding: '10px 12px', background: '#FEE2E2', color: '#991B1B', borderRadius: 8, fontSize: 'var(--fs-caption)', lineHeight: 1.5, border: '1px solid #FCA5A5', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <AlertIcon style={{ marginTop: 1 }} /><span>{tx(<><strong>Foreign guests must upload a passport or Border Pass</strong> — an ID card is accepted for Thai nationals only. Please take a photo of your passport or Border Pass to continue.</>, <><strong>ชาวต่างชาติต้องใช้พาสปอร์ตหรือบอร์เดอร์พาสเท่านั้น</strong> (บัตรประชาชนใช้ได้เฉพาะคนไทย) กรุณาถ่ายรูปพาสปอร์ตหรือบอร์เดอร์พาสเพื่อดำเนินการต่อ</>)}</span>
          </div>
        )}
      </div>

      <FormField label={t('Full name (as on document) *', 'ชื่อ-นามสกุล (ตามเอกสาร) *')}>
        <input id={`guest-${index}-name`} className="form-input" value={guest.full_name} onChange={e => onChange({ full_name: e.target.value })} />
      </FormField>
      {/* Named for the guest's nationality once it is known (the reader fills
          it in from the photo): a Thai guest is asked for the ID card number,
          a foreign one never is. */}
      <FormField label={
        guest.nationality === 'THA' ? t('Thai ID card / passport number *', 'เลขบัตรประชาชน / พาสปอร์ต *')
        : guest.nationality ? t('Passport / Border Pass number *', 'เลขพาสปอร์ต / บอร์เดอร์พาส *')
        : t('Passport / Border Pass number (Thai nationals: ID card) *', 'เลขพาสปอร์ต / บอร์เดอร์พาส (คนไทย: เลขบัตรประชาชน) *')
      }>
        <input id={`guest-${index}-passport`} className="form-input" value={guest.passport_number} onChange={e => onChange({ passport_number: e.target.value })} />
      </FormField>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <FormField label={t('Nationality *', 'สัญชาติ *')}>
          <NationalityPicker
            id={`guest-${index}-nationality`}
            className="form-input"
            value={guest.nationality}
            onChange={code => onChange({ nationality: code })}
          />
        </FormField>
        <FormField label={t('Gender *', 'เพศ *')}>
          <select id={`guest-${index}-gender`} className="form-input" value={guest.gender} onChange={e => onChange({ gender: e.target.value })}>
            <option value="">—</option>
            <option value="M">{t('Male', 'ชาย')}</option>
            <option value="F">{t('Female', 'หญิง')}</option>
          </select>
        </FormField>
      </div>
      <FormField label={t('Date of birth', 'วันเกิด')}>
        <input type="date" className="form-input" value={guest.date_of_birth} onChange={e => onChange({ date_of_birth: e.target.value })} />
      </FormField>

      {isPrimary && (
        <>
          <FormField label={t('Phone (with country code) *', 'เบอร์โทร (พร้อมรหัสประเทศ) *')}>
            <input id="field-phone" className="form-input" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+66 …" />
          </FormField>
          <FormField label={t('Email *', 'อีเมล *')}>
            <input id="field-email" className="form-input" value={email} onChange={e => setEmail(e.target.value)} />
          </FormField>
        </>
      )}
    </section>
  )
}

function Wrap({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', maxWidth: 540, margin: '0 auto', background: 'var(--mt-bg)' }}>
      {children}
    </div>
  )
}

/** The amber of a "mind this" line inside a rule. */
const WARN: React.CSSProperties = { color: '#B45309' }

function Rule({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--mt-line)' }}>
      <div style={{ flexShrink: 0, width: 34, height: 34, borderRadius: 10, background: '#EEF5FF', color: 'var(--mt-terracotta)', display: 'grid', placeItems: 'center', fontSize: 20 }}>{icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 'var(--fs-caption)', fontWeight: 700, color: 'var(--mt-terracotta)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 4 }}>{title}</div>
        <div style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-ink)', lineHeight: 1.55 }}>{children}</div>
      </div>
    </div>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: 'block', fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, fontFamily: 'var(--ff-mono)' }}>{label}</label>
      {children}
    </div>
  )
}

function Err({ msg }: { msg: string }) {
  const { t } = useT()
  return (
    <div style={{ padding: 32, textAlign: 'center' }}>
      <div style={{ marginBottom: 12, color: '#B45309' }}><AlertIcon size={44} stroke={1.5} /></div>
      <div style={{ fontSize: 'var(--fs-heading)', fontWeight: 500, marginBottom: 8 }}>{t('Link not valid', 'ลิงก์ใช้งานไม่ได้')}</div>
      <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-body)' }}>{msg}</div>
      <div style={{ marginTop: 16, fontSize: 'var(--fs-small)', color: 'var(--mt-muted)' }}>
        {t('Please ask the host to resend your check-in link.', 'กรุณาติดต่อเจ้าของที่พักเพื่อขอลิงก์เช็คอินใหม่')}
      </div>
    </div>
  )
}

/** Where the guest is: one dot per page, the current one long. */
function StepDots({ step, total }: { step: number; total: number }) {
  const { t } = useT()
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, margin: '4px 16px 10px' }}>
      <div style={{ display: 'flex', gap: 5 }} aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} style={{ height: 6, width: i === step ? 22 : 6, borderRadius: 999, background: i <= step ? 'var(--mt-terracotta)' : 'var(--mt-line)', transition: 'width .2s' }} />
        ))}
      </div>
      <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>{t(`Step ${step + 1} of ${total}`, `ขั้นที่ ${step + 1} จาก ${total}`)}</span>
    </div>
  )
}

/** Back / Next under a step, with the step's own error above them. */
function StepNav({ err, onBack, onNext, nextLabel }: { err: string | null; onBack?: () => void; onNext: () => void; nextLabel: string }) {
  const { t } = useT()
  return (
    <div style={{ padding: '0 16px 32px' }}>
      {err && (
        <div role="alert" style={{ marginBottom: 12, padding: '12px 14px', borderRadius: 12, background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: 'var(--fs-small)', lineHeight: 1.55 }}>{err}</div>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        {onBack && (
          <button type="button" onClick={onBack}
            style={{ flex: '0 0 auto', padding: '16px 18px', borderRadius: 12, background: '#fff', border: '1px solid var(--mt-line)', fontSize: 'var(--fs-body)', color: 'var(--mt-ink)', cursor: 'pointer' }}>
            {t('Back', 'ย้อนกลับ')}
          </button>
        )}
        <button type="button" onClick={onNext}
          style={{ flex: 1, padding: 16, borderRadius: 12, background: 'var(--mt-terracotta)', color: '#fff', border: 'none', fontSize: 'var(--fs-body)', fontWeight: 600, cursor: 'pointer', boxShadow: '0 10px 24px -10px rgba(23,116,237,.6)' }}>
          {nextLabel}
        </button>
      </div>
    </div>
  )
}

function ThankYou({ booking, doorCode, token }: { booking: BookingForGuest; doorCode: string | null; token: string }) {
  const { t, tx, lang } = useT()
  const isHatyai = /hatyai/i.test(booking.properties?.name || '')

  // The way to reach the desk from the screen the guest is actually on.
  //
  // The chat lived only on the stay pass. But a guest who has just submitted
  // this form lands here, and here is where the door code and the house guide
  // are — nothing sends them to the pass, so for them the chat did not exist.
  // What they had instead was a WhatsApp number, which is a different inbox
  // from the one the admin screens watch.
  //
  // Same token as the pass (both are the booking's checkin_form_token), so
  // this is the same thread the desk already sees, not a second one. The peek
  // gives the three things the button needs; if it fails, or the chat is shut
  // (before check-in, after check-out), no button is drawn.
  const [chat, setChat] = useState<{ channel: string; unread: number; latest: { id: string; body: string; at: string } | null } | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`/api/stay/chat?token=${encodeURIComponent(token)}&peek=1`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!alive || !d || d.closed || !d.channel) return
        setChat({ channel: d.channel, unread: d.unread ?? 0, latest: d.latest ?? null })
      })
      .catch(() => { /* the rest of the screen is what matters */ })
    return () => { alive = false }
  }, [token])

  // The second number a Hat Yai guest needs standing at the door.
  //
  // It was only inside the "Key Card Access" section of the house guide, which
  // is a collapsed accordion — so the code that opens the box holding the key
  // card was one tap further away than the guide explaining what the key card
  // is for. It belongs beside the door code: those two numbers are the whole of
  // getting in, and a guest at the gate should not be opening menus.
  const lockbox = isHatyai ? (booking.properties?.lockbox_code || null) : null
  const lockboxBlock = lockbox && (
    <>
      <div style={{ fontSize: 'var(--fs-caption)', textTransform: 'uppercase', letterSpacing: '.18em', opacity: .9, fontFamily: 'var(--ff-mono)', display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}>
        <KeyIcon />{t('Lockbox code', 'รหัสกล่องกุญแจ')}
      </div>
      <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: '.15em', fontFamily: 'var(--ff-mono)', margin: '6px 0 4px' }}>{lockbox}</div>
      <div style={{ fontSize: 'var(--fs-caption)', opacity: .92, lineHeight: 1.5 }}>
        {t('The lockbox is on the right-hand side at the front of the house. Inside you’ll find your key card and the outer gate key.',
           'กล่องกุญแจอยู่ด้านขวามือบริเวณหน้าบ้าน ข้างในมีคีย์การ์ดและกุญแจประตูรั้ว')}
      </div>
    </>
  )

  return (
    <div style={{ padding: 24, textAlign: 'center' }}>
      <div style={{ width: 70, height: 70, borderRadius: '50%', background: 'var(--mt-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '20px auto 16px', color: '#fff' }}><CheckIcon size={38} stroke={2.4} /></div>
      {/* States the outcome rather than saying goodbye. A guest who has just
          submitted the form wants to know it went through; "see you soon" reads
          as the end of a conversation and left them looking for confirmation.
          The farewell moved into the line below, where it is not doing the
          work of a heading. */}
      <div style={{ fontFamily: 'var(--ff-serif)', fontSize: 'var(--fs-display-md)', lineHeight: 1.15, marginBottom: 8 }}>{t('Check-in complete', 'เช็คอินเรียบร้อยแล้ว')}</div>
      <div style={{ color: 'var(--mt-muted)', fontSize: 'var(--fs-body)', lineHeight: 1.5, marginBottom: 24 }}>
        {doorCode
          ? t('Your door code is ready below — see you soon.', 'รหัสประตูของท่านอยู่ด้านล่าง แล้วพบกันครับ')
          : t('We’ll send your door code and directions on the day of arrival — see you soon.', 'เราจะส่งรหัสประตูและเส้นทางให้ในวันเข้าพัก แล้วพบกันครับ')}
      </div>

      {doorCode && (
        <div style={{ background: 'var(--mt-terracotta)', color: '#fff', borderRadius: 16, padding: '20px 16px', marginBottom: 20 }}>
          <div style={{ fontSize: 'var(--fs-caption)', textTransform: 'uppercase', letterSpacing: '.18em', opacity: .9, fontFamily: 'var(--ff-mono)', display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center' }}><KeyIcon />{t('Main door code', 'รหัสประตูหลัก')}</div>
          {/* Both properties use the same keypad: the code is only accepted
              once # is pressed, so # is shown as part of the code. */}
          <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: '.15em', fontFamily: 'var(--ff-mono)', margin: '6px 0 4px' }}>{doorCode}#</div>
          <div style={{ fontSize: 'var(--fs-caption)', opacity: .92, lineHeight: 1.5 }}>
            {t(`Valid from check-in (${fmtDate(booking.check_in_date, lang)}) to check-out.`, `ใช้ได้ตั้งแต่วันเช็คอิน (${fmtDate(booking.check_in_date, lang)}) จนถึงวันเช็คเอาต์`)}
          </div>
          {/* The sentence that used to sit here — palm, code, # — is now the
              three steps played on the keypad itself, the same drawing the stay
              pass shows. Prose cannot show the two things that actually stop
              people at this door: a panel that is dark until it is touched, and
              a # key that is drawn as a bell. */}
          <DoorGuide code={doorCode} lang={lang} tone="onDark" />
          {lockboxBlock && (
            <div style={{ borderTop: '1px solid rgba(255,255,255,.3)', marginTop: 16, paddingTop: 14 }}>
              {lockboxBlock}
            </div>
          )}
        </div>
      )}

      {/* No door code yet — it is issued the day before arrival — but the
          lockbox code does not depend on the booking and is worth having now. */}
      {!doorCode && lockboxBlock && (
        <div style={{ background: 'var(--mt-terracotta)', color: '#fff', borderRadius: 16, padding: '20px 16px', marginBottom: 20 }}>
          {lockboxBlock}
        </div>
      )}

      {isHatyai && <HatyaiGuideSection lockboxCode={booking.properties?.lockbox_code || 'ask the host'} lang={lang} title={t('House guide', 'คู่มือบ้าน')} />}

      <div style={{ background: '#fff', borderRadius: 14, padding: 20, border: '1px solid var(--mt-line)', textAlign: 'left', marginTop: isHatyai ? 16 : 0 }}>
        <div style={{ fontSize: 'var(--fs-micro)', color: 'var(--mt-muted)', textTransform: 'uppercase', letterSpacing: '.18em', fontFamily: 'var(--ff-mono)' }}>{t('Reservation #', 'หมายเลขการจอง')}</div>
        <div style={{ fontFamily: 'var(--ff-mono)', fontSize: 'var(--fs-heading)', fontWeight: 700, marginBottom: 10, color: 'var(--mt-terracotta)', wordBreak: 'break-all' }}>{guestRef(booking)}</div>
        <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.6, borderTop: '1px solid var(--mt-line)', paddingTop: 10 }}>
          <div>{t('Check-in', 'เช็คอิน')}: {fmtDate(booking.check_in_date, lang)}</div>
          <div>{t('Check-out', 'เช็คเอาต์')}: {fmtDate(booking.check_out_date, lang)}</div>
          <div>{booking.nights} {t('nights', 'คืน')} · {booking.num_guests} {t('guests', 'ท่าน')}</div>
        </div>
      </div>

      {isHatyai ? (
        <div style={{ background: '#fff', borderRadius: 14, padding: 20, border: '1px solid var(--mt-line)', textAlign: 'left', marginTop: 16 }}>
          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, marginBottom: 8, display: 'flex', gap: 7, alignItems: 'center' }}><SirenIcon style={{ color: '#B91C1C' }} />{t('Emergency numbers', 'เบอร์ฉุกเฉิน')}</div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.7, marginBottom: 14 }}>
            {t('Police', 'ตำรวจ')}: 191 · {t('Ambulance', 'รถพยาบาล')}: 1669 · {t('Fire', 'ดับเพลิง')}: 199
          </div>
          <div style={{ fontSize: 'var(--fs-small)', fontWeight: 600, marginBottom: 4, borderTop: '1px solid var(--mt-line)', paddingTop: 12, display: 'flex', gap: 7, alignItems: 'center' }}><PhoneIcon style={{ color: 'var(--mt-terracotta)' }} />{t('Host contact', 'ติดต่อเจ้าของที่พัก')}</div>
          <div style={{ fontSize: 'var(--fs-small)', color: 'var(--mt-muted)', lineHeight: 1.6 }}>
            {t('Need any assistance? Message Robin on WhatsApp (fastest response):', 'ต้องการความช่วยเหลือ? ทักหา Robin ทาง WhatsApp (ตอบเร็วที่สุด)')}<br />
            <a href={HOTEL_WA_LINK || undefined} style={{ color: 'var(--mt-terracotta)', fontWeight: 600 }}>{HOTEL_PHONE}</a>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 20, fontSize: 'var(--fs-caption)', color: 'var(--mt-muted)' }}>
          {t('Need help? Contact', 'ต้องการความช่วยเหลือ? ติดต่อ')} {booking.properties?.phone}
        </div>
      )}

      {/* The floating button sits over whatever is last on the page, so give it
          its own room rather than letting it cover the host's phone number. */}
      {chat && <div aria-hidden style={{ height: 76 }} />}
      {chat && (
        <StayChat token={token} lang={lang}
          t={(th: string, en: string) => (lang === 'th' ? th : en)}
          channel={chat.channel} initialUnread={chat.unread} initialLatest={chat.latest} />
      )}
    </div>
  )
}
