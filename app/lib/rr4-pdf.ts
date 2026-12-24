// lib/rr4-pdf.ts — ทะเบียนผู้เข้าพักในโรงแรม (ร.ร.4), the guest register a
// licensed hotel keeps and sends to the registrar (นายทะเบียน / district or
// police) under the Hotel Act B.E. 2547. One row per guest, every guest, Thai
// and foreign. Laid out like the official form: A4 landscape, the twelve
// columns of the printed register, "ไม่มีผู้เข้าพัก" across an empty sheet,
// and the manager's certification at the foot of each sheet.
import PDFDocument from 'pdfkit'
import path from 'path'
import { FONT_DIR, INK, MUTED, thai } from '@/lib/confirmation-pdf'

export interface Rr4Row {
  arrived: string        // date the guest arrived, YYYY-MM-DD
  time: string           // HH:MM or ''
  room: string
  name: string
  nationality: string
  document: string
  address: string
  occupation: string
  from: string
  to: string
  departs: string        // YYYY-MM-DD
  remark: string
}

const TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const TH_MONTH_LONG = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
export function thShort(d: string) { const [y, m, dd] = d.slice(0, 10).split('-').map(Number); return y ? `${dd} ${TH_MONTH[m - 1]} ${String(y + 543).slice(-2)}` : '' }
export function thLong(d: string) { const [y, m, dd] = d.slice(0, 10).split('-').map(Number); return y ? `${dd} ${TH_MONTH_LONG[m - 1]} ${y + 543}` : '' }

const COLS: { th: string; en: string; w: number; key: keyof Rr4Row | 'no' | 'arr'; align?: 'center' }[] = [
  { th: 'ลำดับ', en: 'No.', w: 30, key: 'no', align: 'center' },
  { th: 'วันที่เข้าพัก', en: 'Date and Time of Arrival', w: 62, key: 'arr', align: 'center' },
  { th: 'ห้องพักเลขที่', en: 'Room No.', w: 44, key: 'room', align: 'center' },
  { th: 'ชื่อผู้เข้าพัก', en: 'Guest Name', w: 108, key: 'name' },
  { th: 'สัญชาติ', en: 'Nationality', w: 56, key: 'nationality' },
  { th: 'เลขประจำตัวประชาชน หรือเลขหนังสือเดินทาง', en: 'ID Card / Passport No.', w: 92, key: 'document' },
  { th: 'ที่อยู่ปัจจุบัน', en: 'Current Address', w: 98, key: 'address' },
  { th: 'อาชีพ', en: 'Occupation', w: 52, key: 'occupation' },
  { th: 'มาจาก อำเภอ จังหวัด หรือประเทศ', en: 'Place of Departure', w: 64, key: 'from' },
  { th: 'จะไปที่ อำเภอ จังหวัด หรือประเทศ', en: 'Next Destination', w: 64, key: 'to' },
  { th: 'วันที่ออกไป', en: 'Expected Departure', w: 52, key: 'departs', align: 'center' },
  { th: 'หมายเหตุ', en: 'Remarks', w: 64, key: 'remark' },
]

