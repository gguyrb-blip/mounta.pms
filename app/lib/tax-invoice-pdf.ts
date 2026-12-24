// lib/tax-invoice-pdf.ts — a tax invoice or credit note as an A4 PDF.
//
// Two pages: the original (ต้นฉบับ) for the buyer and a copy (สำเนา) for the
// hotel's file. Everything the Revenue Code lists for a full tax invoice
// (มาตรา 86/4) is on the page: the words "ใบกำกับภาษี", seller and buyer with
// tax IDs and branches, the number, the date, what was sold, and VAT shown
// apart from the value. A credit note (มาตรา 86/10) also names the invoice it
// corrects, the value on it, the corrected value, the difference and why.
//
// Same drawing kit as the folio (Sarabun, the Thai word breaker, the logo).
import path from 'node:path'
import fs from 'node:fs'
import PDFDocument from 'pdfkit'
import { FONT_DIR, LOGO, INK, MUTED, LINE, SOFT, ACCENT, thai } from '@/lib/confirmation-pdf'
import { bahtText, r2, type TaxDocument } from '@/lib/tax-invoice'

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qtyText = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('en-US', { maximumFractionDigits: 2 }))
const thDate = (d: string) => new Date(d.length > 10 ? d : d + 'T00:00:00+07:00')
  .toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })
const branchText = (b: string | null | undefined) => !b ? '' : /^\d+$/.test(b) ? (Number(b) === 0 ? 'สำนักงานใหญ่' : `สาขาที่ ${b}`) : b

export interface CreditContext { invoice: TaxDocument; creditedBefore: number }

export function taxDocFilename(d: TaxDocument) { return `${d.doc_no}.pdf` }

