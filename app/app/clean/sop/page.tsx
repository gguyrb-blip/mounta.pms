'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BRAND_NAME } from '@/lib/brand'

interface Housekeeper { id: string; name: string }
interface SOPTask { id: string; label: string; steps?: string[] }
interface FloorGroup { floor: string; tasks: SOPTask[] }
interface Phase { id: string; num: number; emoji: string; title: string; tasks?: SOPTask[]; groups?: FloorGroup[] }

// ── 3 เฟสการทำงาน ตามลำดับ SOP ─────────────────────────────────────────
const PHASES: Phase[] = [
  {
    id: 'prep', num: 1, emoji: '🧺', title: 'เตรียมงาน',
    tasks: [
      { id: 'prep_survey', label: 'เปิดหน้าต่าง + สำรวจของเสียหาย / ของลืม', steps: [
        'เปิดหน้าต่างทุกห้องให้อากาศถ่ายเท',
        'เดินสำรวจทั้งหลัง',
        'เช็กของเสียหายหรือของลืมของแขก',
        'หากพบ → ถ่ายรูปและแจ้งเจ้าของทันที',
        'ตรวจคีย์การ์ดและแม่กุญแจประตูเหล็กหน้าบ้านว่าอยู่ในกล่องครบ',
        'เปิดห้องเก็บของชั้น 3 (รหัสจะแจ้งในวันเข้าทำห้อง)',
      ]},
      { id: 'prep_strip', label: 'ถอดผ้าใช้แล้วทุกห้อง รวมใส่ถุง', steps: [
        'ถอดผ้าใช้แล้วทุกห้องเป็นลำดับแรก',
        'รวมผ้าใช้แล้วใส่ถุงให้เรียบร้อย',
      ]},
      { id: 'prep_wash', label: 'นำผ้าไปเริ่มซักที่ Otteri ทันที', steps: [
        'นำผ้าใช้แล้วไปเริ่มซักที่ร้าน Otteri ก่อนทำความสะอาด',
        '⚠️ ห้ามรอทำความสะอาดเสร็จแล้วค่อยซัก จะไม่ทันเวลา',
      ]},
      { id: 'prep_pillow', label: 'เคาะฝุ่นหมอนอิง + ตากแดดที่ดาดฟ้า', steps: [
        'นำหมอนอิงออกจากห้องนอน',
        'เคาะฝุ่นให้เรียบร้อย',
        'นำไปตากแดดที่ดาดฟ้า (เก็บกลับมาวางในขั้นปิดงาน)',
      ]},
      { id: 'prep_gear', label: 'เตรียมผ้าสะอาดชุดสำรอง + อุปกรณ์ + ของเติม', steps: [
        'เตรียมผ้าสะอาดชุดสำรอง',
        'เตรียมอุปกรณ์ทำความสะอาด',
        'เตรียมของเติมแขก (ทิชชู่ น้ำยา ฯลฯ)',
      ]},
    ],
  },
  {
    id: 'clean', num: 2, emoji: '🧽', title: 'ทำความสะอาด (ทีละชั้น)',
    groups: [
      { floor: 'ชั้น 3', tasks: [
        { id: 'f3_room4', label: 'ห้องนอน 4 — เตียงคู่', steps: [
          'ปัดฝุ่นทุกจุด · เช็ดเฟอร์นิเจอร์',
          'ตรวจใต้เตียงและมุมห้อง',
          'ปูเตียงด้วยผ้าสะอาดชุดสำรอง · จัดหมอนและผ้าห่ม',
          'เติมทิชชู่กล่อง · เช็กไดร์เป่าผม 1 เครื่อง',
          'เช็กถังขยะและเปลี่ยนถุงใหม่',
          'เช็กแอร์ ไฟ และกลิ่นภายในห้อง',
          'ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f3_store', label: 'ห้องเก็บของ', steps: [
          'จัดผ้าสะอาดเข้าชั้น · เติมสต็อกของใช้',
          'เช็กอุปกรณ์ทำความสะอาด',
          'เช็กกุญแจเปิดขวดเติมน้ำยาให้อยู่ในตะกร้า',
          'แจ้งเจ้าของหากของใช้ใกล้หมด',
          'ล็อกประตูห้องเก็บของทุกครั้งหลังใช้งาน',
        ]},
        { id: 'f3_hall', label: 'โถงชั้น 3 + บันได', steps: [
          'กวาดพื้น · ถูพื้น',
          'เช็ดราวบันได',
          'ตรวจฝุ่นตามมุมและขั้นบันได',
        ]},
      ]},
      { floor: 'ชั้น 2', tasks: [
        { id: 'f2_room2', label: 'ห้องนอน 2 — ห้องหน้า', steps: [
          'ปัดฝุ่น · เช็ดเฟอร์นิเจอร์ · ตรวจใต้เตียงและมุมห้อง',
          'ปูเตียงด้วยผ้าสะอาดชุดสำรอง',
          'เติมทิชชู่กล่อง · เช็กไดร์เป่าผม 1 เครื่อง',
          'เช็กถังขยะและเปลี่ยนถุงใหม่',
          'เช็กแอร์ ไฟ และกลิ่น · ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f2_room3', label: 'ห้องนอน 3 — ห้องหลัง', steps: [
          'ปัดฝุ่น · เช็ดเฟอร์นิเจอร์ · ตรวจใต้เตียงและมุมห้อง',
          'ปูเตียงด้วยผ้าสะอาดชุดสำรอง',
          'เติมทิชชู่กล่อง · เช็กไดร์เป่าผม 1 เครื่อง',
          'เช็กถังขยะและเปลี่ยนถุงใหม่',
          'เช็กแอร์ ไฟ และกลิ่น · ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f2_bath', label: 'ห้องน้ำโถงชั้น 2', steps: [
          'เก็บขยะและเปลี่ยนถุงใหม่',
          'ขัดโถสุขภัณฑ์ด้านในและด้านนอก · เช็ดฝารองนั่ง',
          'ล้างอ่างล้างหน้า · เช็ดก๊อกน้ำ',
          'ขัดพื้นห้องน้ำ · ล้างบริเวณฝักบัว',
          'เช็ดกระจกให้ใส ไม่มีคราบน้ำ · เช็กท่อระบายน้ำ',
          'เติมสบู่ล้างมือ · เจลอาบน้ำ · ยาสระผมผสมครีมนวด',
          'ตั้งทิชชู่ม้วนสำรอง 2–3 ม้วน หรือตามจำนวนคืน',
          'เช็ดขวดน้ำยาและหัวปั๊ม · ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f2_hall', label: 'โถงชั้น 2 + ทีวี', steps: [
          'เช็กทีวีให้อยู่ตำแหน่งประจำ · เช็กรีโมตทีวี',
          'จัดพื้นที่โถงให้เรียบร้อย',
          'กวาดพื้น · ถูพื้น · ถ่ายรูปหลังทำเสร็จ',
        ]},
      ]},
      { floor: 'ชั้น 1', tasks: [
        { id: 'f1_room1', label: 'ห้องนอน 1 + นั่งเล่น', steps: [
          'ปูเตียงด้วยผ้าสะอาดชุดสำรอง',
          'ปัดฝุ่น · เช็ดเฟอร์นิเจอร์ · จัดห้องนั่งเล่น',
          'เช็กทีวีให้อยู่ตำแหน่งประจำ · เช็กรีโมตทีวี',
          'เติมทิชชู่กล่อง · เช็กไดร์เป่าผม 1 เครื่อง',
          'เช็กถังขยะและเปลี่ยนถุงใหม่',
          'เช็กแอร์ ไฟ และกลิ่น · ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f1_bath', label: 'ห้องน้ำในห้องนอน 1', steps: [
          'เก็บขยะและเปลี่ยนถุงใหม่',
          'ขัดโถสุขภัณฑ์ด้านในและด้านนอก · เช็ดฝารองนั่ง',
          'ล้างอ่างล้างหน้า · เช็ดก๊อกน้ำ',
          'ขัดพื้นห้องน้ำ · ล้างบริเวณฝักบัว',
          'เช็ดกระจกให้ใส ไม่มีคราบน้ำ · เช็กท่อระบายน้ำ',
          'เติมสบู่ล้างมือ · เจลอาบน้ำ · ยาสระผมผสมครีมนวด',
          'ตั้งทิชชู่ม้วนสำรอง 2–3 ม้วน หรือตามจำนวนคืน',
          'เช็ดขวดน้ำยาและหัวปั๊ม · ถ่ายรูปหลังทำเสร็จ',
        ]},
        { id: 'f1_kitchen', label: 'ห้องครัวส่วนกลาง', steps: [
          'ล้างจาน แก้ว ช้อน ส้อม ที่แขกใช้ไว้',
          'เช็ดเคาน์เตอร์ครัว · เช็ดเตา · ทำความสะอาดอ่างล้างจาน',
          'จัดเก็บอุปกรณ์ครัวให้เข้าที่',
          'เช็กตู้เย็น · ทิ้งอาหารที่แขกทิ้งไว้ (ยกเว้นของลืมสำคัญ)',
          'เติมทิชชู่กล่อง 1 กล่อง',
          'เช็กถังขยะใหญ่ข้างตู้เย็น · เปลี่ยนถุงใหม่',
          'เช็กกลิ่นครัว · ถ่ายรูปหลังทำเสร็จ',
        ]},
      ]},
    ],
  },
  {
    id: 'close', num: 3, emoji: '🔒', title: 'ปิดงาน',
    tasks: [
      { id: 'close_trash', label: 'รวมขยะทุกจุด + เปลี่ยนถุงใหม่', steps: [
        'รวมขยะจากทุกจุด: ห้องนอน 1–4, ห้องน้ำ 2 จุด, ครัว',
        'นำมารวมที่ถังขยะใหญ่ชั้น 1 ข้างตู้เย็น',
        'เปลี่ยนถุงขยะใหม่ทุกถัง',
        'เช็ดถังขยะหากมีคราบ เปียก หรือกลิ่น',
      ]},
      { id: 'close_supplies', label: 'เช็กของใช้ครบทุกจุด', steps: [
        'ทิชชู่กล่องครบ 5 จุด (ห้องนอน 1–4 + ครัว)',
        'ทิชชู่ม้วนห้องน้ำ 2 จุด ตามจำนวนคืน',
        'ทีวีครบ 2 จุด',
        'ไดร์เป่าผมครบ 4 จุด',
        'น้ำยาห้องน้ำครบทั้ง 2 จุด',
      ]},
      { id: 'close_keys', label: 'เก็บกุญแจน้ำยา + คีย์การ์ด + แม่กุญแจเข้าที่', steps: [
        'เก็บกุญแจเติมน้ำยากลับเข้าตะกร้าชั้น 3',
        'ตรวจคีย์การ์ดและแม่กุญแจประตูเหล็กให้กลับเข้ากล่องครบ',
      ]},
      { id: 'close_pillow', label: 'นำหมอนอิงกลับมาวางครบทุกห้อง' },
      { id: 'close_lock', label: 'ปิดไฟ / แอร์ / น้ำ + ล็อกทุกจุด', steps: [
        'ปิดไฟ · ปิดแอร์ · ปิดน้ำ',
        'ล็อกหน้าต่างครบทุกบาน',
        'ล็อกห้องเก็บของชั้น 3',
        'ล็อกประตูบ้าน',
      ]},
      { id: 'close_photos', label: 'ถ่ายรูปส่งงานครบทุกห้อง' },
      { id: 'close_linen', label: 'ไปรับผ้าที่ Otteri + เก็บเข้าห้องเก็บของชั้น 3', steps: [
        'ไปรับผ้าที่ซัก/อบเสร็จจาก Otteri',
        'นำผ้ากลับเก็บเข้าห้องเก็บของชั้น 3 เป็นชุดสำรองรอบถัดไป',
      ]},
    ],
  },
]

// flatten all task ids for progress
const ALL_TASK_IDS: string[] = PHASES.flatMap(p =>
  p.tasks ? p.tasks.map(t => t.id) : (p.groups ?? []).flatMap(g => g.tasks.map(t => t.id))
)

const STORAGE_KEY = 'mt_sop_work_v1'
const todayKey = () => new Date().toISOString().slice(0, 10)
function loadDone(): Record<string, boolean> {
  if (typeof window === 'undefined') return {}
  try { const raw = localStorage.getItem(`${STORAGE_KEY}:${todayKey()}`); return raw ? JSON.parse(raw) : {} }
  catch { return {} }
}
function saveDone(s: Record<string, boolean>) {
  if (typeof window === 'undefined') return
  localStorage.setItem(`${STORAGE_KEY}:${todayKey()}`, JSON.stringify(s))
}

// ── Supply report fields ──────────────────────────────────────────────
interface SupplyField { key: string; label: string; unit: string }
const SUPPLY_FIELDS: SupplyField[] = [
  { key: 'trash_bags',        label: 'ถุงขยะ',        unit: 'ใบ' },
  { key: 'tissue_box_refill', label: 'ทิชชู่กล่อง (เติม)', unit: 'กล่อง' },
  { key: 'tissue_pack_used',  label: 'ทิชชู่ (ใช้)',  unit: 'แพ็ค' },
  { key: 'tissue_roll',       label: 'ทิชชู่ม้วน',    unit: 'ม้วน' },
  { key: 'bed_sheets',        label: 'ผ้าปูที่นอน',   unit: 'ผืน' },
  { key: 'pillowcases',       label: 'ปลอกหมอน',      unit: 'ใบ' },
  { key: 'bath_towels',       label: 'ผ้าเช็ดตัว',    unit: 'ผืน' },
  { key: 'foot_towels',       label: 'ผ้าเช็ดเท้า',   unit: 'ผืน' },
]

// Build the owner message — fills in numbers, or "—" if blank
function buildOwnerMsg(supplies: Record<string, string>, otteri: string, notes: string): string {
  const v = (k: string) => (supplies[k] && supplies[k].trim() !== '' ? supplies[k] : '—')
  const otteriTxt = otteri && otteri.trim() !== '' ? otteri : '—'
  const notesTxt = notes && notes.trim() !== '' ? notes : '— ไม่มี —'
  return `ทำความสะอาด ${BRAND_NAME} เรียบร้อยแล้วค่ะ
บ้านพร้อมก่อนเวลา 14:45 น.
ปูผ้าสะอาดครบทั้ง 4 ห้อง · หมอนอิงเคาะฝุ่น ตากแดด จัดวางเรียบร้อย
ห้องน้ำ 2 จุดสะอาด · เติมสบู่ล้างมือ เจลอาบน้ำ ยาสระผมครบ
ทิชชู่กล่องครบ 5 จุด · ทิชชู่ม้วนครบตามจำนวนคืน
ทีวีครบ 2 จุด · ไดร์เป่าผมครบ 4 ห้อง ใช้งานปกติ
เก็บขยะ เปลี่ยนถุงใหม่ทุกจุด · นำผ้าไปซัก Otteri และเก็บผ้าอบแห้งเข้าชั้น 3 แล้ว

สรุปของใช้รอบนี้:
- ถุงขยะใช้ ${v('trash_bags')} ใบ
- ทิชชู่กล่องเติม ${v('tissue_box_refill')} กล่อง / ใช้ ${v('tissue_pack_used')} แพ็ค
- ทิชชู่ม้วนเติม ${v('tissue_roll')} ม้วน
- ผ้าปูที่นอนเปลี่ยน ${v('bed_sheets')} ผืน
- ปลอกหมอนเปลี่ยน ${v('pillowcases')} ใบ
- ผ้าเช็ดตัวเปลี่ยน ${v('bath_towels')} ผืน
- ผ้าเช็ดเท้าเปลี่ยน ${v('foot_towels')} ผืน
- ค่า Otteri รวม ${otteriTxt} บาท

ของที่ต้องแจ้งเพิ่มเติม / ใกล้หมด: ${notesTxt}
บ้านพร้อมรับแขกค่ะ`
}

const SUPPLY_KEY = 'mt_sop_supplies_v1'
function loadSupplies(): { supplies: Record<string, string>; otteri: string; notes: string } {
  if (typeof window === 'undefined') return { supplies: {}, otteri: '', notes: '' }
  try {
    const raw = localStorage.getItem(`${SUPPLY_KEY}:${todayKey()}`)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  return { supplies: {}, otteri: '', notes: '' }
}
function saveSuppliesLocal(s: { supplies: Record<string, string>; otteri: string; notes: string }) {
  if (typeof window === 'undefined') return
  localStorage.setItem(`${SUPPLY_KEY}:${todayKey()}`, JSON.stringify(s))
}

const NAV = [
  { id: 'phase-prep', label: '1 · เตรียมงาน', accent: true },
  { id: 'phase-clean', label: '2 · ทำความสะอาด' },
  { id: 'phase-close', label: '3 · ปิดงาน' },
  { id: 'ref-house', label: 'ข้อมูลบ้าน' },
  { id: 'ref-linen', label: 'ผ้า 2 ชุด' },
  { id: 'ref-timeline', label: 'Timeline' },
  { id: 'ref-warn', label: 'ข้อห้าม' },
  { id: 'ref-report', label: 'สรุปของใช้' },
  { id: 'owner', label: 'ส่งเจ้าของ' },
]

export default function SOPWorkPage() {
  const router = useRouter()
  const [hk, setHk] = useState<Housekeeper | null>(null)
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [activeSec, setActiveSec] = useState('phase-prep')
  const [submitting, setSubmitting] = useState(false)
  const [houseReady, setHouseReady] = useState(false)
  const [copied, setCopied] = useState(false)
  // supply report
  const [supplies, setSupplies] = useState<Record<string, string>>({})
  const [otteri, setOtteri] = useState('')
  const [notes, setNotes] = useState('')
  const [reportSaving, setReportSaving] = useState(false)
  const [reportSaved, setReportSaved] = useState(false)

  useEffect(() => {
    fetch('/api/clean/me')
      .then(r => { if (r.status === 401) { router.push('/clean'); return null } return r.json() })
      .then(d => { if (d?.housekeeper) setHk(d.housekeeper) })
      .catch(() => router.push('/clean'))
  }, [router])

  useEffect(() => {
    setDone(loadDone())
    const s = loadSupplies()
    setSupplies(s.supplies); setOtteri(s.otteri); setNotes(s.notes)
  }, [])

  function setSupply(key: string, val: string) {
    const clean = val.replace(/[^0-9]/g, '')
    setSupplies(prev => {
      const next = { ...prev, [key]: clean }
      saveSuppliesLocal({ supplies: next, otteri, notes })
      return next
    })
  }
  function setOtteriVal(val: string) {
    const clean = val.replace(/[^0-9.]/g, '')
    setOtteri(clean); saveSuppliesLocal({ supplies, otteri: clean, notes })
  }
  function setNotesVal(val: string) {
    setNotes(val); saveSuppliesLocal({ supplies, otteri, notes: val })
  }

  async function saveReport() {
    setReportSaving(true)
    try {
      const res = await fetch('/api/clean/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplies, otteri_cost: otteri, notes }),
      })
      if (!res.ok) { const j = await res.json(); throw new Error(j.error ?? 'บันทึกไม่สำเร็จ') }
      setReportSaved(true); setTimeout(() => setReportSaved(false), 2500)
    } catch (e) {
      alert((e as Error).message)
    } finally { setReportSaving(false) }
  }

  function sendToLine() {
    const msg = buildOwnerMsg(supplies, otteri, notes)
    const url = `https://line.me/R/share?text=${encodeURIComponent(msg)}`
    window.open(url, '_blank')
  }

  // scroll-spy
  useEffect(() => {
    const ids = NAV.map(n => n.id)
    const onScroll = () => {
      let cur = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 150) cur = id
      }
      setActiveSec(cur)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [hk])

  function toggleDone(id: string) {
    setDone(prev => { const next = { ...prev, [id]: !prev[id] }; saveDone(next); return next })
  }
  function toggleExpand(id: string) {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const doneCount = useMemo(() => ALL_TASK_IDS.filter(id => done[id]).length, [done])
  const totalCount = ALL_TASK_IDS.length
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0
  const allDone = doneCount === totalCount

  function phaseProgress(p: Phase): [number, number] {
    const ids = p.tasks ? p.tasks.map(t => t.id) : (p.groups ?? []).flatMap(g => g.tasks.map(t => t.id))
    return [ids.filter(id => done[id]).length, ids.length]
  }

  async function markHouseReady() {
    setSubmitting(true)
    try {
      const propRes = await fetch('/api/clean/properties').then(r => r.json())
      const prop = (propRes.properties ?? [])[0]
      if (prop) {
        const roomsRes = await fetch(`/api/clean/rooms?property_id=${prop.id}`).then(r => r.json())
        const rooms = (roomsRes.rooms ?? []) as { id: string }[]
        await Promise.all(rooms.map(rm =>
          fetch('/api/clean/rooms', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ room_id: rm.id, clean_status: 'clean' }),
          })
        ))
      }
      setHouseReady(true)
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
    } catch {
      alert('บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง')
    } finally { setSubmitting(false) }
  }

  async function copyOwner() {
    const msg = buildOwnerMsg(supplies, otteri, notes)
    try { await navigator.clipboard.writeText(msg) }
    catch {
      const ta = document.createElement('textarea'); ta.value = msg
      ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.focus(); ta.select()
      document.execCommand('copy'); document.body.removeChild(ta)
    }
    setCopied(true); setTimeout(() => setCopied(false), 2200)
  }

  async function logout() {
    await fetch('/api/clean/logout', { method: 'POST' })
    router.push('/clean')
  }

  if (!hk) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#F1F5FA', fontFamily: 'system-ui', color: '#8497B0' }}>กำลังโหลด…</div>
  }

  const todayTH = new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <>
      <style>{STYLES}</style>
      <div className="sop">
        {/* header */}
        <header className="hd">
          <div className="hd-row">
            <button className="hd-back" onClick={logout} aria-label="ออกจากระบบ">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>
            </button>
            <div className="hd-brand">
              <span className="hd-mark">S</span>
              <span className="hd-titles">
                <span className="hd-name">{BRAND_NAME}</span>
                <span className="hd-sub">Hatyai · คู่มือแม่บ้าน</span>
              </span>
            </div>
            <div className="hd-prog" title={`${pct}% เสร็จ`}>
              <svg viewBox="0 0 36 36" className="hd-ring">
                <circle cx="18" cy="18" r="15.5" className="ring-bg" />
                <circle cx="18" cy="18" r="15.5" className="ring-fg" strokeDasharray={`${pct * 0.974} 100`} />
              </svg>
              <span className="hd-pct">{pct}<small>%</small></span>
            </div>
          </div>
          <nav className="hd-nav">
            {/* The manual is reference; the round is the job. Whoever opens
                this from a bookmark needs one tap back to today's list. */}
            <a href="/clean/today" className="chip chip-accent">📋 งานวันนี้</a>
            {NAV.map(n => (
              <a key={n.id} href={`#${n.id}`} className={`chip ${n.accent ? 'chip-accent' : ''} ${activeSec === n.id ? 'chip-on' : ''}`}>{n.label}</a>
            ))}
          </nav>
        </header>

        <main className="wrap">
          {/* greeting */}
          <div className="greet">
            <span className="greet-emoji">🧹</span>
            <div>
              <div className="greet-hi">สวัสดีค่ะคุณ <b>{hk.name}</b></div>
              <div className="greet-day">{todayTH}</div>
            </div>
          </div>

          {/* hero */}
          <section className="hero">
            <div className="hero-glow" />
            <div className="hero-kicker">คู่มือทำความสะอาด · {BRAND_NAME.toUpperCase()}</div>
            <h1 className="hero-h1">ทำตามขั้นตอน 1 → 2 → 3</h1>
            <p className="hero-p">ติ๊กแต่ละข้อเมื่อทำเสร็จ · กดดู “ขั้นตอนละเอียด” ได้ในแต่ละห้อง</p>
            <div className="clocks">
              <div className="clock"><div className="clock-t">12:00</div><div className="clock-l">เช็กเอาต์</div></div>
              <div className="clock-arrow">→</div>
              <div className="clock clock-hl"><div className="clock-t">14:45</div><div className="clock-l">พร้อมก่อน</div></div>
              <div className="clock-arrow">→</div>
              <div className="clock"><div className="clock-t">15:00</div><div className="clock-l">เช็กอิน</div></div>
            </div>
          </section>

          {/* ===== 3 WORK PHASES ===== */}
          {PHASES.map(phase => {
            const [pd, pt] = phaseProgress(phase)
            const phaseDone = pd === pt
            return (
              <section className="phase" id={`phase-${phase.id}`} key={phase.id}>
                <div className={`phase-head ${phaseDone ? 'phase-done' : ''}`}>
                  <span className="phase-emoji">{phase.emoji}</span>
                  <div className="phase-titles">
                    <span className="phase-kicker">เฟส {phase.num}</span>
                    <span className="phase-title">{phase.title}</span>
                  </div>
                  <span className="phase-count">{phaseDone ? '✓' : `${pd}/${pt}`}</span>
                </div>

                {/* flat tasks */}
                {phase.tasks && (
                  <div className="tasks">
                    {phase.tasks.map(t => (
                      <TaskRow key={t.id} task={t} done={!!done[t.id]} expanded={!!expanded[t.id]}
                        onToggle={() => toggleDone(t.id)} onExpand={() => toggleExpand(t.id)} />
                    ))}
                  </div>
                )}

                {/* grouped by floor */}
                {phase.groups && phase.groups.map(g => (
                  <div key={g.floor} className="floor-group">
                    <div className="floor-label">{g.floor}</div>
                    <div className="tasks">
                      {g.tasks.map(t => (
                        <TaskRow key={t.id} task={t} done={!!done[t.id]} expanded={!!expanded[t.id]}
                          onToggle={() => toggleDone(t.id)} onExpand={() => toggleExpand(t.id)} />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )
          })}

          {/* ===== บ้านพร้อม ===== */}
          {!houseReady ? (
            <button
              className={`btn-ready ${allDone ? 'on' : ''}`}
              disabled={!allDone || submitting}
              onClick={markHouseReady}
            >
              {submitting ? 'กำลังบันทึก…' : allDone ? '✓ บ้านพร้อม — บันทึกงาน' : `เหลืออีก ${totalCount - doneCount} ข้อ`}
            </button>
          ) : (
            <div className="ready-card">
              <div className="ready-emoji">🎉</div>
              <div className="ready-title">บ้านพร้อมรับแขกแล้ว!</div>
              <div className="ready-sub">บันทึกสถานะห้องเป็น “สะอาด” เรียบร้อย ขอบคุณค่ะคุณ {hk.name}</div>
              <button className={`btn btn-primary ${copied ? 'btn-ok' : ''}`} onClick={copyOwner}>
                {copied ? '✓ คัดลอกข้อความแล้ว' : '📋 คัดลอกข้อความส่งเจ้าของ'}
              </button>
            </div>
          )}

          {/* ===== ข้อมูลอ้างอิง ===== */}
          <div className="ref-divider"><span>ข้อมูลอ้างอิง</span></div>

          <RefCard id="ref-house" title="ข้อมูลบ้านพัก">
            <InfoList rows={[
              ['ห้องนอน 1', 'ชั้น 1 — เตียงเดี่ยว + นั่งเล่น + ห้องน้ำในตัว'],
              ['ห้องนอน 2', 'ชั้น 2 ห้องหน้า — เตียงเดี่ยว'],
              ['ห้องนอน 3', 'ชั้น 2 ห้องหลัง — เตียงเดี่ยว'],
              ['ห้องนอน 4', 'ชั้น 3 — เตียงคู่'],
              ['ห้องน้ำ', '2 จุด — ในห้องนอน 1 และโถงชั้น 2'],
              ['ห้องเก็บของ', <>ชั้น 3 · <b className="hot">รหัสกุญแจจะแจ้งในวันเข้าทำห้อง</b></>],
              ['ถังขยะใหญ่', 'ชั้น 1 ข้างตู้เย็น'],
              ['ร้านซักผ้า', 'Otteri'],
            ]} />
          </RefCard>

          <RefCard id="ref-gear" title="อุปกรณ์ประจำบ้าน">
            <InfoList rows={[
              ['ทีวี', '2 เครื่อง — โถงชั้น 2 + ห้องนั่งเล่น (นอน 1)'],
              ['ไดร์เป่าผม', '4 เครื่อง — ห้องนอนละ 1'],
              ['ทิชชู่กล่อง', '5 จุด — ห้องนอน 1–4 + ครัว'],
              ['ทิชชู่ม้วน', 'ห้องน้ำละ 2–3 ม้วน ตามจำนวนคืน'],
              ['น้ำยาห้องน้ำ', 'สบู่ล้างมือ · เจลอาบน้ำ · ยาสระผมผสมครีมนวด'],
              ['กุญแจเติมน้ำยา', 'พลาสติกสีดำรูปกุญแจ · ตะกร้าห้องเก็บของชั้น 3'],
            ]} />
          </RefCard>

          <RefCard id="ref-linen" title="หลักการผ้า 2 ชุด / 2 พาร์">
            <Steps ordered items={[
              'ถอดผ้าใช้แล้วทุกห้องเป็นลำดับแรก',
              'นำผ้าไปเริ่มซักที่ Otteri ทันที',
              'กลับมาทำความสะอาดบ้าน',
              'ปูเตียงด้วยผ้าสะอาดชุดสำรอง',
              'หลังบ้านพร้อม ค่อยไปรับผ้าที่อบเสร็จ',
              'เก็บเข้าห้องเก็บของชั้น 3 เป็นชุดสำรองรอบถัดไป',
            ]} />
            <p className="note"><b>สรุป:</b> ห้ามรอทำความสะอาดเสร็จแล้วค่อยซัก เสี่ยงไม่ทันเช็กอิน</p>
          </RefCard>

          <RefCard id="ref-timeline" title="Timeline งาน Turnover">
            <div className="tl">
              {[
                ['12:00', 'เข้าบ้าน เปิดหน้าต่าง เช็กของเสียหาย/ของลืม'],
                ['12:10', 'ถอดผ้าใช้แล้วทุกห้อง รวมใส่ถุง'],
                ['12:25', 'นำผ้าไปเริ่มซักที่ Otteri'],
                ['12:40', 'ทำความสะอาดห้องนอน ห้องน้ำ ครัว ส่วนกลาง'],
                ['13:50', 'ปูเตียง เติมของใช้ เช็กอุปกรณ์'],
                ['14:20', 'ตรวจรอบสุดท้ายทั้งหลัง'],
                ['14:35', 'ถ่ายรูปส่งงาน ปิดไฟ/แอร์/น้ำ ล็อกบ้าน'],
                ['14:45', 'ไปรับผ้า เก็บเข้าห้องเก็บของชั้น 3'],
              ].map(([t, txt], i, arr) => (
                <div className="tl-row" key={t}>
                  <div className="tl-side"><div className="tl-time">{t}</div>{i < arr.length - 1 && <div className="tl-line" />}</div>
                  <div className="tl-dot" />
                  <div className="tl-txt">{txt}</div>
                </div>
              ))}
            </div>
          </RefCard>

          <RefCard id="ref-warn" title="ข้อห้ามสำคัญ" danger>
            <ul className="warn">
              {[
                'ห้ามรอทำความสะอาดเสร็จแล้วค่อยซักผ้า',
                'ห้ามใช้ผ้าที่ยังชื้น มีกลิ่นอับ หรือมีคราบ',
                'ห้ามวางผ้าสะอาดบนพื้น',
                'ห้ามลืมล็อกห้องเก็บของ',
                'ห้ามวางกุญแจเติมน้ำยาไว้ในห้องน้ำ',
                'ห้ามลืมเช็กทีวี 2 จุด / ไดร์ 4 จุด',
                'ห้ามลืมเติมทิชชู่ 5 จุด / น้ำยา 2 ห้องน้ำ',
                'ห้ามลืมนำหมอนอิงกลับมาวาง',
                'ห้ามใช้ถังขยะที่ไม่มีถุงรอง',
                'ห้ามปิดบ้านโดยไม่ตรวจไฟ แอร์ น้ำ หน้าต่าง',
                'ห้ามส่งงานช้ากว่า 14:45 น. หากมีแขกเช็กอินวันเดียวกัน',
              ].map(w => <li key={w}>{w}</li>)}
            </ul>
          </RefCard>

          <RefCard id="ref-report" title="สรุปของใช้ที่ต้องรายงาน" defaultOpen>
            <p className="note">กรอกจำนวนที่ใช้จริง แล้วกดบันทึก — ระบบจะเก็บให้เจ้าของดูย้อนหลังได้</p>
            <div className="sup-grid">
              {SUPPLY_FIELDS.map(f => (
                <div className="sup-field" key={f.key}>
                  <label>{f.label}</label>
                  <div className="sup-input">
                    <input type="number" inputMode="numeric" pattern="[0-9]*" placeholder="0"
                      value={supplies[f.key] ?? ''} onChange={e => setSupply(f.key, e.target.value)} />
                    <span className="sup-unit">{f.unit}</span>
                  </div>
                </div>
              ))}
              <div className="sup-field">
                <label>ค่า Otteri</label>
                <div className="sup-input">
                  <input type="text" inputMode="decimal" placeholder="0"
                    value={otteri} onChange={e => setOtteriVal(e.target.value)} />
                  <span className="sup-unit">บาท</span>
                </div>
              </div>
            </div>
            <label className="sup-notes-label">ของที่ต้องแจ้งเพิ่มเติม / ใกล้หมด</label>
            <textarea className="sup-notes" rows={2} placeholder="เช่น น้ำยาล้างจานใกล้หมด, หัวปั๊มสบู่เสีย"
              value={notes} onChange={e => setNotesVal(e.target.value)} />
            <button className={`btn ${reportSaved ? 'btn-ok' : 'btn-primary'}`} disabled={reportSaving} onClick={saveReport}>
              {reportSaving ? 'กำลังบันทึก…' : reportSaved ? '✓ บันทึกรายงานแล้ว' : '💾 บันทึกรายงานเข้าระบบ'}
            </button>
            <p className="note">น้ำยาต่าง ๆ <b>ไม่ต้องนับ</b> — แจ้งในช่องหมายเหตุเฉพาะกรณีใกล้หมด/หมด/ขวดเสีย</p>
          </RefCard>

          <RefCard id="owner" title="ข้อความส่งเจ้าของ" defaultOpen>
            <p className="note">ข้อความเติมตัวเลขจากด้านบนให้อัตโนมัติ · กด “ส่งเข้า LINE” เลือกกลุ่มเจ้าของได้</p>
            <div className="owner-box">{buildOwnerMsg(supplies, otteri, notes)}</div>
            <button className="btn btn-line" onClick={sendToLine}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 5.64 2 10.13c0 4.02 3.55 7.39 8.36 8.02.32.07.77.21.88.49.1.25.07.65.03.9l-.14.86c-.04.25-.2.99.87.54 1.07-.45 5.76-3.39 7.86-5.81C21.36 13.6 22 11.94 22 10.13 22 5.64 17.52 2 12 2Z"/></svg>
              ส่งเข้า LINE
            </button>
            <button className={`btn btn-ghost-terra ${copied ? 'on' : ''}`} onClick={copyOwner}>
              {copied ? '✓ คัดลอกแล้ว' : '📋 คัดลอกข้อความ'}
            </button>
          </RefCard>

          <div className="foot">{BRAND_NAME} · คู่มือแม่บ้าน</div>
        </main>

        <div className="fab">
          <button className="fab-up" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="บนสุด">↑</button>
        </div>

        {copied && <div className="toast">คัดลอกข้อความแล้ว ✓</div>}
      </div>
    </>
  )
}

// ── Task row (checkbox + expandable steps) ────────────────────────────
function TaskRow({ task, done, expanded, onToggle, onExpand }: {
  task: SOPTask; done: boolean; expanded: boolean; onToggle: () => void; onExpand: () => void
}) {
  return (
    <div className={`task ${done ? 'task-done' : ''}`}>
      <div className="task-main">
        <button className="task-box" onClick={onToggle} aria-label="ติ๊กเสร็จ">
          <svg viewBox="0 0 24 24"><polyline points="4 12 10 18 20 6" /></svg>
        </button>
        <button className="task-label" onClick={onToggle}>{task.label}</button>
        {task.steps && (
          <button className={`task-expand ${expanded ? 'open' : ''}`} onClick={onExpand} aria-label="ดูขั้นตอน">
            ขั้นตอน <span className="task-chev">▾</span>
          </button>
        )}
      </div>
      {task.steps && expanded && (
        <ul className="task-steps">
          {task.steps.map((s, i) => <li key={i}><span className="ts-dot" />{s}</li>)}
        </ul>
      )}
    </div>
  )
}

function RefCard({ id, title, children, danger, defaultOpen }: { id?: string; title: string; children: React.ReactNode; danger?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen)
  return (
    <section className={`refcard ${danger ? 'refcard-danger' : ''}`} id={id}>
      <button className="refcard-head" onClick={() => setOpen(o => !o)}>
        <span className="refcard-title">{title}</span>
        <span className={`refcard-chev ${open ? 'open' : ''}`}>▾</span>
      </button>
      {open && <div className="refcard-body">{children}</div>}
    </section>
  )
}

function InfoList({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) {
  return <ul className="info">{rows.map((r, i) => <li key={i}><span className="info-k">{r[0]}</span><span className="info-v">{r[1]}</span></li>)}</ul>
}
function Steps({ items, ordered }: { items: string[]; ordered?: boolean }) {
  return <ol className="steps">{items.map((it, i) => <li key={i}>{ordered ? <span className="step-n">{i + 1}</span> : <span className="step-d" />}<span>{it}</span></li>)}</ol>
}

const STYLES = `
@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;500;600;700;800&family=Noto+Serif+Thai:wght@600;700&display=swap');
.sop{
  --bg:#F1F5FA; --bg2:#EEF2F7; --card:#FFFFFF; --ink:#0D294A; --muted:#8497B0;
  --line:#E2E9F2; --terra:#1774ED; --terra2:#0958AE; --terra-soft:#DCEBFA;
  --ok:#5C7A4F; --warn:#C68F3E; --danger:#A8453B;
  --shadow-sm:0 1px 2px rgba(13,41,74,.06),0 1px 1px rgba(13,41,74,.04);
  --shadow-md:0 8px 24px -8px rgba(13,41,74,.12),0 2px 6px rgba(13,41,74,.05);
  --shadow-lg:0 24px 60px -20px rgba(13,41,74,.22);
  --serif:"Noto Serif Thai",serif; --sans:"Noto Sans Thai",-apple-system,sans-serif;
  min-height:100vh;background:var(--bg);color:var(--ink);font-family:var(--sans);
  font-size:17px;line-height:1.6;-webkit-font-smoothing:antialiased;
  background-image:radial-gradient(60% 50% at 90% -5%,rgba(23,116,237,.06),transparent 55%),radial-gradient(50% 45% at -5% 100%,rgba(250,238,225,.7),transparent 60%);
}
.sop *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
.hd{position:sticky;top:0;z-index:50;background:rgba(248,246,242,.82);backdrop-filter:saturate(180%) blur(16px);-webkit-backdrop-filter:saturate(180%) blur(16px);border-bottom:1px solid var(--line);}
.hd-row{max-width:780px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;gap:12px;}
.hd-back{width:40px;height:40px;flex:0 0 auto;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);display:grid;place-items:center;box-shadow:var(--shadow-sm);cursor:pointer;}
.hd-back:active{transform:scale(.93);}
.hd-brand{display:flex;align-items:center;gap:10px;flex:1;min-width:0;}
.hd-mark{width:40px;height:40px;flex:0 0 auto;border-radius:12px;background:var(--terra);color:#fff;display:grid;place-items:center;font-family:var(--serif);font-weight:700;font-size:19px;box-shadow:var(--shadow-sm);}
.hd-titles{display:flex;flex-direction:column;line-height:1.15;}
.hd-name{font-family:var(--serif);font-weight:700;font-size:18px;color:var(--terra);}
.hd-sub{font-size:11.5px;color:var(--muted);}
.hd-prog{position:relative;width:44px;height:44px;flex:0 0 auto;display:grid;place-items:center;}
.hd-ring{width:44px;height:44px;transform:rotate(-90deg);}
.ring-bg{fill:none;stroke:var(--line);stroke-width:3;}
.ring-fg{fill:none;stroke:var(--terra);stroke-width:3;stroke-linecap:round;transition:stroke-dasharray .4s ease;}
.hd-pct{position:absolute;font-size:12px;font-weight:700;color:var(--ink);}
.hd-pct small{font-size:8px;}
.hd-nav{max-width:780px;margin:0 auto;display:flex;gap:7px;overflow-x:auto;padding:0 14px 11px;scrollbar-width:none;}
.hd-nav::-webkit-scrollbar{display:none;}
.chip{flex:0 0 auto;text-decoration:none;background:var(--card);color:var(--muted);border:1px solid var(--line);padding:7px 13px;border-radius:999px;font-size:13px;font-weight:600;white-space:nowrap;transition:.15s;}
.chip:active{transform:scale(.95);}
.chip-on{background:var(--ink);color:#fff;border-color:var(--ink);}
.chip-accent{color:var(--terra);border-color:var(--terra-soft);background:#EEF5FF;}
.chip-accent.chip-on{background:var(--terra);color:#fff;border-color:var(--terra);}
.wrap{max-width:780px;margin:0 auto;padding:20px 16px 90px;}
.greet{display:flex;align-items:center;gap:14px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px 18px;margin-bottom:18px;box-shadow:var(--shadow-sm);}
.greet-emoji{font-size:30px;}
.greet-hi{font-size:17px;}.greet-hi b{color:var(--terra);font-weight:700;}
.greet-day{font-size:13px;color:var(--muted);margin-top:1px;}
.hero{position:relative;overflow:hidden;border-radius:28px;padding:32px 24px 26px;margin-bottom:22px;background:linear-gradient(155deg,var(--terra),var(--terra2));color:#fff;box-shadow:var(--shadow-lg);}
.hero-glow{position:absolute;inset:0;background:radial-gradient(60% 80% at 85% -10%,rgba(255,255,255,.16),transparent 60%),radial-gradient(50% 60% at 0% 110%,rgba(0,0,0,.14),transparent 60%);pointer-events:none;}
.hero-kicker{position:relative;font-size:11.5px;letter-spacing:1.5px;opacity:.82;font-weight:600;}
.hero-h1{position:relative;font-family:var(--serif);font-weight:700;font-size:28px;line-height:1.25;margin:9px 0 8px;}
.hero-p{position:relative;margin:0;font-size:15px;opacity:.92;}
.clocks{position:relative;display:flex;align-items:center;gap:7px;margin-top:20px;}
.clock{flex:1;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);border-radius:15px;padding:12px 6px;text-align:center;}
.clock-hl{background:rgba(255,255,255,.22);border-color:rgba(255,255,255,.35);}
.clock-t{font-size:21px;font-weight:800;}.clock-l{font-size:11.5px;opacity:.85;margin-top:3px;}
.clock-arrow{opacity:.55;font-size:14px;}
/* phase */
.phase{margin-bottom:20px;}
.phase-head{display:flex;align-items:center;gap:13px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:15px 18px;box-shadow:var(--shadow-sm);position:sticky;top:118px;z-index:20;scroll-margin-top:130px;}
.phase-done{background:#eef4ea;border-color:rgba(92,122,79,.3);}
.phase-emoji{font-size:26px;}
.phase-titles{display:flex;flex-direction:column;line-height:1.2;flex:1;}
.phase-kicker{font-size:11px;color:var(--muted);font-weight:700;letter-spacing:1px;}
.phase-title{font-family:var(--serif);font-weight:700;font-size:21px;color:var(--ink);}
.phase-count{font-family:"Geist Mono",monospace;font-size:17px;font-weight:800;color:var(--terra);background:var(--bg2);border-radius:10px;padding:5px 12px;}
.phase-done .phase-count{color:var(--ok);background:#dcebd4;}
.floor-group{margin-top:12px;}
.floor-label{font-size:13px;font-weight:700;color:var(--warn);letter-spacing:.5px;margin:14px 4px 8px;text-transform:uppercase;}
.tasks{display:flex;flex-direction:column;gap:9px;margin-top:11px;}
.task{background:var(--card);border:1px solid var(--line);border-radius:15px;box-shadow:var(--shadow-sm);overflow:hidden;transition:.15s;}
.task-done{background:#fafbf8;border-color:rgba(92,122,79,.25);}
.task-main{display:flex;align-items:center;gap:12px;padding:13px 15px;}
.task-box{flex:0 0 auto;width:30px;height:30px;border-radius:9px;border:2.5px solid var(--terra-soft);background:#fff;display:grid;place-items:center;cursor:pointer;transition:.16s;padding:0;}
.task-box svg{width:18px;height:18px;stroke:#fff;stroke-width:3.5;fill:none;stroke-linecap:round;stroke-linejoin:round;opacity:0;transform:scale(.4);transition:.18s;}
.task-done .task-box{background:var(--ok);border-color:var(--ok);}
.task-done .task-box svg{opacity:1;transform:scale(1);}
.task-label{flex:1;text-align:left;background:none;border:none;font-family:inherit;font-size:16.5px;font-weight:600;color:var(--ink);cursor:pointer;line-height:1.4;padding:0;}
.task-done .task-label{color:var(--muted);text-decoration:line-through;text-decoration-color:rgba(139,129,120,.5);}
.task-expand{flex:0 0 auto;background:var(--bg2);border:1px solid var(--line);border-radius:9px;font-family:inherit;font-size:12.5px;font-weight:600;color:var(--terra);padding:6px 10px;cursor:pointer;display:flex;align-items:center;gap:4px;}
.task-chev{transition:.2s;display:inline-block;}
.task-expand.open .task-chev{transform:rotate(180deg);}
.task-steps{list-style:none;margin:0;padding:2px 16px 15px 57px;}
.task-steps li{display:flex;gap:10px;align-items:flex-start;padding:6px 0;font-size:15px;line-height:1.5;color:var(--ink);}
.ts-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--warn);margin-top:9px;}
/* ready button */
.btn-ready{width:100%;margin:8px 0 4px;padding:18px;border:none;border-radius:18px;font-family:var(--sans);font-size:18px;font-weight:800;cursor:not-allowed;background:#E7DDD0;color:#A99C8C;transition:.18s;}
.btn-ready.on{background:var(--ok);color:#fff;cursor:pointer;box-shadow:var(--shadow-md);}
.btn-ready.on:active{transform:scale(.98);}
.ready-card{background:linear-gradient(160deg,#eef4ea,#fff);border:1px solid rgba(92,122,79,.3);border-radius:22px;padding:28px 22px;text-align:center;box-shadow:var(--shadow-md);margin-bottom:8px;}
.ready-emoji{font-size:48px;}
.ready-title{font-family:var(--serif);font-weight:700;font-size:24px;color:var(--ok);margin-top:8px;}
.ready-sub{font-size:15px;color:var(--muted);margin-top:6px;margin-bottom:8px;}
/* ref divider */
.ref-divider{display:flex;align-items:center;gap:14px;margin:28px 4px 16px;color:var(--muted);font-size:13px;font-weight:700;letter-spacing:1px;}
.ref-divider:before,.ref-divider:after{content:"";flex:1;height:1px;background:var(--line);}
/* ref cards */
.refcard{background:var(--card);border:1px solid var(--line);border-radius:18px;margin-bottom:12px;box-shadow:var(--shadow-sm);overflow:hidden;scroll-margin-top:130px;}
.refcard-danger{background:linear-gradient(180deg,#fdf3f1,#fff);border-color:rgba(168,69,59,.2);}
.refcard-head{width:100%;display:flex;align-items:center;justify-content:space-between;padding:16px 20px;background:none;border:none;font-family:inherit;cursor:pointer;}
.refcard-title{font-family:var(--serif);font-weight:700;font-size:18px;color:var(--ink);}
.refcard-chev{color:var(--muted);transition:.2s;font-size:14px;}
.refcard-chev.open{transform:rotate(180deg);}
.refcard-body{padding:0 20px 20px;}
.note{font-size:14.5px;color:var(--muted);margin:12px 0 0;line-height:1.55;}
.note b{color:var(--ink);}.hot{color:var(--terra);}
.info{list-style:none;margin:4px 0 0;padding:0;}
.info li{display:flex;gap:14px;padding:10px 0;border-bottom:1px dashed var(--line);align-items:flex-start;}
.info li:last-child{border-bottom:none;}
.info-k{font-weight:700;color:var(--terra);flex:0 0 auto;min-width:104px;font-size:15px;}
.info-v{font-size:15px;line-height:1.5;}
.steps{margin:4px 0 0;padding:0;list-style:none;}
.steps li{display:flex;gap:11px;align-items:flex-start;padding:7px 0;font-size:15px;line-height:1.5;}
.step-n{flex:0 0 auto;width:25px;height:25px;border-radius:50%;background:#EEF5FF;color:var(--terra);font-weight:700;font-size:13px;display:grid;place-items:center;margin-top:1px;}
.step-d{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--warn);margin-top:9px;}
.tl{margin-top:6px;}
.tl-row{display:flex;gap:12px;}
.tl-side{flex:0 0 52px;display:flex;flex-direction:column;align-items:center;}
.tl-time{font-family:"Geist Mono",monospace;font-size:13px;font-weight:700;color:var(--terra);}
.tl-line{width:2px;flex:1;background:var(--line);margin:4px 0;min-height:14px;}
.tl-dot{flex:0 0 auto;width:11px;height:11px;border-radius:50%;background:var(--terra);border:2.5px solid var(--terra-soft);margin-top:3px;}
.tl-txt{flex:1;font-size:15px;padding-bottom:14px;line-height:1.5;}
.warn{list-style:none;margin:4px 0 0;padding:0;}
.warn li{display:flex;gap:11px;align-items:flex-start;padding:10px 13px;margin-bottom:8px;background:#fdf3f1;border:1px solid rgba(168,69,59,.18);border-radius:12px;font-size:15px;line-height:1.5;color:var(--terra2);font-weight:600;}
.warn li:before{content:"✕";flex:0 0 auto;font-weight:800;color:var(--danger);}
.rep-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px dashed var(--line);font-size:15px;}
.rep-blank{min-width:88px;border-bottom:2px dotted var(--warn);text-align:center;color:var(--muted);font-weight:700;font-size:13px;}
.owner-box{background:var(--bg2);border:1px dashed var(--warn);border-radius:14px;padding:16px;margin-top:12px;font-size:14px;line-height:1.7;white-space:pre-line;color:var(--ink);}
.btn{appearance:none;border:none;cursor:pointer;font-family:inherit;font-weight:700;border-radius:14px;padding:15px 20px;font-size:16px;display:flex;align-items:center;justify-content:center;gap:9px;width:100%;margin-top:14px;transition:.16s;}
.btn:active{transform:scale(.98);}
.btn-primary{background:var(--terra);color:#fff;box-shadow:var(--shadow-md);}
.btn-primary.btn-ok,.btn.btn-ok{background:var(--ok);color:#fff;box-shadow:var(--shadow-md);}
.btn-line{background:#06C755;color:#fff;box-shadow:var(--shadow-md);}
.btn-ghost-terra{background:#fff;color:var(--terra);border:1.5px solid var(--line);}
.btn-ghost-terra.on{background:var(--ok);color:#fff;border-color:var(--ok);}
/* supply inputs */
.sup-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px;}
.sup-field{display:flex;flex-direction:column;gap:5px;}
.sup-field label{font-size:13px;font-weight:600;color:var(--ink);}
.sup-input{display:flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:11px;background:#fff;padding:0 12px;}
.sup-input input{flex:1;min-width:0;border:none;outline:none;background:none;font-family:inherit;font-size:17px;font-weight:700;color:var(--ink);padding:11px 0;-moz-appearance:textfield;}
.sup-input input::-webkit-outer-spin-button,.sup-input input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0;}
.sup-input input::placeholder{color:#C9BCAD;font-weight:400;}
.sup-unit{font-size:13px;color:var(--muted);flex:0 0 auto;}
.sup-notes-label{display:block;font-size:13px;font-weight:600;color:var(--ink);margin:16px 0 6px;}
.sup-notes{width:100%;border:1px solid var(--line);border-radius:11px;padding:11px 12px;font-family:inherit;font-size:15px;color:var(--ink);resize:vertical;outline:none;background:#fff;}
.sup-notes:focus,.sup-input:focus-within{border-color:var(--terra);}
.fab{position:fixed;right:16px;bottom:calc(18px + env(safe-area-inset-bottom,0));z-index:40;}
.fab button{width:54px;height:54px;border-radius:50%;border:1px solid var(--line);cursor:pointer;font-size:22px;display:grid;place-items:center;box-shadow:var(--shadow-lg);background:#fff;color:var(--terra);}
.fab button:active{transform:scale(.9);}
.foot{text-align:center;color:var(--muted);font-size:14px;margin-top:18px;}
.toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:var(--ink);color:#fff;padding:13px 22px;border-radius:999px;font-size:15px;font-weight:600;z-index:60;box-shadow:var(--shadow-lg);animation:toastUp .25s ease;}
@keyframes toastUp{from{opacity:0;transform:translateX(-50%) translateY(14px);}to{opacity:1;transform:translateX(-50%) translateY(0);}}
@media (min-width:680px){.sop{font-size:18px;}.hero-h1{font-size:32px;}}
`