export async function renderRr4Pdf(o: { hotel: string; address: string; from: string; to: string; rows: Rr4Row[] }): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, bufferPages: true, font: path.join(FONT_DIR, 'Sarabun-Regular.ttf'), info: { Title: `ร.ร.4 ${o.hotel} ${o.from} – ${o.to}`, Creator: 'Mounta PMS' } })
  doc.registerFont('R', path.join(FONT_DIR, 'Sarabun-Regular.ttf'))
  doc.registerFont('B', path.join(FONT_DIR, 'Sarabun-Bold.ttf'))
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(chunks))))

  const PW = doc.page.width, PH = doc.page.height, M = 28
  const W = COLS.reduce((s, c) => s + c.w, 0)
  const X0 = (PW - W) / 2
  const HEAD_H = 52, FOOT = 70, PAD = 3, FS = 8
  const txt = (s: string, x: number, y: number, o2: { f?: string; size?: number; color?: string; width?: number; align?: 'left' | 'right' | 'center' } = {}) => {
    doc.font(o2.f ?? 'R').fontSize(o2.size ?? FS).fillColor(o2.color ?? INK)
    doc.text(thai(s), x, y, { width: o2.width, align: o2.align ?? 'left', lineBreak: !!o2.width })
  }
  const cell = (r: Rr4Row, i: number, k: string) =>
    k === 'no' ? String(i + 1) : k === 'arr' ? `${thShort(r.arrived)}${r.time ? `\nเวลา ${r.time}` : ''}` : k === 'departs' ? thShort(r.departs) : String(r[k as keyof Rr4Row] ?? '')
  const rowH = (r: Rr4Row, i: number) => {
    doc.font('R').fontSize(FS)
    return Math.max(22, ...COLS.map(c => doc.heightOfString(thai(cell(r, i, c.key)), { width: c.w - PAD * 2 }) + PAD * 2 + 2))
  }

  let sheet = 0
  const header = () => {
    sheet++
    let y = M
    txt('ร.ร.4', X0, y, { size: 9, width: W, align: 'right' })
    txt('ทะเบียนผู้เข้าพักในโรงแรม', X0, y, { f: 'B', size: 13, width: W, align: 'center' })
    txt(`GUEST REGISTRATION FORM OF  ${o.hotel}`, X0, y + 18, { f: 'B', size: 10, width: W, align: 'center' })
    txt(o.address, X0, y + 32, { size: 8, color: MUTED, width: W, align: 'center' })
    txt(`ประจำวันที่ / FROM  ${thLong(o.from)}     ถึงวันที่ / TO  ${thLong(o.to)}`, X0, y + 44, { size: 9, width: W, align: 'center' })
    txt(`แผ่นที่ ${sheet}`, X0, y + 44, { size: 9, width: W, align: 'right' })
    y += 62
    let x = X0
    doc.lineWidth(0.7).strokeColor('#222')
    for (const c of COLS) {
      doc.rect(x, y, c.w, HEAD_H).stroke()
      txt(c.th, x + 2, y + 4, { size: 7.2, width: c.w - 4, align: 'center' })
      doc.font('R').fontSize(7.2)
      const h = doc.heightOfString(thai(c.th), { width: c.w - 4 })
      txt(c.en, x + 2, y + 6 + h, { size: 6.6, color: MUTED, width: c.w - 4, align: 'center' })
      x += c.w
    }
    return y + HEAD_H
  }
  const footer = () => {
    const y = PH - M - 40
    txt('ขอรับรองว่าเป็นความจริงทุกประการ', X0 + W - 300, y, { size: 9, width: 300, align: 'center' })
    txt('(ลงชื่อ) ......................................................... ผู้จัดการ', X0 + W - 300, y + 24, { size: 9, width: 300, align: 'center' })
  }
  const verticals = (top: number, bottom: number) => {
    let x = X0
    doc.lineWidth(0.7).strokeColor('#222')
    for (const c of COLS) { doc.moveTo(x, top).lineTo(x, bottom).stroke(); x += c.w }
    doc.moveTo(x, top).lineTo(x, bottom).stroke()
    doc.moveTo(X0, bottom).lineTo(X0 + W, bottom).stroke()
  }

  let top = header(), y = top
  const limit = PH - M - FOOT
  if (!o.rows.length) {
    const bottom = top + 200
    verticals(top, bottom)
    const mid = top + 100
    doc.lineWidth(0.8).moveTo(X0 + 10, mid).lineTo(X0 + W - 10, mid).stroke()
    doc.moveTo(X0 + 10, mid - 6).lineTo(X0 + 10, mid + 6).stroke()
    doc.moveTo(X0 + W - 10, mid - 6).lineTo(X0 + W - 10, mid + 6).stroke()
    doc.font('B').fontSize(11)
    const lw = doc.widthOfString(thai('ไม่มีผู้เข้าพัก')) + 20
    doc.rect(X0 + W / 2 - lw / 2, mid - 9, lw, 18).fill('#fff')
    txt('ไม่มีผู้เข้าพัก', X0, mid - 8, { f: 'B', size: 11, width: W, align: 'center' })
  }
  o.rows.forEach((r, i) => {
    const h = rowH(r, i)
    if (y + h > limit) { verticals(top, y); footer(); doc.addPage({ size: 'A4', layout: 'landscape', margin: 0 }); top = header(); y = top }
    let x = X0
    for (const c of COLS) { txt(cell(r, i, c.key), x + PAD, y + PAD + 1, { width: c.w - PAD * 2, align: c.align ?? 'left' }); x += c.w }
    y += h
    doc.lineWidth(0.4).strokeColor('#888').moveTo(X0, y).lineTo(X0 + W, y).stroke()
  })
  if (o.rows.length) verticals(top, y)
  footer()
  doc.end()
  return done
}