export async function renderTaxDocPdf(d: TaxDocument, credit?: CreditContext): Promise<Buffer> {
  const isCN = d.kind === 'credit_note'
  const doc = new PDFDocument({
    size: 'A4', margin: 0, bufferPages: true, font: path.join(FONT_DIR, 'Sarabun-Regular.ttf'),
    info: { Title: `${isCN ? 'ใบลดหนี้' : 'ใบกำกับภาษี'} ${d.doc_no}`, Author: d.seller.name, Creator: 'Mounta PMS' },
  })
  doc.registerFont('R', path.join(FONT_DIR, 'Sarabun-Regular.ttf'))
  doc.registerFont('S', path.join(FONT_DIR, 'Sarabun-SemiBold.ttf'))
  doc.registerFont('B', path.join(FONT_DIR, 'Sarabun-Bold.ttf'))
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(chunks))))

  const PW = doc.page.width, PH = doc.page.height
  const M = 42, W = PW - M * 2
  const text = (s: string, x: number, y: number, o: { f?: string; size?: number; color?: string; width?: number; align?: 'left' | 'right' | 'center' } = {}) => {
    doc.font(o.f ?? 'R').fontSize(o.size ?? 9.5).fillColor(o.color ?? INK)
    doc.text(thai(s), x, y, { width: o.width, align: o.align ?? 'left', lineBreak: !!o.width })
  }
  const height = (s: string, width: number, f = 'R', size = 9.5) => { doc.font(f).fontSize(size); return doc.heightOfString(thai(s), { width }) }

  const page = (copy: 'ต้นฉบับ' | 'สำเนา') => {
    let y = M
    // ── Header ─────────────────────────────────────────────────────────
    if (fs.existsSync(LOGO)) doc.image(LOGO, M, y, { width: 96 })
    text(isCN ? 'ใบลดหนี้' : 'ใบกำกับภาษี', M, y - 4, { f: 'B', size: 18, width: W, align: 'right' })
    text(isCN ? 'CREDIT NOTE' : 'TAX INVOICE', M, y + 20, { f: 'S', size: 9, color: MUTED, width: W, align: 'right' })
    doc.font('S').fontSize(9)
    const bw = doc.widthOfString(thai(copy)) + 18
    doc.roundedRect(M + W - bw, y + 36, bw, 17, 8).lineWidth(0.9).strokeColor(copy === 'ต้นฉบับ' ? ACCENT : MUTED).stroke()
    text(copy, M + W - bw, y + 39, { f: 'S', size: 9, color: copy === 'ต้นฉบับ' ? ACCENT : MUTED, width: bw, align: 'center' })
    y += 62

    // ── Seller ─────────────────────────────────────────────────────────
    const leftW = W * 0.6
    text(d.seller.name, M, y, { f: 'S', size: 11, width: leftW }); y += height(d.seller.name, leftW, 'S', 11)
    if (d.seller.name_en && d.seller.name_en !== d.seller.name) { text(d.seller.name_en, M, y, { size: 9, color: MUTED, width: leftW }); y += 13 }
    text(d.seller.address, M, y, { size: 9, width: leftW }); y += height(d.seller.address, leftW, 'R', 9)
    text(`เลขประจำตัวผู้เสียภาษี ${d.seller.tax_id} · ${branchText(d.seller.branch)}`, M, y, { size: 9, width: leftW }); y += 16

    // Number, date, booking — to the right of the seller block.
    const rx = M + leftW + 16, rw = W - leftW - 16
    let ry = M + 62
    const kv = (k: string, v: string) => {
      text(k, rx, ry, { size: 8.5, color: MUTED, width: rw * 0.42 })
      text(v, rx + rw * 0.42, ry, { f: 'S', size: 9.5, width: rw * 0.58, align: 'right' })
      ry += 15
    }
    kv('เลขที่', d.doc_no)
    kv('วันที่', thDate(d.issue_date))
    if (d.booking_ref) kv('อ้างอิงการจอง', d.booking_ref)
    y = Math.max(y, ry) + 8

    // ── Buyer ──────────────────────────────────────────────────────────
    const buyerLines = [
      d.buyer_address ?? '',
      d.buyer_tax_id ? `เลขประจำตัวผู้เสียภาษี ${d.buyer_tax_id}${d.buyer_branch ? ` · ${branchText(d.buyer_branch)}` : ''}` : '',
    ].filter(Boolean)
    const bh = 30 + height(d.buyer_name, W - 24, 'S', 10.5) + buyerLines.reduce((s, l) => s + height(l, W - 24, 'R', 9), 0)
    doc.roundedRect(M, y, W, bh, 8).lineWidth(0.8).strokeColor(LINE).stroke()
    text('ผู้ซื้อ / ลูกค้า', M + 12, y + 8, { f: 'S', size: 8, color: MUTED })
    let by = y + 20
    text(d.buyer_name, M + 12, by, { f: 'S', size: 10.5, width: W - 24 }); by += height(d.buyer_name, W - 24, 'S', 10.5)
    for (const l of buyerLines) { text(l, M + 12, by, { size: 9, width: W - 24 }); by += height(l, W - 24, 'R', 9) }
    y += bh + 12

    // ── Credit note: what it corrects ──────────────────────────────────
    if (isCN && credit) {
      const inv = credit.invoice
      const before = r2(inv.total - credit.creditedBefore)
      const after = r2(before - d.total)
      const rows: [string, string][] = [
        ['อ้างถึงใบกำกับภาษีเลขที่', `${inv.doc_no} ลงวันที่ ${thDate(inv.issue_date)}`],
        ['มูลค่าสินค้า/บริการตามใบกำกับภาษีเดิม', `${money(before)} บาท`],
        ['มูลค่าที่ถูกต้อง', `${money(after)} บาท`],
        ['ผลต่าง', `${money(d.total)} บาท`],
        ['เหตุผลที่ลดหนี้', d.reason ?? ''],
      ]
      doc.rect(M, y, W, 18 * rows.length + 8).fill(SOFT)
      let cy = y + 6
      for (const [k, v] of rows) {
        text(k, M + 12, cy, { size: 9, color: MUTED, width: W * 0.42 })
        text(v, M + W * 0.42, cy, { f: 'S', size: 9, width: W * 0.58 - 12 })
        cy += 18
      }
      y += 18 * rows.length + 20
    }

    // ── Lines ──────────────────────────────────────────────────────────
    const cols = [W * 0.07, W * 0.5, W * 0.11, W * 0.15, W * 0.17]
    const heads = ['ลำดับ', 'รายการ', 'จำนวน', 'ราคาต่อหน่วย', 'จำนวนเงิน']
    doc.rect(M, y, W, 22).fill(SOFT)
    let cx = M
    heads.forEach((h, i) => { text(h, cx + 6, y + 6, { f: 'S', size: 8.5, width: cols[i] - 12, align: i >= 2 ? 'right' : i === 0 ? 'center' : 'left' }); cx += cols[i] })
    y += 22
    d.lines.forEach((l, i) => {
      const rh = Math.max(height(l.description, cols[1] - 12), 12) + 10
      cx = M
      text(String(i + 1), cx + 6, y + 5, { size: 9, width: cols[0] - 12, align: 'center' }); cx += cols[0]
      text(l.description, cx + 6, y + 5, { size: 9, width: cols[1] - 12 }); cx += cols[1]
      text(qtyText(l.qty), cx + 6, y + 5, { size: 9, width: cols[2] - 12, align: 'right' }); cx += cols[2]
      text(money(l.unit_price), cx + 6, y + 5, { size: 9, width: cols[3] - 12, align: 'right' }); cx += cols[3]
      text(money(l.amount), cx + 6, y + 5, { size: 9, width: cols[4] - 12, align: 'right' })
      y += rh
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).strokeColor('#E5E9F0').stroke()
    })

    // ── Totals ─────────────────────────────────────────────────────────
    y += 10
    const sx = M + W * 0.5, sw = W * 0.5
    const gross = r2(d.lines.reduce((s, l) => s + l.amount, 0))
    const sums: [string, string, boolean?][] = d.prices_include_vat
      ? [['รวมเป็นเงิน (รวมภาษีมูลค่าเพิ่มแล้ว)', money(gross)], ['มูลค่าก่อนภาษีมูลค่าเพิ่ม', money(d.subtotal)], [`ภาษีมูลค่าเพิ่ม ${qtyText(d.vat_rate)}%`, money(d.vat_amount)]]
      : [['มูลค่าก่อนภาษีมูลค่าเพิ่ม', money(d.subtotal)], [`ภาษีมูลค่าเพิ่ม ${qtyText(d.vat_rate)}%`, money(d.vat_amount)]]
    for (const [k, v] of sums) {
      text(k, sx, y, { size: 9, color: MUTED, width: sw - 110 })
      text(v, sx + sw - 110, y, { size: 9.5, width: 104, align: 'right' })
      y += 16
    }
    doc.moveTo(sx, y + 2).lineTo(sx + sw, y + 2).lineWidth(1).strokeColor(INK).stroke()
    y += 8
    text(isCN ? 'จำนวนเงินที่ลดหนี้ทั้งสิ้น' : 'จำนวนเงินรวมทั้งสิ้น', sx, y + 2, { f: 'S', size: 10, width: sw - 130 })
    text(`${money(d.total)} บาท`, sx + sw - 140, y, { f: 'B', size: 13, width: 134, align: 'right' })
    y += 22
    text(`(${bahtText(d.total)})`, M, y, { f: 'S', size: 9.5, width: W, align: 'right' })
    y += 28

    // ── Signatures ─────────────────────────────────────────────────────
    const sigY = Math.max(y + 40, PH - M - 120)
    const sigW = 190
    for (const [i, label] of ['ผู้รับเงิน / ผู้ออกเอกสาร', 'ผู้มีอำนาจลงนาม'].entries()) {
      const lx = i === 0 ? M + 10 : M + W - sigW - 10
      doc.moveTo(lx, sigY).lineTo(lx + sigW, sigY).lineWidth(0.8).strokeColor('#8A93A3').stroke()
      text(label, lx, sigY + 6, { size: 8.5, color: MUTED, width: sigW, align: 'center' })
      text('วันที่ ........ / ........ / ........', lx, sigY + 20, { size: 8.5, color: MUTED, width: sigW, align: 'center' })
    }
    const fy = PH - M - 14
    doc.moveTo(M, fy - 8).lineTo(M + W, fy - 8).lineWidth(0.6).strokeColor(LINE).stroke()
    text(`${d.seller.name} · เลขประจำตัวผู้เสียภาษี ${d.seller.tax_id}`, M, fy, { size: 7.5, color: MUTED, width: W * 0.65 })
    text(`ออกโดยระบบ Mounta PMS · ${copy}`, M + W * 0.35, fy, { size: 7.5, color: MUTED, width: W * 0.65, align: 'right' })
  }

  page('ต้นฉบับ')
  doc.addPage()
  page('สำเนา')
  doc.end()
  return done
}
